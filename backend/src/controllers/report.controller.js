import User from '../models/User.js';
import Client from '../models/Client.js';
import Lead from '../models/Lead.js';
import Policy from '../models/Policy.js';
import Renewal from '../models/Renewal.js';
import EmailLog from '../models/EmailLog.js';
import Activity from '../models/Activity.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/* ═══════════════════════════════════════════════════
   GET /reports/overview
═══════════════════════════════════════════════════ */
export const getOverview = asyncHandler(async (req, res) => {
  const isProducer = req.user.role === 'producer';
  const uid = req.user._id;

  const clientFilter = isProducer ? { ownerProducerId: uid } : {};
  const leadFilter   = isProducer ? { $or: [{ ownerProducerId: uid }, { assignedProducer: uid }] } : {};
  const policyFilter = isProducer ? { producerId: uid } : {};

  const [
    totalClients, totalLeads, wonLeads, lostLeads, newLeads, inProgressLeads,
    totalProducers, activePolicies, pendingIssuance, cancelledPolicies,
    expiredPolicies, expiringSoon,
  ] = await Promise.all([
    Client.countDocuments({ ...clientFilter, isActive: { $ne: false } }),
    Lead.countDocuments(leadFilter),
    Lead.countDocuments({ ...leadFilter, leadStatus: 'Won' }),
    Lead.countDocuments({ ...leadFilter, leadStatus: 'Lost' }),
    Lead.countDocuments({ ...leadFilter, leadStatus: 'New' }),
    Lead.countDocuments({ ...leadFilter, leadStatus: { $in: ['Info Gathered', 'Quote Request Sent', 'Quote Presented'] } }),
    isProducer ? Promise.resolve(1) : User.countDocuments({ role: 'producer', isActive: true }),
    Policy.countDocuments({ ...policyFilter, policyStatus: 'Active' }),
    Policy.countDocuments({ ...policyFilter, policyStatus: 'Policy Issuance Pending' }),
    Policy.countDocuments({ ...policyFilter, policyStatus: 'Cancelled' }),
    Policy.countDocuments({ ...policyFilter, policyStatus: 'Expired' }),
    Policy.countDocuments({ ...policyFilter, policyStatus: 'Expiring Soon' }),
  ]);

  const conversionRate = wonLeads + lostLeads > 0
    ? ((wonLeads / (wonLeads + lostLeads)) * 100).toFixed(1) : '0';

  const now = new Date();
  const ninetyDaysLater = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  const [upcomingRenewals, emailCountDocs, premiumAgg, commissionAgg, recentActivities, leadStatusDist, policyStatusDist, monthlyLeads] = await Promise.all([
    Policy.countDocuments({ ...policyFilter, expiryDate: { $gte: now, $lte: ninetyDaysLater }, policyStatus: { $in: ['Active', 'Expiring Soon'] } }),
    Promise.all(['Pending','Sent','Failed','Retrying'].map((s) => EmailLog.countDocuments({ status: s }).then((c) => ({ s, c })))),
    Policy.aggregate([{ $match: policyFilter }, { $group: { _id: null, total: { $sum: '$totalPremium' } } }]),
    Policy.aggregate([{ $match: policyFilter }, { $group: { _id: null, total: { $sum: '$commissionAmount' } } }]),
    Activity.find(isProducer ? { performedBy: uid } : {}).sort({ createdAt: -1 }).limit(10).populate('performedBy', 'firstName lastName'),
    Lead.aggregate([{ $match: leadFilter }, { $group: { _id: '$leadStatus', count: { $sum: 1 } } }]),
    Policy.aggregate([{ $match: policyFilter }, { $group: { _id: '$policyStatus', count: { $sum: 1 } } }]),
    Lead.aggregate([
      { $match: { ...leadFilter, createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) } } },
      { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
  ]);

  const emailStats = {};
  emailCountDocs.forEach(({ s, c }) => { emailStats[s] = c; });
  const totalEmails = Object.values(emailStats).reduce((a, b) => a + b, 0);

  res.json({
    clients:   { total: totalClients },
    producers: { total: totalProducers },
    leads: {
      total: totalLeads, won: wonLeads, lost: lostLeads,
      new: newLeads, inProgress: inProgressLeads, conversionRate,
      statusDistribution: leadStatusDist, monthlyTrend: monthlyLeads,
    },
    policies: {
      active: activePolicies, pendingIssuance,
      cancelled: cancelledPolicies, expired: expiredPolicies,
      expiringSoon, upcomingRenewals,
      overduePayments: 0,
      totalPremium: premiumAgg[0]?.total || 0,
      statusDistribution: policyStatusDist,
    },
    commissions: { total: commissionAgg[0]?.total || 0 },
    email: {
      stats: emailStats, total: totalEmails,
      deliveryRate: totalEmails > 0 ? ((emailStats.Sent / totalEmails) * 100).toFixed(1) : 0,
    },
    recentActivities,
  });
});

/* ═══════════════════════════════════════════════════
   GET /reports/producers
   Summary per producer (existing)
═══════════════════════════════════════════════════ */
export const getProducerReports = asyncHandler(async (req, res) => {
  const producers = await User.find({ role: 'producer', isActive: true })
    .select('firstName lastName email');

  const reports = await Promise.all(producers.map(async (producer) => {
    const pid = producer._id;
    const [clients, leads, wonLeads, lostLeads, activePolicies, totalPremiumAgg, commissionAgg] = await Promise.all([
      Client.countDocuments({ ownerProducerId: pid }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }] }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }], leadStatus: 'Won' }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }], leadStatus: 'Lost' }),
      Policy.countDocuments({ producerId: pid, policyStatus: 'Active' }),
      Policy.aggregate([{ $match: { producerId: pid } }, { $group: { _id: null, total: { $sum: '$totalPremium' } } }]),
      Policy.aggregate([{ $match: { producerId: pid } }, { $group: { _id: null, total: { $sum: '$commissionAmount' } } }]),
    ]);
    const conversionRate = wonLeads + lostLeads > 0
      ? ((wonLeads / (wonLeads + lostLeads)) * 100).toFixed(1) : '0';
    return {
      producer,
      clients, leads, wonLeads, lostLeads, conversionRate, activePolicies,
      totalPremium:    totalPremiumAgg[0]?.total || 0,
      totalCommission: commissionAgg[0]?.total   || 0,
    };
  }));

  res.json({ reports });
});

