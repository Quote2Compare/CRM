import { body, param } from 'express-validator';
import Client from '../models/Client.js';
import Lead from '../models/Lead.js';
import Policy from '../models/Policy.js';
import Activity from '../models/Activity.js';
import EmailLog from '../models/EmailLog.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFoundErr, forbidden } from '../utils/errors.js';
import validate from '../middleware/validate.js';
import { paginateResults } from '../utils/pagination.js';
import { ids } from '../utils/idGenerator.js';
import logActivity from '../utils/activityLogger.js';
import { sendRawEmail } from '../services/emailService.js';

export const createClientValidation = [
  body('businessName').optional().trim(),
  body('firstName').trim().notEmpty().withMessage('First name is required'),
  body('lastName').optional({ nullable: true }).trim(),
  body('email').optional({ nullable: true }).isEmail().withMessage('Email must be valid').normalizeEmail(),
  body('phone').optional({ nullable: true }).isString(),
  body('address').optional(),
  body('country').optional().isString(),
  body('leadSource').optional().isString(),
  body('notes').optional().isString(),
];

export const updateClientValidation = [
  param('id').isMongoId().withMessage('Invalid client ID'),
  body('businessName').optional().trim(),
  body('firstName').optional().trim().notEmpty(),
  body('lastName').optional().trim().notEmpty(),
  body('email').optional({ nullable: true }).isEmail().normalizeEmail(),
  body('phone').optional({ nullable: true }).isString(),
  body('address').optional(),
  body('country').optional().isString(),
  body('leadSource').optional().isString(),
  body('notes').optional().isString(),
  body('isActive').optional().isBoolean(),
];

/**
 * Build role-scoped filter for clients.
 * - admin/manager: all
 * - producer: only clients where ownerProducerId === their id
 */
function clientScopeFilter(req) {
  if (req.user.role === 'admin' || req.user.role === 'manager') return {};
  return { ownerProducerId: req.user._id };
}

// GET /clients
export const listClients = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
  const skip = (page - 1) * limit;

  // Exclude cancelled/lapsed clients — they live in the Cancelled & Lapsed page
  const filter = {
    ...clientScopeFilter(req),
    isActive: { $ne: false },
    clientStatus: { $nin: ['Cancelled', 'Lapsed'] },
  };

  if (req.query.search) {
    const term = req.query.search.trim();
    filter.$or = [
      { firstName: { $regex: term, $options: 'i' } },
      { lastName: { $regex: term, $options: 'i' } },
      { email: { $regex: term, $options: 'i' } },
      { phone: { $regex: term, $options: 'i' } },
    ];
  }

  if (req.query.ownerProducerId) filter.ownerProducerId = req.query.ownerProducerId;
  if (req.query.leadSource) filter.leadSource = req.query.leadSource;

  const [clients, total] = await Promise.all([
    Client.find(filter)
      .populate('ownerProducerId', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Client.countDocuments(filter),
  ]);

  // Attach policy count per client so frontend can show/hide Add Policy button
  const clientIds = clients.map((c) => c._id);
  const policyCounts = await Policy.aggregate([
    { $match: { clientId: { $in: clientIds } } },
    { $group: { _id: '$clientId', count: { $sum: 1 } } },
  ]);
  const policyCountMap = {};
  for (const p of policyCounts) policyCountMap[p._id.toString()] = p.count;

  const clientsWithCount = clients.map((c) => ({
    ...c.toObject(),
    policyCount: policyCountMap[c._id.toString()] || 0,
  }));

  res.json(paginateResults(clientsWithCount, total, page, limit));
});

