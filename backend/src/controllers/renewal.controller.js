import { body } from 'express-validator';
import Renewal from '../models/Renewal.js';
import { RENEWAL_STATUSES, REMINDER_SCHEDULE } from '../models/Renewal.js';
import Policy from '../models/Policy.js';
import Client from '../models/Client.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFoundErr, forbidden } from '../utils/errors.js';
import validate from '../middleware/validate.js';
import { paginateResults } from '../utils/pagination.js';
import { ids } from '../utils/idGenerator.js';
import logActivity from '../utils/activityLogger.js';

/**
 * Recompute a client's lifecycle status after a policy event.
 * Rules:
 *  - If any policy belonging to the client is Active or Expiring Soon → Active
 *  - Else if any renewal was just marked Done → Renewed
 *  - Else if all policies are Cancelled → Cancelled
 *  - Else → Lapsed
 * We only downgrade to Cancelled/Lapsed when no active policies remain.
 */
async function syncClientStatus(clientId) {
  // Renewed policy = client is still active (policy was renewed successfully)
  const activePolicies = await Policy.countDocuments({
    clientId,
    policyStatus: { $in: ['Active', 'Expiring Soon', 'Renewal Pending', 'Policy Issuance Pending', 'Renewed'] },
  });
  if (activePolicies > 0) {
    await Client.findByIdAndUpdate(clientId, { clientStatus: 'Active' });
    return 'Active';
  }
  const cancelledOnly = await Policy.countDocuments({ clientId, policyStatus: 'Cancelled' });
  const otherEnded    = await Policy.countDocuments({ clientId, policyStatus: { $in: ['Expired', 'Not Taken Up'] } });
  if (cancelledOnly > 0 && otherEnded === 0) {
    await Client.findByIdAndUpdate(clientId, { clientStatus: 'Cancelled' });
    return 'Cancelled';
  }
  await Client.findByIdAndUpdate(clientId, { clientStatus: 'Lapsed' });
  return 'Lapsed';
}

function renewalScopeFilter(req) {
  if (req.user.role === 'admin' || req.user.role === 'manager') return {};
  return { producerId: req.user._id };
}

// GET /renewals
// Extra query params:
//   upcoming=true  → only Pending/In Progress renewals expiring within 90 days (the "Upcoming Renewals" window)
//   search         → client name / renewal number / policy number substring
//   producerId     → filter by producer (admin/manager only)
//   clientId       → filter by client
//   dateFrom/dateTo → expiry date range (ISO strings)
export const listRenewals = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
  const skip = (page - 1) * limit;
  const filter = { ...renewalScopeFilter(req) };

  // By default exclude terminal statuses — only show them when explicitly requested via ?status=
  if (req.query.status) {
    filter.status = req.query.status;
  } else if (req.query.upcoming !== 'true') {
    // Default view: hide Done, Lapsed, Cancelled (they clutter the active pipeline)
    filter.status = { $nin: ['Done', 'Lapsed', 'Cancelled'] };
  }
  if (req.query.policyId) filter.originalPolicyId = req.query.policyId;
  if (req.query.clientId) filter.clientId = req.query.clientId;

  // Upcoming window: active renewals expiring within 90 days from now
  if (req.query.upcoming === 'true') {
    const now = new Date();
    const window90 = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
    filter.status = { $in: ['Pending', 'In Progress'] };
    filter.expiryDate = { $lte: window90 };
  }

  // Date range filter
  if (req.query.dateFrom || req.query.dateTo) {
    filter.expiryDate = filter.expiryDate || {};
    if (req.query.dateFrom) filter.expiryDate.$gte = new Date(req.query.dateFrom);
    if (req.query.dateTo)   filter.expiryDate.$lte = new Date(req.query.dateTo);
  }

  // Producer filter (manager/admin only)
  if (req.query.producerId && (req.user.role === 'admin' || req.user.role === 'manager')) {
    filter.producerId = req.query.producerId;
  }

  // Text search — matched after population via aggregation or in-memory; use renewalNumber index
  if (req.query.search) {
    const term = req.query.search.trim();
    filter.renewalNumber = { $regex: term, $options: 'i' };
  }

  const [renewals, total] = await Promise.all([
    Renewal.find(filter)
      .populate('originalPolicyId', 'policyNumber policyId expiryDate effectiveDate insurerId productId')
      .populate('newPolicyId', 'policyNumber policyId effectiveDate expiryDate')
      .populate('clientId', 'firstName lastName email phone')
      .populate('producerId', 'firstName lastName')
      .sort({ expiryDate: 1 })
      .skip(skip)
      .limit(limit),
    Renewal.countDocuments(filter),
  ]);
  res.json(paginateResults(renewals, total, page, limit));
});

