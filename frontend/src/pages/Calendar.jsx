import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Plus, X, MapPin, Clock, User, Link2,
  FileText, RefreshCw, CheckSquare, Calendar as CalIcon, Edit2, Trash2,
  AlignLeft, Users, Bell,
} from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

// ─── Constants ────────────────────────────────────────────────────────────────

const DAYS   = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const EVENT_TYPES = ['Meeting','Call','Follow-up','Policy Review','Client Visit','Internal','Renewal','Other'];

const KIND_META = {
  event:   { label: 'Meeting/Event', dot: 'bg-indigo-500' },
  task:    { label: 'Task',          dot: 'bg-amber-500'  },
  renewal: { label: 'Renewal',       dot: 'bg-red-500'    },
  policy:  { label: 'Policy',        dot: 'bg-purple-500' },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isSameDay(a, b) {
  const da = new Date(a), db = new Date(b);
  return da.getFullYear() === db.getFullYear() &&
         da.getMonth()    === db.getMonth()    &&
         da.getDate()     === db.getDate();
}

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function addMonths(d, n) {
  const r = new Date(d);
  r.setMonth(r.getMonth() + n);
  return r;
}

function addDays(d, n) {
  const r = new Date(d); r.setDate(r.getDate() + n); return r;
}

function startOfWeek(d) {
  const r = new Date(d); r.setDate(r.getDate() - r.getDay()); r.setHours(0,0,0,0); return r;
}

function fmtDate(d) {
  return new Date(d).toLocaleDateString('en-CA'); // YYYY-MM-DD
}

function fmtDisplay(d) {
  return new Date(d).toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
}

function feedRange(view, cursor) {
  if (view === 'month') {
    const s = startOfMonth(cursor); s.setDate(s.getDate() - s.getDay());
    const e = endOfMonth(cursor);   e.setDate(e.getDate() + (6 - e.getDay()));
    return { from: s, to: e };
  }
  if (view === 'week') {
    const s = startOfWeek(cursor);
    return { from: s, to: addDays(s, 6) };
  }
  // day / agenda
  const s = new Date(cursor); s.setHours(0,0,0,0);
  const e = new Date(cursor); e.setHours(23,59,59,999);
  if (view === 'agenda') { e.setDate(e.getDate() + 30); }
  return { from: s, to: e };
}

// ─── Event pill (small chip on calendar cell) ─────────────────────────────────

function EventPill({ item, onClick }) {
  const icons = { task: '✓', renewal: '↻', policy: '⬡', event: '●' };
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(item); }}
      className="w-full text-left px-1.5 py-0.5 rounded text-[11px] font-medium truncate leading-tight mb-0.5 hover:opacity-90 transition-opacity"
      style={{ background: item.color + '22', color: item.color, borderLeft: `3px solid ${item.color}` }}
      title={item.title}
    >
      {icons[item.kind]} {item.startTime ? `${item.startTime} ` : ''}{item.title}
    </button>
  );
}

// ─── Month View ───────────────────────────────────────────────────────────────

