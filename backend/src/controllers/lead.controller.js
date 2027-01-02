import { body, param } from 'express-validator';
import Lead from '../models/Lead.js';
import { LEAD_STATUSES, LEAD_PRIORITIES } from '../models/Lead.js';
import Client from '../models/Client.js';
import Policy from '../models/Policy.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFoundErr, forbidden } from '../utils/errors.js';
import validate from '../middleware/validate.js';
import { paginateResults } from '../utils/pagination.js';
import { ids } from '../utils/idGenerator.js';
import logActivity from '../utils/activityLogger.js';
import { processAutomationRules } from '../services/emailAutomation.js';
import {
  buildLeadFieldMap,
  selectFields,
  renderTemplate,
  buildDefaultBody,
} from '../services/emailRouter.js';
import EmailLog from '../models/EmailLog.js';
import EmailTemplate from '../models/EmailTemplate.js';
import EmailRecipient from '../models/EmailRecipient.js';
import User from '../models/User.js';
import { sendRawEmail, makeDeduplicationKey } from '../services/emailService.js';
export const createLeadValidation = [
  body('clientName').trim().notEmpty().withMessage('Business / Insured\'s Name is required'),
  body('contactPerson').optional({ nullable: true }).isString(),
  body('contactPersonLastName').optional({ nullable: true }).isString(),
  body('clientId').optional().isMongoId(),
  body('insuranceType').optional().isString(),
  body('subType').optional().isString(),
  body('leadSource').optional().isString(),
  body('email').optional({ nullable: true }).isEmail().normalizeEmail(),
  body('phone').optional({ nullable: true }).isString(),
  body('street').optional().isString(),
  body('city').optional().isString(),
  body('province').optional().isString(),
  body('postalCode').optional().isString(),
  body('expectedPremium').optional().isNumeric(),
  body('currency').optional().isString(),
  body('priority').optional().isIn(LEAD_PRIORITIES),
  body('leadStatus').optional().isIn(LEAD_STATUSES),
  body('assignedProducer').optional().isMongoId(),
  body('nextFollowUpDate').optional().isISO8601(),
  body('notes').optional().isString(),
];

export const updateLeadValidation = [
  param('id').isMongoId().withMessage('Invalid lead ID'),
  body('clientName').optional().trim().notEmpty(),
  body('contactPerson').optional({ nullable: true }).isString(),
  body('contactPersonLastName').optional({ nullable: true }).isString(),
  body('insuranceType').optional().isString(),
  body('leadSource').optional().isString(),
  body('email').optional({ checkFalsy: true }).isEmail().normalizeEmail(),
  body('phone').optional({ checkFalsy: true }).isString(),
  body('expectedPremium').optional({ checkFalsy: true }).isNumeric(),
  body('currency').optional().isString(),
  body('priority').optional().isIn(LEAD_PRIORITIES),
  body('leadStatus').optional().isIn(LEAD_STATUSES),
  body('assignedProducer').optional({ checkFalsy: true }).isMongoId(),
  body('nextFollowUpDate').optional({ checkFalsy: true }).isISO8601(),
  body('notes').optional().isString(),
];

/**
 * Lead scope filter — producers see only their own leads.
 */
function leadScopeFilter(req) {
  if (req.user.role === 'admin' || req.user.role === 'manager') return {};
  return { $or: [{ ownerProducerId: req.user._id }, { assignedProducer: req.user._id }] };
}

function assertLeadOwnership(req, lead) {
  if (!lead) throw notFoundErr('Lead not found');
  if (req.user.role === 'admin' || req.user.role === 'manager') return lead;
  // Handle both populated object and plain ObjectId
  const ownerId = lead.ownerProducerId || lead.assignedProducer;
  const ownerIdStr = ownerId?._id ? ownerId._id.toString() : ownerId?.toString();
  if (!ownerIdStr || ownerIdStr !== req.user._id.toString()) {
    throw forbidden('You do not have access to this lead.');
  }
  return lead;
}