/* ═══════════════════════════════════════════════════
   GET /reports/yearly-leads?year=2026
   Monthly lead breakdown for the year — total + per producer
═══════════════════════════════════════════════════ */
export const getYearlyLeads = asyncHandler(async (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const startOfYear = new Date(year, 0, 1);
  const endOfYear   = new Date(year + 1, 0, 1);

  // Monthly totals
  const monthlyTotals = await Lead.aggregate([
    { $match: { createdAt: { $gte: startOfYear, $lt: endOfYear } } },
    { $group: { _id: { $month: '$createdAt' }, total: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$leadStatus', 'Won'] }, 1, 0] } } } },
    { $sort: { _id: 1 } },
  ]);

  // Per-producer monthly breakdown
  const producers = await User.find({ role: 'producer', isActive: true }).select('firstName lastName email');
  const producerBreakdown = await Promise.all(producers.map(async (p) => {
    const filter = { $or: [{ ownerProducerId: p._id }, { assignedProducer: p._id }], createdAt: { $gte: startOfYear, $lt: endOfYear } };
    const monthly = await Lead.aggregate([
      { $match: filter },
      { $group: { _id: { $month: '$createdAt' }, total: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$leadStatus', 'Won'] }, 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]);
    const totalLeads = monthly.reduce((s, m) => s + m.total, 0);
    const totalWon   = monthly.reduce((s, m) => s + m.won,   0);
    return { producer: p, monthly, totalLeads, totalWon };
  }));

  // Year totals
  const yearTotal = monthlyTotals.reduce((s, m) => s + m.total, 0);
  const yearWon   = monthlyTotals.reduce((s, m) => s + m.won,   0);

  res.json({ year, monthlyTotals, producerBreakdown, yearTotal, yearWon });
});

/* ═══════════════════════════════════════════════════
   GET /reports/client-assignments
   Per producer: how many clients they own + assigned-by details
═══════════════════════════════════════════════════ */
export const getClientAssignments = asyncHandler(async (req, res) => {
  const producers = await User.find({ role: 'producer', isActive: true })
    .select('firstName lastName email');

  const data = await Promise.all(producers.map(async (p) => {
    const clients = await Client.find({ ownerProducerId: p._id, isActive: { $ne: false } })
      .select('clientId firstName lastName email phone leadSource createdAt ownershipHistory')
      .populate({ path: 'ownershipHistory.producerId', select: 'firstName lastName' })
      .populate({ path: 'ownershipHistory.assignedBy', select: 'firstName lastName' })
      .sort({ createdAt: -1 })
      .lean();
    return { producer: p, clientCount: clients.length, clients };
  }));

  // Also get admin-assigned (clients whose ownerProducerId changed by admin)
  res.json({ data });
});

/* ═══════════════════════════════════════════════════
   GET /reports/export/yearly-leads?year=2026  → CSV/Excel-friendly JSON
   GET /reports/export/producer-performance    → CSV/Excel-friendly JSON
   GET /reports/export/client-assignments      → CSV/Excel-friendly JSON
   Frontend uses these to build XLSX via SheetJS
═══════════════════════════════════════════════════ */
export const exportYearlyLeads = asyncHandler(async (req, res) => {
  const year  = parseInt(req.query.year, 10) || new Date().getFullYear();
  const start = new Date(year, 0, 1);
  const end   = new Date(year + 1, 0, 1);

  const leads = await Lead.find({ createdAt: { $gte: start, $lt: end } })
    .populate('assignedProducer', 'firstName lastName email')
    .populate('ownerProducerId',  'firstName lastName')
    .select('leadId clientName email phone insuranceType leadSource leadStatus priority expectedPremium currency wonAt createdAt assignedProducer ownerProducerId')
    .sort({ createdAt: 1 })
    .lean();

  const rows = leads.map((l) => ({
    'Lead ID':         l.leadId || '',
    'Client Name':     l.clientName || '',
    'Email':           l.email || '',
    'Phone':           l.phone || '',
    'Insurance Type':  l.insuranceType || '',
    'Lead Source':     l.leadSource || '',
    'Status':          l.leadStatus || '',
    'Priority':        l.priority || '',
    'Expected Premium':l.expectedPremium || 0,
    'Currency':        l.currency || '',
    'Producer':        l.assignedProducer ? `${l.assignedProducer.firstName} ${l.assignedProducer.lastName}` : (l.ownerProducerId ? `${l.ownerProducerId.firstName} ${l.ownerProducerId.lastName}` : '—'),
    'Won Date':        l.wonAt ? new Date(l.wonAt).toLocaleDateString() : '',
    'Created Date':    new Date(l.createdAt).toLocaleDateString(),
    'Created Month':   `${new Date(l.createdAt).toLocaleString('en', { month: 'long' })} ${year}`,
  }));

  res.json({ rows, year, total: rows.length });
});

export const exportProducerPerformance = asyncHandler(async (req, res) => {
  const producers = await User.find({ role: 'producer', isActive: true }).select('firstName lastName email');

  const rows = await Promise.all(producers.map(async (p) => {
    const pid = p._id;
    const [clients, leads, wonLeads, lostLeads, activePolicies, premiumAgg, commAgg] = await Promise.all([
      Client.countDocuments({ ownerProducerId: pid }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }] }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }], leadStatus: 'Won' }),
      Lead.countDocuments({ $or: [{ ownerProducerId: pid }, { assignedProducer: pid }], leadStatus: 'Lost' }),
      Policy.countDocuments({ producerId: pid, policyStatus: 'Active' }),
      Policy.aggregate([{ $match: { producerId: pid } }, { $group: { _id: null, t: { $sum: '$totalPremium' } } }]),
      Policy.aggregate([{ $match: { producerId: pid } }, { $group: { _id: null, t: { $sum: '$commissionAmount' } } }]),
    ]);
    const rate = wonLeads + lostLeads > 0 ? ((wonLeads / (wonLeads + lostLeads)) * 100).toFixed(1) : '0';
    return {
      'Producer Name':    `${p.firstName} ${p.lastName}`,
      'Email':            p.email,
      'Total Clients':    clients,
      'Total Leads':      leads,
      'Won Leads':        wonLeads,
      'Lost Leads':       lostLeads,
      'Conversion Rate %':rate,
      'Active Policies':  activePolicies,
      'Total Premium':    premiumAgg[0]?.t || 0,
      'Total Commission': commAgg[0]?.t    || 0,
    };
  }));

  res.json({ rows, generatedAt: new Date().toISOString() });
});