// GET /clients/:id — full profile with related data
export const getClient = asyncHandler(async (req, res) => {
  // Guard against non-ObjectId path segments (e.g. static routes that weren't matched first)
  if (!req.params.id.match(/^[a-f\d]{24}$/i)) throw notFoundErr('Client not found');

  const client = await Client.findById(req.params.id)
    .populate('ownerProducerId', 'firstName lastName email')
    .populate('createdBy', 'firstName lastName')
    .populate('ownershipHistory.producerId', 'firstName lastName')
    .populate('ownershipHistory.assignedBy', 'firstName lastName');

  if (!client) throw notFoundErr('Client not found');

  // Enforce producer ownership
  if (req.user.role === 'producer') {
    if (!client.ownerProducerId || client.ownerProducerId._id.toString() !== req.user._id.toString()) {
      throw forbidden('You do not have access to this client.');
    }
  }

  // Fetch related records (respecting ownership for producers)
  const ownerId = req.user.role === 'producer' ? req.user._id : null;
  const leadFilter = { clientId: client._id, ...(ownerId ? { ownerProducerId: ownerId } : {}) };
  const policyFilter = { clientId: client._id, ...(ownerId ? { producerId: ownerId } : {}) };

  const [leads, policies, payments, documents, activities] = await Promise.all([
    Lead.find(leadFilter).sort({ createdAt: -1 }).populate('assignedProducer', 'firstName lastName'),
    Policy.find(policyFilter).sort({ createdAt: -1 }).populate('insurerId', 'companyName').populate('productId', 'productName'),
    // payments fetched via policies below
    Promise.resolve([]),
    import('../models/Document.js').then((m) => m.default.find({ clientId: client._id }).sort({ createdAt: -1 })),
    Activity.find({ clientId: client._id }).sort({ createdAt: -1 }).limit(50).populate('performedBy', 'firstName lastName'),
  ]);

  // Fetch email history for this client's leads
  const leadIds = leads.map((l) => l._id);
  const EmailLog = (await import('../models/EmailLog.js')).default;
  const emailLogs = await EmailLog.find({ leadId: { $in: leadIds } }).sort({ createdAt: -1 }).limit(50);

  // Get renewals for policies
  const Renewal = (await import('../models/Renewal.js')).default;
  const policyIds = policies.map((p) => p._id);
  const renewals = await Renewal.find({ originalPolicyId: { $in: policyIds } }).sort({ createdAt: -1 });

  res.json({
    client,
    related: {
      leads,
      policies,
      payments: [],
      renewals,
      documents,
      activities,
      emailLogs,
    },
  });
});

// POST /clients
export const createClient = asyncHandler(async (req, res) => {
  const { email, phone, ownerProducerId } = req.body;

  // Duplicate detection — warn (not block)
  const duplicates = [];
  if (email) {
    const byEmail = await Client.findOne({ email: email.toLowerCase(), isActive: { $ne: false } });
    if (byEmail) duplicates.push({ field: 'email', existingClientId: byEmail._id, existingName: `${byEmail.firstName} ${byEmail.lastName}` });
  }
  if (phone) {
    const byPhone = await Client.findOne({ phone, isActive: { $ne: false } });
    if (byPhone) duplicates.push({ field: 'phone', existingClientId: byPhone._id, existingName: `${byPhone.firstName} ${byPhone.lastName}` });
  }

  // Ownership: producer-created clients automatically belong to that producer
  let assignedProducerId = ownerProducerId || null;
  if (req.user.role === 'producer') {
    assignedProducerId = req.user._id; // producers can only assign to themselves
  }

  const client = await Client.create({
    clientId: await ids.client(),
    businessName: req.body.businessName || '',
    firstName: req.body.firstName,
    lastName:  req.body.lastName  || '',
    email:     email              || '',
    phone:     phone              || '',
    street:    req.body.street    || '',
    city:      req.body.city      || '',
    province:  req.body.province  || '',
    postalCode:req.body.postalCode|| '',
    country:   'Canada',
    address:   [req.body.street, req.body.city, req.body.province, req.body.postalCode].filter(Boolean).join(', ') || '',
    leadSource:req.body.leadSource|| '',
    notes:     req.body.notes     || '',
    createdBy: req.user._id,
    ownerProducerId: assignedProducerId,
    ownershipHistory: assignedProducerId
      ? [{ producerId: assignedProducerId, assignedBy: req.user._id, reason: 'Initial assignment' }]
      : [],
  });

  await logActivity({
    type: 'create',
    description: `Client ${client.firstName} ${client.lastName} created`,
    entityType: 'client',
    entityId: client._id,
    clientId: client._id,
    performedBy: req.user._id,
    metadata: { ownerProducerId: assignedProducerId },
  });

  res.status(201).json({
    client,
    duplicates: duplicates.length > 0 ? duplicates : undefined,
    message: duplicates.length > 0 ? 'Client created with duplicate warnings' : 'Client created successfully',
  });
});

