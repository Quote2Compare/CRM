import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Target, FileText, RefreshCw, CheckSquare,
  AlertTriangle, Trophy, Bell, X, CheckCheck,
  Clock, Zap, UserCheck, Calendar,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext.jsx';

/* ── Icon + color per notification type ─────────────────────── */
const TYPE_CONFIG = {
  new_lead:        { icon: Target,      bg: 'bg-purple-100',  text: 'text-purple-600', dot: 'bg-purple-500',  label: 'Lead'     },
  lead_won:        { icon: Trophy,      bg: 'bg-emerald-100', text: 'text-emerald-600',dot: 'bg-emerald-500', label: 'Won'      },
  policy_issued:   { icon: FileText,    bg: 'bg-indigo-100',  text: 'text-indigo-600', dot: 'bg-indigo-500',  label: 'Policy'   },
  policy_pending:  { icon: Clock,       bg: 'bg-amber-100',   text: 'text-amber-600',  dot: 'bg-amber-500',   label: 'Pending'  },
  policy_expiring: { icon: AlertTriangle,bg:'bg-orange-100',  text: 'text-orange-600', dot: 'bg-orange-500',  label: 'Expiring' },
  renewal_due:     { icon: RefreshCw,   bg: 'bg-blue-100',    text: 'text-blue-600',   dot: 'bg-blue-500',    label: 'Renewal'  },
  task_overdue:    { icon: CheckSquare, bg: 'bg-red-100',     text: 'text-red-600',    dot: 'bg-red-500',     label: 'Overdue'  },
  task_assigned:   { icon: UserCheck,   bg: 'bg-teal-100',    text: 'text-teal-600',   dot: 'bg-teal-500',    label: 'Assigned' },
  meeting_reminder:{ icon: Calendar,    bg: 'bg-violet-100',  text: 'text-violet-600', dot: 'bg-violet-500',  label: 'Meeting'  },
};

const DEFAULT_CONFIG = { icon: Bell, bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-400', label: 'Info' };

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7)  return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/* ── Category definitions ────────────────────────────────────── */
const CATEGORIES = [
  { key: 'all',     label: 'All',      emptyMsg: "You're all caught up!", emptyIcon: '🎉' },
  { key: 'lead',    label: 'Leads',    emptyMsg: 'No lead notifications', emptyIcon: '🎯' },
  { key: 'policy',  label: 'Policies', emptyMsg: 'All policies on track', emptyIcon: '📄' },
  { key: 'renewal', label: 'Renewals', emptyMsg: 'No upcoming renewals',  emptyIcon: '🔄' },
  { key: 'task',    label: 'Tasks',    emptyMsg: 'No pending tasks',       emptyIcon: '✅' },
];

/* ── Bell button (used in TopBar) ───────────────────────────── */
export function NotificationBell() {
  const { unreadCount, togglePanel, panelOpen } = useNotifications();
  // Flash when unread count increases
  const prevCount = useRef(unreadCount);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (unreadCount > prevCount.current) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 1000);
      return () => clearTimeout(t);
    }
    prevCount.current = unreadCount;
  }, [unreadCount]);

  return (
    <button
      onClick={togglePanel}
      aria-label="Notifications"
      data-notif-bell="true"
      className={`relative p-2 rounded-lg transition-colors ${
        panelOpen ? 'bg-indigo-50 text-indigo-600' : 'hover:bg-gray-100 text-gray-500'
      } ${flash ? 'animate-bounce' : ''}`}
    >
      <Bell className="w-5 h-5" />
      {unreadCount > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1
          bg-red-500 text-white text-[10px] font-bold rounded-full
          flex items-center justify-center ring-2 ring-white">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </button>
  );
}

