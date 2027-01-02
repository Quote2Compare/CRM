import { useState, useEffect, useCallback } from 'react';
import {
  Plus, CheckCircle2, Clock, AlertTriangle, ListChecks,
  Calendar, User, Tag, FileText, ChevronDown, X,
  Circle, Pencil, Trash2, Check,
} from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Modal, Input, Select } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';

const STATUSES   = ['Pending', 'In Progress', 'Completed', 'Cancelled'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const TASK_TYPES = ['Follow-up', 'Call', 'Document', 'Meeting', 'Email', 'Other'];

/* ── Priority config ─────────────────────────────────────── */
const PRIORITY_CFG = {
  Low:    { color: 'bg-slate-400',  text: 'text-slate-600',  bg: 'bg-slate-50',  border: 'border-slate-200' },
  Medium: { color: 'bg-blue-400',   text: 'text-blue-700',   bg: 'bg-blue-50',   border: 'border-blue-100'  },
  High:   { color: 'bg-amber-400',  text: 'text-amber-700',  bg: 'bg-amber-50',  border: 'border-amber-100' },
  Urgent: { color: 'bg-red-500',    text: 'text-red-700',    bg: 'bg-red-50',    border: 'border-red-100'   },
};

const STATUS_CFG = {
  Pending:     { dot: 'bg-slate-400', label: 'text-slate-600', bg: 'bg-slate-100' },
  'In Progress':{ dot: 'bg-blue-500', label: 'text-blue-700',  bg: 'bg-blue-100'  },
  Completed:   { dot: 'bg-emerald-500', label: 'text-emerald-700', bg: 'bg-emerald-100' },
  Cancelled:   { dot: 'bg-red-400',  label: 'text-red-600',   bg: 'bg-red-100'   },
  Overdue:     { dot: 'bg-red-500',  label: 'text-red-700',   bg: 'bg-red-100'   },
};

/* ── Helpers ─────────────────────────────────────────────── */
function isOverdue(t) {
  return t.dueDate && new Date(t.dueDate) < new Date() && t.status !== 'Completed' && t.status !== 'Cancelled';
}

function daysUntil(date) {
  const d = Math.ceil((new Date(date) - new Date()) / (1000 * 60 * 60 * 24));
  return d;
}

function formatDue(task) {
  // Completed — show green completed date instead of overdue
  if (task.status === 'Completed') {
    const dateStr = task.completedAt
      ? new Date(task.completedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
      : task.dueDate
        ? new Date(task.dueDate).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
        : null;
    if (!dateStr) return null;
    return { label: `Completed ${dateStr}`, cls: 'text-emerald-600 font-semibold' };
  }
  // Cancelled — no due date indicator
  if (task.status === 'Cancelled') return null;

  const date = task.dueDate;
  if (!date) return null;
  const d = daysUntil(date);
  if (d < 0)   return { label: `${Math.abs(d)}d overdue`, cls: 'text-red-600 font-semibold' };
  if (d === 0) return { label: 'Due today',    cls: 'text-amber-600 font-semibold' };
  if (d === 1) return { label: 'Due tomorrow', cls: 'text-amber-500' };
  return { label: new Date(date).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }), cls: 'text-slate-500' };
}

function initials(user) {
  if (!user) return '?';
  return `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase();
}

/* ── Stat Card ───────────────────────────────────────────── */
function StatCard({ icon: Icon, label, value, color, sub }) {
  const colors = {
    slate:   { bg: 'bg-slate-100',   icon: 'text-slate-500',   val: 'text-slate-800' },
    blue:    { bg: 'bg-blue-100',    icon: 'text-blue-600',    val: 'text-blue-900'  },
    emerald: { bg: 'bg-emerald-100', icon: 'text-emerald-600', val: 'text-emerald-900' },
    red:     { bg: 'bg-red-100',     icon: 'text-red-600',     val: 'text-red-900'   },
  };
  const c = colors[color] || colors.slate;
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${c.bg}`}>
        <Icon className={`w-5 h-5 ${c.icon}`} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500 mb-0.5">{label}</p>
        <p className={`text-2xl font-bold leading-none ${c.val}`}>{value ?? '—'}</p>
        {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
      </div>
    </div>
  );
}