// PUT /clients/:id
export const updateClient = asyncHandler(async (req, res) => {
  const client = await Client.findById(req.params.id);
  if (!client) throw notFoundErr('Client not found');

  if (req.user.role === 'producer') {
    if (!client.ownerProducerId || client.ownerProducerId.toString() !== req.user._id.toString()) {
      throw forbidden('You can only update your own clients.');
    }
  }

  const updatable = ['businessName', 'firstName', 'lastName', 'email', 'phone', 'street', 'city', 'province', 'postalCode', 'leadSource', 'notes', 'isActive'];
  for (const f of updatable) {
    if (req.body[f] !== undefined) client[f] = req.body[f];
  }
  // Keep legacy address field in sync
  client.address = [client.street, client.city, client.province, client.postalCode].filter(Boolean).join(', ');
  client.country = 'Canada';

  await client.save();

  await logActivity({
    type: 'update',
    description: `Client ${client.firstName} ${client.lastName} updated`,
    entityType: 'client',
    entityId: client._id,
    clientId: client._id,
    performedBy: req.user._id,
  });

  res.json({ client, message: 'Client updated successfully' });
});

// POST /clients/:id/assign — admin reassigns client to a producer
export const assignClient = asyncHandler(async (req, res) => {
  const { ownerProducerId, reason } = req.body;
  if (!ownerProducerId) throw badRequest('ownerProducerId is required to assign a client.');

  const client = await Client.findById(req.params.id);
  if (!client) throw notFoundErr('Client not found');

  const oldProducerId = client.ownerProducerId;

  client.ownerProducerId = ownerProducerId;
  client.ownershipHistory.push({
    producerId: ownerProducerId,
    assignedBy: req.user._id,
    reason: reason || 'Reassigned by admin',
  });
  await client.save();

  await logActivity({
    type: 'assignment',
    description: `Client ${client.firstName} ${client.lastName} reassigned to producer`,
    entityType: 'client',
    entityId: client._id,
    clientId: client._id,
    performedBy: req.user._id,
    metadata: { from: oldProducerId, to: ownerProducerId, reason },
  });

  res.json({ client, message: 'Client assigned successfully' });
});

// GET /clients/duplicates/check — check for duplicates before creating
export const checkDuplicates = asyncHandler(async (req, res) => {
  const { email, phone } = req.query;
  const matches = [];
  if (email) {
    const c = await Client.findOne({ email: email.toLowerCase(), isActive: { $ne: false } });
    if (c) matches.push({ field: 'email', client: c });
  }
  if (phone) {
    const c = await Client.findOne({ phone, isActive: { $ne: false } });
    if (c) matches.push({ field: 'phone', client: c });
  }
  res.json({ duplicates: matches });
});

// DELETE /clients/:id — soft delete
export const deleteClient = asyncHandler(async (req, res) => {
  const client = await Client.findById(req.params.id);
  if (!client) throw notFoundErr('Client not found');

  if (req.user.role === 'producer') {
    if (!client.ownerProducerId || client.ownerProducerId.toString() !== req.user._id.toString()) {
      throw forbidden('You can only delete your own clients.');
    }
  }

  client.isActive = false;
  await client.save();

  await logActivity({
    type: 'delete',
    description: `Client ${client.firstName} ${client.lastName} deactivated`,
    entityType: 'client',
    entityId: client._id,
    clientId: client._id,
    performedBy: req.user._id,
  });

  res.json({ message: 'Client deactivated successfully' });
});

