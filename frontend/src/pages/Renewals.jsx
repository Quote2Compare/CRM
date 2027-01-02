import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, AlertTriangle, X, CheckCircle2, Clock, Search, ChevronRight } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, StatusBadge, EmptyState, Pagination, Modal, Input, Select } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';

const STATUSES = ['Pending', 'In Progress', 'Done', 'Lapsed', 'Cancelled'];
const REMINDER_DAYS = [90, 60, 30, 15, 7];

function getDaysLeft(expiryDate) {
  return Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
}

function rowStyle(r) {
  if (['Done', 'Lapsed', 'Cancelled'].includes(r.status)) return '';
  const d = getDaysLeft(r.expiryDate);
  if (d <= 0)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 7)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 30) return 'bg-amber-50 hover:bg-amber-100';
  return 'hover:bg-indigo-50';
}

function DaysLeftCell({ r }) {
  const d = getDaysLeft(r.expiryDate);
  if (r.status === 'Done')      return <span className="text-xs text-emerald-600 font-medium">Renewed</span>;
  if (r.status === 'Lapsed')    return <span className="text-xs text-red-500 font-medium">Lapsed</span>;
  if (r.status === 'Cancelled') return <span className="text-xs text-gray-400 font-medium">Cancelled</span>;
  if (d <= 0)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><AlertTriangle className="w-3 h-3" /> Expired</span>;
  if (d <= 7)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600"><AlertTriangle className="w-3 h-3" /> {d}d</span>;
  if (d <= 30) return <span className="text-xs font-semibold text-amber-600">{d}d</span>;
  return <span className="text-xs text-slate-600">{d}d</span>;
}

/** Colored dot row for reminder schedule */
function ReminderDots({ reminders }) {
  if (!reminders?.length) return <span className="text-slate-400">—</span>;
  return (
    <div className="flex items-center gap-1.5">
      {REMINDER_DAYS.map((days) => {
        const r = reminders.find((x) => x.daysBeforeExpiry === days);
        if (!r) return null;
        return (
          <span
            key={days}
            title={r.sent ? `${days}d — sent ${r.sentAt ? new Date(r.sentAt).toLocaleDateString() : ''}` : `${days}d — not yet sent`}
            className={`w-3 h-3 rounded-full border ${r.sent ? 'bg-emerald-500 border-emerald-600' : 'bg-slate-200 border-slate-300'}`}
          />
        );
      })}
      <span className="text-xs text-slate-400 ml-1">
        {reminders.filter((x) => x.sent).length}/{reminders.length}
      </span>
    </div>
  );
}

/** Stat card */
function StatCard({ label, value, color, sub }) {
  const colors = {
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    red:    'bg-red-50 text-red-700 border-red-100',
    amber:  'bg-amber-50 text-amber-700 border-amber-100',
    emerald:'bg-emerald-50 text-emerald-700 border-emerald-100',
  };
  return (
    <div className={`rounded-xl border p-4 ${colors[color] || colors.indigo}`}>
      <p className="text-xs font-medium opacity-70">{label}</p>
      <p className="text-2xl font-bold mt-1">{value}</p>
      {sub && <p className="text-xs opacity-60 mt-0.5">{sub}</p>}
    </div>
  );
}