// GET /renewals/:id
export const getRenewal = asyncHandler(async (req, res) => {
  const renewal = await Renewal.findById(req.params.id)
    .populate('originalPolicyId')
    .populate('newPolicyId')
    .populate('clientId', 'firstName lastName')
    .populate('producerId', 'firstName lastName');
  if (!renewal) throw notFoundErr('Renewal not found');
  res.json({ renewal });
});

// POST /renewals — create a renewal record for a policy
export const createRenewal = asyncHandler(async (req, res) => {
  const { policyId, notes } = req.body;
  const policy = await Policy.findById(policyId);
  if (!policy) throw badRequest('Referenced policy does not exist.');

  if (req.user.role === 'producer') {
    if (!policy.producerId || policy.producerId.toString() !== req.user._id.toString()) {
      throw forbidden('You can only create renewals for your own policies.');
    }
  }

  // Don't create duplicate renewal for same policy (Pending or In Progress)
  const existing = await Renewal.findOne({ originalPolicyId: policyId, status: { $in: ['Pending', 'In Progress'] } });
  if (existing) throw badRequest('An active renewal already exists for this policy.');

  const reminders = REMINDER_SCHEDULE.map((days) => ({
    daysBeforeExpiry: days,
    reminderDate: new Date(policy.expiryDate.getTime() - days * 24 * 60 * 60 * 1000),
    sent: false,
    sentAt: null,
  }));

  const renewal = await Renewal.create({
    renewalNumber: ids.renewal(),
    originalPolicyId: policyId,
    clientId: policy.clientId,
    producerId: policy.producerId,
    expiryDate: policy.expiryDate,
    reminders,
    status: 'Pending',
    notes: notes || '',
    createdBy: req.user._id,
  });

  // Mark original policy as Renewal Pending
  policy.policyStatus = 'Renewal Pending';
  await policy.save();

  logActivity({ type: 'renewal', description: 'Renewal record created', entityType: 'renewal', entityId: renewal._id, policyId: policy._id, performedBy: req.user._id });
  res.status(201).json({ renewal, message: 'Renewal record created' });
});

// POST /renewals/:id/process — mark renewal as done and create a new policy term
// Body: { newPolicyId?, newEffectiveDate?, newExpiryDate? }
export const processRenewal = asyncHandler(async (req, res) => {
  const { newPolicyId, newEffectiveDate, newExpiryDate } = req.body;
  const renewal = await Renewal.findById(req.params.id);
  if (!renewal) throw notFoundErr('Renewal not found');

  // Ownership check for producers
  if (req.user.role === 'producer' && renewal.producerId?.toString() !== req.user._id.toString()) {
    throw forbidden('You can only process your own renewals.');
  }

  if (newPolicyId) {
    renewal.newPolicyId = newPolicyId;
    await Policy.findByIdAndUpdate(newPolicyId, { previousPolicyId: renewal.originalPolicyId });
  }

  // Store new policy period dates on the renewal record
  if (newEffectiveDate) renewal.newEffectiveDate = new Date(newEffectiveDate);
  if (newExpiryDate)    renewal.newExpiryDate    = new Date(newExpiryDate);

  renewal.status = 'Done';
  await renewal.save();

  // Update the original policy
  // Update the original policy — mark as Renewed (not Expired) and update dates
  const originalPolicy = await Policy.findById(renewal.originalPolicyId);
  if (originalPolicy) {
    originalPolicy.policyStatus = 'Renewed';
    originalPolicy.nextPolicyId = newPolicyId || null;
    if (newEffectiveDate) originalPolicy.effectiveDate = new Date(newEffectiveDate);
    if (newExpiryDate)    originalPolicy.expiryDate    = new Date(newExpiryDate);
    await originalPolicy.save();
  }

  // Update the new policy's effective/expiry dates if provided and a newPolicyId was given
  if (newPolicyId && (newEffectiveDate || newExpiryDate)) {
    const updates = {};
    if (newEffectiveDate) updates.effectiveDate = new Date(newEffectiveDate);
    if (newExpiryDate)    updates.expiryDate    = new Date(newExpiryDate);
    updates.policyStatus = 'Active';
    await Policy.findByIdAndUpdate(newPolicyId, updates);
  }

  // Auto-update client status to Active (Renewed policy = still an active client)
  if (renewal.clientId) {
    await Client.findByIdAndUpdate(renewal.clientId, { clientStatus: 'Active' });
  }

  logActivity({ type: 'renewal', description: 'Policy renewed — new term created', entityType: 'renewal', entityId: renewal._id, policyId: renewal.originalPolicyId, performedBy: req.user._id });
  res.json({ renewal, message: 'Policy renewed successfully' });
});