// GET /clients/cancelled-lapsed
// Returns clients whose clientStatus is Cancelled or Lapsed, with their most recent policy detail.
// Query params: status (Cancelled|Lapsed), search, producerId, page, limit
export const listCancelledLapsedClients = asyncHandler(async (req, res) => {
  const page  = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
  const skip  = (page - 1) * limit;

  const filter = { clientStatus: { $in: ['Cancelled', 'Lapsed'] } };

  // Producers only see their own clients
  if (req.user.role === 'producer') filter.ownerProducerId = req.user._id;
  if (req.query.producerId && (req.user.role === 'admin' || req.user.role === 'manager')) {
    filter.ownerProducerId = req.query.producerId;
  }

  if (req.query.status && ['Cancelled', 'Lapsed'].includes(req.query.status)) {
    filter.clientStatus = req.query.status;
  }

  if (req.query.search) {
    const term = req.query.search.trim();
    filter.$or = [
      { firstName:   { $regex: term, $options: 'i' } },
      { lastName:    { $regex: term, $options: 'i' } },
      { email:       { $regex: term, $options: 'i' } },
      { phone:       { $regex: term, $options: 'i' } },
      { businessName:{ $regex: term, $options: 'i' } },
    ];
  }

  const [clients, total] = await Promise.all([
    Client.find(filter)
      .populate('ownerProducerId', 'firstName lastName email')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit),
    Client.countDocuments(filter),
  ]);

  // For each client, attach their most recent Cancelled/Expired policy with insurer detail
  const clientIds = clients.map((c) => c._id);
  const policies = await Policy.find({
    clientId:     { $in: clientIds },
    policyStatus: { $in: ['Cancelled', 'Expired', 'Not Taken Up'] },
  })
    .populate('insurerId', 'companyName')
    .sort({ updatedAt: -1 });

  // Attach most recent relevant policy per client
  const policyMap = {};
  for (const p of policies) {
    const cid = p.clientId.toString();
    if (!policyMap[cid]) policyMap[cid] = p; // first = most recent (already sorted)
  }

  // For each client, also pull the renewal record that triggered the status change
  const renewals = await (await import('../models/Renewal.js')).default
    .find({
      clientId: { $in: clientIds },
      status:   { $in: ['Cancelled', 'Lapsed'] },
    })
    .sort({ updatedAt: -1 });

  const renewalMap = {};
  for (const r of renewals) {
    const cid = r.clientId.toString();
    if (!renewalMap[cid]) renewalMap[cid] = r;
  }

  const result = clients.map((c) => {
    const policy  = policyMap[c._id.toString()]  || null;
    const renewal = renewalMap[c._id.toString()] || null;
    return {
      client: c,
      policy: policy
        ? {
            _id:              policy._id,
            policyNumber:     policy.policyNumber || policy.policyId,
            effectiveDate:    policy.effectiveDate,
            expiryDate:       policy.expiryDate,
            policyStatus:     policy.policyStatus,
            insurer:          policy.insurerId?.companyName || '—',
            notes:            policy.notes || '',
          }
        : null,
      renewal: renewal
        ? {
            _id:                renewal._id,
            renewalNumber:      renewal.renewalNumber,
            status:             renewal.status,
            cancellationReason: renewal.cancellationReason || '',
            lapseReason:        renewal.lapseReason        || '',
            updatedAt:          renewal.updatedAt,
          }
        : null,
    };
  });

  res.json(paginateResults(result, total, page, limit));
});