/* ── Main panel ─────────────────────────────────────────────── */
export function NotificationPanel({ activeCategory, onCategoryChange }) {
  const { notifications, loading, markAllAsRead, markAsRead, closePanel, unreadCount, refresh } = useNotifications();
  const panelRef  = useRef(null);
  const navigate  = useNavigate();
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        if (!e.target.closest('[data-notif-bell]')) closePanel();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [closePanel]);

  const filtered = activeCategory === 'all'
    ? notifications
    : notifications.filter((n) => n.category === activeCategory);

  // Separate urgent from normal
  const urgentItems  = filtered.filter((n) => n.urgent && !n.read);
  const normalItems  = filtered.filter((n) => !n.urgent || n.read);

  const handleClick = (notif) => {
    markAsRead(notif.id);
    if (notif.link) navigate(notif.link);
    closePanel();
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refresh();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const catMeta = CATEGORIES.find((c) => c.key === activeCategory) || CATEGORIES[0];

  return (
    <div
      ref={panelRef}
      className="absolute right-0 top-full mt-2 w-[400px] max-h-[580px] flex flex-col
        bg-white rounded-2xl border border-gray-100 z-50 animate-slide-down overflow-hidden"
      style={{ boxShadow: '0 12px 40px rgba(0,0,0,.16)' }}
    >
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 shrink-0 bg-white">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-100 flex items-center justify-center">
            <Bell className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <span className="text-sm font-bold text-gray-800">Notifications</span>
          {unreadCount > 0 && (
            <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              className="flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800
                px-2 py-1 rounded-lg hover:bg-indigo-50 transition-colors font-medium"
            >
              <CheckCheck className="w-3.5 h-3.5" /> All read
            </button>
          )}
          <button
            onClick={handleRefresh}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={closePanel}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── Category tabs ─────────────────────────────────────── */}
      <div className="flex gap-0.5 px-3 pt-2 pb-2 border-b border-gray-100 shrink-0 overflow-x-auto">
        {CATEGORIES.map((cat) => {
          const catCount = cat.key === 'all'
            ? notifications.filter((n) => !n.read).length
            : notifications.filter((n) => n.category === cat.key && !n.read).length;
          return (
            <button
              key={cat.key}
              onClick={() => onCategoryChange(cat.key)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold
                whitespace-nowrap transition-all ${
                activeCategory === cat.key
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
              }`}
            >
              {cat.label}
              {catCount > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0 rounded-full leading-5 ${
                  activeCategory === cat.key ? 'bg-white/30 text-white' : 'bg-red-100 text-red-600'
                }`}>
                  {catCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── List ──────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        {loading && notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <div className="w-8 h-8 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
            <p className="text-xs text-gray-400">Loading notifications…</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 gap-3 text-center px-6">
            <span className="text-4xl">{catMeta.emptyIcon}</span>
            <div>
              <p className="text-sm font-semibold text-gray-600">{catMeta.emptyMsg}</p>
              <p className="text-xs text-gray-400 mt-1">Check back later for updates.</p>
            </div>
          </div>
        ) : (
          <ul>
            {/* Urgent section */}
            {urgentItems.length > 0 && (
              <>
                <li className="px-4 py-1.5 bg-red-50 border-b border-red-100">
                  <p className="text-[10px] font-bold text-red-600 uppercase tracking-wider flex items-center gap-1">
                    <Zap className="w-3 h-3" /> Urgent · {urgentItems.length}
                  </p>
                </li>
                {urgentItems.map((notif, i) => (
                  <NotificationItem key={notif.id} notif={notif} index={i} onClick={() => handleClick(notif)} />
                ))}
                {normalItems.length > 0 && (
                  <li className="px-4 py-1.5 bg-gray-50 border-y border-gray-100">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Earlier</p>
                  </li>
                )}
              </>
            )}
            {/* Normal items */}
            {normalItems.map((notif, i) => (
              <NotificationItem key={notif.id} notif={notif} index={i} onClick={() => handleClick(notif)} />
            ))}
          </ul>
        )}
      </div>

      {/* ── Footer ────────────────────────────────────────────── */}
      <div className="shrink-0 px-4 py-2.5 border-t border-gray-100 bg-gray-50/60 flex items-center justify-between">
        <p className="text-xs text-gray-400">
          {filtered.length} notification{filtered.length !== 1 ? 's' : ''}
        </p>
        <p className="text-xs text-gray-400">Auto-refreshes every 90s</p>
      </div>
    </div>
  );
}

/* ── Single notification row ────────────────────────────────── */
function NotificationItem({ notif, index, onClick }) {
  const cfg  = TYPE_CONFIG[notif.type] || DEFAULT_CONFIG;
  const Icon = cfg.icon;

  return (
    <li
      onClick={onClick}
      className={`flex items-start gap-3 px-4 py-3 cursor-pointer transition-all
        hover:bg-indigo-50/50 group border-b border-gray-50 last:border-b-0
        ${!notif.read ? 'bg-indigo-50/20' : 'bg-white'}
        ${notif.urgent && !notif.read ? 'border-l-2 border-l-red-400' : ''}
      `}
    >
      {/* Icon */}
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${cfg.bg}`}>
        <Icon className={`w-4 h-4 ${cfg.text}`} />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {notif.urgent && !notif.read && <Zap className="w-3 h-3 text-red-500 shrink-0" />}
              <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full ${cfg.bg} ${cfg.text}`}>
                {cfg.label}
              </span>
            </div>
            <p className={`text-xs font-semibold mt-0.5 leading-snug ${
              notif.urgent && !notif.read ? 'text-red-700' : 'text-gray-800'
            }`}>
              {notif.title}
            </p>
            <p className="text-xs text-gray-600 mt-0.5 leading-snug line-clamp-1">
              {notif.message}
            </p>
            {notif.sub && (
              <p className="text-[11px] text-gray-400 mt-0.5 line-clamp-1">{notif.sub}</p>
            )}
          </div>
          {/* Unread dot */}
          {!notif.read && (
            <span className={`w-2 h-2 rounded-full shrink-0 mt-2 ${cfg.dot}`} />
          )}
        </div>
        <p className="text-[11px] text-gray-400 mt-1.5">{timeAgo(notif.time)}</p>
      </div>
    </li>
  );
}