function MonthView({ cursor, items, onDayClick, onEventClick }) {
  const { from } = feedRange('month', cursor);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const today = new Date();

  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      {/* Day headers */}
      <div className="grid grid-cols-7 border-b border-slate-200">
        {DAYS.map((d) => (
          <div key={d} className="text-center text-xs font-semibold text-slate-500 py-2">{d}</div>
        ))}
      </div>
      {/* Grid */}
      <div className="flex-1 grid grid-cols-7 grid-rows-6 overflow-hidden">
        {days.map((day, i) => {
          const inMonth  = day.getMonth() === cursor.getMonth();
          const isToday  = isSameDay(day, today);
          const dayItems = items.filter((it) => isSameDay(it.date, day));
          return (
            <div
              key={i}
              onClick={() => onDayClick(day)}
              className={`border-b border-r border-slate-100 p-1 cursor-pointer transition-colors min-h-0 overflow-hidden
                ${inMonth ? 'bg-white hover:bg-indigo-50/40' : 'bg-slate-50/60'}
                ${isSameDay(day, cursor) && !isToday ? 'ring-1 ring-inset ring-indigo-200' : ''}
              `}
            >
              <div className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full mb-0.5
                ${isToday ? 'bg-indigo-600 text-white' : inMonth ? 'text-slate-700' : 'text-slate-300'}
              `}>
                {day.getDate()}
              </div>
              <div className="space-y-0.5 overflow-hidden">
                {dayItems.slice(0, 3).map((it) => (
                  <EventPill key={`${it.kind}-${it.id}`} item={it} onClick={onEventClick} />
                ))}
                {dayItems.length > 3 && (
                  <p className="text-[10px] text-slate-400 pl-1">+{dayItems.length - 3} more</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Week View ────────────────────────────────────────────────────────────────

function WeekView({ cursor, items, onEventClick, onDayClick }) {
  const weekStart = startOfWeek(cursor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = new Date();

  return (
    <div className="flex-1 overflow-auto">
      <div className="grid grid-cols-7 border-b border-slate-200 sticky top-0 bg-white z-10">
        {days.map((d, i) => (
          <div key={i} onClick={() => onDayClick(d)}
            className={`text-center py-3 cursor-pointer hover:bg-indigo-50 transition-colors ${isSameDay(d, cursor) ? 'bg-indigo-50' : ''}`}>
            <p className="text-xs text-slate-500 font-medium">{DAYS[d.getDay()]}</p>
            <div className={`text-sm font-bold mx-auto mt-0.5 w-8 h-8 flex items-center justify-center rounded-full
              ${isSameDay(d, today) ? 'bg-indigo-600 text-white' : 'text-slate-700'}`}>
              {d.getDate()}
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 min-h-96">
        {days.map((day, i) => {
          const dayItems = items.filter((it) => isSameDay(it.date, day));
          return (
            <div key={i} className={`border-r border-slate-100 p-1.5 min-h-32 ${isSameDay(day, cursor) ? 'bg-indigo-50/30' : ''}`}>
              {dayItems.map((it) => (
                <button
                  key={`${it.kind}-${it.id}`}
                  onClick={() => onEventClick(it)}
                  className="w-full text-left p-1.5 rounded-lg mb-1 text-xs font-medium hover:opacity-90 transition-opacity"
                  style={{ background: it.color + '20', color: it.color, borderLeft: `3px solid ${it.color}` }}
                >
                  {it.startTime && <span className="opacity-70 mr-1">{it.startTime}</span>}
                  <span className="truncate block">{it.title}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Day View ─────────────────────────────────────────────────────────────────

function DayView({ cursor, items, onEventClick }) {
  const dayItems = items.filter((it) => isSameDay(it.date, cursor));
  const today = new Date();

  return (
    <div className="flex-1 overflow-auto p-4">
      <div className="max-w-2xl mx-auto">
        <div className={`flex items-center gap-3 mb-6 pb-4 border-b border-slate-200`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-2xl font-bold
            ${isSameDay(cursor, today) ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {cursor.getDate()}
          </div>
          <div>
            <p className="font-bold text-slate-800 text-lg">{MONTHS[cursor.getMonth()]} {cursor.getFullYear()}</p>
            <p className="text-sm text-slate-500">{DAYS[cursor.getDay()]} · {dayItems.length} event{dayItems.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
        {dayItems.length === 0 ? (
          <div className="text-center py-16 text-slate-400">
            <CalIcon className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="text-sm">No events scheduled for this day</p>
          </div>
        ) : (
          <div className="space-y-3">
            {dayItems.map((it) => (
              <button
                key={`${it.kind}-${it.id}`}
                onClick={() => onEventClick(it)}
                className="w-full text-left p-4 rounded-xl border border-slate-100 hover:shadow-md transition-all bg-white"
                style={{ borderLeftColor: it.color, borderLeftWidth: 4 }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <p className="font-semibold text-slate-800">{it.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{it.type}</p>
                    {it.startTime && <p className="text-xs text-slate-400 mt-1"><Clock className="w-3 h-3 inline mr-1" />{it.startTime}{it.endTime ? ` – ${it.endTime}` : ''}</p>}
                    {it.description && <p className="text-xs text-slate-500 mt-1 line-clamp-2">{it.description}</p>}
                  </div>
                  <span className="text-xs px-2 py-1 rounded-full font-medium" style={{ background: it.color + '20', color: it.color }}>
                    {it.kind.charAt(0).toUpperCase() + it.kind.slice(1)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Agenda View ──────────────────────────────────────────────────────────────

function AgendaView({ items, onEventClick }) {
  if (items.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400">
        <div className="text-center">
          <CalIcon className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No upcoming events in the next 30 days</p>
        </div>
      </div>
    );
  }

  // Group by date
  const groups = {};
  for (const it of items) {
    const key = fmtDate(it.date);
    if (!groups[key]) groups[key] = [];
    groups[key].push(it);
  }

  return (
    <div className="flex-1 overflow-auto p-4">
      <div className="max-w-2xl mx-auto space-y-6">
        {Object.entries(groups).map(([dateKey, dayItems]) => {
          const d = new Date(dateKey + 'T12:00:00');
          const isToday = isSameDay(d, new Date());
          return (
            <div key={dateKey}>
              <div className={`flex items-center gap-3 mb-3 ${isToday ? 'text-indigo-600' : 'text-slate-600'}`}>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm
                  ${isToday ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {d.getDate()}
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide">{DAYS[d.getDay()]}</p>
                  <p className="text-sm font-semibold">{MONTHS[d.getMonth()]} {d.getFullYear()}</p>
                </div>
                {isToday && <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-semibold ml-auto">Today</span>}
              </div>
              <div className="space-y-2 pl-13">
                {dayItems.map((it) => (
                  <button
                    key={`${it.kind}-${it.id}`}
                    onClick={() => onEventClick(it)}
                    className="w-full text-left p-3 rounded-xl bg-white border border-slate-100 hover:shadow-md transition-all"
                    style={{ borderLeftColor: it.color, borderLeftWidth: 3 }}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <p className="font-semibold text-sm text-slate-800">{it.title}</p>
                        <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                          <span className="text-xs" style={{ color: it.color }}>{it.type}</span>
                          {it.startTime && <span className="text-xs text-slate-400"><Clock className="w-3 h-3 inline mr-0.5" />{it.startTime}{it.endTime ? `–${it.endTime}` : ''}</span>}
                          {it.assignedTo && <span className="text-xs text-slate-400"><User className="w-3 h-3 inline mr-0.5" />{it.assignedTo.firstName} {it.assignedTo.lastName}</span>}
                        </div>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: it.color + '20', color: it.color }}>
                        {KIND_META[it.kind]?.label || it.kind}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Event Detail Popup ───────────────────────────────────────────────────────

function EventDetailPopup({ item, onClose, onEdit, onDelete, canEdit }) {
  if (!item) return null;

  const kindIcons = { event: CalIcon, task: CheckSquare, renewal: RefreshCw, policy: FileText };
  const KindIcon  = kindIcons[item.kind] || CalIcon;
  const navigate  = useNavigate();

  function handleNavigate() {
    if (item.kind === 'renewal' && item.id) navigate(`/renewals`);
    else if (item.kind === 'policy' && item.policyId?._id) navigate(`/policies/${item.policyId._id}`);
    else if (item.kind === 'task' && item.id) navigate(`/tasks`);
    else if (item.clientId?._id) navigate(`/clients/${item.clientId._id}`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="px-5 py-4 flex items-start gap-3" style={{ borderBottom: `3px solid ${item.color}` }}>
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: item.color + '20' }}>
            <KindIcon className="w-5 h-5" style={{ color: item.color }} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-slate-800 text-base leading-tight">{item.title}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: item.color + '20', color: item.color }}>
                {item.type}
              </span>
              <span className="text-xs text-slate-500">{fmtDisplay(item.date)}</span>
              {item.startTime && <span className="text-xs text-slate-500"><Clock className="w-3 h-3 inline" /> {item.startTime}{item.endTime ? `–${item.endTime}` : ''}</span>}
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 text-sm">
          {item.description && (
            <div className="flex items-start gap-2 text-slate-600">
              <AlignLeft className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
              <p className="leading-relaxed">{item.description}</p>
            </div>
          )}
          {item.assignedTo && (
            <div className="flex items-center gap-2 text-slate-600">
              <User className="w-4 h-4 shrink-0 text-slate-400" />
              <span>{item.assignedTo.firstName} {item.assignedTo.lastName}</span>
            </div>
          )}
          {item.clientId && (
            <div className="flex items-center gap-2 text-slate-600">
              <Users className="w-4 h-4 shrink-0 text-slate-400" />
              <span>Client: {item.clientId.firstName} {item.clientId.lastName}</span>
            </div>
          )}
          {item.policyId && (
            <div className="flex items-center gap-2 text-slate-600">
              <FileText className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="font-mono text-xs">{item.policyId.policyNumber || item.policyId.policyId}</span>
              {item.policyId.insuranceCategory && <span className="text-slate-400">· {item.policyId.insuranceCategory}</span>}
            </div>
          )}
          {item.raw?.location && (
            <div className="flex items-center gap-2 text-slate-600">
              <MapPin className="w-4 h-4 shrink-0 text-slate-400" />
              <span>{item.raw.location}</span>
            </div>
          )}
          {item.raw?.meetingLink && (
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 shrink-0 text-slate-400" />
              <a href={item.raw.meetingLink} target="_blank" rel="noopener noreferrer" className="text-indigo-600 text-xs truncate hover:underline">
                {item.raw.meetingLink}
              </a>
            </div>
          )}
          {item.daysLeft !== undefined && (
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 shrink-0 text-slate-400" />
              <span className={`text-xs font-semibold ${item.daysLeft <= 7 ? 'text-red-600' : item.daysLeft <= 30 ? 'text-amber-600' : 'text-emerald-600'}`}>
                {item.daysLeft <= 0 ? 'Expired' : `${item.daysLeft} days until expiry`}
              </span>
            </div>
          )}
          {item.priority && (
            <div className="flex items-center gap-2 text-slate-600">
              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">Priority: {item.priority}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 flex items-center gap-2 flex-wrap">
          <button onClick={handleNavigate} className="btn-indigo-soft btn-sm flex-1 justify-center">Open Details</button>
          {item.kind === 'event' && canEdit && (
            <>
              <button onClick={() => onEdit(item.raw)} className="btn-outline btn-sm"><Edit2 className="w-3.5 h-3.5" /></button>
              <button onClick={() => onDelete(item.id)} className="btn-danger btn-sm"><Trash2 className="w-3.5 h-3.5" /></button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Create / Edit Event Modal ────────────────────────────────────────────────

const BLANK_FORM = {
  title: '', eventType: 'Meeting', date: '', startTime: '', endTime: '',
  allDay: false, location: '', meetingLink: '', description: '',
  assignedTo: '', reminderMinutes: 30,
};

function EventModal({ open, onClose, onSave, initial, users }) {
  const [form, setForm] = useState(BLANK_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');

  useEffect(() => {
    if (initial) {
      setForm({
        title:          initial.title         || '',
        eventType:      initial.eventType     || 'Meeting',
        date:           initial.date ? fmtDate(initial.date) : '',
        startTime:      initial.startTime     || '',
        endTime:        initial.endTime       || '',
        allDay:         initial.allDay        || false,
        location:       initial.location      || '',
        meetingLink:    initial.meetingLink   || '',
        description:    initial.description   || '',
        assignedTo:     initial.assignedTo?._id || initial.assignedTo || '',
        reminderMinutes:initial.reminderMinutes ?? 30,
      });
    } else {
      setForm(BLANK_FORM);
    }
    setError('');
  }, [initial, open]);

  const f = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required'); return; }
    if (!form.date)         { setError('Date is required'); return; }
    setSaving(true); setError('');
    try {
      await onSave({ ...form, assignedTo: form.assignedTo || undefined });
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save event');
    } finally { setSaving(false); }
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="text-base font-bold text-slate-800">{initial?._id ? 'Edit Event' : 'New Event'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body space-y-4">
            {error && <div className="p-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>}

            <div>
              <label className="label">Title *</label>
              <input value={form.title} onChange={f('title')} className="input" placeholder="Meeting title…" required />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Type</label>
                <select value={form.eventType} onChange={f('eventType')} className="input">
                  {EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Reminder</label>
                <select value={form.reminderMinutes} onChange={f('reminderMinutes')} className="input">
                  <option value={0}>None</option>
                  <option value={15}>15 min before</option>
                  <option value={30}>30 min before</option>
                  <option value={60}>1 hour before</option>
                  <option value={1440}>1 day before</option>
                </select>
              </div>
            </div>

            <div>
              <label className="label">Date *</label>
              <input type="date" value={form.date} onChange={f('date')} className="input" required />
            </div>

            <div className="flex items-center gap-2">
              <input type="checkbox" id="allDay" checked={form.allDay} onChange={f('allDay')} className="rounded" />
              <label htmlFor="allDay" className="text-sm text-slate-600">All day event</label>
            </div>

            {!form.allDay && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Start Time</label>
                  <input type="time" value={form.startTime} onChange={f('startTime')} className="input" />
                </div>
                <div>
                  <label className="label">End Time</label>
                  <input type="time" value={form.endTime} onChange={f('endTime')} className="input" />
                </div>
              </div>
            )}

            <div>
              <label className="label">Location</label>
              <input value={form.location} onChange={f('location')} className="input" placeholder="Office / address…" />
            </div>

            <div>
              <label className="label">Online Meeting Link</label>
              <input value={form.meetingLink} onChange={f('meetingLink')} className="input" placeholder="https://meet.google.com/…" />
            </div>

            {users.length > 0 && (
              <div>
                <label className="label">Assign To</label>
                <select value={form.assignedTo} onChange={f('assignedTo')} className="input">
                  <option value="">— Select person —</option>
                  {users.map((u) => <option key={u._id} value={u._id}>{u.firstName} {u.lastName} ({u.role})</option>)}
                </select>
              </div>
            )}

            <div>
              <label className="label">Description / Notes</label>
              <textarea value={form.description} onChange={f('description')} className="input" rows={3} placeholder="Add notes…" />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : initial?._id ? 'Save Changes' : 'Create Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Mini Sidebar: Today + Upcoming ───────────────────────────────────────────

function CalendarSidebar({ todayData, onNewEvent }) {
  const navigate = useNavigate();

  if (!todayData) return null;
  const { todayEvents, upcomingEvents, pendingTasks, upcomingRenewals } = todayData;

  const Section = ({ title, items, renderItem, empty }) => (
    <div className="mb-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{title}</p>
      {items.length === 0 ? <p className="text-xs text-slate-400 italic">{empty}</p> : <div className="space-y-1.5">{items.map(renderItem)}</div>}
    </div>
  );

  return (
    <aside className="w-64 shrink-0 border-l border-slate-200 bg-slate-50 overflow-y-auto p-4">
      <button onClick={onNewEvent} className="btn-primary w-full mb-5 justify-center">
        <Plus className="w-4 h-4" /> New Event
      </button>

      <Section
        title="Today's Events"
        items={todayEvents}
        empty="No events today"
        renderItem={(e) => (
          <div key={e._id} className="bg-white rounded-lg p-2.5 border border-slate-100 text-xs">
            <p className="font-semibold text-slate-800 truncate">{e.title}</p>
            {e.startTime && <p className="text-slate-400 mt-0.5"><Clock className="w-3 h-3 inline mr-1" />{e.startTime}</p>}
          </div>
        )}
      />

      <Section
        title="Upcoming (7 days)"
        items={upcomingEvents}
        empty="No upcoming meetings"
        renderItem={(e) => (
          <div key={e._id} className="bg-white rounded-lg p-2.5 border border-slate-100 text-xs">
            <p className="font-semibold text-slate-800 truncate">{e.title}</p>
            <p className="text-slate-400 mt-0.5">{fmtDisplay(e.date)}</p>
          </div>
        )}
      />

      <Section
        title="Pending Tasks"
        items={pendingTasks}
        empty="No pending tasks"
        renderItem={(t) => (
          <div key={t._id} className="bg-white rounded-lg p-2.5 border-l-2 border-amber-400 border border-slate-100 text-xs cursor-pointer hover:bg-amber-50" onClick={() => navigate('/tasks')}>
            <p className="font-semibold text-slate-800 truncate">{t.title}</p>
            <p className="text-slate-400 mt-0.5">Due {fmtDisplay(t.dueDate)}</p>
          </div>
        )}
      />

      <Section
        title="Upcoming Renewals"
        items={upcomingRenewals}
        empty="No upcoming renewals"
        renderItem={(r) => {
          const days = Math.ceil((new Date(r.expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
          return (
            <div key={r._id} className={`bg-white rounded-lg p-2.5 border-l-2 border border-slate-100 text-xs cursor-pointer ${days <= 7 ? 'border-l-red-500 hover:bg-red-50' : days <= 30 ? 'border-l-amber-400 hover:bg-amber-50' : 'border-l-emerald-400 hover:bg-emerald-50'}`}
              onClick={() => navigate('/renewals')}>
              <p className="font-semibold text-slate-800 truncate">
                {r.clientId ? `${r.clientId.firstName} ${r.clientId.lastName}` : 'Client'}
              </p>
              <p className="text-slate-400 mt-0.5">{days <= 0 ? 'Expired' : `${days}d left`} · {r.originalPolicyId?.policyNumber || '—'}</p>
            </div>
          );
        }}
      />
    </aside>
  );
}

// ─── Main Calendar Page ───────────────────────────────────────────────────────

export default function Calendar() {
  const { user }  = useAuth();
  const toast     = useToast();
  const navigate  = useNavigate();

  const [view, setView]       = useState('month');
  const [cursor, setCursor]   = useState(() => { const d = new Date(); d.setHours(0,0,0,0); return d; });
  const [items, setItems]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [todayData, setTodayData] = useState(null);
  const [users, setUsers]     = useState([]);

  // UI state
  const [selectedItem, setSelectedItem] = useState(null);
  const [modalOpen, setModalOpen]       = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);

  // Load users for assignment dropdown
  useEffect(() => {
    if (user?.role === 'admin' || user?.role === 'manager') {
      api.get('/users', { params: { limit: 100 } })
        .then((r) => setUsers(r.data.data || [])).catch(() => {});
    }
  }, [user]);

  // Load today summary for sidebar
  const fetchTodaySummary = useCallback(async () => {
    try { const r = await api.get('/calendar/today'); setTodayData(r.data); } catch {}
  }, []);

  // Load feed
  const fetchFeed = useCallback(async () => {
    setLoading(true);
    try {
      const { from, to } = feedRange(view, cursor);
      const res = await api.get('/calendar/feed', {
        params: { from: from.toISOString(), to: to.toISOString() },
      });
      setItems(res.data.items || []);
    } catch (err) {
      toast.error('Failed to load calendar events');
    } finally { setLoading(false); }
  }, [view, cursor]);

  useEffect(() => { fetchFeed(); },       [fetchFeed]);
  useEffect(() => { fetchTodaySummary(); }, [fetchTodaySummary]);

  // Navigation
  function navigate_(dir) {
    setCursor((prev) => {
      if (view === 'month') return addMonths(prev, dir);
      if (view === 'week')  return addDays(prev, dir * 7);
      return addDays(prev, dir);
    });
  }

  function goToday() { const d = new Date(); d.setHours(0,0,0,0); setCursor(d); }

  // Header label
  function headerLabel() {
    if (view === 'month')  return `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;
    if (view === 'week') {
      const s = startOfWeek(cursor), e = addDays(s, 6);
      return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${s.getMonth() !== e.getMonth() ? MONTHS[e.getMonth()] + ' ' : ''}${e.getDate()}, ${e.getFullYear()}`;
    }
    if (view === 'agenda') return `Next 30 days from ${MONTHS[cursor.getMonth()]} ${cursor.getDate()}`;
    return `${DAYS[cursor.getDay()]}, ${MONTHS[cursor.getMonth()]} ${cursor.getDate()}, ${cursor.getFullYear()}`;
  }

  // CRUD
  async function handleSave(form) {
    if (editingEvent?._id) {
      await api.put(`/calendar/events/${editingEvent._id}`, form);
      toast.success('Event updated');
    } else {
      await api.post('/calendar/events', form);
      toast.success('Event created');
    }
    fetchFeed(); fetchTodaySummary();
  }

  async function handleDelete(id) {
    if (!window.confirm('Cancel this event?')) return;
    await api.delete(`/calendar/events/${id}`);
    toast.success('Event cancelled');
    setSelectedItem(null); fetchFeed(); fetchTodaySummary();
  }

  function openNew(dateOverride) {
    setEditingEvent(dateOverride ? { date: dateOverride } : null);
    setModalOpen(true);
  }

  function openEdit(raw) {
    setSelectedItem(null);
    setEditingEvent(raw);
    setModalOpen(true);
  }

  const canEdit = (item) => {
    if (!item || item.kind !== 'event') return false;
    if (user?.role === 'admin') return true;
    return item.raw?.createdBy?._id?.toString() === user?._id?.toString() ||
           item.raw?.createdBy?.toString() === user?._id?.toString();
  };

  const viewBtns = ['month','week','day','agenda'];

  return (
    <div className="flex flex-col h-full -m-5 overflow-hidden" style={{ height: 'calc(100vh - 56px)' }}>
      {/* ── Top Bar ───────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-slate-200 shrink-0 flex-wrap">
        {/* Nav */}
        <div className="flex items-center gap-1">
          <button onClick={() => navigate_(-1)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors"><ChevronLeft className="w-5 h-5" /></button>
          <button onClick={() => navigate_(1)}  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors"><ChevronRight className="w-5 h-5" /></button>
          <button onClick={goToday} className="ml-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors">Today</button>
        </div>

        {/* Title */}
        <h2 className="text-base font-bold text-slate-800 flex-1">{headerLabel()}</h2>

        {/* View switcher */}
        <div className="flex items-center bg-slate-100 rounded-lg p-0.5 gap-0.5">
          {viewBtns.map((v) => (
            <button key={v} onClick={() => setView(v)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all capitalize
                ${view === v ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              {v}
            </button>
          ))}
        </div>

        {/* New event */}
        <button onClick={() => openNew()} className="btn-primary btn-sm">
          <Plus className="w-4 h-4" /> New Event
        </button>
      </div>

      {/* ── Legend ─────────────────────────────────────────── */}
      <div className="flex items-center gap-4 px-4 py-2 bg-white border-b border-slate-100 text-xs text-slate-500 shrink-0 flex-wrap">
        {Object.entries(KIND_META).map(([k, m]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-full ${m.dot}`} />
            {m.label}
          </span>
        ))}
        {loading && <span className="ml-auto text-slate-400 animate-pulse">Loading…</span>}
      </div>

      {/* ── Body ───────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Calendar area */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {view === 'month'  && <MonthView  cursor={cursor} items={items} onDayClick={(d) => { setCursor(d); }} onEventClick={setSelectedItem} />}
          {view === 'week'   && <WeekView   cursor={cursor} items={items} onDayClick={(d) => { setCursor(d); setView('day'); }} onEventClick={setSelectedItem} />}
          {view === 'day'    && <DayView    cursor={cursor} items={items} onEventClick={setSelectedItem} />}
          {view === 'agenda' && <AgendaView items={items} onEventClick={setSelectedItem} />}
        </div>

        {/* Right sidebar */}
        <CalendarSidebar todayData={todayData} onNewEvent={() => openNew()} />
      </div>

      {/* ── Modals ──────────────────────────────────────────── */}
      {selectedItem && (
        <EventDetailPopup
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onEdit={openEdit}
          onDelete={handleDelete}
          canEdit={canEdit(selectedItem)}
        />
      )}

      <EventModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditingEvent(null); }}
        onSave={handleSave}
        initial={editingEvent}
        users={users}
      />
    </div>
  );
}