// GET /leads — paginated list with search & filters
export const listLeads = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
  const skip = (page - 1) * limit;

  const filter = { ...leadScopeFilter(req) };

  // Default: hide archived leads unless explicitly requested
  if (req.query.archived === 'true') {
    filter.isArchived = true;
  } else {
    filter.isArchived = { $ne: true };
  }

  if (req.query.search) {
    const term = req.query.search.trim();
    filter.$and = [
      ...(filter.$or ? [{ $or: filter.$or }] : []),
      {
        $or: [
          { clientName: { $regex: term, $options: 'i' } },
          { email: { $regex: term, $options: 'i' } },
          { insuranceType: { $regex: term, $options: 'i' } },
        ],
      },
    ];
    delete filter.$or;
  }

  if (req.query.leadStatus) filter.leadStatus = req.query.leadStatus;
  if (req.query.priority) filter.priority = req.query.priority;
  if (req.query.assignedProducer) filter.assignedProducer = req.query.assignedProducer;
  if (req.query.insuranceType) filter.insuranceType = req.query.insuranceType;

  const [leads, total] = await Promise.all([
    Lead.find(filter)
      .populate('assignedProducer', 'firstName lastName email')
      .populate('ownerProducerId', 'firstName lastName')
      .populate('createdBy', 'firstName lastName role')
      .populate('clientId', 'firstName lastName email phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Lead.countDocuments(filter),
  ]);

  res.json(paginateResults(leads, total, page, limit));
});

// GET /leads/kanban — pipeline grouped by status
export const getKanban = asyncHandler(async (req, res) => {
  const baseFilter = leadScopeFilter(req);

  // Single aggregation with $facet — one DB round-trip instead of 8
  const facetStages = {};
  for (const status of LEAD_STATUSES) {
    facetStages[status] = [
      { $match: { ...baseFilter, leadStatus: status } },
      { $sort: { createdAt: -1 } },
      { $limit: 200 },
      { $lookup: { from: 'users',   localField: 'assignedProducer', foreignField: '_id', as: '_producer', pipeline: [{ $project: { firstName:1, lastName:1 } }] } },
      { $lookup: { from: 'clients', localField: 'clientId',         foreignField: '_id', as: '_client',   pipeline: [{ $project: { firstName:1, lastName:1 } }] } },
      { $addFields: { assignedProducer: { $arrayElemAt: ['$_producer', 0] }, clientId: { $arrayElemAt: ['$_client', 0] } } },
      { $project: { _producer: 0, _client: 0 } },
    ];
  }

  const [result] = await Lead.aggregate([{ $facet: facetStages }]);

  const pipeline = LEAD_STATUSES.map((status) => ({
    status,
    leads: result[status] || [],
    count: (result[status] || []).length,
  }));

  res.json({ pipeline });
});

// GET /leads/:id — full lead profile with activities & email logs
export const getLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedProducer', 'firstName lastName email')
    .populate('ownerProducerId', 'firstName lastName')
    .populate('clientId', 'firstName lastName email phone address country')
    .populate('activities.createdBy', 'firstName lastName');

  assertLeadOwnership(req, lead);

  const emailLogs = await EmailLog.find({ leadId: lead._id })
    .sort({ createdAt: -1 })
    .limit(50);

  res.json({ lead, emailLogs });
});

