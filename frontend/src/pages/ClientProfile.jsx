import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, User, Target, FileText, FolderOpen, Activity, Mail, Edit2, Plus, Send, X, CheckCircle2, AlertTriangle, Phone, MessageCircle } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, Badge, StatusBadge, Spinner, Modal, Input, Select } from '../components/ui.jsx';
import CanadaAddressFields, { formatAddressString, parseAddressString } from '../components/CanadaAddressFields.jsx';
import { useToast } from '../components/Toast.jsx';

const TABS = ['Details', 'Leads', 'Policies', 'Renewals', 'Documents', 'Activities', 'Email History'];

/* ── Quick Email Panel ───────────────────────────────────────── */
function QuickEmailPanel({ client, onClose, onSent }) {
  const [templates, setTemplates]       = useState([]);
  const [selected, setSelected]         = useState(null);
  const [customSubject, setCustomSubject] = useState('');
  const [customBody, setCustomBody]     = useState('');
  const [sending, setSending]           = useState(false);
  const [sent, setSent]                 = useState(false);
  const [error, setError]               = useState('');

  useEffect(() => {
    api.get(`/clients/${client._id}/email-templates`)
      .then((r) => setTemplates(r.data.templates || []))
      .catch(() => {});
  }, [client._id]);

  const COLOR_MAP = {
    purple: 'bg-purple-50 border-purple-200 text-purple-700 hover:bg-purple-100',
    amber:  'bg-amber-50  border-amber-200  text-amber-700  hover:bg-amber-100',
    green:  'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100',
    blue:   'bg-blue-50   border-blue-200   text-blue-700   hover:bg-blue-100',
    indigo: 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100',
    gray:   'bg-gray-50   border-gray-200   text-gray-700   hover:bg-gray-100',
  };

  const handleSend = async () => {
    if (!selected) return;
    if (selected === 'custom' && !customSubject.trim()) { setError('Please enter a subject.'); return; }
    setSending(true); setError('');
    try {
      await api.post(`/clients/${client._id}/send-email`, {
        templateKey:  selected,
        subject:      customSubject || undefined,
        bodyHtml:     customBody   || undefined,
      });
      setSent(true);
      setTimeout(() => { onSent(); onClose(); }, 1800);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to send email.');
    } finally { setSending(false); }
  };

  if (!client.email) {
    return (
      <div className="p-5 text-center space-y-3">
        <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
        <p className="font-semibold text-gray-800">No email address</p>
        <p className="text-sm text-gray-500">Please add an email address to this client first.</p>
        <button onClick={onClose} className="btn-secondary">Close</button>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="p-8 text-center space-y-3">
        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
        <p className="font-bold text-gray-800 text-lg">Email Sent!</p>
        <p className="text-sm text-gray-500">Email delivered to <strong>{client.email}</strong></p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Client info */}
      <div className="flex items-center gap-3 p-3 bg-indigo-50 rounded-xl border border-indigo-100">
        <div className="w-9 h-9 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
          {client.firstName[0]}{(client.lastName || '')[0] || ''}
        </div>
        <div>
          <p className="font-semibold text-gray-900 text-sm">{client.firstName} {client.lastName}</p>
          <p className="text-xs text-indigo-600">{client.email}</p>
        </div>
      </div>

      {/* Template grid */}
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
          Choose Email Type
        </p>
        <div className="grid grid-cols-2 gap-2">
          {templates.map((t) => (
            <button
              key={t.key}
              onClick={() => { setSelected(t.key); setError(''); }}
              className={`p-3 rounded-xl border-2 text-left transition-all ${
                selected === t.key
                  ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
                  : `border ${COLOR_MAP[t.color] || COLOR_MAP.gray}`
              }`}
            >
              <span className="text-xl block mb-1">{t.icon}</span>
              <p className="text-xs font-semibold leading-tight">{t.label.replace(/^.+ /, '')}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Custom message fields */}
      {selected === 'custom' && (
        <div className="space-y-3">
          <div>
            <label className="label">Subject *</label>
            <input value={customSubject} onChange={(e) => setCustomSubject(e.target.value)}
              className="input" placeholder="Enter email subject…" />
          </div>
          <div>
            <label className="label">Message (optional)</label>
            <textarea value={customBody} onChange={(e) => setCustomBody(e.target.value)}
              className="input resize-none" rows={4}
              placeholder="Write your message here… Leave blank for a simple subject-only email." />
          </div>
        </div>
      )}

      {/* Subject preview for non-custom */}
      {selected && selected !== 'custom' && (
        <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
          <p className="text-xs text-gray-500 mb-0.5">Subject preview:</p>
          <p className="text-sm font-medium text-gray-700">
            {templates.find((t) => t.key === selected)?.subject
              .replace('{{firstName}}', client.firstName)}
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0" />{error}
        </div>
      )}

      {/* Send button */}
      <div className="flex gap-3 justify-end">
        <button onClick={onClose} className="btn-secondary">Cancel</button>
        <button
          onClick={handleSend}
          disabled={!selected || sending}
          className="btn-primary gap-2 disabled:opacity-50"
        >
          {sending
            ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Sending…</>
            : <><Send className="w-4 h-4" /> Send Email</>
          }
        </button>
      </div>
    </div>
  );
}

export default function ClientProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('Details');
  const [showEdit, setShowEdit]   = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [form, setForm]           = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get(`/clients/${id}`).then((r) => {
      setData(r.data);
      const c = r.data.client;
      setForm({
        businessName: c.businessName || '',
        firstName: c.firstName, lastName: c.lastName,
        email: c.email, phone: c.phone,
        address: {
          street:     c.street     || '',
          city:       c.city       || '',
          province:   c.province   || '',
          postalCode: c.postalCode || '',
        },
        leadSource: c.leadSource, notes: c.notes,
      });
    }).catch(() => navigate('/clients')).finally(() => setLoading(false));
  }, [id]);

  const handleUpdate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(`/clients/${id}`, {
        ...form,
        street:     form.address?.street     || '',
        city:       form.address?.city       || '',
        province:   form.address?.province   || '',
        postalCode: form.address?.postalCode || '',
      });
      const r = await api.get(`/clients/${id}`);
      setData(r.data);
      setShowEdit(false);
    } catch { } finally { setSaving(false); }
  };

  if (loading) return <div className="flex justify-center py-16"><Spinner className="w-8 h-8" /></div>;
  if (!data) return null;

  const { client, related } = data;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/clients')} className="btn-outline p-2"><ArrowLeft className="w-4 h-4" /></button>
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            {client.firstName} {client.lastName && client.lastName !== '.' ? client.lastName : ''}
          </h1>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <p className="text-xs text-slate-500 font-mono">{client.clientId}</p>
            {client.clientStatus && (
              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                client.clientStatus === 'Active'    ? 'bg-emerald-100 text-emerald-700' :
                client.clientStatus === 'Renewed'   ? 'bg-indigo-100 text-indigo-700'  :
                client.clientStatus === 'Cancelled' ? 'bg-red-100 text-red-700'        :
                client.clientStatus === 'Lapsed'    ? 'bg-amber-100 text-amber-700'    :
                'bg-slate-100 text-slate-500'
              }`}>
                {client.clientStatus}
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* Call button */}
          {client.phone && (
            <a href={`tel:${client.phone}`} className="btn-outline gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50">
              <Phone className="w-3.5 h-3.5" /> Call
            </a>
          )}
          {/* WhatsApp button */}
          {client.phone && (
            <a href={`https://wa.me/${client.phone.replace(/\D/g,'')}`} target="_blank" rel="noopener noreferrer"
              className="btn-outline gap-1.5 text-green-700 border-green-300 hover:bg-green-50">
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
          )}
          {/* Register Policy — only if no active/renewed policy exists */}
          {user?.role === 'manager' && !related.policies.some((p) =>
            ['Active', 'Expiring Soon', 'Renewal Pending', 'Policy Issuance Pending', 'Renewed'].includes(p.policyStatus)
          ) && (
            <button onClick={() => navigate(`/policies/register?clientId=${id}`)} className="btn-primary">
              <Plus className="w-4 h-4" /> Register Policy
            </button>
          )}
          <button onClick={() => setShowEmail(true)} className="btn-indigo-soft">
            <Mail className="w-4 h-4" /> Send Email
          </button>
          <button onClick={() => setShowEdit(true)} className="btn-outline">
            <Edit2 className="w-4 h-4" /> Edit
          </button>
        </div>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Leads',    value: related.leads.length,     icon: Target,     color: 'bg-purple-50 text-purple-700' },
          { label: 'Policies', value: related.policies.length,  icon: FileText,   color: 'bg-indigo-50 text-indigo-700' },
          { label: 'Documents',value: related.documents.length, icon: FolderOpen, color: 'bg-amber-50 text-amber-700'   },
        ].map((s) => (
          <div key={s.label} className="card card-body flex items-center gap-3">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${s.color}`}><s.icon className="w-5 h-5" /></div>
            <div><p className="text-xs text-slate-500">{s.label}</p><p className="font-bold text-lg text-slate-800">{s.value}</p></div>
          </div>
        ))}
      </div>

      {/* Current Policy Period — shown when at least one active/expiring policy exists */}
      {(() => {
        const activePolicies = related.policies.filter((p) =>
          ['Active', 'Expiring Soon', 'Renewal Pending'].includes(p.policyStatus)
        );
        if (!activePolicies.length) return null;
        // Show the most recently effective policy
        const current = [...activePolicies].sort((a, b) =>
          new Date(b.effectiveDate || 0) - new Date(a.effectiveDate || 0)
        )[0];
        return (
          <div className="bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
            <div>
              <p className="text-xs text-indigo-400 font-medium">Current Policy</p>
              <p className="font-semibold text-indigo-800 font-mono">{current.policyNumber || current.policyId}</p>
            </div>
            <div>
              <p className="text-xs text-indigo-400 font-medium">Effective Date</p>
              <p className="font-semibold text-indigo-800">
                {current.effectiveDate ? new Date(current.effectiveDate).toLocaleDateString() : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-indigo-400 font-medium">Expiry Date</p>
              <p className="font-semibold text-indigo-800">
                {current.expiryDate ? new Date(current.expiryDate).toLocaleDateString() : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-indigo-400 font-medium">Status</p>
              <StatusBadge status={current.policyStatus} />
            </div>
            {current.insurerId?.companyName && (
              <div>
                <p className="text-xs text-indigo-400 font-medium">Insurer</p>
                <p className="font-semibold text-indigo-800">{current.insurerId.companyName}</p>
              </div>
            )}
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto">
        <nav className="flex gap-1 min-w-max">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${tab === t ? 'border-navy-600 text-navy-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
              {t}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <Card>
        <div className="p-5">
          {tab === 'Details' && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {[
                ['Client ID', client.clientId], ['Business / Insured\'s Name', client.businessName || '—'],
                ['Contact Person First Name', client.firstName], ['Contact Person Last Name', client.lastName],
                ['Email', client.email || '—'], ['Phone', client.phone || '—'],
                ['Street', client.street || '—'],
                ['City', client.city || '—'],
                ['Province', client.province || '—'],
                ['Postal Code', client.postalCode || '—'],
                ['Country', 'Canada'], ['Lead Source', client.leadSource || '—'],
                ['Created By', client.createdBy ? `${client.createdBy.firstName} ${client.createdBy.lastName}` : '—'],
                ['Assigned Producer', client.ownerProducerId ? `${client.ownerProducerId.firstName} ${client.ownerProducerId.lastName}` : 'Unassigned'],
                ['Created', new Date(client.createdAt).toLocaleDateString()],
              ].map(([label, val]) => (
                <div key={label}>
                  <dt className="text-slate-500 font-medium">{label}</dt>
                  <dd className="text-slate-800 mt-0.5">{val}</dd>
                </div>
              ))}
              {client.notes && <div className="col-span-2"><dt className="text-slate-500 font-medium">Notes</dt><dd className="text-slate-800 mt-0.5 whitespace-pre-line">{client.notes}</dd></div>}
            </dl>
          )}

          {tab === 'Leads' && (
            related.leads.length ? (
              <table className="table-base">
                <thead><tr><th>Lead ID</th><th>Insurance Type</th><th>Status</th><th>Premium</th><th>Created</th><th></th></tr></thead>
                <tbody>
                  {related.leads.map((l) => (
                    <tr key={l._id} className="hover:bg-slate-50">
                      <td className="font-mono text-xs">{l.leadId}</td>
                      <td>{l.insuranceType || '—'}</td>
                      <td><StatusBadge status={l.leadStatus} /></td>
                      <td>{l.expectedPremium ? `${l.currency} ${l.expectedPremium.toLocaleString()}` : '—'}</td>
                      <td className="text-slate-400 text-xs">{new Date(l.createdAt).toLocaleDateString()}</td>
                      <td>
                        <div className="flex items-center gap-1">
                          <button onClick={() => navigate(`/leads/${l._id}`)} className="btn-outline py-1 px-2 text-xs">View</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-slate-400 text-sm">No leads yet.</p>
          )}

          {tab === 'Policies' && (
            <div>
              {/* Register New Policy — only show if no active/renewed policy exists yet */}
              {user?.role === 'manager' && (() => {
                const hasActivePolicy = related.policies.some((p) =>
                  ['Active', 'Expiring Soon', 'Renewal Pending', 'Policy Issuance Pending', 'Renewed'].includes(p.policyStatus)
                );
                return !hasActivePolicy ? (
                  <div className="mb-4">
                    <button
                      onClick={() => navigate(`/policies/register?clientId=${id}`)}
                      className="btn-primary"
                    >
                      <Plus className="w-4 h-4" /> Register New Policy
                    </button>
                  </div>
                ) : null;
              })()}
              {related.policies.length ? (
                <table className="table-base">
                  <thead><tr><th>Policy #</th><th>Insurer</th><th>Type</th><th>Bill</th><th>Status</th><th>Effective</th><th>Expiry</th><th></th></tr></thead>
                  <tbody>
                    {related.policies.map((p) => (
                      <tr key={p._id} className="hover:bg-slate-50">
                        <td className="font-mono text-xs">{p.policyNumber || p.policyId}</td>
                        <td>{p.insurerId?.companyName || '—'}</td>
                        <td className="text-xs">{p.insuranceCategory || '—'}</td>
                        <td className="text-xs">{p.billType || '—'}</td>
                        <td><StatusBadge status={p.policyStatus} /></td>
                        <td className="text-xs">{p.effectiveDate ? new Date(p.effectiveDate).toLocaleDateString() : '—'}</td>
                        <td className="text-xs">{p.expiryDate ? new Date(p.expiryDate).toLocaleDateString() : '—'}</td>
                        <td><button onClick={() => navigate(`/policies/${p._id}`)} className="btn-outline py-1 px-2 text-xs">View</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-slate-400 text-sm">No policies yet.</p>
              )}
            </div>
          )}

          {tab === 'Renewals' && (
            related.renewals.length ? (
              <table className="table-base">
                <thead><tr><th>Renewal #</th><th>Expiry Date</th><th>Status</th></tr></thead>
                <tbody>
                  {related.renewals.map((r) => (
                    <tr key={r._id} className="hover:bg-slate-50">
                      <td className="font-mono text-xs">{r.renewalNumber}</td>
                      <td>{new Date(r.expiryDate).toLocaleDateString()}</td>
                      <td><StatusBadge status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-slate-400 text-sm">No renewals yet.</p>
          )}

          {tab === 'Documents' && (
            related.documents.length ? (
              <table className="table-base">
                <thead><tr><th>Name</th><th>Type</th><th>Uploaded</th></tr></thead>
                <tbody>
                  {related.documents.map((d) => (
                    <tr key={d._id} className="hover:bg-slate-50">
                      <td>{d.name}</td><td>{d.type}</td>
                      <td className="text-xs">{new Date(d.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-slate-400 text-sm">No documents yet.</p>
          )}

          {tab === 'Activities' && (
            related.activities.length ? (
              <ul className="space-y-3">
                {related.activities.map((a, i) => (
                  <li key={i} className="flex items-start gap-3 text-sm">
                    <div className="w-7 h-7 rounded-full bg-navy-100 text-navy-700 flex items-center justify-center text-xs shrink-0 mt-0.5">
                      {a.performedBy?.firstName?.[0] || '?'}
                    </div>
                    <div>
                      <p className="text-slate-700">{a.description}</p>
                      <p className="text-xs text-slate-400">{a.performedBy?.firstName} {a.performedBy?.lastName} · {new Date(a.createdAt).toLocaleString()}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-slate-400 text-sm">No activities yet.</p>
          )}

          {tab === 'Email History' && (
            related.emailLogs.length ? (
              <table className="table-base">
                <thead><tr><th>Subject</th><th>Recipients</th><th>Status</th><th>Date</th></tr></thead>
                <tbody>
                  {related.emailLogs.map((e) => (
                    <tr key={e._id} className="hover:bg-slate-50">
                      <td>{e.subject}</td>
                      <td className="text-xs">{(e.recipients || []).join(', ')}</td>
                      <td><StatusBadge status={e.status} /></td>
                      <td className="text-xs">{new Date(e.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-slate-400 text-sm">No email history.</p>
          )}
        </div>
      </Card>

      {/* Quick Email Modal */}
      <Modal open={showEmail} onClose={() => setShowEmail(false)} title="Send Email to Client" size="md">
        <QuickEmailPanel
          client={client}
          onClose={() => setShowEmail(false)}
          onSent={() => {
            // Refresh email history tab
            api.get(`/clients/${id}`).then((r) => setData(r.data)).catch(() => {});
          }}
        />
      </Modal>

      {/* Edit Modal */}
      <Modal open={showEdit} onClose={() => setShowEdit(false)} title="Edit Client" size="lg">
        <form onSubmit={handleUpdate} className="space-y-3">
          <Input label="Business / Insured's Name" value={form.businessName || ''} onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Contact Person First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
            <Input label="Contact Person Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="label">Address</label>
            <CanadaAddressFields
              value={form.address || {}}
              onChange={(addr) => setForm({ ...form, address: addr })}
            />
          </div>
          <Input label="Lead Source" value={form.leadSource} onChange={(e) => setForm({ ...form, leadSource: e.target.value })} />          <div><label className="label">Notes</label><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="input" rows={3} /></div>
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => setShowEdit(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save Changes'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