/** Process Renewal Drawer */
function ProcessRenewalDrawer({ renewal, onClose, onDone }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    newEffectiveDate: '',
    newExpiryDate: '',
    newPolicyId: '',
    lapseReason: '',
    cancellationReason: '',
  });
  const [action, setAction] = useState('renew'); // 'renew' | 'lapse' | 'cancel'
  const [saving, setSaving] = useState(false);

  if (!renewal) return null;

  const client = renewal.clientId;
  const policy = renewal.originalPolicyId;

  // Pre-fill suggested dates: shift existing policy period by 1 year
  useEffect(() => {
    if (policy?.effectiveDate && policy?.expiryDate) {
      const eff = new Date(policy.effectiveDate);
      const exp = new Date(policy.expiryDate);
      eff.setFullYear(eff.getFullYear() + 1);
      exp.setFullYear(exp.getFullYear() + 1);
      setForm((f) => ({
        ...f,
        newEffectiveDate: eff.toISOString().slice(0, 10),
        newExpiryDate:    exp.toISOString().slice(0, 10),
      }));
    } else if (policy?.expiryDate) {
      const exp = new Date(policy.expiryDate);
      const newExp = new Date(exp);
      newExp.setFullYear(newExp.getFullYear() + 1);
      setForm((f) => ({
        ...f,
        newEffectiveDate: exp.toISOString().slice(0, 10),
        newExpiryDate:    newExp.toISOString().slice(0, 10),
      }));
    }
  }, [policy]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (action === 'renew') {
        // Only send newPolicyId if it looks like a valid MongoDB ObjectId (24 hex chars)
        const validObjectId = /^[a-f\d]{24}$/i.test(form.newPolicyId.trim());
        await api.post(`/renewals/${renewal._id}/process`, {
          newEffectiveDate: form.newEffectiveDate || undefined,
          newExpiryDate:    form.newExpiryDate    || undefined,
          newPolicyId:      validObjectId ? form.newPolicyId.trim() : undefined,
        });
        toast.success('Policy renewed — client status updated to Renewed');
      } else if (action === 'lapse') {
        await api.patch(`/renewals/${renewal._id}`, {
          status:      'Lapsed',
          lapseReason: form.lapseReason,
        });
        toast.success('Renewal marked as Lapsed');
      } else if (action === 'cancel') {
        await api.patch(`/renewals/${renewal._id}`, {
          status:             'Cancelled',
          cancellationReason: form.cancellationReason,
        });
        toast.success('Renewal cancelled');
      }
      onDone();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="relative w-full max-w-lg bg-white shadow-2xl flex flex-col h-full overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b bg-indigo-50">
          <div>
            <p className="text-xs text-indigo-500 font-semibold uppercase tracking-wide">Process Renewal</p>
            <h2 className="font-bold text-slate-800 text-lg">
              {client ? `${client.firstName} ${client.lastName}` : '—'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Policy: <span className="font-mono">{policy?.policyNumber || policy?.policyId || '—'}</span>
              {' · '}Renewal: <span className="font-mono">{renewal.renewalNumber}</span>
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-indigo-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 p-6 space-y-6">
          {/* Current policy period */}
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-sm space-y-1">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Current Policy Period</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-xs text-slate-400">Effective</span>
                <p className="font-medium text-slate-700">
                  {policy?.effectiveDate ? new Date(policy.effectiveDate).toLocaleDateString() : '—'}
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-400">Expiry</span>
                <p className="font-medium text-slate-700">
                  {policy?.expiryDate ? new Date(policy.expiryDate).toLocaleDateString() : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Action selector */}
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Outcome</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'renew',  label: '✅ Renewed',   color: 'emerald' },
                { key: 'lapse',  label: '⏱ Lapsed',    color: 'amber' },
                { key: 'cancel', label: '🚫 Cancelled', color: 'red' },
              ].map(({ key, label, color }) => {
                const activeColors = {
                  emerald: 'border-emerald-500 bg-emerald-50 text-emerald-700 ring-2 ring-emerald-100',
                  amber:   'border-amber-500 bg-amber-50 text-amber-700 ring-2 ring-amber-100',
                  red:     'border-red-500 bg-red-50 text-red-700 ring-2 ring-red-100',
                };
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAction(key)}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-semibold transition-all ${
                      action === key ? activeColors[color] : 'border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Renew — new policy dates */}
          {action === 'renew' && (
            <div className="space-y-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">New Policy Period</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">New Effective Date</label>
                  <input
                    type="date"
                    value={form.newEffectiveDate}
                    onChange={(e) => setForm({ ...form, newEffectiveDate: e.target.value })}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">New Expiry Date</label>
                  <input
                    type="date"
                    value={form.newExpiryDate}
                    onChange={(e) => setForm({ ...form, newExpiryDate: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              <div>
                <label className="label">Link New Policy ID <span className="text-slate-400">(optional — leave blank if not yet created)</span></label>
                <input
                  type="text"
                  value={form.newPolicyId}
                  onChange={(e) => setForm({ ...form, newPolicyId: e.target.value })}
                  className="input font-mono text-sm"
                  placeholder="Leave blank — fill only if new policy already exists in system"
                />
                {form.newPolicyId && !/^[a-f\d]{24}$/i.test(form.newPolicyId.trim()) && (
                  <p className="text-xs text-amber-600 mt-1">This should be the system's internal Policy ID (24-character code), not the policy number. Leave blank if unsure.</p>
                )}
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-700">
                <CheckCircle2 className="w-4 h-4 inline mr-1.5" />
                Client status will be automatically updated to <strong>Renewed</strong>.
                Original policy will be marked <strong>Expired</strong>.
              </div>
            </div>
          )}

          {/* Lapse reason */}
          {action === 'lapse' && (
            <div className="space-y-3">
              <div>
                <label className="label">Lapse Reason</label>
                <textarea
                  value={form.lapseReason}
                  onChange={(e) => setForm({ ...form, lapseReason: e.target.value })}
                  className="input"
                  rows={3}
                  placeholder="Why did this policy lapse?"
                />
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                <AlertTriangle className="w-4 h-4 inline mr-1.5" />
                Client will be moved to <strong>Cancelled & Lapsed Clients</strong> if no other active policies remain.
              </div>
            </div>
          )}

          {/* Cancellation reason */}
          {action === 'cancel' && (
            <div className="space-y-3">
              <div>
                <label className="label">Cancellation Reason</label>
                <textarea
                  value={form.cancellationReason}
                  onChange={(e) => setForm({ ...form, cancellationReason: e.target.value })}
                  className="input"
                  rows={3}
                  placeholder="Why was this renewal cancelled?"
                />
              </div>
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700">
                <X className="w-4 h-4 inline mr-1.5" />
                Client will be moved to <strong>Cancelled & Lapsed Clients</strong> if no other active policies remain.
              </div>
            </div>
          )}

          {/* Reminder timeline */}
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Reminder Timeline</p>
            <div className="space-y-1.5">
              {(renewal.reminders || []).map((r) => (
                <div key={r.daysBeforeExpiry} className="flex items-center gap-3 text-xs">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${r.sent ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                  <span className="w-16 text-slate-500">{r.daysBeforeExpiry}d before</span>
                  <span className="text-slate-400">{new Date(r.reminderDate).toLocaleDateString()}</span>
                  {r.sent && r.sentAt && (
                    <span className="text-emerald-600 ml-auto">Sent {new Date(r.sentAt).toLocaleDateString()}</span>
                  )}
                  {!r.sent && <span className="text-slate-300 ml-auto">Pending</span>}
                </div>
              ))}
            </div>
          </div>

          {/* Notes */}
          {renewal.notes && (
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs text-slate-600">
              <p className="font-semibold text-slate-500 mb-1">Notes</p>
              {renewal.notes}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary flex-1">
              {saving ? 'Saving…' : action === 'renew' ? 'Complete Renewal' : action === 'lapse' ? 'Mark Lapsed' : 'Mark Cancelled'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

export default function Renewals() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [renewals, setRenewals]       = useState([]);
  const [pagination, setPagination]   = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading]         = useState(true);
  const [stats, setStats]             = useState(null);
  const [page, setPage]               = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch]           = useState('');
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [updating, setUpdating]       = useState('');
  const [error, setError]             = useState('');
  const [drawerRenewal, setDrawerRenewal] = useState(null);
  const [producers, setProducers]     = useState([]);
  const [producerFilter, setProducerFilter] = useState('');

  const [migrating, setMigrating] = useState(false);

  const runMigration = async () => {
    if (!window.confirm('This will sync all policy and client statuses based on existing renewal records. Run migration?')) return;
    setMigrating(true);
    try {
      const res = await api.post('/renewals/migrate');
      const r = res.data.results;
      toast.success(`Migration done — ${r.renewed} renewed, ${r.cancelled} cancelled, ${r.lapsed} lapsed, ${r.clientsSynced} clients synced`);
      fetchRenewals();
      fetchStats();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Migration failed');
    } finally { setMigrating(false); }
  };

  // Load producers list for admin/manager filter
  useEffect(() => {
    if (user?.role === 'admin' || user?.role === 'manager') {
      api.get('/users', { params: { role: 'producer', limit: 100 } })
        .then((r) => setProducers(r.data.data || []))
        .catch(() => {});
    }
  }, [user]);

  // Load stats
  const fetchStats = useCallback(async () => {
    try {
      const res = await api.get('/renewals/stats');
      setStats(res.data);
    } catch { }
  }, []);

  const fetchRenewals = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        limit: 20,
        status:     statusFilter || undefined,
        upcoming:   upcomingOnly ? 'true' : undefined,
        search:     search || undefined,
        producerId: producerFilter || undefined,
      };
      const res = await api.get('/renewals', { params });
      setRenewals(res.data.data);
      setPagination(res.data.pagination);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load renewals.');
    } finally { setLoading(false); }
  }, [page, statusFilter, upcomingOnly, search, producerFilter]);

  useEffect(() => { fetchStats(); }, [fetchStats]);
  useEffect(() => { fetchRenewals(); }, [fetchRenewals]);

  const handleQuickStatus = async (id, status) => {
    setUpdating(id);
    try {
      const res = await api.patch(`/renewals/${id}`, { status });
      setRenewals((prev) => prev.map((r) => r._id === id ? { ...r, ...res.data.renewal } : r));
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed.');
    } finally { setUpdating(''); }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-800">Renewals</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {(user?.role === 'admin' || user?.role === 'manager') && (
            <button
              onClick={runMigration}
              disabled={migrating}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700 transition-all disabled:opacity-50"
              title="Sync all policy and client statuses from existing renewal records"
            >
              {migrating ? 'Syncing…' : '⚙ Sync Statuses'}
            </button>
          )}
          {/* Upcoming toggle */}
          <button
            onClick={() => { setUpcomingOnly(!upcomingOnly); setStatusFilter(''); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
              upcomingOnly
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 inline mr-1.5" />
            Upcoming (90d)
          </button>
        </div>
      </div>

      {/* Stats bar */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Active Renewals" value={stats.pending} color="indigo" sub="Pending + In Progress" />
          <StatCard label="Expiring in 7 days" value={stats.expiring7 ?? 0} color="red" sub="Immediate action needed" />
          <StatCard label="Expiring in 30 days" value={stats.expiring30} color="amber" sub="Within next 30 days" />
          <StatCard label="In Progress" value={stats.inProgress} color="emerald" sub="Renewal underway" />
        </div>
      )}

      {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">{error}</div>}

      {/* Filters */}
      <Card>
        <div className="p-4 flex flex-wrap gap-3 items-center border-b border-slate-100">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search renewal number…"
              className="input pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setUpcomingOnly(false); setPage(1); }}
            className="input w-auto"
          >
            <option value="">All Statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          {(user?.role === 'admin' || user?.role === 'manager') && producers.length > 0 && (
            <select
              value={producerFilter}
              onChange={(e) => { setProducerFilter(e.target.value); setPage(1); }}
              className="input w-auto"
            >
              <option value="">All Producers</option>
              {producers.map((p) => (
                <option key={p._id} value={p._id}>{p.firstName} {p.lastName}</option>
              ))}
            </select>
          )}
        </div>

        {/* Legend */}
        <div className="px-4 py-2 flex items-center gap-4 text-xs text-slate-500 border-b border-slate-100">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Reminder sent</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-200 inline-block" /> Pending</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-200 inline-block" /> Expired / &lt;7d</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-200 inline-block" /> &lt;30d</span>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : renewals.length === 0 ? (
          <EmptyState
            icon={RefreshCw}
            title="No renewals found"
            message={upcomingOnly ? 'No policies are entering their 90-day renewal window.' : 'Renewals are created automatically 90 days before policy expiry.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Renewal #</th>
                  <th>Client</th>
                  <th>Original Policy</th>
                  <th>Producer</th>
                  <th>Expiry Date</th>
                  <th>Days Left</th>
                  <th>Reminders</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {renewals.map((r) => (
                  <tr key={r._id} className={`transition-colors ${rowStyle(r)}`}>
                    <td className="font-mono text-xs">{r.renewalNumber}</td>
                    <td>
                      {r.clientId ? (
                        <button
                          onClick={() => navigate(`/clients/${r.clientId._id}`)}
                          className="text-left hover:text-indigo-600 transition-colors"
                        >
                          <p className="font-medium text-sm">{r.clientId.firstName} {r.clientId.lastName}</p>
                          {r.clientId.phone && <p className="text-xs text-slate-400">{r.clientId.phone}</p>}
                        </button>
                      ) : '—'}
                    </td>
                    <td>
                      {r.originalPolicyId ? (
                        <button
                          onClick={() => navigate(`/policies/${r.originalPolicyId._id}`)}
                          className="text-xs font-mono hover:text-indigo-600 transition-colors"
                        >
                          {r.originalPolicyId.policyNumber || r.originalPolicyId.policyId}
                        </button>
                      ) : '—'}
                    </td>
                    <td className="text-sm">
                      {r.producerId ? `${r.producerId.firstName} ${r.producerId.lastName}` : '—'}
                    </td>
                    <td className="text-xs font-medium">
                      {new Date(r.expiryDate).toLocaleDateString()}
                    </td>
                    <td><DaysLeftCell r={r} /></td>
                    <td><ReminderDots reminders={r.reminders} /></td>
                    <td>
                      <select
                        value={r.status}
                        disabled={updating === r._id}
                        onChange={(e) => handleQuickStatus(r._id, e.target.value)}
                        className="input py-1 px-2 text-xs w-32"
                      >
                        {STATUSES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td>
                      <button
                        onClick={() => setDrawerRenewal(r)}
                        className="btn-outline py-1 px-2 text-xs flex items-center gap-1"
                        title="Process renewal"
                      >
                        Process <ChevronRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={pagination.page}
              pages={pagination.pages}
              total={pagination.total}
              onChange={setPage}
            />
          </div>
        )}
      </Card>

      {/* Process Renewal Drawer */}
      {drawerRenewal && (
        <ProcessRenewalDrawer
          renewal={drawerRenewal}
          onClose={() => setDrawerRenewal(null)}
          onDone={() => { fetchRenewals(); fetchStats(); }}
        />
      )}
    </div>
  );
}
