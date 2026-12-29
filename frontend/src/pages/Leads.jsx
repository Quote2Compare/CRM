import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Eye, Trophy, ThumbsDown, Columns, Target, Archive, ArchiveRestore } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, StatusBadge, EmptyState, Pagination } from '../components/ui.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/Toast.jsx';
import NewLeadDrawer from '../components/NewLeadDrawer.jsx';
import WonLostModal from '../components/WonLostModal.jsx';

const STATUSES   = ['New','Contacted','Info Gathered','Quote Request Sent','Quote Presented','Abended','Won','Lost','On Hold'];
const PRIORITIES = ['Low','Medium','High','Urgent'];

/* ── Inline Status Dropdown ──────────────────────────────── */
const STATUS_COLORS = {
  New: 'bg-blue-100 text-blue-700', Contacted: 'bg-gray-100 text-gray-600',
  'Info Gathered': 'bg-purple-100 text-purple-700',
  'Quote Request Sent': 'bg-amber-100 text-amber-700',
  'Quote Presented': 'bg-orange-100 text-orange-700',
  Abended: 'bg-red-100 text-red-700',
  Won: 'bg-emerald-100 text-emerald-700',
  Lost: 'bg-red-100 text-red-700', 'On Hold': 'bg-gray-100 text-gray-500',
};

function InlineStatusSelect({ lead, onUpdate }) {
  const [busy, setBusy] = useState(false);
  const color = STATUS_COLORS[lead.leadStatus] || 'bg-gray-100 text-gray-600';
  const isLocked = lead.leadStatus === 'Won' || lead.leadStatus === 'Lost';

  const handleChange = async (e) => {
    const newStatus = e.target.value;
    if (newStatus === lead.leadStatus || isLocked) return;
    setBusy(true);
    try {
      await api.patch(`/leads/${lead._id}/status`, { leadStatus: newStatus });
      onUpdate(lead._id, 'leadStatus', newStatus);
    } catch { /* silently ignore */ } finally { setBusy(false); }
  };

  return (
    <div className="relative inline-flex">
      <select
        value={lead.leadStatus}
        onChange={handleChange}
        disabled={busy || isLocked}
        className={`text-xs font-semibold rounded-full px-2.5 py-0.5 pr-5 border-0 outline-none
                    appearance-none cursor-pointer transition-colors
                    disabled:cursor-default disabled:opacity-80 ${color}`}
        style={{ backgroundImage: isLocked ? 'none' : undefined }}
        onClick={(e) => e.stopPropagation()}
      >
        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      {!isLocked && (
        <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px]">▾</span>
      )}
    </div>
  );
}

/* ── Inline Priority Dropdown ────────────────────────────── */
const PRIORITY_COLORS = {
  Low: 'bg-slate-100 text-slate-500',
  Medium: 'bg-blue-100 text-blue-700',
  High: 'bg-amber-100 text-amber-700',
  Urgent: 'bg-red-100 text-red-700',
};

