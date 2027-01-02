import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users, Target, FileText, RefreshCw, CheckSquare,
  TrendingUp, TrendingDown, AlertTriangle, Mail, BarChart3, Trophy,
  Clock, ArrowRight, Activity, Shield, ArrowUpRight,
} from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { Card, Spinner } from '../components/ui.jsx';

/* ── Chart colors ───────────────────────────────────────────── */
const CHART_COLORS = ['#2563EB','#7C3AED','#059669','#D97706','#DC2626','#0284C7','#9333EA','#0891B2'];
const MONTH_NAMES  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const KPI_THEMES = {
  blue:   { bg:'#EFF6FF', icon:'#2563EB', border:'#BFDBFE' },
  purple: { bg:'#FAF5FF', icon:'#7C3AED', border:'#DDD6FE' },
  green:  { bg:'#F0FDF4', icon:'#16A34A', border:'#BBF7D0' },
  indigo: { bg:'#EFF6FF', icon:'#2563EB', border:'#BFDBFE' },
  yellow: { bg:'#FFFBEB', icon:'#D97706', border:'#FDE68A' },
  red:    { bg:'#FEF2F2', icon:'#DC2626', border:'#FECACA' },
  slate:  { bg:'#F8FAFC', icon:'#475569', border:'#E2E8F0' },
  teal:   { bg:'#F0FDFA', icon:'#0F766E', border:'#99F6E4' },
};

/* ── Initials helper ─────────────────────────────────────────── */
function initials(first, last) {
  return `${(first||'')[0]||''}${(last||'')[0]||''}`.toUpperCase();
}

/* ── KPI Card ────────────────────────────────────────────────── */
function KpiCard({ icon: Icon, label, value, sub, color = 'indigo', onClick, urgent }) {
  const t = KPI_THEMES[color] || KPI_THEMES.indigo;
  return (
    <button
      onClick={onClick}
      className="bg-white border border-gray-200 rounded-xl p-4 text-left w-full
                 hover:border-gray-300 hover:shadow-sm transition-all duration-150 group"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 mb-2">
            {label}
          </p>
          <p className="text-2xl font-bold text-slate-900 leading-none tabular-nums">
            {value != null ? value.toLocaleString() : '—'}
          </p>
          {sub && <p className="text-[0.6875rem] text-slate-400 mt-1.5">{sub}</p>}
          {urgent && value > 0 && (
            <span className="inline-flex items-center gap-1 mt-1.5 text-[0.6875rem] font-medium text-red-600">
              <AlertTriangle className="w-3 h-3" /> Needs attention
            </span>
          )}
        </div>
        {/* Fernly-style icon + arrow button */}
        <div className="flex flex-col items-end gap-2">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
            style={{ background: t.bg, borderColor: t.border }}>
            <Icon className="w-3.5 h-3.5" style={{ color: t.icon }} />
          </div>
          <span className="w-6 h-6 rounded-full border border-gray-200 flex items-center justify-center
                           group-hover:bg-slate-900 group-hover:border-slate-900 transition-all duration-200">
            <ArrowUpRight className="w-3 h-3 text-slate-400 group-hover:text-white transition-colors" />
          </span>
        </div>
      </div>
    </button>
  );
}

/* ── Urgency Banner ─────────────────────────────────────────── */
function UrgencyBanner({ summary, onNavigate }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const alerts = [
    summary?.overdueTasks    > 0 && { icon: CheckSquare, msg: `${summary.overdueTasks} overdue task${summary.overdueTasks > 1 ? 's' : ''}`,           path: '/tasks?overdue=true',                            urgent: true  },
    summary?.expiringPolicies> 0 && { icon: AlertTriangle,msg:`${summary.expiringPolicies} polic${summary.expiringPolicies>1?'ies':'y'} expiring soon`,path: '/policies',                                     urgent: true  },
    summary?.upcomingRenewals> 0 && { icon: RefreshCw,   msg: `${summary.upcomingRenewals} renewal${summary.upcomingRenewals>1?'s':''} due in 30 days`,path: '/renewals',                                     urgent: false },
    summary?.pendingIssuance > 0 && { icon: Clock,       msg: `${summary.pendingIssuance} polic${summary.pendingIssuance>1?'ies':'y'} awaiting issuance`,path:'/policies?policyStatus=Policy+Issuance+Pending',urgent: false },
  ].filter(Boolean);
  if (!alerts.length) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 flex-wrap">
          <span className="text-xs font-semibold text-amber-800 shrink-0 pt-0.5">Action required</span>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            {alerts.map((a, i) => (
              <button key={i} onClick={() => onNavigate(a.path)}
                className={`flex items-center gap-1.5 text-xs font-medium hover:underline underline-offset-2 ${a.urgent ? 'text-red-700' : 'text-amber-800'}`}>
                <a.icon className="w-3.5 h-3.5" />{a.msg}
              </button>
            ))}
          </div>
        </div>
        <button onClick={() => setDismissed(true)} className="text-amber-400 hover:text-amber-600 text-base leading-none shrink-0">×</button>
      </div>
    </div>
  );
}