// POST /leads — create lead (with optional selective email send)
export const createLead = asyncHandler(async (req, res) => {
  const {
    clientId,
    clientName,
    contactPerson,
    contactPersonLastName,
    email,
    phone,
    insuranceType,
    leadSource,
    expectedPremium,
    currency,
    priority,
    leadStatus,
    assignedProducer,
    nextFollowUpDate,
    notes,
    // Email notification section (optional)
    emailNotification,
  } = req.body;

  // Resolve owner producer
  let ownerProducerId = null;
  let resolvedAssignedProducer = null;

  if (req.user.role === 'producer') {
    // Producer creates lead → they are both owner AND assigned producer
    ownerProducerId          = req.user._id;
    resolvedAssignedProducer = req.user._id;
  } else {
    // Admin/Manager creates lead
    // Owner = the person who created the lead (admin/manager)
    ownerProducerId = req.user._id;

    // Assigned Producer = whoever admin assigns to (must be a producer)
    if (assignedProducer) {
      const assignee = await User.findById(assignedProducer).select('role _id');
      if (assignee && assignee.role === 'producer') {
        resolvedAssignedProducer = assignee._id;
      }
    }
  }

  // If clientId provided, fetch client name if not supplied
  let resolvedClientName = clientName;
  let resolvedEmail = email;
  let resolvedPhone = phone;
  if (clientId) {
    const client = await Client.findById(clientId);
    if (client) {
      resolvedClientName = resolvedClientName || `${client.firstName} ${client.lastName}`;
      resolvedEmail = resolvedEmail || client.email;
      resolvedPhone = resolvedPhone || client.phone;
    }
  }

  const lead = await Lead.create({
    leadId: await ids.lead(),
    clientName: resolvedClientName,
    contactPerson: contactPerson || '',
    contactPersonLastName: contactPersonLastName || '',
    email: resolvedEmail || '',
    phone: resolvedPhone || '',
    street:     req.body.street     || '',
    city:       req.body.city       || '',
    province:   req.body.province   || '',
    postalCode: req.body.postalCode || '',
    subType:    req.body.subType    || '',
    insuranceType: insuranceType || '',
    leadSource: leadSource || '',
    expectedPremium: expectedPremium || 0,
    currency: currency || 'USD',
    priority: priority || 'Medium',
    leadStatus: leadStatus || 'New',
    nextFollowUpDate: nextFollowUpDate || null,
    assignedProducer: resolvedAssignedProducer,
    createdBy: req.user._id,
    ownerProducerId,
    notes: notes || '',
    activities: [
      {
        type: 'created',
        note: 'Lead created',
        createdBy: req.user._id,
        createdAt: new Date(),
      },
    ],
  });

  await logActivity({
    type: 'create',
    description: `Lead for ${lead.clientName} created`,
    entityType: 'lead',
    entityId: lead._id,
    clientId: lead.clientId,
    leadId: lead._id,
    performedBy: req.user._id,
    metadata: { insuranceType: lead.insuranceType, leadStatus: lead.leadStatus },
  });

  // --- Trigger automatic email rules ---
  const triggerEvent = req.user.role === 'producer' ? 'producer_creates_lead' : 'admin_creates_lead';
  processAutomationRules(triggerEvent, lead, req.user).catch((err) =>
    console.warn('[lead] Automation rule error:', err.message)
  );

  // --- Manual selective email send (if requested) ---
  let emailResult = null;
  if (emailNotification && emailNotification.sendNow) {
    // hasRecipients = checkbox-selected recipients OR a valid custom email was provided
    const hasSelectedRecipients = Array.isArray(emailNotification.recipients) && emailNotification.recipients.length > 0;
    const hasCustomEmail = typeof emailNotification.customEmail === 'string'
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNotification.customEmail.trim());
    if (hasSelectedRecipients || hasCustomEmail) {
      emailResult = await sendSelectiveLeadEmail(lead, emailNotification, req.user);
    }
  }

  res.status(201).json({
    lead,
    emailNotification: emailResult,
    message: 'Lead created successfully',
  });
});