// POST /clients/:id/reactivate — move a Cancelled/Lapsed client back to Active
// Used when a cancelled/lapsed client purchases a new policy.
export const reactivateClient = asyncHandler(async (req, res) => {
  const client = await Client.findById(req.params.id);
  if (!client) throw notFoundErr('Client not found');

  if (req.user.role === 'producer') {
    if (!client.ownerProducerId || client.ownerProducerId.toString() !== req.user._id.toString()) {
      throw forbidden('You can only reactivate your own clients.');
    }
  }

  if (!['Cancelled', 'Lapsed'].includes(client.clientStatus)) {
    throw badRequest(`Client is currently "${client.clientStatus}" and does not need reactivation.`);
  }

  client.clientStatus = 'Active';
  client.isActive     = true;
  await client.save();

  await logActivity({
    type:        'update',
    description: `Client ${client.firstName} ${client.lastName} reactivated from ${client.clientStatus}`,
    entityType:  'client',
    entityId:    client._id,
    clientId:    client._id,
    performedBy: req.user._id,
  });

  res.json({ client, message: 'Client reactivated successfully' });
});
/* ═══════════════════════════════════════════════════════════
   CLIENT EMAIL TEMPLATES — built-in one-click emails
   These are the available quick-send email types.
   Each has a pre-built HTML body with the client's name filled in.
═══════════════════════════════════════════════════════════ */
export const CLIENT_EMAIL_TEMPLATES = [
  {
    key:     'happy_birthday',
    label:   '🎂 Happy Birthday',
    subject: 'Happy Birthday, {{firstName}}! 🎉',
    icon:    '🎂',
    color:   'purple',
    body: (client) => `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
    <div style="background:linear-gradient(135deg,#7C3AED,#4F46E5);padding:32px 28px;text-align:center;">
      <p style="font-size:48px;margin:0;">🎂</p>
      <h1 style="margin:12px 0 4px;color:#fff;font-size:24px;font-weight:800;">Happy Birthday!</h1>
      <p style="margin:0;color:rgba(255,255,255,.8);font-size:14px;">Wishing you a wonderful day</p>
    </div>
    <div style="padding:28px;text-align:center;">
      <p style="font-size:16px;color:#374151;margin:0 0 16px;">
        Dear <strong>${client.firstName}</strong>,
      </p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 20px;">
        On behalf of the entire team at <strong>Oracle RMS London North</strong>, we wish you a very
        Happy Birthday! 🎉 May this special day bring you joy, good health, and happiness.
      </p>
      <p style="font-size:14px;color:#6B7280;margin:0 0 24px;">
        We truly value your trust in us and look forward to continuing to serve you.
      </p>
      <div style="background:#F5F3FF;border-radius:12px;padding:16px;margin-bottom:20px;">
        <p style="margin:0;font-size:13px;color:#7C3AED;font-weight:600;">
          🎁 As our valued client, please reach out if you need any assistance with your insurance coverage.
        </p>
      </div>
    </div>
    <div style="padding:16px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#9CA3AF;">
      Oracle RMS London North · With warm wishes on your special day
    </div>
  </div>
</div>`,
  },

  {
    key:     'policy_renewal_reminder',
    label:   '🔄 Policy Renewal Reminder',
    subject: 'Your Policy is Due for Renewal — Action Required',
    icon:    '🔄',
    color:   'amber',
    body: (client) => `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
    <div style="background:linear-gradient(135deg,#D97706,#F59E0B);padding:28px;text-align:center;">
      <p style="font-size:40px;margin:0;">🔄</p>
      <h1 style="margin:10px 0 4px;color:#fff;font-size:20px;font-weight:800;">Policy Renewal Reminder</h1>
      <p style="margin:0;color:rgba(255,255,255,.85);font-size:13px;">Time to renew your coverage</p>
    </div>
    <div style="padding:28px;">
      <p style="font-size:15px;color:#374151;margin:0 0 14px;">Dear <strong>${client.firstName}</strong>,</p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 16px;">
        We wanted to remind you that your insurance policy is coming up for renewal.
        To ensure you remain protected without any lapse in coverage, we recommend
        initiating the renewal process as soon as possible.
      </p>
      <div style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;padding:16px;margin-bottom:16px;">
        <p style="margin:0;font-size:13px;color:#92400E;font-weight:600;">⚠️ Important: Gaps in coverage can leave you unprotected. Act now to avoid interruptions.</p>
      </div>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 16px;">
        Please contact your producer or reply to this email to discuss your renewal options.
        We'll ensure you get the best coverage at the most competitive rate.
      </p>
    </div>
    <div style="padding:16px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#9CA3AF;">
      Oracle RMS London North · Your Trusted Insurance Partner
    </div>
  </div>
</div>`,
  },

  {
    key:     'season_greetings',
    label:   '🎄 Season\'s Greetings',
    subject: 'Season\'s Greetings from Oracle RMS London North',
    icon:    '🎄',
    color:   'green',
    body: (client) => `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
    <div style="background:linear-gradient(135deg,#059669,#10B981);padding:32px 28px;text-align:center;">
      <p style="font-size:48px;margin:0;">🎄</p>
      <h1 style="margin:12px 0 4px;color:#fff;font-size:22px;font-weight:800;">Season's Greetings!</h1>
      <p style="margin:0;color:rgba(255,255,255,.85);font-size:13px;">Wishing you peace, joy and happiness</p>
    </div>
    <div style="padding:28px;text-align:center;">
      <p style="font-size:15px;color:#374151;margin:0 0 14px;">Dear <strong>${client.firstName}</strong>,</p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 20px;">
        As the holiday season approaches, we at <strong>Oracle RMS London North</strong> want to take
        a moment to thank you for your continued trust and support throughout the year.
      </p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 20px;">
        May this festive season bring you and your loved ones joy, good health, and prosperity.
        We look forward to serving you in the coming year! 🌟
      </p>
      <div style="background:#F0FDF4;border-radius:12px;padding:16px;margin-bottom:16px;">
        <p style="margin:0;font-size:13px;color:#065F46;font-weight:600;">
          🎁 Warm wishes from our entire team to you and your family!
        </p>
      </div>
    </div>
    <div style="padding:16px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#9CA3AF;">
      Oracle RMS London North · Happy Holidays!
    </div>
  </div>
</div>`,
  },

  {
    key:     'new_year',
    label:   '🎆 New Year Wishes',
    subject: 'Happy New Year from Oracle RMS London North! 🎆',
    icon:    '🎆',
    color:   'blue',
    body: (client) => `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
    <div style="background:linear-gradient(135deg,#1D4ED8,#3B82F6);padding:32px 28px;text-align:center;">
      <p style="font-size:48px;margin:0;">🎆</p>
      <h1 style="margin:12px 0 4px;color:#fff;font-size:22px;font-weight:800;">Happy New Year!</h1>
      <p style="margin:0;color:rgba(255,255,255,.85);font-size:13px;">Wishing you a prosperous year ahead</p>
    </div>
    <div style="padding:28px;text-align:center;">
      <p style="font-size:15px;color:#374151;margin:0 0 14px;">Dear <strong>${client.firstName}</strong>,</p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 20px;">
        As we step into the New Year, we want to wish you and your family health, happiness,
        and success in all your endeavours. 🌟
      </p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 20px;">
        Thank you for being a valued client of <strong>Oracle RMS London North</strong>.
        We are committed to providing you with the best insurance solutions in the year ahead.
      </p>
    </div>
    <div style="padding:16px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#9CA3AF;">
      Oracle RMS London North · Here's to a great year ahead!
    </div>
  </div>
</div>`,
  },

  {
    key:     'thank_you',
    label:   '🙏 Thank You',
    subject: 'Thank You for Choosing Oracle RMS London North',
    icon:    '🙏',
    color:   'indigo',
    body: (client) => `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
    <div style="background:linear-gradient(135deg,#2E2A7E,#4F46E5);padding:28px;text-align:center;">
      <p style="font-size:40px;margin:0;">🙏</p>
      <h1 style="margin:10px 0 4px;color:#fff;font-size:20px;font-weight:800;">Thank You!</h1>
      <p style="margin:0;color:rgba(255,255,255,.8);font-size:13px;">We appreciate your trust in us</p>
    </div>
    <div style="padding:28px;">
      <p style="font-size:15px;color:#374151;margin:0 0 14px;">Dear <strong>${client.firstName}</strong>,</p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 16px;">
        We wanted to take a moment to sincerely thank you for choosing
        <strong>Oracle RMS London North</strong> as your insurance partner.
        Your trust means the world to us.
      </p>
      <p style="font-size:14px;color:#6B7280;line-height:1.7;margin:0 0 16px;">
        We are committed to providing you with the best coverage and service.
        If you have any questions or need any assistance, please don't hesitate to reach out.
      </p>
      <div style="background:#EEF2FF;border-radius:10px;padding:16px;margin-bottom:16px;">
        <p style="margin:0;font-size:13px;color:#3730A3;font-weight:600;">
          💙 Your satisfaction is our highest priority.
        </p>
      </div>
    </div>
    <div style="padding:16px 28px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;font-size:12px;color:#9CA3AF;">
      Oracle RMS London North · Always here for you
    </div>
  </div>
</div>`,
  },

  {
    key:     'custom',
    label:   '✍️ Custom Message',
    subject: '',
    icon:    '✍️',
    color:   'gray',
    body:    () => '',
  },
];

