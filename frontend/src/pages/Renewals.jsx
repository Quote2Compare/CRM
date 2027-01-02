import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, AlertTriangle, X, CheckCircle2, Search, ChevronRight, Bell, ClipboardList, Check } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, EmptyState, Pagination } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';

// ─── Helpers ────────────────────────────────────────────────────────────────

function getDaysLeft(expiryDate) {
  return Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
}

function rowStyle(r) {
  if (['Renewed', 'Done', 'Lapsed', 'Cancelled'].includes(r.status)) return '';
  const d = getDaysLeft(r.expiryDate);
  if (d <= 0)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 7)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 30) return 'bg-amber-50 hover:bg-amber-100';
  return 'hover:bg-indigo-50';
}

function DaysLeftCell({ r }) {
  const d = getDaysLeft(r.expiryDate);
  if (r.status === 'Renewed' || r.status === 'Done') return <span className="text-xs text-emerald-600 font-medium">Renewed</span>;
  if (r.status === 'Lapsed')    return <span className="text-xs text-amber-600 font-medium">Lapsed</span>;
  if (r.status === 'Cancelled') return <span className="text-xs text-slate-400 font-medium">Cancelled</span>;
  if (d <= 0)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><AlertTriangle className="w-3 h-3" /> Expired</span>;
  if (d <= 7)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600"><AlertTriangle className="w-3 h-3" /> {d}d</span>;
  if (d <= 30) return <span className="text-xs font-semibold text-amber-600">{d}d</span>;
  return <span className="text-xs text-slate-600">{d}d</span>;
}