// PUT /leads/:id
export const updateLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  const oldProducer = lead.assignedProducer?.toString();
  const oldStatus = lead.leadStatus;

  const updatable = [
    'clientName', 'email', 'phone', 'insuranceType', 'leadSource',
    'expectedPremium', 'currency', 'priority', 'leadStatus',
    'nextFollowUpDate', 'notes', 'referredBy',
  ];
  for (const f of updatable) {
    if (req.body[f] !== undefined) lead[f] = req.body[f];
  }

  // Assignment — admin/manager can reassign the producer, but owner stays unchanged
  if (req.body.assignedProducer !== undefined && req.user.role !== 'producer') {
    lead.assignedProducer = req.body.assignedProducer;
    // ownerProducerId is NOT updated — owner is whoever created the lead
  }

  lead.activities.push({
    type: 'updated',
    note: 'Lead updated',
    createdBy: req.user._id,
    createdAt: new Date(),
  });

  await lead.save();

  // Detect assignment change → trigger rule
  const newProducer = lead.assignedProducer?.toString();
  if (newProducer && oldProducer && newProducer !== oldProducer) {
    logActivity({
      type: 'assignment',
      description: `Lead reassigned to another producer`,
      entityType: 'lead',
      entityId: lead._id,
      leadId: lead._id,
      performedBy: req.user._id,
      metadata: { from: oldProducer, to: newProducer },
    });
    processAutomationRules('lead_assigned', lead, req.user).catch((err) =>
      console.warn('[lead] Assignment rule error:', err.message)
    );
  }

  // Detect status change → log
  if (oldStatus !== lead.leadStatus) {
    logActivity({
      type: 'status_change',
      description: `Lead status changed from ${oldStatus} to ${lead.leadStatus}`,
      entityType: 'lead',
      entityId: lead._id,
      leadId: lead._id,
      performedBy: req.user._id,
      metadata: { from: oldStatus, to: lead.leadStatus },
    });
  }

  res.json({ lead, message: 'Lead updated successfully' });
});

// PATCH /leads/:id/status — change status only
export const updateStatus = asyncHandler(async (req, res) => {
  const { leadStatus } = req.body;
  if (!LEAD_STATUSES.includes(leadStatus)) throw badRequest('Invalid lead status');

  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  const oldStatus = lead.leadStatus;
  lead.leadStatus = leadStatus;
  lead.activities.push({
    type: 'status_change',
    note: `Status changed from ${oldStatus} to ${leadStatus}`,
    createdBy: req.user._id,
    createdAt: new Date(),
  });
  await lead.save();

  logActivity({
    type: 'status_change',
    description: `Lead status: ${oldStatus} → ${leadStatus}`,
    entityType: 'lead',
    entityId: lead._id,
    leadId: lead._id,
    performedBy: req.user._id,
    metadata: { from: oldStatus, to: leadStatus },
  });

  res.json({ lead, message: 'Status updated' });
});

// PATCH /leads/:id/priority — change priority only (inline edit)
export const updatePriority = asyncHandler(async (req, res) => {
  const { priority } = req.body;
  if (!LEAD_PRIORITIES.includes(priority)) throw badRequest('Invalid priority');
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);
  lead.priority = priority;
  await lead.save();
  res.json({ lead, message: 'Priority updated' });
});

// PATCH /leads/:id/archive — toggle archive
export const archiveLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);
  lead.isArchived = !lead.isArchived;
  lead.activities.push({
    type: 'updated',
    note: lead.isArchived ? 'Lead archived' : 'Lead unarchived',
    createdBy: req.user._id,
    createdAt: new Date(),
  });
  await lead.save();
  res.json({ lead, message: lead.isArchived ? 'Lead archived' : 'Lead unarchived' });
});