// GET /clients/:id/email-templates — list available quick-send templates
export const listClientEmailTemplates = asyncHandler(async (req, res) => {
  res.json({
    templates: CLIENT_EMAIL_TEMPLATES.map(({ key, label, subject, icon, color }) => ({
      key, label, subject, icon, color,
    })),
  });
});

// POST /clients/:id/send-email — one-click email to client
export const sendClientEmail = asyncHandler(async (req, res) => {
  const client = await Client.findById(req.params.id);
  if (!client) throw notFoundErr('Client not found');
  if (!client.email) throw badRequest('This client does not have an email address. Please add one first.');

  const { templateKey, subject: customSubject, bodyHtml: customBody, additionalRecipients = [] } = req.body;

  let subject, html;

  if (templateKey === 'custom') {
    if (!customSubject) throw badRequest('Subject is required for custom emails.');
    subject = customSubject;
    html    = customBody || `<p>Dear ${client.firstName},</p><p>${customSubject}</p>`;
  } else {
    const tpl = CLIENT_EMAIL_TEMPLATES.find((t) => t.key === templateKey);
    if (!tpl) throw badRequest('Invalid template key.');
    subject = tpl.subject.replace('{{firstName}}', client.firstName);
    html    = tpl.body(client);
  }

  // Build recipient list — always client, optionally extra addresses
  const toList = new Set([client.email]);
  (additionalRecipients || []).forEach((e) => {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) toList.add(e.toLowerCase().trim());
  });

  try {
    await sendRawEmail({ to: [...toList], subject, html });
  } catch (err) {
    throw badRequest(`Email sending failed: ${err.message}`);
  }

  // Log to EmailLog
  await EmailLog.create({
    logId:       ids.emailLog(),
    clientId:    client._id,
    sender:      req.user.email,
    recipients:  [...toList],
    subject,
    bodyHtml:    html,
    status:      'Sent',
    triggerType: 'manual_send',
    initiatedBy: req.user._id,
  });

  await logActivity({
    type:        'email',
    description: `Email "${subject}" sent to ${client.firstName} ${client.lastName}`,
    entityType:  'client',
    entityId:    client._id,
    clientId:    client._id,
    performedBy: req.user._id,
  });

  res.json({ message: `Email sent to ${client.email}`, sentTo: [...toList] });
});
