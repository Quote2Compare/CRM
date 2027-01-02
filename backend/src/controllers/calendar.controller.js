import CalendarEvent from '../models/CalendarEvent.js';
import Task          from '../models/Task.js';
import Renewal       from '../models/Renewal.js';
import Policy        from '../models/Policy.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFoundErr, forbidden } from '../utils/errors.js';
import { generateId } from '../utils/idGenerator.js';

/* ─── scope helper ─────────────────────────────────────────
   Admin  → all events
   Manager → own events + events assigned to their producers
   Producer → own events only
──────────────────────────────────────────────────────────── */
function eventScopeFilter(req) {
  if (req.user.role === 'admin') return {};
  return {
    $or: [
      { createdBy:  req.user._id },
      { assignedTo: req.user._id },
      { participants: req.user._id },
    ],
  };
}

// ─── GET /calendar/feed ─────────────────────────────────────
// Returns a unified feed: custom events + tasks + renewals + policies
// Query: from (ISO), to (ISO), view ('month'|'week'|'day')
export const getCalendarFeed = asyncHandler(async (req, res) => {
  const from = req.query.from ? new Date(req.query.from) : (() => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d;
  })();
  const to = req.query.to ? new Date(req.query.to) : (() => {
    const d = new Date(from); d.setMonth(d.getMonth() + 1); return d;
  })();

  const userId   = req.user._id;
  const userRole = req.user.role;

  const items = [];

  // 1. Custom calendar events
  const eventFilter = {
    ...eventScopeFilter(req),
    date: { $gte: from, $lte: to },
    status: { $ne: 'Cancelled' },
  };
  const events = await CalendarEvent.find(eventFilter)
    .populate('assignedTo',   'firstName lastName')
    .populate('createdBy',    'firstName lastName')
    .populate('participants', 'firstName lastName')
    .populate('clientId',     'firstName lastName')
    .populate('policyId',     'policyNumber policyId')
    .lean();

  for (const e of events) {
    items.push({
      id:       e._id,
      kind:     'event',
      title:    e.title,
      date:     e.date,
      startTime:e.startTime,
      endTime:  e.endTime,
      allDay:   e.allDay,
      type:     e.eventType,
      status:   e.status,
      location: e.location || e.meetingLink || '',
      description: e.description,
      assignedTo:  e.assignedTo,
      participants:e.participants,
      clientId:    e.clientId,
      policyId:    e.policyId,
      color:    e.color || colorForEventType(e.eventType),
      raw:      e,
    });
  }

  // 2. Tasks with due dates (exclude Completed & Cancelled)
  const taskFilter = {
    dueDate: { $gte: from, $lte: to },
    status:  { $nin: ['Completed', 'Cancelled'] },
  };
  if (userRole === 'producer') taskFilter.assignedTo = userId;
  else if (userRole === 'manager') taskFilter.$or = [{ assignedTo: userId }, { createdBy: userId }];

  const tasks = await Task.find(taskFilter)
    .populate('assignedTo', 'firstName lastName')
    .populate('clientId',   'firstName lastName')
    .lean();

  for (const t of tasks) {
    items.push({
      id:       t._id,
      kind:     'task',
      title:    t.title,
      date:     t.dueDate,
      startTime:'',
      endTime:  '',
      allDay:   true,
      type:     t.taskType || 'Task',
      status:   t.status,
      priority: t.priority,
      assignedTo: t.assignedTo,
      clientId:   t.clientId,
      description:t.description,
      color:    t.status === 'In Progress' ? '#F59E0B' : '#6366F1',
      raw:      t,
    });
  }

  // 3. Upcoming renewals (Pending + In Progress, expiry within range)
  const renewalFilter = {
    expiryDate: { $gte: from, $lte: to },
    status: { $in: ['Pending', 'In Progress'] },
  };
  if (userRole === 'producer') renewalFilter.producerId = userId;

  const renewals = await Renewal.find(renewalFilter)
    .populate('clientId',         'firstName lastName')
    .populate('producerId',       'firstName lastName')
    .populate('originalPolicyId', 'policyNumber policyId insuranceCategory')
    .lean();

  for (const r of renewals) {
    const daysLeft = Math.ceil((new Date(r.expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
    items.push({
      id:       r._id,
      kind:     'renewal',
      title:    `Renewal: ${r.clientId ? `${r.clientId.firstName} ${r.clientId.lastName}` : 'Client'}`,
      date:     r.expiryDate,
      startTime:'',
      endTime:  '',
      allDay:   true,
      type:     'Renewal',
      status:   r.status,
      daysLeft,
      assignedTo: r.producerId,
      clientId:   r.clientId,
      policyId:   r.originalPolicyId,
      description:`Policy expires ${new Date(r.expiryDate).toLocaleDateString()}`,
      color:    daysLeft <= 7 ? '#EF4444' : daysLeft <= 30 ? '#F59E0B' : '#10B981',
      raw:      r,
    });
  }

  // 4. New policies activated within the range (effectiveDate)
  const policyFilter = {
    effectiveDate: { $gte: from, $lte: to },
    policyStatus: { $in: ['Active', 'Renewed', 'Expiring Soon'] },
  };
  if (userRole === 'producer') policyFilter.producerId = userId;

  const policies = await Policy.find(policyFilter)
    .populate('clientId',  'firstName lastName')
    .populate('producerId','firstName lastName')
    .populate('insurerId', 'companyName')
    .lean();

  for (const p of policies) {
    items.push({
      id:       p._id,
      kind:     'policy',
      title:    `Policy: ${p.clientId ? `${p.clientId.firstName} ${p.clientId.lastName}` : 'Client'}`,
      date:     p.effectiveDate,
      startTime:'',
      endTime:  '',
      allDay:   true,
      type:     'Policy',
      status:   p.policyStatus,
      assignedTo: p.producerId,
      clientId:   p.clientId,
      policyId:   { _id: p._id, policyNumber: p.policyNumber, policyId: p.policyId, insuranceCategory: p.insuranceCategory },
      description:`${p.insuranceCategory || ''} — ${p.insurerId?.companyName || ''}`,
      color:    '#8B5CF6',
      raw:      p,
    });
  }

  // Sort by date
  items.sort((a, b) => new Date(a.date) - new Date(b.date));

  res.json({ items, from, to, count: items.length });
});

// ─── GET /calendar/events ────────────────────────────────────
export const listEvents = asyncHandler(async (req, res) => {
  const filter = { ...eventScopeFilter(req) };
  if (req.query.from) filter.date = { ...filter.date, $gte: new Date(req.query.from) };
  if (req.query.to)   filter.date = { ...filter.date, $lte: new Date(req.query.to) };
  if (req.query.status) filter.status = req.query.status;

  const events = await CalendarEvent.find(filter)
    .populate('assignedTo',   'firstName lastName')
    .populate('participants', 'firstName lastName')
    .populate('clientId',     'firstName lastName')
    .sort({ date: 1, startTime: 1 });

  res.json({ events });
});

// ─── GET /calendar/events/:id ────────────────────────────────
export const getEvent = asyncHandler(async (req, res) => {
  const event = await CalendarEvent.findById(req.params.id)
    .populate('assignedTo',   'firstName lastName email')
    .populate('participants', 'firstName lastName email')
    .populate('clientId',     'firstName lastName email phone')
    .populate('policyId',     'policyNumber policyId')
    .populate('createdBy',    'firstName lastName');

  if (!event) throw notFoundErr('Event not found');
  _assertAccess(req, event);
  res.json({ event });
});

// ─── POST /calendar/events ───────────────────────────────────
export const createEvent = asyncHandler(async (req, res) => {
  const {
    title, eventType, date, startTime, endTime, allDay,
    location, meetingLink, description,
    assignedTo, participants, reminderMinutes,
    clientId, policyId, leadId, renewalId, color,
  } = req.body;

  if (!title)  throw badRequest('Title is required.');
  if (!date)   throw badRequest('Date is required.');

  const event = await CalendarEvent.create({
    eventId:     generateId('EVT'),
    title:       title.trim(),
    eventType:   eventType  || 'Meeting',
    date:        new Date(date),
    startTime:   startTime  || '',
    endTime:     endTime    || '',
    allDay:      allDay     ?? false,
    location:    location   || '',
    meetingLink: meetingLink|| '',
    description: description|| '',
    assignedTo:  assignedTo || req.user._id,
    participants:participants || [],
    reminderMinutes: reminderMinutes ?? 30,
    clientId:    clientId   || null,
    policyId:    policyId   || null,
    leadId:      leadId     || null,
    renewalId:   renewalId  || null,
    color:       color      || '',
    createdBy:   req.user._id,
    status:      'Scheduled',
  });

  await event.populate(['assignedTo', 'participants', 'clientId']);
  res.status(201).json({ event, message: 'Event created' });
});

// ─── PUT /calendar/events/:id ────────────────────────────────
export const updateEvent = asyncHandler(async (req, res) => {
  const event = await CalendarEvent.findById(req.params.id);
  if (!event) throw notFoundErr('Event not found');
  _assertAccess(req, event);

  const updatable = [
    'title','eventType','date','startTime','endTime','allDay',
    'location','meetingLink','description','assignedTo',
    'participants','reminderMinutes','clientId','policyId',
    'leadId','renewalId','color','status',
  ];
  for (const f of updatable) {
    if (req.body[f] !== undefined) event[f] = req.body[f];
  }
  if (req.body.date) event.date = new Date(req.body.date);

  await event.save();
  await event.populate(['assignedTo', 'participants', 'clientId']);
  res.json({ event, message: 'Event updated' });
});

// ─── DELETE /calendar/events/:id ─────────────────────────────
export const deleteEvent = asyncHandler(async (req, res) => {
  const event = await CalendarEvent.findById(req.params.id);
  if (!event) throw notFoundErr('Event not found');
  _assertAccess(req, event);

  // Soft delete — mark cancelled
  event.status = 'Cancelled';
  await event.save();
  res.json({ message: 'Event cancelled' });
});

// ─── GET /calendar/today ─────────────────────────────────────
// Summary for dashboard widget: today's events + upcoming week
export const getTodaySummary = asyncHandler(async (req, res) => {
  const now   = new Date();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now); todayEnd.setHours(23, 59, 59, 999);
  const weekEnd  = new Date(now); weekEnd.setDate(weekEnd.getDate() + 7);

  const userId   = req.user._id;
  const userRole = req.user.role;

  const scopeFilter = eventScopeFilter(req);

  const [todayEvents, upcomingEvents, pendingTasks, upcomingRenewals] = await Promise.all([
    // Today's events
    CalendarEvent.find({ ...scopeFilter, date: { $gte: today, $lte: todayEnd }, status: 'Scheduled' })
      .populate('assignedTo', 'firstName lastName')
      .sort({ startTime: 1 }).limit(10).lean(),

    // Next 7 days events
    CalendarEvent.find({ ...scopeFilter, date: { $gt: todayEnd, $lte: weekEnd }, status: 'Scheduled' })
      .populate('assignedTo', 'firstName lastName')
      .sort({ date: 1, startTime: 1 }).limit(10).lean(),

    // Pending tasks due this week
    Task.find({
      ...(userRole === 'producer' ? { assignedTo: userId } : {}),
      dueDate: { $gte: today, $lte: weekEnd },
      status:  { $nin: ['Completed', 'Cancelled'] },
    }).populate('assignedTo', 'firstName lastName').sort({ dueDate: 1 }).limit(10).lean(),

    // Renewals expiring within 30 days
    Renewal.find({
      ...(userRole === 'producer' ? { producerId: userId } : {}),
      expiryDate: { $gte: today },
      status: { $in: ['Pending', 'In Progress'] },
    }).populate('clientId', 'firstName lastName')
      .populate('originalPolicyId', 'policyNumber policyId')
      .sort({ expiryDate: 1 }).limit(10).lean(),
  ]);

  res.json({ todayEvents, upcomingEvents, pendingTasks, upcomingRenewals });
});

// ─── Helpers ─────────────────────────────────────────────────

function _assertAccess(req, event) {
  if (req.user.role === 'admin') return;
  const uid = req.user._id.toString();
  const isOwner    = event.createdBy?.toString()  === uid;
  const isAssigned = event.assignedTo?.toString() === uid;
  const isParticipant = (event.participants || []).some((p) => p.toString() === uid);
  if (!isOwner && !isAssigned && !isParticipant) {
    throw forbidden('You do not have access to this event.');
  }
}

function colorForEventType(type) {
  const map = {
    'Meeting':       '#4F46E5',
    'Call':          '#0EA5E9',
    'Follow-up':     '#F59E0B',
    'Policy Review': '#8B5CF6',
    'Client Visit':  '#10B981',
    'Internal':      '#6B7280',
    'Renewal':       '#EF4444',
    'Other':         '#64748B',
  };
  return map[type] || '#4F46E5';
}