export const markWon = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  if (lead.leadStatus === 'Won') {
    return res.json({ lead, alreadyWon: true, message: 'Lead is already marked Won. No duplicate action performed.' });
  }

  const { quotes = [], checklist = {}, lossReason } = req.body;

  lead.leadStatus = 'Won';
  lead.wonAt      = new Date();
  if (quotes.length)   lead.quotes    = quotes;
  if (Object.keys(checklist).length) lead.checklist = checklist;
  lead.activities.push({ type: 'won', note: 'Lead marked as Won', createdBy: req.user._id, createdAt: new Date() });

  // ── Auto-create Client if not already linked ────────────────
  let client = null;
  let clientCreated = false;

  if (lead.clientId) {
    // Already linked to a client — just fetch it
    client = await Client.findById(lead.clientId);
  }

  if (!client) {
    // Use contactPerson for firstName/lastName, clientName as businessName
    const contactParts = (lead.contactPerson || '').trim().split(/\s+/);
    const firstName = lead.contactPerson
      ? (contactParts[0] || lead.contactPerson)
      : ((lead.clientName || '').trim().split(/\s+/)[0] || 'Unknown');
    const lastName = lead.contactPersonLastName ||
      (lead.contactPerson && contactParts.length > 1 ? contactParts.slice(1).join(' ') : '');

    // Check for duplicate by email or phone before creating
    let existingClient = null;
    if (lead.email) {
      existingClient = await Client.findOne({
        email: lead.email.toLowerCase(),
        isActive: { $ne: false },
      });
    }
    if (!existingClient && lead.phone) {
      existingClient = await Client.findOne({
        phone: lead.phone,
        isActive: { $ne: false },
      });
    }

    if (existingClient) {
      // Link lead to existing client instead of creating duplicate
      client = existingClient;
    } else {
      // Create new client record from lead data
      client = await Client.create({
        clientId: await ids.client(),
        businessName: lead.clientName || '',
        firstName,
        lastName,
        email: lead.email || '',
        phone: lead.phone || '',
        leadSource: lead.leadSource || '',
        notes: `Auto-created when lead "${lead.leadId}" was marked Won.`,
        createdBy: lead.createdBy || req.user._id,
        ownerProducerId: lead.ownerProducerId || lead.assignedProducer || null,
        ownershipHistory: lead.ownerProducerId
          ? [{
              producerId: lead.ownerProducerId,
              assignedBy: req.user._id,
              reason: 'Auto-assigned on lead Won',
            }]
          : [],
      });
      clientCreated = true;
    }

    // Link the lead to this client
    lead.clientId = client._id;

    // Log the auto-creation activity
    await logActivity({
      type: clientCreated ? 'create' : 'update',
      description: clientCreated
        ? `Client "${client.firstName} ${client.lastName}" auto-created from won lead ${lead.leadId}`
        : `Lead ${lead.leadId} linked to existing client "${client.firstName} ${client.lastName}"`,
      entityType: 'client',
      entityId: client._id,
      clientId: client._id,
      leadId: lead._id,
      performedBy: req.user._id,
      metadata: { triggeredBy: 'markWon', leadId: lead.leadId },
    });
  }

  await lead.save();

  logActivity({
    type: 'won',
    description: `Lead for ${lead.clientName} marked Won — policy registration workflow opened`,
    entityType: 'lead',
    entityId: lead._id,
    leadId: lead._id,
    clientId: lead.clientId,
    performedBy: req.user._id,
  });

  // Trigger email automation
  processAutomationRules('lead_won', lead, req.user).catch((err) =>
    console.warn('[lead] Won rule error:', err.message)
  );

  res.json({
    lead,
    client,
    clientCreated,
    message: `Lead marked Won.${clientCreated ? ' New client record created automatically.' : ' Lead linked to existing client.'} Policy registration workflow is now available.`,
    policyRegistrationRequired: true,
  });
});

// POST /leads/:id/lost — mark lead as Lost
export const markLost = asyncHandler(async (req, res) => {
  const { lossReason, quotes = [], checklist = {} } = req.body;
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  if (lead.leadStatus === 'Lost') {
    return res.json({ lead, alreadyLost: true, message: 'Lead is already marked Lost.' });
  }

  lead.leadStatus = 'Lost';
  lead.lostAt     = new Date();
  if (lossReason)  lead.lossReason = lossReason;
  if (quotes.length) lead.quotes   = quotes;
  if (Object.keys(checklist).length) lead.checklist = checklist;
  lead.activities.push({ type: 'lost', note: lossReason || 'Lead marked as Lost', createdBy: req.user._id, createdAt: new Date() });
  await lead.save();

  logActivity({
    type: 'lost',
    description: `Lead for ${lead.clientName} marked Lost`,
    entityType: 'lead',
    entityId: lead._id,
    leadId: lead._id,
    performedBy: req.user._id,
    metadata: { lossReason },
  });

  // Trigger email automation
  processAutomationRules('lead_lost', lead, req.user).catch((err) =>
    console.warn('[lead] Lost rule error:', err.message)
  );

  res.json({ lead, message: 'Lead marked Lost' });
});