// PATCH /renewals/:id — update status, notes, reminders, cancellation/lapse reason
export const updateRenewal = asyncHandler(async (req, res) => {
  const renewal = await Renewal.findById(req.params.id);
  if (!renewal) throw notFoundErr('Renewal not found');

  // Ownership check for producers
  if (req.user.role === 'producer' && renewal.producerId?.toString() !== req.user._id.toString()) {
    throw forbidden('You can only update your own renewals.');
  }

  const { status, remindersSent, notes, cancellationReason, lapseReason } = req.body;
  const previousStatus = renewal.status;

  if (status) {
    if (!RENEWAL_STATUSES.includes(status)) throw badRequest('Invalid status.');
    renewal.status = status;
  }

  if (notes !== undefined) renewal.notes = notes;
  if (cancellationReason !== undefined) renewal.cancellationReason = cancellationReason;
  if (lapseReason !== undefined)        renewal.lapseReason        = lapseReason;

  if (remindersSent !== undefined) {
    const count = Math.max(0, Math.min(Number(remindersSent), renewal.reminders.length));
    renewal.reminders = renewal.reminders.map((r, i) => ({
      ...r.toObject(),
      sent: i < count,
      sentAt: i < count ? (r.sentAt || new Date()) : null,
    }));
  }

  await renewal.save();

  // When a renewal moves to Lapsed or Cancelled, update the original policy and client status
  if (status && status !== previousStatus) {
    if (status === 'Lapsed') {
      await Policy.findByIdAndUpdate(renewal.originalPolicyId, { policyStatus: 'Expired' });
      if (renewal.clientId) await syncClientStatus(renewal.clientId);
    }
    if (status === 'Cancelled') {
      const reason = cancellationReason || 'Renewal cancelled';
      await Policy.findByIdAndUpdate(renewal.originalPolicyId, {
        policyStatus: 'Cancelled',
        $set: { notes: reason },
      });
      if (renewal.clientId) await syncClientStatus(renewal.clientId);
    }
  }

  res.json({ renewal, message: 'Renewal updated' });
});

// GET /renewals/stats — upcoming renewals pipeline counts
export const getRenewalStats = asyncHandler(async (req, res) => {
  const filter = renewalScopeFilter(req);
  const now = new Date();
  const upcoming7  = new Date(now.getTime() +  7 * 24 * 60 * 60 * 1000);
  const upcoming30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const upcoming90 = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  const activeFilter = { ...filter, status: { $in: ['Pending', 'In Progress'] } };

  const [pending, expiring7, expiring30, expiring90, inProgress] = await Promise.all([
    Renewal.countDocuments(activeFilter),
    Renewal.countDocuments({ ...activeFilter, expiryDate: { $gte: now, $lte: upcoming7 } }),
    Renewal.countDocuments({ ...activeFilter, expiryDate: { $gte: now, $lte: upcoming30 } }),
    Renewal.countDocuments({ ...activeFilter, expiryDate: { $gte: now, $lte: upcoming90 } }),
    Renewal.countDocuments({ ...filter, status: 'In Progress' }),
  ]);

  res.json({ pending, expiring7, expiring30, expiring90, inProgress });
});

