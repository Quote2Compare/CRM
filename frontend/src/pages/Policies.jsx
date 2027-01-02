import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Eye, CheckCircle, XCircle, FileText, AlertTriangle } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, StatusBadge, EmptyState, Pagination, Modal, Input } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';

const POLICY_STATUSES = [
  'Draft','Policy Issuance Pending','Active','Expiring Soon',
  'Renewal Pending','Renewed','Cancelled','Expired','Not Taken Up',
];

function formatClientName(firstName, lastName) {
  const last = (lastName || '').trim();
  if (!last || last === '.') return (firstName || '').trim();
  return `${(firstName || '').trim()} ${last}`.trim();
}

export default function Policies() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast    = useToast();
  const [policies, setPolicies]     = useState([]);
  const [pagination, setPagination] = useState({ page:1, pages:1, total:0 });
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage]             = useState(1);
  const [actionError, setActionError]   = useState('');

  // Issue confirm modal
  const [issueTarget, setIssueTarget] = useState(null);
  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  const fetchPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/policies', {
        params: { page, limit:20, search: search||undefined, policyStatus: statusFilter||undefined },
      });
      setPolicies(res.data.data);
      setPagination(res.data.pagination);
    } catch {} finally { setLoading(false); }
  }, [page, search, statusFilter]);

  useEffect(() => { fetchPolicies(); }, [fetchPolicies]);

  const handleIssue = async () => {
    if (!issueTarget) return;
    setActionError('');
    try {
      await api.post(`/policies/${issueTarget._id}/issue`);
      setIssueTarget(null);
      toast.success('Policy issued successfully');
      fetchPolicies();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to issue policy');
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setActionError('');
    try {
      await api.post(`/policies/${cancelTarget._id}/cancel`, { cancellationReason: cancelReason });
      setCancelTarget(null);
      setCancelReason('');
      toast.success('Policy cancelled');
      fetchPolicies();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to cancel policy');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="page-title">Policies</h1>
        {user?.role === 'manager' && (
          <button onClick={() => navigate('/policies/register')} className="btn-primary">
            <Plus className="w-4 h-4" /> Register Policy
          </button>
        )}
      </div>

      {actionError && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />{actionError}
          <button className="ml-auto text-red-400 hover:text-red-600" onClick={() => setActionError('')}>×</button>
        </div>
      )}

      <Card>
        <div className="p-4 flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search policy number, reference…" className="input pl-9" />
          </div>
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="input w-auto">
            <option value="">All Statuses</option>
            {POLICY_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={10} />
        ) : policies.length === 0 ? (
          <EmptyState icon={FileText} title="No policies found"
            action={user?.role === 'manager' ? <button onClick={() => navigate('/policies/register')} className="btn-primary">Register Policy</button> : null} />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr><th>Policy #</th><th>Acturis Ref</th><th>Client</th><th>Insurer</th><th>Type</th><th>Bill Type</th><th>Status</th><th>Effective</th><th>Expiry</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {policies.map((p) => {
                  const daysLeft = p.expiryDate ? Math.ceil((new Date(p.expiryDate) - new Date()) / (1000*60*60*24)) : null;
                  const rowCls =
                    p.policyStatus === 'Expired'       ? 'bg-red-50 hover:bg-red-100' :
                    p.policyStatus === 'Expiring Soon' ? 'bg-amber-50 hover:bg-amber-100' :
                    (daysLeft !== null && daysLeft <= 7 && p.policyStatus === 'Active') ? 'bg-red-50 hover:bg-red-100' :
                    (daysLeft !== null && daysLeft <= 30 && p.policyStatus === 'Active') ? 'bg-amber-50 hover:bg-amber-100' :
                    'hover:bg-indigo-50';
                  return (
                  <tr key={p._id} className={`transition-colors ${rowCls}`}>
                    <td><span className="font-mono text-xs font-semibold text-gray-700">{p.policyNumber || <span className="text-gray-400 font-normal">{p.policyId}</span>}</span></td>
                    <td className="text-xs text-gray-500">{p.applicationReference || '—'}</td>
                    <td className="font-medium">{p.clientId ? formatClientName(p.clientId.firstName, p.clientId.lastName) : '—'}</td>
                    <td>{p.insurerId?.companyName || '—'}</td>
                    <td className="text-xs">{p.insuranceCategory || '—'}</td>
                    <td>{p.billType ? <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${p.billType==='Direct Bill'?'bg-blue-50 text-blue-700':'bg-purple-50 text-purple-700'}`}>{p.billType}</span> : '—'}</td>
                    <td><StatusBadge status={p.policyStatus} /></td>
                    <td className="text-xs">{p.effectiveDate ? new Date(p.effectiveDate).toLocaleDateString() : '—'}</td>
                    <td className="text-xs">{p.expiryDate ? new Date(p.expiryDate).toLocaleDateString() : '—'}</td>
                    <td>
                      <div className="flex gap-1">
                        <button onClick={() => navigate(`/policies/${p._id}`)} className="btn-outline py-1 px-2 text-xs" title="View"><Eye className="w-3.5 h-3.5" /></button>
                        {p.policyStatus === 'Policy Issuance Pending' && user?.role === 'manager' && (
                          <button onClick={() => { setActionError(''); setIssueTarget(p); }} className="btn-success py-1 px-2 text-xs" title="Issue"><CheckCircle className="w-3.5 h-3.5" /></button>
                        )}
                        {['Active','Policy Issuance Pending','Draft'].includes(p.policyStatus) && user?.role === 'manager' && (
                          <button onClick={() => { setActionError(''); setCancelReason(''); setCancelTarget(p); }} className="btn-danger py-1 px-2 text-xs" title="Cancel"><XCircle className="w-3.5 h-3.5" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            <Pagination page={pagination.page} pages={pagination.pages} total={pagination.total} onChange={setPage} />
          </div>
        )}
      </Card>

      {/* Issue confirmation modal */}
      <Modal open={!!issueTarget} onClose={() => setIssueTarget(null)} title="Issue Policy" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Issue policy <strong className="font-mono">{issueTarget?.policyNumber}</strong> for{' '}
            <strong>{issueTarget?.clientId ? formatClientName(issueTarget.clientId.firstName, issueTarget.clientId.lastName) : '—'}</strong>?
            <br/><span className="text-xs text-gray-400 mt-1 block">Status will change to Active.</span>
          </p>
          {actionError && <p className="text-sm text-red-600">{actionError}</p>}
          <div className="flex gap-3 justify-end">
            <button onClick={() => setIssueTarget(null)} className="btn-secondary">Cancel</button>
            <button onClick={handleIssue} className="btn-success">Issue Policy</button>
          </div>
        </div>
      </Modal>

      {/* Cancel modal */}
      <Modal open={!!cancelTarget} onClose={() => setCancelTarget(null)} title="Cancel Policy" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Cancel policy <strong className="font-mono">{cancelTarget?.policyNumber || cancelTarget?.policyId}</strong>? This cannot be undone.
          </p>
          <Input label="Cancellation Reason (optional)" value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Client requested cancellation" />
          {actionError && <p className="text-sm text-red-600">{actionError}</p>}
          <div className="flex gap-3 justify-end">
            <button onClick={() => setCancelTarget(null)} className="btn-secondary">Back</button>
            <button onClick={handleCancel} className="btn-danger">Confirm Cancel</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