// POST /leads/:id/followup — add a follow-up note/activity
export const addFollowUp = asyncHandler(async (req, res) => {
  const { note, nextFollowUpDate } = req.body;
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  lead.activities.push({
    type: 'follow_up',
    note: note || '',
    createdBy: req.user._id,
    createdAt: new Date(),
  });

  if (nextFollowUpDate) lead.nextFollowUpDate = new Date(nextFollowUpDate);

  await lead.save();

  logActivity({
    type: 'follow_up',
    description: `Follow-up added for lead ${lead.clientName}`,
    entityType: 'lead',
    entityId: lead._id,
    leadId: lead._id,
    performedBy: req.user._id,
    metadata: { note },
  });

  res.json({ lead, message: 'Follow-up added' });
});

// DELETE /leads/:id — soft delete (only if no active policy)
export const deleteLead = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  if (lead.leadStatus === 'Won' && lead.policyRegistered) {
    throw badRequest('Cannot delete a lead with a registered policy.');
  }

  await Lead.findByIdAndDelete(req.params.id);

  logActivity({
    type: 'delete',
    description: `Lead for ${lead.clientName} deleted`,
    entityType: 'lead',
    entityId: lead._id,
    leadId: lead._id,
    performedBy: req.user._id,
  });

  res.json({ message: 'Lead deleted' });
});

// GET /leads/stats — summary counts for dashboard widgets
export const getLeadStats = asyncHandler(async (req, res) => {
  const filter = leadScopeFilter(req);
  const statusCounts = {};
  for (const s of LEAD_STATUSES) {
    statusCounts[s] = await Lead.countDocuments({ ...filter, leadStatus: s });
  }
  const total = await Lead.countDocuments(filter);
  const won = statusCounts['Won'] || 0;
  const lost = statusCounts['Lost'] || 0;
  const conversionRate = total > 0 ? ((won / (won + lost || 1)) * 100).toFixed(1) : 0;

  res.json({ statusCounts, total, won, lost, conversionRate });
});

// GET /leads/:id/email-logs
export const getLeadEmailLogs = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id);
  assertLeadOwnership(req, lead);

  const logs = await EmailLog.find({ leadId: lead._id }).sort({ createdAt: -1 }).limit(100);
  res.json({ logs });
});

// POST /leads/:id/send-email — manual selective email send for a lead
export const sendLeadEmail = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedProducer', 'firstName lastName')
    .populate('clientId');
  assertLeadOwnership(req, lead);

  const emailNotification = req.body;
  const result = await sendSelectiveLeadEmail(lead, emailNotification, req.user);
  res.json({ message: result.message, emailLog: result.emailLog });
});