/** Auto status badge — system-controlled, no dropdown */
function StatusBadge({ status }) {
  const map = {
    'Pending':     'bg-slate-100 text-slate-600',
    'In Progress': 'bg-blue-100 text-blue-700',
    'Renewed':     'bg-emerald-100 text-emerald-700',
    'Done':        'bg-emerald-100 text-emerald-700',
    'Lapsed':      'bg-amber-100 text-amber-700',
    'Cancelled':   'bg-red-100 text-red-600',
  };
  const label = (status === 'Done') ? 'Renewed' : status;
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${map[status] || 'bg-slate-100 text-slate-500'}`}>
      {label}
    </span>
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
      <p className="text-2xl font-bold mt-1">{value ?? 0}</p>
      {sub && <p className="text-xs opacity-60 mt-0.5">{sub}</p>}
    </div>
  );
}

/** Reminder action button with dropdown */
function ReminderButton({ renewal, onUpdate }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState('');
  const ref = useRef(null);
  const toast = useToast();

  // Close on outside click
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const bothDone = renewal.reminderSent && renewal.questionnaireSent && renewal.documentSent;
  const isTerminal = ['Renewed', 'Done', 'Lapsed', 'Cancelled'].includes(renewal.status);

  const handleAction = async (field) => {
    if (renewal[field]) return; // already marked
    setSaving(field);
    try {
      const res = await api.patch(`/renewals/${renewal._id}`, { [field]: true });
      onUpdate(res.data.renewal);
      toast.success(field === 'reminderSent' ? 'Reminder marked as sent' : 'Questionnaire marked as sent');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update');
    } finally { setSaving(''); setOpen(false); }
  };

  if (isTerminal) {
    // Just show what was done
    return (
      <div className="flex items-center gap-1.5 text-xs text-slate-400">
        {renewal.reminderSent    && <span className="text-emerald-600 flex items-center gap-1"><Check className="w-3 h-3" /> Reminder</span>}
        {renewal.questionnaireSent && <span className="text-emerald-600 flex items-center gap-1"><Check className="w-3 h-3" /> Questionnaire</span>}
        {renewal.documentSent      && <span className="text-emerald-600 flex items-center gap-1"><Check className="w-3 h-3" /> Document</span>}
        {!renewal.reminderSent && !renewal.questionnaireSent && !renewal.documentSent && '—'}
      </div>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
          bothDone
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
            : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700'
        }`}
      >
        <Bell className="w-3.5 h-3.5" />
        Reminders
        {bothDone && <Check className="w-3 h-3 text-emerald-500" />}
      </button>

      {open && (
        <div className="absolute z-50 right-0 mt-1 w-52 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-100">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Mark Action</p>
          </div>
          {/* Reminder Sent */}
          <button
            disabled={!!renewal.reminderSent || saving === 'reminderSent'}
            onClick={() => handleAction('reminderSent')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left transition-colors ${
              renewal.reminderSent
                ? 'bg-emerald-50 text-emerald-700 cursor-default'
                : 'hover:bg-indigo-50 text-slate-700'
            }`}
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span className="flex-1">Reminder Sent</span>
            {renewal.reminderSent && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
            {saving === 'reminderSent' && <span className="text-xs text-slate-400">…</span>}
          </button>
          {/* Questionnaire Sent */}
          <button
            disabled={!!renewal.questionnaireSent || saving === 'questionnaireSent'}
            onClick={() => handleAction('questionnaireSent')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left transition-colors border-t border-slate-100 ${
              renewal.questionnaireSent
                ? 'bg-emerald-50 text-emerald-700 cursor-default'
                : 'hover:bg-indigo-50 text-slate-700'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span className="flex-1">Questionnaire Sent</span>
            {renewal.questionnaireSent && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
            {saving === 'questionnaireSent' && <span className="text-xs text-slate-400">…</span>}
          </button>
          {/* Document Sent */}
          <button
            disabled={!!renewal.documentSent || saving === 'documentSent'}
            onClick={() => handleAction('documentSent')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left transition-colors border-t border-slate-100 ${
              renewal.documentSent
                ? 'bg-emerald-50 text-emerald-700 cursor-default'
                : 'hover:bg-indigo-50 text-slate-700'
            }`}
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
            <span className="flex-1">Document Sent</span>
            {renewal.documentSent && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
            {saving === 'documentSent' && <span className="text-xs text-slate-400">…</span>}
          </button>
          {/* Sent timestamps */}
          {(renewal.reminderSentAt || renewal.questionnaireSentAt || renewal.documentSentAt) && (
            <div className="px-3 py-2 border-t border-slate-100 space-y-0.5">
              {renewal.reminderSentAt && (
                <p className="text-xs text-slate-400">Reminder: {new Date(renewal.reminderSentAt).toLocaleDateString()}</p>
              )}
              {renewal.questionnaireSentAt && (
                <p className="text-xs text-slate-400">Questionnaire: {new Date(renewal.questionnaireSentAt).toLocaleDateString()}</p>
              )}
              {renewal.documentSentAt && (
                <p className="text-xs text-slate-400">Document: {new Date(renewal.documentSentAt).toLocaleDateString()}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Process Renewal Drawer */
function ProcessRenewalDrawer({ renewal, onClose, onDone }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ newEffectiveDate: '', newExpiryDate: '', newPolicyId: '', lapseReason: '', cancellationReason: '' });
  const [action, setAction] = useState('renew');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const policy = renewal.originalPolicyId;
    if (policy?.effectiveDate && policy?.expiryDate) {
      const eff = new Date(policy.effectiveDate); eff.setFullYear(eff.getFullYear() + 1);
      const exp = new Date(policy.expiryDate);    exp.setFullYear(exp.getFullYear() + 1);
      setForm((f) => ({ ...f, newEffectiveDate: eff.toISOString().slice(0, 10), newExpiryDate: exp.toISOString().slice(0, 10) }));
    } else if (policy?.expiryDate) {
      const exp = new Date(policy.expiryDate);
      const newExp = new Date(exp); newExp.setFullYear(newExp.getFullYear() + 1);
      setForm((f) => ({ ...f, newEffectiveDate: exp.toISOString().slice(0, 10), newExpiryDate: newExp.toISOString().slice(0, 10) }));
    }
  }, [renewal.originalPolicyId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (action === 'renew') {
        const validObjectId = /^[a-f\d]{24}$/i.test(form.newPolicyId.trim());
        await api.post(`/renewals/${renewal._id}/process`, {
          newEffectiveDate: form.newEffectiveDate || undefined,
          newExpiryDate:    form.newExpiryDate    || undefined,
          newPolicyId:      validObjectId ? form.newPolicyId.trim() : undefined,
          newPolicyNumber:  form.newPolicyNumber?.trim() || undefined,
        });
        toast.success('Policy renewed — status updated to Renewed');
      } else if (action === 'lapse') {
        await api.patch(`/renewals/${renewal._id}`, { lapseReason: form.lapseReason });
        // Also trigger lapse via policy cancel path — use a dedicated flag
        await api.patch(`/renewals/${renewal._id}`, { lapseReason: form.lapseReason });
        toast.success('Renewal marked as Lapsed');
      } else if (action === 'cancel') {
        await api.patch(`/renewals/${renewal._id}`, { cancellationReason: form.cancellationReason });
        toast.success('Renewal cancelled');
      }
      onDone(); onClose();
    } catch (err) { toast.error(err.response?.data?.message || 'Action failed'); }
    finally { setSaving(false); }
  };

  const policy  = renewal.originalPolicyId;
  const client  = renewal.clientId;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="relative w-full max-w-lg bg-white shadow-2xl flex flex-col h-full overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b bg-indigo-50">
          <div>
            <p className="text-xs text-indigo-500 font-semibold uppercase tracking-wide">Process Renewal</p>
            <h2 className="font-bold text-slate-800 text-lg">{client ? `${client.firstName} ${client.lastName}` : '—'}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Policy: <span className="font-mono">{policy?.policyNumber || policy?.policyId || '—'}</span>
              {' · '}Renewal: <span className="font-mono">{renewal.renewalNumber}</span>
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-indigo-100 text-slate-500"><X className="w-5 h-5" /></button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 p-6 space-y-6">
          {/* Current policy period */}
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-sm">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Current Policy Period</p>
            <div className="grid grid-cols-2 gap-2">
              <div><span className="text-xs text-slate-400">Effective</span><p className="font-medium text-slate-700">{policy?.effectiveDate ? new Date(policy.effectiveDate).toLocaleDateString() : '—'}</p></div>
              <div><span className="text-xs text-slate-400">Expiry</span><p className="font-medium text-slate-700">{policy?.expiryDate ? new Date(policy.expiryDate).toLocaleDateString() : '—'}</p></div>
            </div>
          </div>

          {/* Action selector */}
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Outcome</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'renew', label: '✅ Renewed', color: 'emerald' },
                { key: 'lapse', label: '⏱ Lapsed',  color: 'amber' },
                { key: 'cancel',label: '🚫 Cancelled',color: 'red' },
              ].map(({ key, label, color }) => {
                const activeColors = { emerald: 'border-emerald-500 bg-emerald-50 text-emerald-700 ring-2 ring-emerald-100', amber: 'border-amber-500 bg-amber-50 text-amber-700 ring-2 ring-amber-100', red: 'border-red-500 bg-red-50 text-red-700 ring-2 ring-red-100' };
                return (
                  <button key={key} type="button" onClick={() => setAction(key)}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-semibold transition-all ${action === key ? activeColors[color] : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {action === 'renew' && (
            <div className="space-y-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">New Policy Period</p>
              <div>
                <label className="label">New Policy Number <span className="text-slate-400">(optional)</span></label>
                <input
                  type="text"
                  value={form.newPolicyNumber || ''}
                  onChange={(e) => setForm({ ...form, newPolicyNumber: e.target.value })}
                  className="input"
                  placeholder="e.g. POL-2027-00123"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">New Effective Date</label><input type="date" value={form.newEffectiveDate} onChange={(e) => setForm({ ...form, newEffectiveDate: e.target.value })} className="input" /></div>
                <div><label className="label">New Expiry Date</label><input type="date" value={form.newExpiryDate} onChange={(e) => setForm({ ...form, newExpiryDate: e.target.value })} className="input" /></div>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-700">
                <CheckCircle2 className="w-4 h-4 inline mr-1.5" />
                Status will automatically change to <strong>Renewed</strong>. Original policy marked <strong>Renewed</strong>.
              </div>
            </div>
          )}

          {action === 'lapse' && (
            <div className="space-y-3">
              <div><label className="label">Lapse Reason</label><textarea value={form.lapseReason} onChange={(e) => setForm({ ...form, lapseReason: e.target.value })} className="input" rows={3} placeholder="Why did this policy lapse?" /></div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                <AlertTriangle className="w-4 h-4 inline mr-1.5" />
                Client will be moved to <strong>Cancelled & Lapsed Clients</strong> if no other active policies remain.
              </div>
            </div>
          )}

          {action === 'cancel' && (
            <div className="space-y-3">
              <div><label className="label">Cancellation Reason</label><textarea value={form.cancellationReason} onChange={(e) => setForm({ ...form, cancellationReason: e.target.value })} className="input" rows={3} placeholder="Why was this renewal cancelled?" /></div>
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700">
                <X className="w-4 h-4 inline mr-1.5" />
                Client will be moved to <strong>Cancelled & Lapsed Clients</strong> if no other active policies remain.
              </div>
            </div>
          )}

          {/* Reminder summary */}
          {(renewal.reminderSent || renewal.questionnaireSent) && (
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs space-y-1">
              <p className="font-semibold text-slate-500 mb-1">Reminder Actions</p>
              {renewal.reminderSent && <p className="text-emerald-600"><Check className="w-3 h-3 inline mr-1" />Reminder sent {renewal.reminderSentAt ? new Date(renewal.reminderSentAt).toLocaleDateString() : ''}</p>}
              {renewal.questionnaireSent && <p className="text-emerald-600"><Check className="w-3 h-3 inline mr-1" />Questionnaire sent {renewal.questionnaireSentAt ? new Date(renewal.questionnaireSentAt).toLocaleDateString() : ''}</p>}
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

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function Renewals() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [renewals, setRenewals]     = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading]       = useState(true);
  const [stats, setStats]           = useState(null);
  const [page, setPage]             = useState(1);
  const [search, setSearch]         = useState('');
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [error, setError]           = useState('');
  const [drawerRenewal, setDrawerRenewal] = useState(null);
  const [producers, setProducers]   = useState([]);
  const [producerFilter, setProducerFilter] = useState('');
  const [migrating, setMigrating]   = useState(false);

  const runMigration = async () => {
    if (!window.confirm('Sync all policy and client statuses from existing renewal records?')) return;
    setMigrating(true);
    try {
      const res = await api.post('/renewals/migrate');
      const r = res.data.results;
      toast.success(`Sync done — ${r.renewed} renewed, ${r.cancelled} cancelled, ${r.clientsSynced} clients synced`);
      fetchRenewals(); fetchStats();
    } catch (err) { toast.error(err.response?.data?.message || 'Sync failed'); }
    finally { setMigrating(false); }
  };

  useEffect(() => {
    if (user?.role === 'admin' || user?.role === 'manager') {
      api.get('/users', { params: { role: 'producer', limit: 100 } })
        .then((r) => setProducers(r.data.data || [])).catch(() => {});
    }
  }, [user]);

  const fetchStats = useCallback(async () => {
    try { const res = await api.get('/renewals/stats'); setStats(res.data); } catch { }
  }, []);

  const fetchRenewals = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20, upcoming: upcomingOnly ? 'true' : undefined, search: search || undefined, producerId: producerFilter || undefined };
      const res = await api.get('/renewals', { params });
      setRenewals(res.data.data);
      setPagination(res.data.pagination);
      setError('');
    } catch (err) { setError(err.response?.data?.message || 'Failed to load renewals.'); }
    finally { setLoading(false); }
  }, [page, upcomingOnly, search, producerFilter]);

  useEffect(() => { fetchStats(); }, [fetchStats]);
  useEffect(() => { fetchRenewals(); }, [fetchRenewals]);

  const handleRenewalUpdate = (updated) => {
    setRenewals((prev) => prev.map((r) => r._id === updated._id ? { ...r, ...updated } : r));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-800">Renewals</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {(user?.role === 'admin' || user?.role === 'manager') && (
            <button onClick={runMigration} disabled={migrating}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700 transition-all disabled:opacity-50">
              {migrating ? 'Syncing…' : '⚙ Sync Statuses'}
            </button>
          )}
          <button
            onClick={() => { setUpcomingOnly(!upcomingOnly); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${upcomingOnly ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'}`}>
            <RefreshCw className="w-3.5 h-3.5 inline mr-1.5" />Upcoming (90d)
          </button>
        </div>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Active Renewals"     value={stats.pending}    color="indigo"  sub="Pending + In Progress" />
          <StatCard label="Expiring in 7 days"  value={stats.expiring7}  color="red"     sub="Immediate action needed" />
          <StatCard label="Expiring in 30 days" value={stats.expiring30} color="amber"   sub="Within next 30 days" />
          <StatCard label="In Progress"         value={stats.inProgress} color="emerald" sub="Renewal underway" />
        </div>
      )}

      {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">{error}</div>}

      <Card>
        {/* Filters */}
        <div className="p-4 flex flex-wrap gap-3 items-center border-b border-slate-100">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search renewal number…" className="input pl-9" />
          </div>
          {(user?.role === 'admin' || user?.role === 'manager') && producers.length > 0 && (
            <select value={producerFilter} onChange={(e) => { setProducerFilter(e.target.value); setPage(1); }} className="input w-auto">
              <option value="">All Producers</option>
              {producers.map((p) => <option key={p._id} value={p._id}>{p.firstName} {p.lastName}</option>)}
            </select>
          )}
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : renewals.length === 0 ? (
          <EmptyState icon={RefreshCw} title="No renewals found"
            message={upcomingOnly ? 'No policies entering 90-day renewal window.' : 'Renewals are created automatically 90 days before policy expiry.'} />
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
                        <button onClick={() => navigate(`/clients/${r.clientId._id}`)} className="text-left hover:text-indigo-600 transition-colors">
                          <p className="font-medium text-sm">{r.clientId.firstName} {r.clientId.lastName}</p>
                          {r.clientId.phone && <p className="text-xs text-slate-400">{r.clientId.phone}</p>}
                        </button>
                      ) : '—'}
                    </td>
                    <td>
                      {r.originalPolicyId ? (
                        <button onClick={() => navigate(`/policies/${r.originalPolicyId._id}`)} className="text-xs font-mono hover:text-indigo-600 transition-colors">
                          {r.originalPolicyId.policyNumber || r.originalPolicyId.policyId}
                        </button>
                      ) : '—'}
                    </td>
                    <td className="text-sm">{r.producerId ? `${r.producerId.firstName} ${r.producerId.lastName}` : '—'}</td>
                    <td className="text-xs font-medium">{new Date(r.expiryDate).toLocaleDateString()}</td>
                    <td><DaysLeftCell r={r} /></td>
                    <td><ReminderButton renewal={r} onUpdate={handleRenewalUpdate} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td>
                      {!['Renewed', 'Done', 'Lapsed', 'Cancelled'].includes(r.status) && (
                        <button onClick={() => setDrawerRenewal(r)} className="btn-outline py-1 px-2 text-xs flex items-center gap-1">
                          Process <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={pagination.page} pages={pagination.pages} total={pagination.total} onChange={setPage} />
          </div>
        )}
      </Card>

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