function InlinePrioritySelect({ lead, onUpdate }) {
  const [busy, setBusy] = useState(false);
  const color = PRIORITY_COLORS[lead.priority] || PRIORITY_COLORS.Medium;

  const handleChange = async (e) => {
    const newPriority = e.target.value;
    if (newPriority === lead.priority) return;
    setBusy(true);
    try {
      await api.patch(`/leads/${lead._id}/priority`, { priority: newPriority });
      onUpdate(lead._id, 'priority', newPriority);
    } catch { /* silently ignore */ } finally { setBusy(false); }
  };

  return (
    <div className="relative inline-flex">
      <select
        value={lead.priority}
        onChange={handleChange}
        disabled={busy}
        className={`text-xs font-semibold rounded-full px-2.5 py-0.5 pr-5 border-0 outline-none
                    appearance-none cursor-pointer transition-colors
                    disabled:opacity-70 ${color}`}
        onClick={(e) => e.stopPropagation()}
      >
        {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px]">▾</span>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN LEADS PAGE
═══════════════════════════════════════════════════════════ */
export default function Leads() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast    = useToast();
  const [leads, setLeads]           = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage]             = useState(1);
  const [showQuickLead, setShowQuickLead] = useState(false);
  const [showArchived, setShowArchived]   = useState(false);
  const [wonNotice, setWonNotice]   = useState({ show: false, clientName: '', clientId: '', leadId: '' });
  const [wonLostModal, setWonLostModal]   = useState({ open: false, type: 'won', lead: null });
  const [wonLostLoading, setWonLostLoading] = useState(false);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/leads', { params: { page, limit: 20, search: search || undefined, leadStatus: statusFilter || undefined, archived: showArchived ? 'true' : undefined } });
      setLeads(res.data.data);
      setPagination(res.data.pagination);
    } catch { } finally { setLoading(false); }
  }, [page, search, statusFilter, showArchived]);

  useEffect(() => { fetchLeads(); }, [fetchLeads]);

  // Optimistic local update — avoids full refetch after inline edit
  const handleInlineUpdate = (id, field, value) => {
    setLeads((prev) => prev.map((l) => l._id === id ? { ...l, [field]: value } : l));
  };

  const handleMarkWon  = (lead) => setWonLostModal({ open: true, type: 'won',  lead });
  const handleMarkLost = (lead) => setWonLostModal({ open: true, type: 'lost', lead });

  const handleWonLostConfirm = async (payload) => {
    const { lead, type } = wonLostModal;
    setWonLostLoading(true);
    try {
      if (type === 'won') {
        const res = await api.post(`/leads/${lead._id}/won`, payload);
        setWonLostModal({ open: false, type: 'won', lead: null });
        if (res.data.clientCreated) {
          setWonNotice({ show: true, clientName: res.data.client?.firstName + ' ' + res.data.client?.lastName, clientId: res.data.client?._id, leadId: lead._id });
        } else {
          navigate(`/policies/register/${lead._id}`);
        }
      } else {
        await api.post(`/leads/${lead._id}/lost`, payload);
        setWonLostModal({ open: false, type: 'lost', lead: null });
        fetchLeads();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || `Failed to mark ${type}`);
    } finally { setWonLostLoading(false); }
  };

  /* ── Archive handler ────────────────────────────────── */
  const handleArchive = async (lead) => {
    try {
      await api.patch(`/leads/${lead._id}/archive`);
      toast.success(lead.isArchived ? 'Lead unarchived' : 'Lead archived');
      fetchLeads();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update lead');
    }
  };

  /* ── Resolve display owner ───────────────────────────── */
  const getOwnerDisplay = (l) => {
    // Producer-created lead: show assigned producer as owner
    if (l.assignedProducer) {
      return `${l.assignedProducer.firstName} ${l.assignedProducer.lastName}`;
    }
    // Admin-created, unassigned: show createdBy
    if (l.createdBy) {
      const role = l.createdBy.role ? ` (${l.createdBy.role})` : '';
      return `${l.createdBy.firstName} ${l.createdBy.lastName}${role}`;
    }
    return '—';
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">Leads</h1>
        <div className="flex gap-2">
          <button onClick={() => navigate('/leads/kanban')} className="btn-outline"><Columns className="w-4 h-4" /> Pipeline</button>
          <button
            onClick={() => { setShowArchived((v) => !v); setPage(1); }}
            className={showArchived ? 'btn-primary' : 'btn-outline'}
            title={showArchived ? 'Showing archived' : 'Show archived leads'}
          >
            <Archive className="w-4 h-4" /> {showArchived ? 'Archived' : 'Archived'}
          </button>
          {user.role !== 'manager' && !showArchived && (
            <button onClick={() => setShowQuickLead(true)} className="btn-primary"><Plus className="w-4 h-4" /> New Lead</button>
          )}
        </div>
      </div>

      <Card>
        <div className="p-4 flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search leads…" className="input pl-9" />
          </div>
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="input w-auto">
            <option value="">All Statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>

        {loading ? (
          <TableSkeleton rows={8} cols={8} />
        ) : leads.length === 0 ? (
          <EmptyState icon={Target} title="No leads found" message="Start by creating a new lead."
            action={user.role !== 'manager' ? <button onClick={() => setShowQuickLead(true)} className="btn-primary">New Lead</button> : null} />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Lead ID</th>
                  <th>Business / Insured's Name</th>
                  <th>Insurance</th>
                  <th>Premium</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Producer</th>
                  <th>Owner</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l._id} className="hover:bg-slate-50">
                    <td><span className="font-mono text-xs text-slate-500">{l.leadId}</span></td>
                    <td>
                      <div>
                        <p className="font-medium text-sm">{l.clientName}</p>
                        {l.insuranceType && <p className="text-xs text-slate-400">{l.insuranceType}</p>}
                      </div>
                    </td>
                    <td className="text-xs text-slate-500">{l.leadSource || '—'}</td>
                    <td className="text-xs">{l.expectedPremium ? `${l.currency} ${l.expectedPremium.toLocaleString()}` : '—'}</td>

                    {/* ── Inline Priority ── */}
                    <td>
                      <InlinePrioritySelect lead={l} onUpdate={handleInlineUpdate} />
                    </td>

                    {/* ── Inline Status ── */}
                    <td>
                      <InlineStatusSelect lead={l} onUpdate={handleInlineUpdate} />
                    </td>

                    {/* ── Producer ── */}
                    <td>
                      <span className="text-xs text-slate-600">
                        {l.assignedProducer
                          ? `${l.assignedProducer.firstName} ${l.assignedProducer.lastName}`
                          : <span className="text-slate-300">—</span>}
                      </span>
                    </td>

                    {/* ── Owner (createdBy) ── */}
                    <td>
                      <span className="text-xs text-slate-600">{getOwnerDisplay(l)}</span>
                    </td>

                    <td>
                      <div className="flex items-center gap-1">
                        <button onClick={() => navigate(`/leads/${l._id}`)} className="btn-outline py-1 px-2 text-xs" title="View">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {!showArchived && l.leadStatus !== 'Won' && l.leadStatus !== 'Lost' && (
                          <>
                            <button onClick={() => handleMarkWon(l)}  className="btn-success py-1 px-2 text-xs" title="Mark Won"><Trophy className="w-3.5 h-3.5" /></button>
                            <button onClick={() => handleMarkLost(l)} className="btn-danger  py-1 px-2 text-xs" title="Mark Lost"><ThumbsDown className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                        <button
                          onClick={() => handleArchive(l)}
                          className="btn-outline py-1 px-2 text-xs"
                          title={l.isArchived ? 'Unarchive' : 'Archive'}
                        >
                          {l.isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={pagination.page} pages={pagination.pages} total={pagination.total} onChange={setPage} />
          </div>
        )}
      </Card>

      <NewLeadDrawer open={showQuickLead} onClose={() => { setShowQuickLead(false); fetchLeads(); }} loggedInUser={user} />

      <WonLostModal
        open={wonLostModal.open}
        type={wonLostModal.type}
        leadName={wonLostModal.lead?.clientName}
        producerId={wonLostModal.lead?.assignedProducer?._id || wonLostModal.lead?.assignedProducer}
        onClose={() => setWonLostModal({ open: false, type: 'won', lead: null })}
        onConfirm={handleWonLostConfirm}
        loading={wonLostLoading}
      />

      {/* Won Notice */}
      {wonNotice.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 px-6 py-5 text-white text-center">
              <div className="w-14 h-14 rounded-full bg-white/20 flex items-center justify-center mx-auto mb-3">
                <svg className="w-7 h-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h3 className="text-lg font-bold">Lead Marked Won!</h3>
              <p className="text-emerald-100 text-sm mt-1">Client automatically added to CRM</p>
            </div>
            <div className="px-6 py-5">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 mb-5">
                <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {wonNotice.clientName?.charAt(0) || 'C'}
                </div>
                <div>
                  <p className="font-semibold text-gray-900 text-sm">{wonNotice.clientName}</p>
                  <p className="text-xs text-emerald-700">New client record created automatically</p>
                </div>
              </div>
              <p className="text-sm text-gray-500 text-center mb-5">What would you like to do next?</p>
              <div className="space-y-2">
                <button onClick={() => { setWonNotice({ show: false }); navigate(`/policies/register/${wonNotice.leadId}`); }}
                  className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm transition-colors">
                  Register Policy
                </button>
                <button onClick={() => { setWonNotice({ show: false }); navigate(`/clients/${wonNotice.clientId}`); }}
                  className="w-full py-3 rounded-xl border-2 border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold text-sm transition-colors">
                  View Client Profile
                </button>
                <button onClick={() => { setWonNotice({ show: false }); fetchLeads(); }}
                  className="w-full py-2 text-sm text-gray-400 hover:text-gray-600 transition-colors">
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