/* ── Chart tooltip ──────────────────────────────────────────── */
function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-[#E3E8EF] rounded-lg shadow-md px-3 py-2 text-xs">
      {label && <p className="font-semibold text-slate-700 mb-1">{label}</p>}
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: p.color || p.fill }} />
          <span className="text-slate-500">{p.name}:</span>
          <span className="font-semibold text-slate-800">{p.value?.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Quick Action row ───────────────────────────────────────── */
function QuickAction({ label, desc, icon: Icon, onClick, iconBg, iconColor }) {
  return (
    <button onClick={onClick}
      className="flex items-center gap-3 px-4 py-2.5 rounded-lg hover:bg-[#F7F8FC]
                 transition-colors text-left w-full group border border-transparent
                 hover:border-[#E3E8EF]">
      <div className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${iconBg}`}>
        <Icon className={`w-3.5 h-3.5 ${iconColor}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {desc && <p className="text-[0.6875rem] text-slate-400 truncate">{desc}</p>}
      </div>
      <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-500 shrink-0 transition-colors" />
    </button>
  );
}

/* ── Activity icon map ──────────────────────────────────────── */
const ACT_ICONS = {
  create:            { icon: Activity,  bg:'bg-blue-50',    c:'text-blue-600'   },
  update:            { icon: Activity,  bg:'bg-slate-50',   c:'text-slate-500'  },
  status_change:     { icon: RefreshCw, bg:'bg-purple-50',  c:'text-purple-600' },
  won:               { icon: Trophy,    bg:'bg-emerald-50', c:'text-emerald-600'},
  lost:              { icon: TrendingDown,bg:'bg-red-50',   c:'text-red-500'    },
  policy_registered: { icon: FileText,  bg:'bg-blue-50',    c:'text-blue-600'   },
  renewal:           { icon: RefreshCw, bg:'bg-amber-50',   c:'text-amber-600'  },
  assignment:        { icon: Users,     bg:'bg-blue-50',    c:'text-blue-600'   },
  email:             { icon: Mail,      bg:'bg-sky-50',     c:'text-sky-600'    },
  follow_up:         { icon: Clock,     bg:'bg-amber-50',   c:'text-amber-600'  },
  login:             { icon: Shield,    bg:'bg-slate-50',   c:'text-slate-400'  },
  payment:           { icon: TrendingUp,bg:'bg-emerald-50', c:'text-emerald-600'},
};
const DEF_ACT = { icon: Activity, bg:'bg-slate-50', c:'text-slate-400' };

/* ── Progress bar ───────────────────────────────────────────── */
function ProgressBar({ value, max, color }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%`, transition: 'width .7s ease' }} />
    </div>
  );
}

/* ── Helpers ────────────────────────────────────────────────── */
function timeAgo(d) {
  const diff = Date.now() - new Date(d).getTime();
  const m = Math.floor(diff/60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m/60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h/24)}d ago`;
}
function getGreeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
function EmptyChart() {
  return (
    <div className="h-52 flex flex-col items-center justify-center gap-2 text-slate-300">
      <BarChart3 className="w-7 h-7" /><span className="text-xs">No data</span>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN DASHBOARD
═══════════════════════════════════════════════════════════ */
export default function Dashboard() {
  const { user }   = useAuth();
  const navigate   = useNavigate();
  const { summary: notifSummary } = useNotifications();
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [taskStats, setTaskStats] = useState(null);

  useEffect(() => {
    Promise.all([api.get('/reports/overview'), api.get('/tasks/stats')])
      .then(([ov, ts]) => { setData(ov.data); setTaskStats(ts.data); })
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <div className="flex items-center justify-center h-56 gap-3">
      <div className="spinner" style={{ width:'1.5rem', height:'1.5rem' }} />
      <span className="text-sm text-slate-400">Loading…</span>
    </div>
  );
  if (!data) return <div className="text-slate-400 p-8 text-center text-sm">Failed to load data.</div>;

  const { leads, policies, clients, producers, email, recentActivities } = data;
  const isAdmin    = user.role === 'admin';
  const isManager  = user.role === 'manager';
  const isProducer = user.role === 'producer';

  const monthlyTrend   = (leads.monthlyTrend || []).map((m) => ({ name: `${MONTH_NAMES[m._id.month-1]}`, Leads: m.count }));
  const leadStatusPie  = (leads.statusDistribution || []).map((s) => ({ name: s._id, value: s.count })).filter((s) => s.value > 0);
  const policyStatusBar= (policies.statusDistribution || []).map((s) => ({ name: s._id, count: s.count })).filter((s) => s.count > 0);
  const emailTotal     = Object.values(email?.stats || {}).reduce((a, b) => a + b, 0);

  const urgency = {
    overdueTasks:     taskStats?.overdue || 0,
    expiringPolicies: notifSummary?.expiringPolicies || 0,
    upcomingRenewals: policies?.upcomingRenewals || 0,
    pendingIssuance:  policies?.pendingIssuance || 0,
  };

  return (
    <div className="space-y-5 pb-6">

      {/* ── Page header ──────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {getGreeting()}, {user.firstName}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {new Date().toLocaleDateString('en-US', { weekday:'long', year:'numeric', month:'long', day:'numeric' })}
            {isAdmin    && <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">Admin</span>}
            {isManager  && <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">Manager</span>}
            {isProducer && <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{taskStats?.pending || 0} pending tasks</span>}
          </p>
        </div>
        {(isAdmin || isManager) && (
          <button onClick={() => navigate('/reports')} className="btn-outline btn-sm gap-1.5 shrink-0">
            <BarChart3 className="w-3.5 h-3.5" /> Reports
          </button>
        )}
      </div>

      {/* ── Urgency banner ───────────────────────────────────── */}
      <UrgencyBanner summary={urgency} onNavigate={navigate} />

      {/* ── KPI grid ─────────────────────────────────────────── */}
      <div>
        <p className="text-[0.6875rem] font-semibold uppercase tracking-widest text-slate-400 mb-2.5">Key Metrics</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {isAdmin && <KpiCard icon={Users}       label="Total Clients"    value={clients?.total}            color="blue"   onClick={() => navigate('/clients')} />}
          <KpiCard icon={Target}       label="Total Leads"      value={leads.total}               color="purple" onClick={() => navigate('/leads')} />
          <KpiCard icon={Trophy}       label="Won Leads"        value={leads.won}                 color="green"  sub={`${leads.conversionRate}% rate`} onClick={() => navigate('/leads?leadStatus=Won')} />
          <KpiCard icon={FileText}     label="Active Policies"  value={policies.active}           color="indigo" onClick={() => navigate('/policies?policyStatus=Active')} />
          {isAdmin && <KpiCard icon={Users} label="Producers"   value={producers?.total}          color="slate"  onClick={() => navigate('/users?role=producer')} />}
          <KpiCard icon={Clock}        label="Pending Issuance" value={policies.pendingIssuance}  color="yellow" urgent={policies.pendingIssuance > 0} onClick={() => navigate('/policies?policyStatus=Policy+Issuance+Pending')} />
          <KpiCard icon={RefreshCw}    label="Upcoming Renewals"value={policies.upcomingRenewals} color="teal"   sub="Next 90 days" onClick={() => navigate('/renewals')} />
          <KpiCard icon={CheckSquare} label="Overdue Tasks"     value={taskStats?.overdue || 0}   color="red"    urgent={(taskStats?.overdue||0)>0} onClick={() => navigate('/tasks?overdue=true')} />
        </div>
      </div>

      {/* ── Charts ───────────────────────────────────────────── */}
      <div>
        <p className="text-[0.6875rem] font-semibold uppercase tracking-widest text-slate-400 mb-2.5">Analytics</p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

          {/* Lead trend */}
          <div className="card">
            <div className="card-header">
              <div>
                <p className="card-header-title">Lead Trend</p>
                <p className="text-[0.6875rem] text-slate-400 mt-0.5">Last 6 months · {leads.total} total</p>
              </div>
              <span className="badge badge-blue">{leads.conversionRate}% conversion</span>
            </div>
            <div className="p-4 pt-3">
              {monthlyTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={monthlyTrend} margin={{ top:4, right:8, left:-22, bottom:0 }}>
                    <defs>
                      <linearGradient id="lg1" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%"   stopColor="#2563EB" stopOpacity={0.15} />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity={0}    />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                    <XAxis dataKey="name" tick={{ fontSize:11, fill:'#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize:11, fill:'#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTip />} />
                    <Area type="monotone" dataKey="Leads" stroke="#2563EB" strokeWidth={2}
                      fill="url(#lg1)" dot={{ r:3, fill:'#2563EB', strokeWidth:0 }} activeDot={{ r:4 }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : <EmptyChart />}
            </div>
          </div>

          {/* Lead pipeline */}
          <div className="card">
            <div className="card-header">
              <div>
                <p className="card-header-title">Lead Pipeline</p>
                <p className="text-[0.6875rem] text-slate-400 mt-0.5">Status distribution</p>
              </div>
            </div>
            <div className="p-4 pt-3">
              {leadStatusPie.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={leadStatusPie} cx="50%" cy="45%" innerRadius={48} outerRadius={76} paddingAngle={2} dataKey="value">
                      {leadStatusPie.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="none" />)}
                    </Pie>
                    <Tooltip content={<ChartTip />} />
                    <Legend iconType="circle" iconSize={7} formatter={(v) => <span className="text-xs text-slate-500">{v}</span>} />
                  </PieChart>
                </ResponsiveContainer>
              ) : <EmptyChart />}
            </div>
          </div>

          {/* Policy status */}
          <div className="card">
            <div className="card-header">
              <div>
                <p className="card-header-title">Policy Overview</p>
                <p className="text-[0.6875rem] text-slate-400 mt-0.5">By status</p>
              </div>
              <span className="badge badge-green">{policies.active} active</span>
            </div>
            <div className="p-4 pt-3">
              {policyStatusBar.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={policyStatusBar} margin={{ top:4, right:8, left:-22, bottom:50 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize:9.5, fill:'#94A3B8' }} angle={-35} textAnchor="end" axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize:11, fill:'#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTip />} />
                    <Bar dataKey="count" radius={[4,4,0,0]} maxBarSize={36}>
                      {policyStatusBar.map((_,i) => <Cell key={i} fill={CHART_COLORS[i%CHART_COLORS.length]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyChart />}
            </div>
          </div>

          {/* Email summary */}
          <div className="card">
            <div className="card-header">
              <div>
                <p className="card-header-title">Email Summary</p>
                <p className="text-[0.6875rem] text-slate-400 mt-0.5">{emailTotal} total emails</p>
              </div>
              <span className={`badge ${Number(email?.deliveryRate)>=80 ? 'badge-green' : 'badge-amber'}`}>
                {email?.deliveryRate || 0}% delivery
              </span>
            </div>
            <div className="p-4 space-y-3.5">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-500">Delivery Rate</span>
                  <span className="font-semibold text-emerald-700">{email?.deliveryRate || 0}%</span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width:`${email?.deliveryRate||0}%`, transition:'width .8s ease' }} />
                </div>
              </div>
              {[
                { label:'Sent',    value:email?.stats?.Sent    ||0, color:'bg-blue-500',   tc:'text-blue-700'    },
                { label:'Pending', value:email?.stats?.Pending ||0, color:'bg-amber-400',  tc:'text-amber-700'   },
                { label:'Failed',  value:email?.stats?.Failed  ||0, color:'bg-red-400',    tc:'text-red-700'     },
              ].map((s) => (
                <div key={s.label}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-500">{s.label}</span>
                    <span className={`font-medium ${s.tc}`}>{s.value.toLocaleString()}</span>
                  </div>
                  <ProgressBar value={s.value} max={emailTotal||1} color={s.color} />
                </div>
              ))}
              <button onClick={() => navigate('/email/logs')}
                className="btn-outline btn-sm w-full justify-center gap-1.5 mt-1">
                <Mail className="w-3.5 h-3.5" /> Email Logs
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Activity + Quick Actions ──────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Activity feed */}
        <div className="card">
          <div className="card-header">
            <p className="card-header-title">Recent Activity</p>
          </div>
          {recentActivities?.length > 0 ? (
            <ul className="divide-y divide-[#EDF1F7]">
              {recentActivities.map((a, i) => {
                const { icon: Icon, bg, c } = ACT_ICONS[a.type] || DEF_ACT;
                const name = a.performedBy ? `${a.performedBy.firstName||''} ${a.performedBy.lastName||''}`.trim() : '';
                const ini  = initials(a.performedBy?.firstName, a.performedBy?.lastName);
                return (
                  <li key={i} className="flex items-start gap-3 px-4 py-3 hover:bg-[#F7F8FC] transition-colors">
                    {/* Avatar with activity type dot */}
                    <div className="relative shrink-0 mt-0.5">
                      <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-[11px] font-bold text-slate-600">
                        {ini || '?'}
                      </div>
                      <div className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center ${bg}`}>
                        <Icon className={`w-2 h-2 ${c}`} />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-700 leading-snug line-clamp-2">{a.description}</p>
                      <p className="text-[0.6875rem] text-slate-400 mt-0.5">
                        {name && <span className="font-medium text-slate-500">{name}</span>}
                        {name && ' · '}
                        {timeAgo(a.createdAt)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-300">
              <Activity className="w-7 h-7" />
              <p className="text-xs">No recent activity</p>
            </div>
          )}
        </div>

        {/* Quick actions */}
        <div className="card">
          <div className="card-header">
            <p className="card-header-title">Quick Actions</p>
          </div>
          <div className="p-2 space-y-0.5">
            <QuickAction label="New Client"        desc="Add a client record"       icon={Users}       iconBg="bg-blue-50"    iconColor="text-blue-600"   onClick={() => navigate('/clients')} />
            {!isManager && <QuickAction label="New Lead"           desc="Create and assign a lead"  icon={Target}      iconBg="bg-purple-50"  iconColor="text-purple-600" onClick={() => navigate('/leads')} />}
            {isManager && <QuickAction label="Register Policy" desc="Issue from a lead"       icon={FileText}    iconBg="bg-indigo-50"  iconColor="text-indigo-600" onClick={() => navigate('/policies/register')} />}
            <QuickAction label="Renewals"           desc="Upcoming expirations"      icon={RefreshCw}   iconBg="bg-teal-50"    iconColor="text-teal-600"   onClick={() => navigate('/renewals')} />
            <QuickAction label="My Tasks"           desc="View open tasks"           icon={CheckSquare} iconBg="bg-rose-50"    iconColor="text-rose-600"   onClick={() => navigate('/tasks')} />
            {(isAdmin||isManager) && <QuickAction label="Reports" desc="Analytics & performance"  icon={BarChart3}   iconBg="bg-amber-50"   iconColor="text-amber-600"  onClick={() => navigate('/reports')} />}
            {(isAdmin||isManager) && <QuickAction label="Email Logs" desc="Delivery tracking"     icon={Mail}        iconBg="bg-sky-50"     iconColor="text-sky-600"    onClick={() => navigate('/email/logs')} />}
          </div>
        </div>
      </div>

      {/* ── Producer pipeline (producer only) ────────────────── */}
      {isProducer && (
        <div>
          <p className="text-[0.6875rem] font-semibold uppercase tracking-widest text-slate-400 mb-2.5">My Pipeline</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { label:'New Leads',    value:leads.new||0,       color:'blue',   path:'/leads?leadStatus=New',              desc:'Awaiting contact' },
              { label:'In Progress',  value:leads.inProgress||0,color:'purple', path:'/leads?leadStatus=Info+Gathered',    desc:'Active negotiations' },
              { label:'Won',          value:leads.won||0,       color:'green',  path:'/leads?leadStatus=Won',         desc:`${leads.conversionRate}% rate` },
            ].map((m) => (
              <KpiCard key={m.label} icon={m.label==='Won'?Trophy:Target} label={m.label} value={m.value} color={m.color} sub={m.desc} onClick={() => navigate(m.path)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