// POST /renewals/migrate — one-time fix for existing records
// Syncs policyStatus and clientStatus based on renewal outcomes already in DB
export const runRenewalMigration = asyncHandler(async (req, res) => {
  const results = { renewed: 0, cancelled: 0, lapsed: 0, clientsSynced: 0, errors: [] };

  // 1. Renewals with status Done → original policy = Renewed + update dates if stored
  const doneRenewals = await Renewal.find({ status: 'Done' }).select('originalPolicyId clientId newEffectiveDate newExpiryDate');
  for (const r of doneRenewals) {
    try {
      const update = { policyStatus: 'Renewed' };
      if (r.newEffectiveDate) update.effectiveDate = r.newEffectiveDate;
      if (r.newExpiryDate)    update.expiryDate    = r.newExpiryDate;
      const updated = await Policy.findByIdAndUpdate(r.originalPolicyId, update, { new: true });
      if (updated) results.renewed++;
    } catch (e) { results.errors.push(`Done renewal ${r._id}: ${e.message}`); }
  }

  // 2. Policies that are Expired AND have ANY renewal record (processed via old code)
  const expiredPoliciesWithRenewals = await Renewal.find({
    status: { $in: ['Pending', 'In Progress'] },
  }).select('originalPolicyId clientId newEffectiveDate newExpiryDate');

  for (const r of expiredPoliciesWithRenewals) {
    try {
      const policy = await Policy.findById(r.originalPolicyId);
      if (policy && policy.policyStatus === 'Expired') {
        const update = { policyStatus: 'Renewed' };
        if (r.newEffectiveDate) update.effectiveDate = r.newEffectiveDate;
        if (r.newExpiryDate)    update.expiryDate    = r.newExpiryDate;
        await Policy.findByIdAndUpdate(r.originalPolicyId, update);
        await Renewal.findByIdAndUpdate(r._id, { status: 'Done' });
        results.renewed++;
      }
    } catch (e) { results.errors.push(`Expired policy fix ${r._id}: ${e.message}`); }
  }

  // 3. Renewals with status Cancelled → original policy = Cancelled
  const cancelledRenewals = await Renewal.find({ status: 'Cancelled' }).select('originalPolicyId clientId');
  for (const r of cancelledRenewals) {
    try {
      const updated = await Policy.findByIdAndUpdate(
        r.originalPolicyId,
        { policyStatus: 'Cancelled' },
        { new: true }
      );
      if (updated) results.cancelled++;
    } catch (e) { results.errors.push(`Cancelled renewal ${r._id}: ${e.message}`); }
  }

  // 4. Renewals with status Lapsed → original policy = Expired
  const lapsedRenewals = await Renewal.find({ status: 'Lapsed' }).select('originalPolicyId clientId');
  for (const r of lapsedRenewals) {
    try {
      const updated = await Policy.findByIdAndUpdate(
        r.originalPolicyId,
        { policyStatus: 'Expired' },
        { new: true }
      );
      if (updated) results.lapsed++;
    } catch (e) { results.errors.push(`Lapsed renewal ${r._id}: ${e.message}`); }
  }

  // 5. Re-sync all client statuses from current policy states
  const allClientIds = await Policy.distinct('clientId');
  for (const clientId of allClientIds) {
    try {
      await syncClientStatus(clientId);
      results.clientsSynced++;
    } catch (e) { results.errors.push(`Client ${clientId}: ${e.message}`); }
  }

  res.json({ message: 'Migration complete', results });
});

// GET /renewals/debug-policies — temporary: show all policies with their renewal records
export const debugPolicies = asyncHandler(async (req, res) => {
  const policies = await Policy.find({}).select('policyNumber policyId policyStatus clientId effectiveDate expiryDate').lean();
  const renewals = await Renewal.find({}).select('originalPolicyId status renewalNumber').lean();

  const result = policies.map((p) => ({
    policyId: p.policyId,
    policyNumber: p.policyNumber,
    policyStatus: p.policyStatus,
    effectiveDate: p.effectiveDate,
    expiryDate: p.expiryDate,
    _id: p._id,
    renewals: renewals.filter((r) => r.originalPolicyId?.toString() === p._id.toString()).map((r) => ({
      renewalId: r._id,
      renewalNumber: r.renewalNumber,
      status: r.status,
    })),
  }));

  res.json({ policies: result });
});