export const exportClientAssignments = asyncHandler(async (req, res) => {
  const clients = await Client.find({ isActive: { $ne: false } })
    .populate('ownerProducerId', 'firstName lastName email')
    .populate('createdBy',       'firstName lastName email role')
    .populate({ path: 'ownershipHistory.producerId', select: 'firstName lastName' })
    .populate({ path: 'ownershipHistory.assignedBy', select: 'firstName lastName role' })
    .select('clientId firstName lastName email phone leadSource createdAt ownerProducerId createdBy ownershipHistory')
    .sort({ createdAt: 1 })
    .lean();

  const rows = clients.map((c) => {
    const latestAssignment = c.ownershipHistory?.slice(-1)[0];
    return {
      'Client ID':        c.clientId || '',
      'First Name':       c.firstName || '',
      'Last Name':        c.lastName  || '',
      'Email':            c.email     || '',
      'Phone':            c.phone     || '',
      'Lead Source':      c.leadSource || '',
      'Assigned Producer':c.ownerProducerId ? `${c.ownerProducerId.firstName} ${c.ownerProducerId.lastName}` : '—',
      'Producer Email':   c.ownerProducerId?.email || '—',
      'Created By':       c.createdBy ? `${c.createdBy.firstName} ${c.createdBy.lastName} (${c.createdBy.role})` : '—',
      'Last Assigned By': latestAssignment?.assignedBy ? `${latestAssignment.assignedBy.firstName} ${latestAssignment.assignedBy.lastName}` : '—',
      'Last Assignment Reason': latestAssignment?.reason || '—',
      'Created Date':     new Date(c.createdAt).toLocaleDateString(),
    };
  });

  res.json({ rows, total: rows.length, generatedAt: new Date().toISOString() });
});
