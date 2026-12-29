import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import api from '../services/api.js';
import { Card, StatusBadge, EmptyState, Pagination } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';

const STATUSES = ['Pending','In Progress','Done','Lapsed','Cancelled'];

function getDaysLeft(expiryDate) {
  return Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
}

function rowStyle(r) {
  if (r.status === 'Done' || r.status === 'Lapsed' || r.status === 'Cancelled') return '';
  const d = getDaysLeft(r.expiryDate);
  if (d <= 0)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 7)  return 'bg-red-50 hover:bg-red-100';
  if (d <= 30) return 'bg-amber-50 hover:bg-amber-100';
  return 'hover:bg-indigo-50';
}

function DaysLeftCell({ r }) {
  const d = getDaysLeft(r.expiryDate);
  if (r.status === 'Done')      return <span className="text-xs text-emerald-600 font-medium">Done</span>;
  if (r.status === 'Lapsed')    return <span className="text-xs text-red-500 font-medium">Lapsed</span>;
  if (r.status === 'Cancelled') return <span className="text-xs text-gray-400 font-medium">Cancelled</span>;
  if (d <= 0)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><AlertTriangle className="w-3 h-3" /> Expired</span>;
  if (d <= 7)  return <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600"><AlertTriangle className="w-3 h-3" /> {d}d</span>;
  if (d <= 30) return <span className="text-xs font-semibold text-amber-600">{d}d</span>;
  return <span className="text-xs text-slate-600">{d}d</span>;
}

export default function Renewals() {
  const [renewals, setRenewals]   = useState([]);
  const [pagination, setPagination] = useState({ page:1,pages:1,total:0 });
  const [loading, setLoading]     = useState(true);
  const [page, setPage]           = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [updating, setUpdating]   = useState(''); // renewal _id being updated
  const [error, setError]         = useState('');

  const fetchRenewals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/renewals', { params: { page, limit:20, status: statusFilter||undefined } });
      setRenewals(res.data.data);
      setPagination(res.data.pagination);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load renewals.');
    } finally { setLoading(false); }
  }, [page, statusFilter]);

  useEffect(() => { fetchRenewals(); }, [fetchRenewals]);

  const handleUpdate = async (id, patch) => {
    setUpdating(id);
    try {
      const res = await api.patch(`/renewals/${id}`, patch);
      setRenewals((prev) => prev.map((r) => r._id === id ? { ...r, ...res.data.renewal } : r));
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed.');
    } finally { setUpdating(''); }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">Renewals</h1>
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="input w-auto">
          <option value="">All Statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">{error}</div>}

      {/* Legend */}
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-200 inline-block" /> Expired / &lt;7 days</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-200 inline-block" /> &lt;30 days</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-white border border-gray-200 inline-block" /> &gt;30 days</span>
      </div>

      <Card>
        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : renewals.length === 0 ? (
          <EmptyState icon={RefreshCw} title="No renewals found" message="Renewals are created automatically 90 days before policy expiry." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr><th>Renewal #</th><th>Original Policy</th><th>Client</th><th>Producer</th><th>Expiry Date</th><th>Days Left</th><th>Status</th><th>Reminders</th></tr>
              </thead>
              <tbody>
                {renewals.map((r) => (
                  <tr key={r._id} className={`transition-colors ${rowStyle(r)}`}>
                    <td className="font-mono text-xs">{r.renewalNumber}</td>
                    <td className="text-xs">{r.originalPolicyId?.policyNumber || r.originalPolicyId?.policyId || '—'}</td>
                    <td>{r.clientId ? `${r.clientId.firstName} ${r.clientId.lastName}` : '—'}</td>
                    <td>{r.producerId ? `${r.producerId.firstName} ${r.producerId.lastName}` : '—'}</td>
                    <td className="text-xs font-medium">{new Date(r.expiryDate).toLocaleDateString()}</td>
                    <td><DaysLeftCell r={r} /></td>
                    <td>
                      <select
                        value={r.status}
                        disabled={updating === r._id}
                        onChange={(e) => handleUpdate(r._id, { status: e.target.value })}
                        className="input py-1 px-2 text-xs w-32"
                      >
                        {STATUSES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </td>
                    <td>
                      {r.reminders ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={r.reminders.length}
                            value={r.reminders.filter((x) => x.sent).length}
                            disabled={updating === r._id}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              if (!isNaN(val)) handleUpdate(r._id, { remindersSent: val });
                            }}
                            className="input py-1 px-2 text-xs w-12 text-center"
                          />
                          <span className="text-xs text-slate-400">/ {r.reminders.length}</span>
                        </div>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={pagination.page} pages={pagination.pages} total={pagination.total} onChange={setPage} />
          </div>
        )}
      </Card>
    </div>
  );
}