/* ── Task Card ───────────────────────────────────────────── */
function TaskCard({ task, currentUser, onComplete, onPending, onEdit, onDelete }) {
  const p    = PRIORITY_CFG[task.priority] || PRIORITY_CFG.Medium;
  const s    = STATUS_CFG[task.status] || STATUS_CFG.Pending;
  const due  = formatDue(task);
  const over = isOverdue(task);

  const uid            = currentUser._id?.toString() || currentUser._id;
  const isCreator      = task.createdBy?._id?.toString() === uid || task.createdBy?.toString() === uid;
  const isAssignee     = task.assignedTo?._id?.toString() === uid || task.assignedTo?.toString() === uid;
  const isAdminOrMgr   = currentUser.role === 'admin' || currentUser.role === 'manager';
  const canEdit        = isCreator || isAdminOrMgr;

  // Complete ✓ — assignee + admin/manager, only when NOT completed/cancelled
  const showComplete = !['Completed','Cancelled'].includes(task.status) && (isAssignee || isAdminOrMgr);

  // Pending ○ — creator ALWAYS (track), assignee when NOT completed, admin/manager always
  // NOT cancelled in both cases
  const showPending  = task.status !== 'Cancelled' && (
    isCreator ||
    isAdminOrMgr ||
    (isAssignee && task.status !== 'Completed')
  );

  return (
    <div className={`bg-white rounded-2xl border ${over ? 'border-red-200' : 'border-slate-200'} overflow-hidden transition-shadow hover:shadow-md`}>
      {/* Priority strip */}
      <div className={`h-1 w-full ${p.color}`} />

      <div className="p-5">
        {/* Top row: status + priority + actions */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${s.bg} ${s.label}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
              {over ? 'Overdue' : task.status}
            </span>
            <span className={`inline-flex items-center text-xs font-medium px-2.5 py-1 rounded-full ${p.bg} ${p.text} ${p.border} border`}>
              {task.priority}
            </span>
            {task.taskType && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                <Tag className="w-3 h-3" />{task.taskType}
              </span>
            )}
          </div>
          {/* Action buttons */}
          <div className="flex items-center gap-1 shrink-0">
            {/* ✓ Complete — assignee (only before completing) + admin/manager */}
            {showComplete && (
              <button onClick={() => onComplete(task)} title="Mark Complete"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors">
                <Check className="w-4 h-4" />
              </button>
            )}
            {/* ○ Pending — creator always + admin/manager + assignee only before completing */}
            {showPending && (
              <button onClick={() => onPending(task)} title="Move to Pending"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors">
                <Circle className="w-4 h-4" />
              </button>
            )}
            {canEdit && (
              <>
                <button
                  onClick={() => onEdit(task)}
                  title="Edit"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onDelete(task)}
                  title="Delete"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Title */}
        <h3 className={`font-semibold text-slate-900 text-sm leading-snug mb-1 ${task.status === 'Completed' ? 'line-through text-slate-400' : ''}`}>
          {task.title}
        </h3>

        {/* Description */}
        {task.description && (
          <p className="text-xs text-slate-500 leading-relaxed mb-3 line-clamp-2">{task.description}</p>
        )}

        {/* Notes */}
        {task.notes && (
          <div className="flex items-start gap-1.5 mb-3 p-2.5 bg-slate-50 rounded-lg border border-slate-100">
            <FileText className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
            <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">{task.notes}</p>
          </div>
        )}

        {/* Related — lead/client/policy */}
        {(task.leadId || task.clientId || task.policyId) && (
          <div className="flex flex-wrap gap-2 mb-3">
            {task.leadId && (
              <span className="text-xs text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                Lead: {task.leadId.clientName || task.leadId.leadId}
              </span>
            )}
            {task.clientId && (
              <span className="text-xs text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full">
                Client: {task.clientId.firstName} {task.clientId.lastName}
              </span>
            )}
          </div>
        )}

        {/* Footer row */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
          {/* Assigned to */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-[10px] font-bold shrink-0">
              {initials(task.assignedTo)}
            </div>
            <span className="text-xs text-slate-500 truncate">
              {task.assignedTo ? `${task.assignedTo.firstName} ${task.assignedTo.lastName}` : 'Unassigned'}
            </span>
          </div>

          {/* Due date */}
          {due && (
            <div className={`flex items-center gap-1 text-xs shrink-0 ${due.cls}`}>
              {task.status === 'Completed' ? <CheckCircle2 className="w-3 h-3" /> : <Calendar className="w-3 h-3" />}
              {due.label}
            </div>
          )}
        </div>

        {/* Created by (small) */}
        <div className="mt-2 text-[11px] text-slate-400">
          Created by {task.createdBy ? `${task.createdBy.firstName} ${task.createdBy.lastName}` : '—'}
          {task.completedAt && <span className="ml-2">· Completed {new Date(task.completedAt).toLocaleDateString()}</span>}
          {task.proposedDate && <span className="ml-2">· Proposed: {new Date(task.proposedDate).toLocaleDateString()}</span>}
        </div>
        {task.remarks && (
          <div className="mt-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
            <span className="font-medium text-slate-500">Remarks: </span>{task.remarks}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Main Page ───────────────────────────────────────────── */
export default function Tasks() {
  const { user } = useAuth();
  const toast    = useToast();

  const [tasks, setTasks]           = useState([]);
  const [stats, setStats]           = useState({});
  const [loading, setLoading]       = useState(true);
  const [page, setPage]             = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [overdueOnly, setOverdueOnly]   = useState(false);
  const [allUsers, setAllUsers]         = useState([]);

  /* Create / Edit modal */
  const [showModal, setShowModal]   = useState(false);
  const [editTask, setEditTask]     = useState(null);
  const [saving, setSaving]         = useState(false);
  const [formError, setFormError]   = useState('');
  const [form, setForm] = useState({
    title: '', description: '', assignedTo: '', dueDate: '',
    priority: 'Medium', status: 'Pending', taskType: 'Follow-up', notes: '',
  });

  /* Delete confirm */
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting]         = useState(false);

  /* Status change modal */
  const [statusModal, setStatusModal]   = useState(null); // { task, newStatus }
  const [remarks, setRemarks]           = useState('');
  const [proposedDate, setProposedDate] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  /* ── Fetch ────────────────────────────────────────────── */
  const fetchTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/tasks', {
        params: {
          page, limit: 20,
          status:   statusFilter   || undefined,
          priority: priorityFilter || undefined,
          overdue:  overdueOnly    || undefined,
        },
      });
      setTasks(res.data.data);
      setTotalPages(res.data.pagination?.pages || 1);
    } catch { toast.error('Failed to load tasks'); }
    finally { setLoading(false); }
  }, [page, statusFilter, priorityFilter, overdueOnly]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await api.get('/tasks/stats');
      setStats(res.data);
    } catch {}
  }, []);

  useEffect(() => { fetchTasks(); }, [fetchTasks]);
  useEffect(() => { fetchStats(); }, [fetchStats]);
  useEffect(() => {
    api.get('/tasks/users').then((r) => setAllUsers(r.data.users || [])).catch(() => {});
  }, []);

  /* ── Open create modal ────────────────────────────────── */
  const openCreate = () => {
    setEditTask(null);
    setForm({ title: '', description: '', assignedTo: '', dueDate: '', priority: 'Medium', status: 'Pending', taskType: 'Follow-up', notes: '' });
    setFormError('');
    setShowModal(true);
  };

  /* ── Open edit modal ──────────────────────────────────── */
  const openEdit = (task) => {
    setEditTask(task);
    setForm({
      title:       task.title,
      description: task.description || '',
      assignedTo:  task.assignedTo?._id || task.assignedTo || '',
      dueDate:     task.dueDate ? task.dueDate.substring(0, 10) : '',
      priority:    task.priority,
      status:      task.status,
      taskType:    task.taskType || 'Follow-up',
      notes:       task.notes || '',
    });
    setFormError('');
    setShowModal(true);
  };

  /* ── Save (create or edit) ────────────────────────────── */
  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true); setFormError('');
    try {
      const payload = { ...form, assignedTo: form.assignedTo || undefined, dueDate: form.dueDate || undefined };
      if (editTask) {
        await api.put(`/tasks/${editTask._id}`, payload);
        toast.success('Task updated');
      } else {
        await api.post('/tasks', payload);
        toast.success('Task created');
      }
      setShowModal(false);
      fetchTasks(); fetchStats();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save task');
    } finally { setSaving(false); }
  };

  /* ── Complete ─────────────────────────────────────────── */
  const handleComplete = async (task) => {
    setRemarks('');
    setProposedDate('');
    setStatusModal({ task, newStatus: 'Completed' });
  };

  /* ── Pending (re-open) ───────────────────────────────── */
  const handlePending = async (task) => {
    setRemarks('');
    setProposedDate('');
    setStatusModal({ task, newStatus: 'Pending' });
  };

  /* ── Confirm status change with remarks ──────────────── */
  const handleStatusChange = async () => {
    if (!statusModal) return;

    // Validate — remark mandatory for both
    if (!remarks.trim()) {
      setStatusSaving(true); // trigger error display
      setTimeout(() => setStatusSaving(false), 100);
      return;
    }
    // Proposed date mandatory for Pending
    if (statusModal.newStatus === 'Pending' && !proposedDate) {
      setStatusSaving(true);
      setTimeout(() => setStatusSaving(false), 100);
      return;
    }

    setStatusSaving(true);
    try {
      await api.put(`/tasks/${statusModal.task._id}`, {
        status:       statusModal.newStatus,
        remarks:      remarks,
        proposedDate: proposedDate || undefined,
      });
      toast.success(statusModal.newStatus === 'Completed' ? 'Task completed' : 'Task moved to pending');
      setStatusModal(null);
      setRemarks('');
      setProposedDate('');
      fetchTasks(); fetchStats();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update task');
    } finally { setStatusSaving(false); }
  };

  /* ── Delete ───────────────────────────────────────────── */
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/tasks/${deleteTarget._id}`);
      toast.success('Task deleted');
      setDeleteTarget(null);
      fetchTasks(); fetchStats();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete task');
    } finally { setDeleting(false); }
  };

  /* ── Render ───────────────────────────────────────────── */
  return (
    <div className="space-y-6 pb-10">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Tasks</h1>
          <p className="text-sm text-slate-500 mt-0.5">Track follow-ups, calls and deadlines</p>
        </div>
        <button onClick={openCreate} className="btn-primary flex items-center gap-2">
          <Plus className="w-4 h-4" /> New Task
        </button>
      </div>

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={ListChecks} label="Total Tasks"  value={((stats.pending||0)+(stats.inProgress||0)+(stats.completed||0))} color="slate" />
        <StatCard icon={Circle}     label="Pending"      value={stats.pending}   color="blue"    sub={stats.inProgress ? `${stats.inProgress} in progress` : null} />
        <StatCard icon={AlertTriangle} label="Overdue"   value={stats.overdue}   color="red"     sub="Past due date" />
        <StatCard icon={CheckCircle2}  label="Completed" value={stats.completed} color="emerald" />
      </div>

      {/* ── Filters ── */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Status pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {['', ...STATUSES].map((s) => (
              <button key={s}
                onClick={() => { setStatusFilter(s); setPage(1); }}
                className={`text-xs font-medium px-3 py-1.5 rounded-full transition-colors ${
                  statusFilter === s
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}>
                {s || 'All'}
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-slate-200 hidden sm:block" />

          {/* Priority filter */}
          <select value={priorityFilter} onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
            className="text-xs border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-slate-600 outline-none focus:border-indigo-400">
            <option value="">All Priorities</option>
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </select>

          {/* Overdue toggle */}
          <button
            onClick={() => { setOverdueOnly((v) => !v); setPage(1); }}
            className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full transition-colors ${
              overdueOnly ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}>
            <AlertTriangle className="w-3.5 h-3.5" /> Overdue only
          </button>
        </div>
      </div>

      {/* ── Task grid ── */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-slate-200 p-5 animate-pulse">
              <div className="h-1 bg-slate-100 rounded mb-4" />
              <div className="h-4 bg-slate-100 rounded w-3/4 mb-2" />
              <div className="h-3 bg-slate-100 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center">
          <div className="w-14 h-14 bg-indigo-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ListChecks className="w-7 h-7 text-indigo-400" />
          </div>
          <p className="font-semibold text-slate-700 mb-1">No tasks found</p>
          <p className="text-sm text-slate-400 mb-4">Create your first task to start tracking work</p>
          <button onClick={openCreate} className="btn-primary">
            <Plus className="w-4 h-4" /> New Task
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {tasks.map((t) => (
              <TaskCard
                key={t._id}
                task={t}
                currentUser={user}
                onComplete={handleComplete}
                onPending={handlePending}
                onEdit={openEdit}
                onDelete={(t) => setDeleteTarget(t)}
              />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
                className="btn-outline py-1.5 px-3 text-sm disabled:opacity-40">Prev</button>
              <span className="text-sm text-slate-500">Page {page} of {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}
                className="btn-outline py-1.5 px-3 text-sm disabled:opacity-40">Next</button>
            </div>
          )}
        </>
      )}

      {/* ── Create / Edit Modal ── */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editTask ? 'Edit Task' : 'New Task'} size="lg">
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">{formError}</div>
          )}

          <Input label="Title *" required value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Follow up with client about renewal" />

          <div>
            <label className="label">Description</label>
            <textarea value={form.description} rows={2}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input resize-none" placeholder="Optional details…" />
          </div>

          {/* Task type pills */}
          <div>
            <label className="label">Task Type</label>
            <div className="flex flex-wrap gap-2">
              {TASK_TYPES.map((t) => (
                <button key={t} type="button"
                  onClick={() => setForm({ ...form, taskType: t })}
                  className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                    form.taskType === t
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                  }`}>
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Priority pills */}
          <div>
            <label className="label">Priority</label>
            <div className="flex gap-2">
              {PRIORITIES.map((p) => {
                const cfg = PRIORITY_CFG[p];
                return (
                  <button key={p} type="button"
                    onClick={() => setForm({ ...form, priority: p })}
                    className={`flex-1 text-xs font-semibold py-2 rounded-xl border-2 transition-all ${
                      form.priority === p
                        ? `${cfg.bg} ${cfg.text} ${cfg.border} border-current`
                        : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                    }`}>
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Assign to — all users */}
            <div>
              <label className="label">Assign To</label>
              <select value={form.assignedTo}
                onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
                className="input">
                <option value="">Assign to myself</option>
                {allUsers.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.firstName} {u.lastName} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <Input label="Due Date" type="date" value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </div>

          {editTask && (
            <Select label="Status" value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </Select>
          )}

          <div>
            <label className="label">Notes</label>
            <textarea value={form.notes} rows={3}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="input resize-none" placeholder="Any additional notes…" />
          </div>

          <div className="flex gap-3 justify-end pt-1">
            <button type="button" onClick={() => setShowModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : editTask ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── Delete Confirm Modal ── */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete Task">
        <p className="text-sm text-slate-600 mb-5">
          Are you sure you want to delete <strong>"{deleteTarget?.title}"</strong>? This cannot be undone.
        </p>
        <div className="flex gap-3 justify-end">
          <button onClick={() => setDeleteTarget(null)} className="btn-secondary">Cancel</button>
          <button onClick={handleDelete} disabled={deleting}
            className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60">
            {deleting ? 'Deleting…' : 'Delete Task'}
          </button>
        </div>
      </Modal>

      {/* ── Status Change Modal (Complete / Pending) ── */}
      <Modal
        open={!!statusModal}
        onClose={() => setStatusModal(null)}
        title={statusModal?.newStatus === 'Completed' ? '✓ Mark as Completed' : '○ Move to Pending'}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Task: <strong>{statusModal?.task?.title}</strong>
          </p>

          {/* Remark — mandatory for both */}
          <div>
            <label className="label">
              {statusModal?.newStatus === 'Completed' ? 'Completion Remarks *' : 'Reason / Remarks *'}
            </label>
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              rows={3}
              className={`input resize-none ${!remarks.trim() && statusSaving ? 'border-red-400' : ''}`}
              placeholder={statusModal?.newStatus === 'Completed'
                ? 'Describe what was done…'
                : 'Why is this being moved to pending?'}
            />
            {!remarks.trim() && statusSaving && (
              <p className="text-xs text-red-600 mt-1">Remark is required.</p>
            )}
          </div>

          {/* Proposed Date — required for Pending */}
          {statusModal?.newStatus === 'Pending' && (
            <div>
              <label className="label">Proposed Completion Date *</label>
              <input
                type="date"
                value={proposedDate}
                min={new Date().toISOString().split('T')[0]}
                onChange={(e) => setProposedDate(e.target.value)}
                className={`input ${!proposedDate && statusSaving ? 'border-red-400' : ''}`}
              />
              {!proposedDate && statusSaving && (
                <p className="text-xs text-red-600 mt-1">Proposed date is required.</p>
              )}
              <p className="text-xs text-slate-400 mt-1">When do you plan to complete this task?</p>
            </div>
          )}

          <div className="flex gap-3 justify-end pt-1">
            <button onClick={() => { setStatusModal(null); setRemarks(''); setProposedDate(''); }} className="btn-secondary">Cancel</button>
            <button
              onClick={handleStatusChange}
              disabled={statusSaving}
              className={`${statusModal?.newStatus === 'Completed'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-amber-500 hover:bg-amber-600'
              } text-white px-5 py-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60`}
            >
              {statusSaving ? 'Saving…' : statusModal?.newStatus === 'Completed' ? 'Mark Complete' : 'Move to Pending'}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