// POST /leads/:id/send-questionnaire
// Sends a beautifully formatted questionnaire email (like public flow)
export const sendQuestionnaireEmail = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedProducer', 'firstName lastName email');
  assertLeadOwnership(req, lead);

  const { recipients = [], questionnaire = {}, subType = '' } = req.body;

  if (!recipients.length) {
    return res.json({ message: 'No recipients — email not sent.' });
  }

  // Resolve all recipient email addresses (same logic as resolveManualRecipients)
  const toAddresses = new Set();
  for (const r of recipients) {
    if (!r) continue;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.trim())) {
      toAddresses.add(r.trim().toLowerCase());
    } else if (r === 'admin') {
      const admins = await User.find({ role: 'admin', isActive: true }).select('email');
      admins.forEach((a) => a.email && toAddresses.add(a.email.toLowerCase()));
    } else if (r === 'manager') {
      const managers = await User.find({ role: 'manager', isActive: true }).select('email');
      managers.forEach((m) => m.email && toAddresses.add(m.email.toLowerCase()));
    } else if (typeof r === 'string' && r.length === 24) {
      const user = await User.findById(r).select('email');
      if (user?.email) toAddresses.add(user.email.toLowerCase());
    }
  }

  const toList = [...toAddresses];
  if (!toList.length) return res.json({ message: 'No valid recipient addresses found.' });

  // Build questionnaire rows
  const escHtml = (s = '') => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const rows = Object.entries(questionnaire)
    .map(([key, value], idx) => {
      if (!value) return null;
      const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
      const bg = idx % 2 === 0 ? '#F9FAFB' : '#EEF2FF';
      return `<tr style="background:${bg};"><td style="padding:9px 16px;font-weight:600;color:#374151;border-bottom:1px solid #E5E7EB;">${escHtml(label)}</td><td style="padding:9px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(String(value))}</td></tr>`;
    })
    .filter(Boolean).join('');

  const producerName = lead.assignedProducer
    ? `${lead.assignedProducer.firstName} ${lead.assignedProducer.lastName}`
    : req.user.firstName + ' ' + req.user.lastName;

  const html = `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);">
    <div style="background:linear-gradient(135deg,#2E2A7E 0%,#4F46E5 60%,#7C3AED 100%);padding:28px 32px;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;">Oracle RMS · London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">New Lead Intake</h1>
      <p style="margin:6px 0 0;color:#C7D2FE;font-size:13px;">Questionnaire submitted — <strong style="color:#fff;">not stored</strong> in CRM</p>
    </div>
    <div style="padding:24px 32px 0;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Client Details</p>
      <table style="width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:14px;">
        <tr style="background:#EEF2FF;"><td style="padding:10px 16px;font-weight:700;color:#374151;width:38%;border-bottom:1px solid #E5E7EB;">Client Name</td><td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(lead.clientName)}</td></tr>
        <tr style="background:#F9FAFB;"><td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Phone</td><td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(lead.phone || '—')}</td></tr>
        <tr style="background:#EEF2FF;"><td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Email</td><td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(lead.email || '—')}</td></tr>
        <tr style="background:#F9FAFB;"><td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Insurance Type</td><td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(lead.insuranceType)}${subType ? `<span style="color:#6366F1;margin-left:6px;font-size:13px;">— ${escHtml(subType)}</span>` : ''}</td></tr>
        <tr style="background:#EEF2FF;"><td style="padding:10px 16px;font-weight:700;color:#374151;">Assigned Producer</td><td style="padding:10px 16px;color:#111827;">${escHtml(producerName)}</td></tr>
      </table>
    </div>
    ${rows ? `
    <div style="padding:20px 32px 0;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Questionnaire Responses</p>
      <table style="width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:13px;">
        <thead><tr style="background:#1E1B4B;"><th style="padding:9px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;width:38%;">Field</th><th style="padding:9px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;">Response</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>` : ''}
    <div style="padding:20px 32px;margin-top:20px;border-top:1px solid #E5E7EB;background:#F9FAFB;">
      <p style="font-size:11px;color:#9CA3AF;margin:0;"><strong style="color:#6B7280;">Lead ID:</strong> ${escHtml(lead.leadId)} &nbsp;·&nbsp; <strong style="color:#6B7280;">Submitted:</strong> ${new Date().toLocaleString('en-CA')} &nbsp;·&nbsp; Oracle RMS London North</p>
    </div>
  </div>
</div>`;

  try {
    await sendRawEmail({
      to: toList,
      subject: `New Lead Questionnaire — ${lead.clientName} (${lead.insuranceType}${subType ? ` / ${subType}` : ''})`,
      html,
    });
    res.json({ message: 'Questionnaire email sent.', sentTo: toList });
  } catch (err) {
    res.status(500).json({ message: `Email failed: ${err.message}` });
  }
});

