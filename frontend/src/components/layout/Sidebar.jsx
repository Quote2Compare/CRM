import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Target, FileText,
  RefreshCw, CheckSquare, FolderOpen, Mail,
  Building2, BarChart3, Shield, Settings, UserCog, ClipboardList, UserCircle,
  Flag, UserX, Calendar,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useEffect, useState } from 'react';
import api from '../../services/api.js';

const ALL_NAV = [
  { to: '/dashboard',    label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'manager', 'producer'] },
  { to: '/clients',      label: 'Clients',   icon: Users,           roles: ['admin', 'manager', 'producer'] },
  { to: '/leads',        label: 'Leads',     icon: Target,          roles: ['admin', 'manager', 'producer'] },
  { to: '/leads/kanban', label: 'Pipeline',  icon: ClipboardList,   roles: ['admin', 'manager', 'producer'] },
  { to: '/policies',     label: 'Policies',  icon: FileText,        roles: ['admin', 'manager', 'producer'] },
  { to: '/renewals',     label: 'Renewals',          icon: RefreshCw,  roles: ['admin', 'manager', 'producer'] },
  { to: '/calendar',     label: 'Calendar',           icon: Calendar,   roles: ['admin', 'manager', 'producer'] },
  { to: '/clients/cancelled-lapsed', label: 'Cancelled & Lapsed', icon: UserX, roles: ['admin', 'manager', 'producer'] },
  { to: '/tasks',        label: 'Tasks',     icon: CheckSquare,     roles: ['admin', 'manager', 'producer'] },
  { to: '/documents',    label: 'Documents', icon: FolderOpen,      roles: ['admin', 'manager', 'producer'] },
  { to: '/email/logs',   label: 'Email Logs',icon: Mail,            roles: ['admin', 'manager', 'producer'] },
  { to: '/profile',      label: 'My Profile', icon: UserCircle,      roles: ['admin', 'manager', 'producer'] },
  {
    group: 'Administration',
    items: [
      { to: '/insurers',         label: 'Insurers',      icon: Building2, roles: ['admin'] },
      { to: '/products',         label: 'Products',      icon: FileText,  roles: ['admin'] },
      { to: '/users',            label: 'Users',         icon: UserCog,   roles: ['admin'] },
      { to: '/email/management', label: 'Email Settings',icon: Settings,  roles: ['admin'] },
      { to: '/reports',          label: 'Reports',       icon: BarChart3, roles: ['admin', 'manager'] },
      { to: '/audit-logs',       label: 'Audit Logs',    icon: Shield,    roles: ['admin'] },
    ],
  },
];

export default function Sidebar({ open, onClose }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [taskStats, setTaskStats] = useState(null);

  useEffect(() => {
    api.get('/tasks/stats').then((r) => setTaskStats(r.data)).catch(() => {});
  }, []);

  if (!user) return null;

  const openCount   = taskStats?.open ?? ((taskStats?.pending || 0) + (taskStats?.inProgress || 0) + (taskStats?.overdue || 0));
  const totalCount  = openCount + (taskStats?.completed || 0);
  const sprintPct   = totalCount > 0 ? Math.round(((taskStats?.completed || 0) / totalCount) * 100) : 0;

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} />
      )}
      <aside
        className={`sidebar fixed lg:static inset-y-0 left-0 z-40
          transform transition-transform duration-300 lg:translate-x-0
          ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="sidebar-logo shrink-0">
          <img src="/logo.png" alt="Oracle RMS" className="w-9 h-9 rounded-lg object-contain bg-white/10 p-0.5" />
          <div>
            <p className="sidebar-logo-text leading-tight">Oracle RMS</p>
            <p className="text-[10px] text-indigo-400 leading-tight">London North</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
          {ALL_NAV.map((item, i) => {
            if (item.group) {
              const groupItems = item.items.filter((it) => it.roles.includes(user.role));
              if (!groupItems.length) return null;
              return (
                <div key={i}>
                  <p className="sidebar-section">{item.group}</p>
                  {groupItems.map((it) => (
                    <NavItem key={it.to} {...it} onClick={onClose} />
                  ))}
                </div>
              );
            }
            if (!item.roles.includes(user.role)) return null;
            return <NavItem key={item.to} {...item} onClick={onClose} />;
          })}
        </nav>

        {/* ── Fernly-style tasks widget ─────────────────────── */}
        {taskStats && (
          <div className="mx-3 mb-3 rounded-xl px-4 py-3.5 relative overflow-hidden"
            style={{ background: 'linear-gradient(135deg, #2E2A7E 0%, #1E1B4B 100%)' }}>
            {/* subtle radial highlight */}
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: 'radial-gradient(circle at 90% 90%, rgba(129,140,248,0.18) 0%, transparent 60%)' }} />
            <div className="relative">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center">
                  <Flag className="w-3 h-3 text-indigo-200" />
                </span>
                <p className="text-xs font-semibold text-indigo-200">My Tasks</p>
              </div>
              <p className="text-sm font-bold text-white leading-tight">
                {openCount} open · {sprintPct}% done
              </p>
              {/* progress bar */}
              <div className="mt-2.5 h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full rounded-full bg-indigo-300 transition-all duration-700"
                  style={{ width: `${sprintPct}%` }} />
              </div>
              <button
                onClick={() => { navigate('/tasks'); onClose?.(); }}
                className="mt-3 w-full rounded-lg bg-white/10 hover:bg-white/20 transition-colors
                           text-center text-xs font-semibold text-white py-2">
                Open Tasks
              </button>
            </div>
          </div>
        )}

        <div className="sidebar-footer">v1.2.0</div>
      </aside>
    </>
  );
}

function NavItem({ to, label, icon: Icon, onClick }) {
  return (
    <NavLink
      to={to}
      end={to === '/dashboard' || to === '/'}
      onClick={onClick}
      className={({ isActive }) =>
        `sidebar-link ${isActive ? 'sidebar-link-active' : ''}`
      }
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </NavLink>
  );
}
