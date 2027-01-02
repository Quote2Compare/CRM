import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserX, Search, RefreshCw, AlertTriangle, XCircle, Eye } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, EmptyState, Pagination } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';

const TABS = [
  { key: '',          label: 'All',       color: 'slate' },
  { key: 'Cancelled', label: 'Cancelled', color: 'red' },
  { key: 'Lapsed',    label: 'Lapsed',    color: 'amber' },
];

function StatusPill({ status }) {
  if (status === 'Cancelled') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700">
        <XCircle className="w-3 h-3" /> Cancelled
      </span>
    );
  }
  if (status === 'Lapsed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">
        <AlertTriangle className="w-3 h-3" /> Lapsed
      </span>
    );
  }
  return <span className="text-slate-400 text-xs">{status}</span>;
}

export default function CancelledLapsedClients() {
  const navigate  = useNavigate();
  const { user }  = useAuth();
  const toast     = useToast();

  const [rows, setRows]           = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading]     = useState(true);
  const [tab, setTab]             = useState('');          // '' | 'Cancelled' | 'Lapsed'
  const [search, setSearch]       = useState('');
  const [page, setPage]           = useState(1);
  const [producers, setProducers] = useState([]);
  const [producerFilter, setProducerFilter] = useState('');
  const [reactivating, setReactivating]     = useState('');
  const [error, setError]         = useState('');

  useEffect(() => {
    if (user?.role === 'admin' || user?.role === 'manager') {
      api.get('/users', { params: { role: 'producer', limit: 100 } })
        .then((r) => setProducers(r.data.data || []))
        .catch(() => {});
    }
  }, [user]);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        limit: 20,
        status:     tab        || undefined,
        search:     search     || undefined,
        producerId: producerFilter || undefined,
      };
      const res = await api.get('/clients/cancelled-lapsed', { params });
      setRows(res.data.data);
      setPagination(res.data.pagination);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load data.');
    } finally { setLoading(false); }
  }, [page, tab, search, producerFilter]);

  useEffect(() => { fetchRows(); }, [fetchRows]);

  const handleReactivate = async (clientId, name) => {
    if (!window.confirm(`Reactivate ${name}? This will move them back to Active Clients.`)) return;
    setReactivating(clientId);
    try {
      await api.post(`/clients/${clientId}/reactivate`);
      toast.success(`${name} reactivated successfully`);
      fetchRows();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Reactivation failed');
    } finally { setReactivating(''); }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Cancelled &amp; Lapsed Clients</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Clients whose policies were cancelled or lapsed without renewal.
            Historical records are preserved.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-slate-100 rounded-xl w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setPage(1); }}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${
              tab === t.key
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">{error}</div>
      )}

      <Card>
        {/* Filters */}
        <div className="p-4 flex flex-wrap gap-3 items-center border-b border-slate-100">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search by name, email, phone…"
              className="input pl-9"
            />
          </div>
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

        {loading ? (
          <TableSkeleton rows={6} cols={9} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={UserX}
            title="No cancelled or lapsed clients"
            message="When a policy lapses or is cancelled, the client will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Client Name</th>
                  <th>Contact</th>
                  <th>Producer</th>
                  <th>Insurer</th>
                  <th>Policy #</th>
                  <th>Prev. Effective</th>
                  <th>Expiry Date</th>
                  <th>Status</th>
                  <th>Reason</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ client, policy, renewal }) => {
                  const fullName = `${client.firstName} ${client.lastName || ''}`.trim();
                  const reason = renewal?.cancellationReason || renewal?.lapseReason || policy?.notes || '—';
                  return (
                    <tr key={client._id} className="hover:bg-slate-50 transition-colors">
                      {/* Client name */}
                      <td>
                        <button
                          onClick={() => navigate(`/clients/${client._id}`)}
                          className="text-left group"
                        >
                          <p className="font-medium text-slate-800 group-hover:text-indigo-600 transition-colors">
                            {client.businessName || fullName}
                          </p>
                          {client.businessName && (
                            <p className="text-xs text-slate-400">{fullName}</p>
                          )}
                        </button>
                      </td>
                      {/* Contact */}
                      <td>
                        <p className="text-sm">{client.email || <span className="text-slate-400">—</span>}</p>
                        <p className="text-xs text-slate-400">{client.phone || ''}</p>
                      </td>
                      {/* Producer */}
                      <td className="text-sm">
                        {client.ownerProducerId
                          ? `${client.ownerProducerId.firstName} ${client.ownerProducerId.lastName}`
                          : <span className="text-slate-400">—</span>}
                      </td>
                      {/* Insurer */}
                      <td className="text-sm">
                        {policy?.insurer || <span className="text-slate-400">—</span>}
                      </td>
                      {/* Policy # */}
                      <td>
                        {policy ? (
                          <button
                            onClick={() => navigate(`/policies/${policy._id}`)}
                            className="font-mono text-xs hover:text-indigo-600 transition-colors"
                          >
                            {policy.policyNumber || '—'}
                          </button>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                      {/* Prev effective */}
                      <td className="text-xs text-slate-600">
                        {policy?.effectiveDate
                          ? new Date(policy.effectiveDate).toLocaleDateString()
                          : <span className="text-slate-400">—</span>}
                      </td>
                      {/* Expiry */}
                      <td className="text-xs text-slate-600">
                        {policy?.expiryDate
                          ? new Date(policy.expiryDate).toLocaleDateString()
                          : <span className="text-slate-400">—</span>}
                      </td>
                      {/* Status */}
                      <td>
                        <StatusPill status={client.clientStatus} />
                      </td>
                      {/* Reason */}
                      <td className="max-w-xs">
                        <p className="text-xs text-slate-500 truncate" title={reason}>
                          {reason}
                        </p>
                      </td>
                      {/* Actions */}
                      <td>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => navigate(`/clients/${client._id}`)}
                            className="btn-outline py-1 px-2 text-xs"
                            title="View client"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleReactivate(client._id, fullName)}
                            disabled={reactivating === client._id}
                            className="py-1 px-2 rounded-lg text-xs font-semibold border border-emerald-300 text-emerald-700 hover:bg-emerald-50 transition-colors disabled:opacity-50"
                            title="Reactivate client"
                          >
                            <RefreshCw className="w-3.5 h-3.5 inline mr-1" />
                            Reactivate
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
    </div>
  );
}