/**
 * Core helper: sends a selective email for a lead.
 * Only the fields the user selected are included — unselected fields never enter the email.
 * Creates an EmailLog with status Pending; the background queue worker delivers it.
 */
async function sendSelectiveLeadEmail(lead, emailNotification, user) {
  const {
    recipients = [],
    cc = [],
    bcc = [],
    selectedFields = [],
    subject: customSubject,
    templateId,
    customEmail,  // ← plain-text email address entered by user
  } = emailNotification;

  // Merge customEmail into the recipients list before resolving
  const rawRecipients = [...(Array.isArray(recipients) ? recipients : [])];
  if (customEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customEmail.trim())) {
    rawRecipients.push(customEmail.trim());
  }

  if (rawRecipients.length === 0) {
    return { message: 'No recipients specified — email not sent.' };
  }

  // Resolve recipient addresses
  const recipientEmails = await resolveManualRecipients(rawRecipients);

  // Build the full field map, then extract ONLY selected fields
  const fieldMap = await buildLeadFieldMap(lead);
  const selectedMap = selectFields(fieldMap, selectedFields);

  // Render subject + body
  let subject = customSubject;
  let html;

  if (templateId) {
    const template = await EmailTemplate.findById(templateId);
    if (template) {
      const rendered = renderTemplate(template.bodyHtml, template.subject, selectedMap, {});
      subject = subject || rendered.subject;
      html = rendered.html;
    }
  }

  if (!html) {
    subject = subject || `New Insurance Lead Created – ${selectedMap.clientName || lead.clientName}`;
    html = buildDefaultBody(selectedMap);
  }

  // Deduplication key
  const deduplicationKey = makeDeduplicationKey({
    triggerType: 'manual_send',
    leadId: lead._id?.toString(),
    recipients: recipientEmails,
    templateId: templateId || '',
  });

  // Check for existing pending/sent email with same key
  const existing = await EmailLog.findOne({
    deduplicationKey,
    status: { $in: ['Pending', 'Sent', 'Retrying'] },
  });
  if (existing) {
    return {
      message: 'An email with these recipients and fields has already been queued or sent. Duplicate prevented.',
      emailLog: existing,
    };
  }

  const emailLog = await EmailLog.create({
    logId: ids.emailLog(),
    leadId: lead._id,
    sender: user.email,
    recipients: recipientEmails,
    cc,
    bcc,
    subject,
    selectedFields,
    bodyHtml: html,
    status: 'Pending',
    triggerType: 'manual_send',
    deduplicationKey,
    templateId: templateId || null,
    initiatedBy: user._id,
  });

  return { message: 'Email queued for delivery.', emailLog };
}

/**
 * Resolves manual recipients (which may be role keywords, recipient IDs, or raw emails).
 */
async function resolveManualRecipients(recipients) {
  const addresses = new Set();
  for (const r of recipients) {
    if (!r) continue;
    if (typeof r === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.trim())) {
      // raw email address (includes customEmail passed directly)
      addresses.add(r.trim().toLowerCase());
    } else if (r === 'manager') {
      const managers = await User.find({ role: 'manager', isActive: true }).select('email');
      managers.forEach((m) => m.email && addresses.add(m.email.toLowerCase()));
    } else if (r === 'admin') {
      const admins = await User.find({ role: 'admin', isActive: true }).select('email');
      admins.forEach((a) => a.email && addresses.add(a.email.toLowerCase()));
    } else if (r === 'producer' || r === 'assignedProducer') {
      // resolved by caller via lead context — skip here
    } else if (typeof r === 'string' && r.length === 24) {
      // looks like a Mongo ObjectId — EmailRecipient
      const rec = await EmailRecipient.findById(r).select('email isActive');
      if (rec?.isActive && rec.email) addresses.add(rec.email.toLowerCase());
    } else if (typeof r === 'object' && r?.email) {
      addresses.add(r.email.toLowerCase());
    }
  }
  return [...addresses];
}
