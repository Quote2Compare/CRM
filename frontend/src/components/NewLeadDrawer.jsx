/**
 * NewLeadDrawer — Role-aware multi-step lead intake form
 *
 * Public / no-login : Producer → Who Fills? → Insurance Type → Client Details → [Questionnaire →] Review & Submit
 * Producer login    : Who Fills? → Insurance Type → Client Details → [Questionnaire →] Review & Submit
 * Admin login       : Who Fills? → Insurance Type → Client Details → [Questionnaire →] Assign Producer → Review & Submit
 *
 * "Who Fills?" choice:
 *   • Producer fills  → shows Questionnaire step, submits via POST /public/lead/submit
 *   • Send to Client  → skips Questionnaire, submits via POST /public/lead/send-intake-link
 */
import { useState, useEffect, useRef } from 'react';
import {
  X, ChevronRight, ChevronLeft, User, Phone, Mail,
  Shield, Send, CheckCircle2, ClipboardList, Link2, Loader2, Plus, Trash2,
} from 'lucide-react';
import api from '../services/api.js';
import CanadaAddressFields, { formatAddressString } from './CanadaAddressFields.jsx';

/* ─── Step definitions ──────────────────────────────────────── */
// Steps are computed dynamically based on role + whoFills choice.
// We use string names as step identifiers.

function buildSteps({ hasLogin, isAdmin, whoFills }) {
  const steps = [];
  if (!hasLogin)  steps.push('Producer');        // public only
  if (!hasLogin)  steps.push('PIN');             // public only — verify producer PIN
  steps.push('Who Fills?');
  steps.push('Insurance Type');
  steps.push('Client Details');
  if (whoFills === 'producer') steps.push('Questionnaire');
  if (isAdmin)    steps.push('Assign Producer'); // admin only
  steps.push('Review & Submit');
  return steps;
}

export default function NewLeadDrawer({ open, onClose, loggedInUser }) {
  const isAdmin    = loggedInUser?.role === 'admin';
  const isProducer = loggedInUser?.role === 'producer';
  const hasLogin   = !!loggedInUser;

  const [step, setStep]           = useState(0);
  const [whoFills, setWhoFills]   = useState(''); // 'producer' | 'client'
  const [producers, setProducers] = useState([]);
  const [policyTypes, setPolicyTypes] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [grouped, setGrouped]     = useState({});
  const [loading, setLoading]     = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedTo, setSubmittedTo] = useState([]);
  const [submitMode, setSubmitMode]   = useState(''); // 'producer' | 'client'
  const [error, setError]         = useState('');
  const bodyRef = useRef(null);

  // PIN state (public only)
  const [pin, setPin]               = useState('');
  const [pinVerified, setPinVerified] = useState(false);
  const [pinChecking, setPinChecking] = useState(false);

  // Form state
  const [form, setForm] = useState({
    producerId:    '',
    producerName:  '',
    producerEmail: '',
    clientName:    '',
    contactPerson: '',
    contactPersonLastName: '',
    email:         '',
    phone:         '',
    address:       { street: '', city: '', province: '', postalCode: '' },
    leadSource:    'Website',
    notes:         '',
  });

  // Section 2
  const [insuranceType, setInsuranceType] = useState('');
  const [subType, setSubType]             = useState('');
  const [questionnaire, setQuestionnaire] = useState({});
  const [sendEmail, setSendEmail]         = useState(true);
  // Dynamic claims/tickets for Auto Insurance
  const [claims, setClaims]     = useState([]);
  const [tickets, setTickets]   = useState([]);
  const [d2Claims, setD2Claims] = useState([]);
  const [d2Tickets, setD2Tickets] = useState([]);

  // Email recipients
  const [availableRecipients, setAvailableRecipients] = useState({ managers: [], admins: [], producers: [] });
  const [selectedRecipients, setSelectedRecipients]   = useState(new Set());
  const [customEmail, setCustomEmail]       = useState('');
  const [customEmailError, setCustomEmailError] = useState('');

  // Recompute steps whenever whoFills changes
  const STEPS = buildSteps({ hasLogin, isAdmin, whoFills });
  const stepName = STEPS[step];

  // Reset on open
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setWhoFills('');
    setSubmitted(false);
    setSubmittedTo([]);
    setSubmitMode('');
    setError('');
    setPin('');
    setPinVerified(false);
    setPinChecking(false);
    setQuestionnaire({});
    setInsuranceType('');
    setSubType('');
    setSelectedRecipients(new Set());
    setCustomEmail('');
    setCustomEmailError('');
    setForm({
      producerId: '', producerName: '', producerEmail: '',
      clientName: '', contactPerson: '', contactPersonLastName: '', email: '', phone: '',
      address: { street: '', city: '', province: '', postalCode: '' },
      leadSource: 'Website', notes: '',
    });

    if (loggedInUser?.role === 'producer') {
      setForm((f) => ({
        ...f,
        producerId:    loggedInUser._id,
        producerName:  `${loggedInUser.firstName} ${loggedInUser.lastName}`,
        producerEmail: loggedInUser.email,
      }));
      setSelectedRecipients(new Set([loggedInUser.email]));
    } else if (loggedInUser) {
      setForm((f) => ({
        ...f,
        producerId:    loggedInUser._id,
        producerName:  `${loggedInUser.firstName} ${loggedInUser.lastName}`,
        producerEmail: loggedInUser.email,
      }));
      setSelectedRecipients(new Set([loggedInUser.email]));
    }

    if (!hasLogin || isAdmin) {
      api.get('/public/lead/producers').then((r) => setProducers(r.data.producers || [])).catch(() => {});
    }
    api.get('/public/lead/policy-types').then((r) => setPolicyTypes(r.data.policyTypes || [])).catch(() => {});
    api.get('/public/lead/email-recipients').then((r) => setAvailableRecipients(r.data)).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Fetch questions when insurance type changes
  useEffect(() => {
    if (!insuranceType) return;
    setLoading(true);
    setQuestionnaire({});
    setSubType('');
    api.get('/public/lead/questions', { params: { policyType: insuranceType } })
      .then((r) => {
        setQuestions(r.data.questions || []);
        const g = {};
        (r.data.questions || []).forEach((q) => {
          if (!g[q.section]) g[q.section] = [];
          g[q.section].push(q);
        });
        setGrouped(g);
      })
      .catch(() => setQuestions([]))
      .finally(() => setLoading(false));
  }, [insuranceType]);

  // Scroll top on step change
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  // When whoFills changes, re-evaluate step count but keep position stable
  // (whoFills is set on the 'Who Fills?' step itself, navigation handles the rest)

  const selectedPolicy = policyTypes.find((p) => p.type === insuranceType);
  const setQ = (key, val) => setQuestionnaire((prev) => ({ ...prev, [key]: val }));

  const canNext = () => {
    if (stepName === 'Producer')       return !!form.producerId;
    if (stepName === 'PIN')            return pinVerified;
    if (stepName === 'Who Fills?')     return !!whoFills;
    if (stepName === 'Client Details') return !!form.clientName.trim() && (whoFills === 'producer' || !!form.email.trim());
    if (stepName === 'Insurance Type') return !!insuranceType;
    if (stepName === 'Assign Producer') return true;
    return true;
  };

  const handleNext = () => {
    if (!canNext()) { setError('Please fill in the required fields.'); return; }
    setError('');
    setStep((s) => s + 1);
  };

  // Verify PIN via API then advance
  const handleVerifyPin = async () => {
    if (!/^\d{4,6}$/.test(pin)) { setError('Please enter a 4 to 6 digit PIN.'); return; }
    setPinChecking(true); setError('');
    try {
      await api.post('/public/lead/verify-pin', { producerId: form.producerId, pin });
      setPinVerified(true);
      setStep((s) => s + 1);
    } catch (err) {
      setError(err.response?.data?.message || 'Incorrect PIN. Please try again.');
      setPin('');
    } finally {
      setPinChecking(false);
    }
  };

  const handleBack = () => { setError(''); setStep((s) => s - 1); };

  /* ── Submit ─────────────────────────────────────────────── */
  const handleSubmit = async () => {
    if (!form.clientName || !insuranceType) {
      setError('Please complete all required fields (Business / Insured\'s Name & Insurance Type).');
      return;
    }
    if (whoFills === 'client' && !form.email.trim()) {
      setError('Client email is required to send the intake link.');
      return;
    }
    setSubmitting(true); setError('');

    try {
      if (whoFills === 'client') {
        // ── Path B: Send intake link to client ──────────────
        const payload = {
          producerId:    form.producerId || undefined,
          clientName:    form.clientName,
          contactPerson: form.contactPerson || undefined,
          contactPersonLastName: form.contactPersonLastName || undefined,
          email:         form.email,
          phone:         form.phone       || undefined,
          street:        form.address?.street     || undefined,
          city:          form.address?.city       || undefined,
          province:      form.address?.province   || undefined,
          postalCode:    form.address?.postalCode || undefined,
          insuranceType,
          subType:       subType || undefined,
          leadSource:    form.leadSource,
          notes:         form.notes || undefined,
        };

        let res;
        if (hasLogin) {
          // Logged-in: create lead first then send intake link
          const leadRes = await api.post('/leads', {
            clientName:            payload.clientName,
            contactPerson:         payload.contactPerson,
            contactPersonLastName: payload.contactPersonLastName,
            email:                 payload.email,
            phone:                 payload.phone,
            street:                payload.street,
            city:                  payload.city,
            province:              payload.province,
            postalCode:            payload.postalCode,
            insuranceType:         payload.insuranceType,
            subType:               payload.subType,
            leadSource:            payload.leadSource,
            notes:                 payload.notes,
            assignedProducer:      form.producerId || undefined,
          });
          const leadId = leadRes.data.lead?._id;
          if (leadId) {
            // Pass email in body so sendIntakeLink can use it even if lead.email wasn't saved
            await api.post(`/leads/${leadId}/intake/send`, { email: payload.email });
          } else {
            throw new Error('Lead was not created properly. Please try again.');
          }
          res = { data: { emailsSentTo: [form.email] } };
        } else {
          res = await api.post('/public/lead/send-intake-link', payload);
        }

        setSubmittedTo([form.email]);
        setSubmitMode('client');
        setSubmitted(true);

      } else {
        // ── Path A: Producer fills questionnaire ────────────
        const payload = {
          producerId:    form.producerId  || undefined,
          clientName:    form.clientName,
          contactPerson: form.contactPerson || undefined,
          contactPersonLastName: form.contactPersonLastName || undefined,
          email:         form.email       || undefined,
          phone:         form.phone       || undefined,
          address:       formatAddressString(form.address) || undefined,
          street:        form.address?.street     || undefined,
          city:          form.address?.city       || undefined,
          province:      form.address?.province   || undefined,
          postalCode:    form.address?.postalCode || undefined,
          leadSource:    form.leadSource,
          notes:         form.notes       || undefined,
          insuranceType,
          subType:       subType          || undefined,
          questionnaire: Object.keys(questionnaire).length > 0 ? questionnaire : undefined,
          sendQuestionnaireEmail: sendEmail && Object.keys(questionnaire).length > 0,
          additionalRecipients:   sendEmail ? [...selectedRecipients] : [],
        };

        let res;
        if (hasLogin) {
          const leadRes = await api.post('/leads', {
            clientName:            payload.clientName,
            contactPerson:         payload.contactPerson,
            contactPersonLastName: payload.contactPersonLastName,
            email:                 payload.email,
            phone:                 payload.phone,
            street:                payload.street,
            city:                  payload.city,
            province:              payload.province,
            postalCode:            payload.postalCode,
            insuranceType:         payload.insuranceType,
            subType:               payload.subType,
            leadSource:            payload.leadSource,
            notes:                 payload.notes,
            assignedProducer:      form.producerId || undefined,
          });
          const leadId = leadRes.data.lead?._id;
          if (leadId && sendEmail && Object.keys(questionnaire).length > 0 && selectedRecipients.size > 0) {
            await api.post(`/leads/${leadId}/intake/self-submit`, {
              questionnaire,
              subType:              subType || '',
              additionalRecipients: [...selectedRecipients],
            }).catch(() => {});
          }
          res = { data: { emailsSentTo: sendEmail ? [...selectedRecipients] : [] } };
        } else {
          res = await api.post('/public/lead/submit', payload);
        }

        setSubmittedTo(res.data.emailsSentTo || []);
        setSubmitMode('producer');
        setSubmitted(true);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setForm({ producerId: '', producerName: '', producerEmail: '', clientName: '', contactPerson: '', contactPersonLastName: '', email: '', phone: '', address: { street: '', city: '', province: '', postalCode: '' }, leadSource: 'Website', notes: '' });
    setInsuranceType(''); setSubType(''); setQuestionnaire({});
    setClaims([]); setTickets([]); setD2Claims([]); setD2Tickets([]);
    setSelectedRecipients(new Set()); setCustomEmail(''); setCustomEmailError('');
    setWhoFills(''); setStep(0); setSubmitted(false); setSubmittedTo([]); setError('');
    setPin(''); setPinVerified(false); setPinChecking(false);
    onClose();
  };

  const addCustomEmail = () => {
    const val = customEmail.trim().toLowerCase();
    if (!val) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
      setCustomEmailError('Please enter a valid email address'); return;
    }
    setSelectedRecipients((prev) => new Set([...prev, val]));
    setCustomEmail(''); setCustomEmailError('');
  };

  if (!open) return null;

  // Recompute STEPS with current whoFills for rendering
  const CURRENT_STEPS = buildSteps({ hasLogin, isAdmin, whoFills });
  const currentStepName = CURRENT_STEPS[step] || stepName;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" onClick={resetAndClose} />

      {/* Drawer */}
      <div className="fixed right-0 top-0 h-full z-50 w-full sm:w-[520px] lg:w-[560px]
        flex flex-col bg-white shadow-2xl animate-[slideInRight_.25s_ease-out]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4
          bg-gradient-to-r from-indigo-700 to-indigo-500 text-white shrink-0">
          <div>
            <h2 className="text-lg font-bold">New Insurance Lead</h2>
            <p className="text-indigo-200 text-xs mt-0.5">
              Step {step + 1} of {CURRENT_STEPS.length} — {currentStepName}
              {loggedInUser && (
                <span className="ml-2 bg-white/20 px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize">
                  {loggedInUser.role}
                </span>
              )}
            </p>
          </div>
          <button onClick={resetAndClose}
            className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Progress bar */}
        <div className="h-1 bg-indigo-100 shrink-0">
          <div className="h-full bg-indigo-600 transition-all duration-300"
            style={{ width: `${((step + 1) / CURRENT_STEPS.length) * 100}%` }} />
        </div>

        {/* Step pills */}
        <div className="flex items-center px-6 py-3 gap-1 overflow-x-auto shrink-0 bg-gray-50 border-b border-gray-200">
          {CURRENT_STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-1 shrink-0">
              <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors
                ${i === step ? 'bg-indigo-600 text-white' : i < step ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-500'}`}>
                {i < step ? <CheckCircle2 className="w-3 h-3" /> : <span className="w-4 text-center">{i + 1}</span>}
                <span className="hidden sm:inline">{s}</span>
              </div>
              {i < CURRENT_STEPS.length - 1 && <ChevronRight className="w-3 h-3 text-gray-400 shrink-0" />}
            </div>
          ))}
        </div>

        {/* Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-6 py-5">
          {submitted ? (
            <SuccessView
              onClose={resetAndClose}
              sentTo={submittedTo}
              mode={submitMode}
              clientName={form.clientName}
            />
          ) : (
            <>
              {error && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  {error}
                </div>
              )}

              {/* ── STEP: Producer Selection (public only) ── */}
              {currentStepName === 'Producer' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<Shield className="w-5 h-5 text-indigo-600" />}
                    title="Select Producer"
                    subtitle="Choose the producer who will manage this lead"
                  />
                  <div className="space-y-2">
                    {producers.length === 0 && (
                      <p className="text-sm text-gray-400 py-4 text-center">Loading producers…</p>
                    )}
                    {producers.map((p) => (
                      <button key={p._id}
                        onClick={() => {
                          setForm({ ...form, producerId: p._id, producerName: `${p.firstName} ${p.lastName}`, producerEmail: p.email });
                          setSelectedRecipients(new Set([p.email]));
                        }}
                        className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 text-left transition-all
                          ${form.producerId === p._id
                            ? 'border-indigo-500 bg-indigo-50'
                            : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'}`}
                      >
                        <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                          {p.firstName[0]}{p.lastName[0]}
                        </div>
                        <div>
                          <p className="font-semibold text-gray-900">{p.firstName} {p.lastName}</p>
                          <p className="text-xs text-gray-500">{p.email}</p>
                        </div>
                        {form.producerId === p._id && (
                          <CheckCircle2 className="w-5 h-5 text-indigo-600 ml-auto shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ── STEP: PIN Verification (public only) ── */}
              {currentStepName === 'PIN' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<Shield className="w-5 h-5 text-indigo-600" />}
                    title="Producer PIN Verification"
                    subtitle={`Enter the PIN for ${form.producerName} to continue`}
                  />
                  <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                      {form.producerName?.split(' ').map((n) => n[0]).join('')}
                    </div>
                    <div>
                      <p className="font-semibold text-gray-900 text-sm">{form.producerName}</p>
                      <p className="text-xs text-gray-500">{form.producerEmail}</p>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Enter PIN <span className="text-gray-400 font-normal">(4–6 digits)</span>
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(''); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleVerifyPin(); }}
                      className="w-full rounded-xl border border-gray-200 px-4 py-3 text-center text-2xl font-bold tracking-widest focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                      placeholder="••••"
                      autoFocus
                    />
                  </div>
                  {pinVerified && (
                    <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm">
                      <CheckCircle2 className="w-4 h-4 shrink-0" /> PIN verified successfully
                    </div>
                  )}
                </div>
              )}

              {/* ── STEP: Who Fills? ── */}
              {currentStepName === 'Who Fills?' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<ClipboardList className="w-5 h-5 text-indigo-600" />}
                    title="How will the questionnaire be filled?"
                    subtitle="Choose whether the producer fills it now or the client fills it via a link"
                  />
                  <div className="space-y-3">
                    <button
                      onClick={() => setWhoFills('producer')}
                      className={`w-full flex items-start gap-4 p-5 rounded-xl border-2 text-left transition-all
                        ${whoFills === 'producer'
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'}`}
                    >
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 mt-0.5
                        ${whoFills === 'producer' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                        <ClipboardList className="w-5 h-5" />
                      </div>
                      <div className="flex-1">
                        <p className="font-bold text-gray-900">Producer fills questionnaire</p>
                        <p className="text-sm text-gray-500 mt-1">Fill the insurance questionnaire now and submit. A thank-you email will be sent to the client.</p>
                      </div>
                      {whoFills === 'producer' && <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0 mt-1" />}
                    </button>

                    <button
                      onClick={() => setWhoFills('client')}
                      className={`w-full flex items-start gap-4 p-5 rounded-xl border-2 text-left transition-all
                        ${whoFills === 'client'
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'}`}
                    >
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 mt-0.5
                        ${whoFills === 'client' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                        <Link2 className="w-5 h-5" />
                      </div>
                      <div className="flex-1">
                        <p className="font-bold text-gray-900">Send link to client</p>
                        <p className="text-sm text-gray-500 mt-1">Client receives a unique link via email and fills the questionnaire themselves. Requires client email address.</p>
                      </div>
                      {whoFills === 'client' && <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0 mt-1" />}
                    </button>
                  </div>
                </div>
              )}

              {/* ── STEP: Insurance Type ── */}
              {currentStepName === 'Insurance Type' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<Shield className="w-5 h-5 text-indigo-600" />}
                    title="Insurance Type"
                    subtitle="Select the type of insurance the client needs"
                    tag="Saves to Database"
                    tagColor="indigo"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    {policyTypes.map((pt) => {
                      const isExpanded = insuranceType === pt.type;
                      const theme = typeTheme(pt.type);
                      return (
                        <div key={pt.type}
                          className={`rounded-2xl border-2 overflow-hidden transition-all duration-200 cursor-pointer
                            ${isExpanded ? `${theme.border} shadow-lg` : 'border-gray-100 hover:border-gray-300 hover:shadow-md'}`}>
                          {/* Type card */}
                          <button
                            onClick={() => {
                              if (insuranceType === pt.type) {
                                setInsuranceType('');
                                setSubType('');
                              } else {
                                setInsuranceType(pt.type);
                                setSubType('');
                              }
                            }}
                            className={`w-full p-4 text-left transition-all
                              ${isExpanded ? theme.bg : 'bg-white hover:bg-gray-50'}`}
                          >
                            <div className="flex flex-col items-center text-center gap-2">
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-sm
                                ${isExpanded ? theme.iconBg : 'bg-gray-50'}`}>
                                {typeEmoji(pt.type)}
                              </div>
                              <div>
                                <p className={`font-bold text-sm leading-tight
                                  ${isExpanded ? theme.text : 'text-gray-800'}`}>
                                  {pt.type}
                                </p>
                                {isExpanded && subType ? (
                                  <p className={`text-xs font-semibold mt-0.5 ${theme.text}`}>✓ {subType}</p>
                                ) : (
                                  <p className="text-xs text-gray-400 mt-0.5 leading-tight">
                                    {pt.subtypes?.slice(0,2).join(' · ')}{pt.subtypes?.length > 2 ? '…' : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                          </button>

                          {/* Subtypes — show when expanded */}
                          {isExpanded && pt.subtypes?.length > 0 && (
                            <div className={`px-3 pb-3 pt-2 border-t ${theme.divider} ${theme.bg}`}>
                              <div className="grid grid-cols-1 gap-1.5">
                                {pt.subtypes.map((st) => (
                                  <button key={st}
                                    onClick={() => setSubType(st)}
                                    className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold text-left transition-all
                                      ${subType === st
                                        ? `${theme.selectedBg} ${theme.selectedText} ${theme.selectedBorder}`
                                        : `bg-white ${theme.unselectedBorder} text-gray-600 hover:${theme.bg}`}`}>
                                    {subType === st ? '✓ ' : ''}{st}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── STEP: Client Details ── */}
              {currentStepName === 'Client Details' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<User className="w-5 h-5 text-indigo-600" />}
                    title="Client Information"
                    subtitle={whoFills === 'client'
                      ? 'Client email is required to send the intake link'
                      : 'This information will be saved to the CRM database'}
                    tag="Saves to Database"
                    tagColor="indigo"
                  />
                  <FieldRow label="Business / Insured's Name *">
                    <InputWithIcon icon={<User className="w-4 h-4 text-gray-400" />}
                      type="text" placeholder="Acme Corp" value={form.clientName}
                      onChange={(v) => setForm({ ...form, clientName: v })} />
                  </FieldRow>
                  <FieldRow label="Contact Person First Name">
                    <InputWithIcon icon={<User className="w-4 h-4 text-gray-400" />}
                      type="text" placeholder="John Smith" value={form.contactPerson}
                      onChange={(v) => setForm({ ...form, contactPerson: v })} />
                  </FieldRow>
                  <FieldRow label="Contact Person Last Name">
                    <InputWithIcon icon={<User className="w-4 h-4 text-gray-400" />}
                      type="text" placeholder="Smith" value={form.contactPersonLastName}
                      onChange={(v) => setForm({ ...form, contactPersonLastName: v })} />
                  </FieldRow>
                  <div className="grid grid-cols-2 gap-3">
                    <FieldRow label="Mobile Number">
                      <InputWithIcon icon={<Phone className="w-4 h-4 text-gray-400" />}
                        type="tel" placeholder="+1 (555) 000-0000" value={form.phone}
                        onChange={(v) => setForm({ ...form, phone: v })} />
                    </FieldRow>
                    <FieldRow label={whoFills === 'client' ? 'Email Address *' : 'Email Address'}>
                      <InputWithIcon icon={<Mail className="w-4 h-4 text-gray-400" />}
                        type="email" placeholder="john@email.com" value={form.email}
                        onChange={(v) => setForm({ ...form, email: v })} />
                    </FieldRow>
                  </div>
                  <div>
                    <label className="label">Address</label>
                    <CanadaAddressFields value={form.address}
                      onChange={(addr) => setForm({ ...form, address: addr })} />
                  </div>
                  <FieldRow label="How did they find us?">
                    <select value={form.leadSource}
                      onChange={(e) => setForm({ ...form, leadSource: e.target.value })}
                      className="input">
                      {['Website','Referral','Social Media','Cold Call','Walk-in','Email Campaign','Other'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </FieldRow>
                  <FieldRow label="Initial Notes">
                    <textarea value={form.notes} rows={3}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      className="input resize-none" placeholder="Briefly describe client's requirements…" />
                  </FieldRow>
                </div>
              )}

              {/* ── STEP: Questionnaire (producer fills path only) ── */}
              {currentStepName === 'Questionnaire' && (
                <div className="space-y-5">
                  <SectionHeader
                    icon={<Mail className="w-5 h-5 text-amber-600" />}
                    title="Policy Questionnaire"
                    subtitle="These details are sent via email and are NOT stored in the CRM database"
                    tag="Email Only — Not Saved"
                    tagColor="amber"
                  />

                  {/* Email recipients */}
                  <div className="rounded-xl border-2 border-indigo-100 bg-indigo-50 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 bg-indigo-100">
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-indigo-700" />
                        <span className="text-sm font-bold text-indigo-800">Send Questionnaire To</span>
                      </div>
                      <span className="text-xs text-indigo-600 bg-indigo-200 px-2 py-0.5 rounded-full font-medium">
                        {selectedRecipients.size} selected
                      </span>
                    </div>
                    <div className="p-4 space-y-3">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <div className={`w-10 h-5 rounded-full relative transition-colors ${sendEmail ? 'bg-indigo-600' : 'bg-gray-300'}`}
                          onClick={() => setSendEmail(!sendEmail)}>
                          <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${sendEmail ? 'translate-x-5' : 'translate-x-0.5'}`} />
                        </div>
                        <span className={`text-sm font-semibold ${sendEmail ? 'text-indigo-800' : 'text-gray-500'}`}>
                          {sendEmail ? 'Email will be sent' : 'Email disabled'}
                        </span>
                      </label>

                      {sendEmail && (
                        <>
                          {loggedInUser && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">You ({loggedInUser.role})</p>
                              <div className="flex items-center gap-3 p-3 rounded-xl bg-indigo-50 border-2 border-indigo-300">
                                <input type="checkbox"
                                  checked={selectedRecipients.has(loggedInUser.email)}
                                  onChange={(e) => {
                                    const next = new Set(selectedRecipients);
                                    e.target.checked ? next.add(loggedInUser.email) : next.delete(loggedInUser.email);
                                    setSelectedRecipients(next);
                                  }}
                                  className="rounded border-indigo-400 text-indigo-600 w-4 h-4" />
                                <div className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                  {loggedInUser.firstName?.[0]}{loggedInUser.lastName?.[0]}
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-800">{loggedInUser.firstName} {loggedInUser.lastName}</p>
                                  <p className="text-xs text-gray-500">{loggedInUser.email}</p>
                                </div>
                                <span className="ml-auto text-xs bg-indigo-200 text-indigo-800 px-2 py-0.5 rounded-full font-semibold capitalize">{loggedInUser.role}</span>
                              </div>
                            </div>
                          )}

                          {form.producerEmail && form.producerEmail !== loggedInUser?.email && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Assigned Producer</p>
                              <label className="flex items-center gap-3 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-indigo-300 transition-colors">
                                <input type="checkbox"
                                  checked={selectedRecipients.has(form.producerEmail)}
                                  onChange={(e) => {
                                    const next = new Set(selectedRecipients);
                                    e.target.checked ? next.add(form.producerEmail) : next.delete(form.producerEmail);
                                    setSelectedRecipients(next);
                                  }}
                                  className="rounded border-gray-300 text-indigo-600 w-4 h-4" />
                                <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                  {form.producerName.split(' ').map((n) => n[0]).join('').slice(0, 2)}
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-800">{form.producerName}</p>
                                  <p className="text-xs text-gray-500">{form.producerEmail}</p>
                                </div>
                                <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">Producer</span>
                              </label>
                            </div>
                          )}

                          {availableRecipients.admins?.filter(a => a.email !== loggedInUser?.email).length > 0 && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Admins</p>
                              <div className="space-y-2">
                                {availableRecipients.admins.filter(a => a.email !== loggedInUser?.email).map((a) => (
                                  <label key={a._id} className="flex items-center gap-3 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-indigo-300 transition-colors">
                                    <input type="checkbox"
                                      checked={selectedRecipients.has(a.email)}
                                      onChange={(e) => {
                                        const next = new Set(selectedRecipients);
                                        e.target.checked ? next.add(a.email) : next.delete(a.email);
                                        setSelectedRecipients(next);
                                      }}
                                      className="rounded border-gray-300 text-indigo-600 w-4 h-4" />
                                    <div className="w-8 h-8 rounded-full bg-rose-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                      {a.firstName[0]}{a.lastName[0]}
                                    </div>
                                    <div>
                                      <p className="text-sm font-semibold text-gray-800">{a.firstName} {a.lastName}</p>
                                      <p className="text-xs text-gray-500">{a.email}</p>
                                    </div>
                                    <span className="ml-auto text-xs bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-medium">Admin</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {availableRecipients.managers?.filter(m => m.email !== loggedInUser?.email).length > 0 && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Managers</p>
                              <div className="space-y-2">
                                {availableRecipients.managers.filter(m => m.email !== loggedInUser?.email).map((m) => (
                                  <label key={m._id} className="flex items-center gap-3 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-indigo-300 transition-colors">
                                    <input type="checkbox"
                                      checked={selectedRecipients.has(m.email)}
                                      onChange={(e) => {
                                        const next = new Set(selectedRecipients);
                                        e.target.checked ? next.add(m.email) : next.delete(m.email);
                                        setSelectedRecipients(next);
                                      }}
                                      className="rounded border-gray-300 text-indigo-600 w-4 h-4" />
                                    <div className="w-8 h-8 rounded-full bg-purple-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                      {m.firstName[0]}{m.lastName[0]}
                                    </div>
                                    <div>
                                      <p className="text-sm font-semibold text-gray-800">{m.firstName} {m.lastName}</p>
                                      <p className="text-xs text-gray-500">{m.email}</p>
                                    </div>
                                    <span className="ml-auto text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full font-medium">Manager</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {availableRecipients.producers?.filter(p => p.email !== form.producerEmail && p.email !== loggedInUser?.email).length > 0 && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Other Producers</p>
                              <div className="space-y-2">
                                {availableRecipients.producers.filter(p => p.email !== form.producerEmail && p.email !== loggedInUser?.email).map((p) => (
                                  <label key={p._id} className="flex items-center gap-3 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-indigo-300 transition-colors">
                                    <input type="checkbox"
                                      checked={selectedRecipients.has(p.email)}
                                      onChange={(e) => {
                                        const next = new Set(selectedRecipients);
                                        e.target.checked ? next.add(p.email) : next.delete(p.email);
                                        setSelectedRecipients(next);
                                      }}
                                      className="rounded border-gray-300 text-indigo-600 w-4 h-4" />
                                    <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                      {p.firstName[0]}{p.lastName[0]}
                                    </div>
                                    <div>
                                      <p className="text-sm font-semibold text-gray-800">{p.firstName} {p.lastName}</p>
                                      <p className="text-xs text-gray-500">{p.email}</p>
                                    </div>
                                    <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">Producer</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Add Custom Email</p>
                            <div className="flex gap-2">
                              <input type="email" value={customEmail}
                                onChange={(e) => { setCustomEmail(e.target.value); setCustomEmailError(''); }}
                                placeholder="other@example.com"
                                className="input flex-1 text-sm"
                                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomEmail(); } }} />
                              <button type="button" onClick={addCustomEmail} className="btn-primary btn-sm px-3 shrink-0">Add</button>
                            </div>
                            {customEmailError && <p className="text-xs text-red-600 mt-1">{customEmailError}</p>}
                          </div>

                          {[...selectedRecipients].filter((e) =>
                            e !== form.producerEmail &&
                            e !== loggedInUser?.email &&
                            !availableRecipients.managers?.find((m) => m.email === e) &&
                            !availableRecipients.admins?.find((a) => a.email === e) &&
                            !availableRecipients.producers?.find((p) => p.email === e)
                          ).map((e) => (
                            <div key={e} className="flex items-center gap-3 p-3 rounded-xl bg-white border border-dashed border-gray-300">
                              <div className="w-8 h-8 rounded-full bg-gray-400 text-white flex items-center justify-center font-bold text-xs shrink-0">@</div>
                              <p className="text-sm text-gray-700 flex-1 truncate">{e}</p>
                              <button type="button"
                                onClick={() => { const n = new Set(selectedRecipients); n.delete(e); setSelectedRecipients(n); }}
                                className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Questions grouped by section */}
                  {loading ? (
                    <div className="flex items-center justify-center py-12">
                      <div className="spinner" style={{ width: '2rem', height: '2rem' }} />
                    </div>
                  ) : (
                    Object.entries(grouped).map(([sectionName, sectionQs]) => {
                      // Hide Driver 2 section if otherDriver !== 'Yes'
                      if (sectionName === 'Driver 2' && questionnaire.otherDriver !== 'Yes') return null;

                      // Filter visible questions
                      const visibleQs = sectionQs.filter((q) => {
                        if (q.showIf && questionnaire[q.showIf.key] !== q.showIf.value) return false;
                        if (q.key === 'dailyKm'   && questionnaire.usage    !== 'Commute') return false;
                        if (q.key === 'd2DailyKm' && questionnaire.d2Usage  !== 'Commute') return false;
                        return true;
                      });
                      if (visibleQs.length === 0) return null;

                      return (
                        <div key={sectionName}>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700
                            bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 mb-3">
                            {sectionName}
                          </h4>
                          <div className="space-y-3">
                            {visibleQs.map((q) => {
                              // Claims
                              if (q.key === 'claims') return (
                                <div key={q.key} className="space-y-2">
                                  <QuestionField question={q} value={questionnaire[q.key] || ''} onChange={(v) => setQ(q.key, v)} />
                                  {questionnaire.claims === 'Yes' && (
                                    <DrawerClaimsSection claims={claims} onChange={setClaims} />
                                  )}
                                </div>
                              );
                              if (q.key === 'd2Claims') return (
                                <div key={q.key} className="space-y-2">
                                  <QuestionField question={q} value={questionnaire[q.key] || ''} onChange={(v) => setQ(q.key, v)} />
                                  {questionnaire.d2Claims === 'Yes' && (
                                    <DrawerClaimsSection claims={d2Claims} onChange={setD2Claims} />
                                  )}
                                </div>
                              );
                              // Tickets
                              if (q.key === 'tickets') return (
                                <div key={q.key} className="space-y-2">
                                  <QuestionField question={q} value={questionnaire[q.key] || ''} onChange={(v) => setQ(q.key, v)} />
                                  {questionnaire.tickets === 'Yes' && (
                                    <DrawerTicketsSection tickets={tickets} onChange={setTickets} />
                                  )}
                                </div>
                              );
                              if (q.key === 'd2Tickets') return (
                                <div key={q.key} className="space-y-2">
                                  <QuestionField question={q} value={questionnaire[q.key] || ''} onChange={(v) => setQ(q.key, v)} />
                                  {questionnaire.d2Tickets === 'Yes' && (
                                    <DrawerTicketsSection tickets={d2Tickets} onChange={setD2Tickets} />
                                  )}
                                </div>
                              );
                              return (
                                <QuestionField key={q.key} question={q}
                                  value={questionnaire[q.key] || ''}
                                  onChange={(v) => setQ(q.key, v)} />
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* ── STEP: Assign Producer (admin only) ── */}
              {currentStepName === 'Assign Producer' && (
                <div className="space-y-4">
                  <SectionHeader
                    icon={<User className="w-5 h-5 text-indigo-600" />}
                    title="Assign Producer"
                    subtitle="Choose who will manage this lead. Defaults to you if no one is selected."
                  />
                  <button
                    onClick={() => setForm((f) => ({
                      ...f,
                      producerId:    loggedInUser._id,
                      producerName:  `${loggedInUser.firstName} ${loggedInUser.lastName}`,
                      producerEmail: loggedInUser.email,
                    }))}
                    className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 text-left transition-all ${
                      form.producerId === loggedInUser._id
                        ? 'border-indigo-500 bg-indigo-50'
                        : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                      {loggedInUser.firstName?.[0]}{loggedInUser.lastName?.[0]}
                    </div>
                    <div className="flex-1">
                      <p className="font-semibold text-gray-900">
                        {loggedInUser.firstName} {loggedInUser.lastName}
                        <span className="ml-2 text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-medium">Myself</span>
                      </p>
                      <p className="text-xs text-gray-500">{loggedInUser.email}</p>
                    </div>
                    {form.producerId === loggedInUser._id && (
                      <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0" />
                    )}
                  </button>

                  {producers.length > 0 && (
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-xs text-gray-400 font-medium">or assign to a producer</span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  <div className="space-y-2">
                    {producers.map((p) => (
                      <button key={p._id}
                        onClick={() => {
                          setForm((f) => ({
                            ...f,
                            producerId:    p._id,
                            producerName:  `${p.firstName} ${p.lastName}`,
                            producerEmail: p.email,
                          }));
                          // Auto-add assigned producer to recipients
                          setSelectedRecipients((prev) => new Set([...prev, p.email]));
                        }}
                        className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 text-left transition-all ${
                          form.producerId === p._id
                            ? 'border-indigo-500 bg-indigo-50'
                            : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                          {p.firstName?.[0]}{p.lastName?.[0]}
                        </div>
                        <div className="flex-1">
                          <p className="font-semibold text-gray-900">{p.firstName} {p.lastName}</p>
                          <p className="text-xs text-gray-500">{p.email}</p>
                        </div>
                        {form.producerId === p._id && (
                          <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>

                  {form.producerId && (
                    <div className="mt-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <p className="text-sm text-emerald-800">
                        Lead will be assigned to <strong>{form.producerName}</strong>
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ── STEP: Review & Submit ── */}
              {currentStepName === 'Review & Submit' && (
                <div className="space-y-5">
                  <SectionHeader
                    icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                    title="Review & Submit"
                    subtitle="Please confirm the details before submitting"
                  />

                  <ReviewCard title="Saved to Database" color="indigo">
                    {form.producerName && <ReviewRow label="Producer" value={form.producerName} />}
                    {!form.producerName && loggedInUser && (
                      <ReviewRow label="Producer" value={`${loggedInUser.firstName} ${loggedInUser.lastName} (self)`} />
                    )}
                    <ReviewRow label="Business / Insured's Name" value={form.clientName} />
                    {form.contactPerson && <ReviewRow label="Contact Person First Name" value={form.contactPerson} />}
                    {form.contactPersonLastName && <ReviewRow label="Contact Person Last Name" value={form.contactPersonLastName} />}
                    <ReviewRow label="Phone"       value={form.phone || '—'} />
                    <ReviewRow label="Email"       value={form.email || '—'} />
                    <ReviewRow label="Address"     value={formatAddressString(form.address) || '—'} />
                    <ReviewRow label="Insurance"   value={`${insuranceType}${subType ? ` — ${subType}` : ''}`} />
                    <ReviewRow label="Lead Source" value={form.leadSource} />
                    {form.notes && <ReviewRow label="Notes" value={form.notes} />}
                  </ReviewCard>

                  {whoFills === 'client' && (
                    <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex items-start gap-3">
                      <Link2 className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-indigo-800">Intake link will be sent to client</p>
                        <p className="text-xs text-indigo-600 mt-0.5">{form.email} · Link expires in 48 hours</p>
                      </div>
                    </div>
                  )}

                  {whoFills === 'producer' && Object.keys(questionnaire).filter((k) => questionnaire[k]).length > 0 && (
                    <ReviewCard title={`Email Only — Questionnaire (${sendEmail ? `Will be sent to ${selectedRecipients.size} recipient(s)` : 'Email disabled'})`} color="amber">
                      {sendEmail && selectedRecipients.size > 0 && (
                        <div className="px-4 py-3 bg-amber-50/50">
                          <p className="text-xs font-semibold text-amber-700 mb-1">Will be emailed to:</p>
                          {[...selectedRecipients].map((e) => (
                            <span key={e} className="inline-flex items-center gap-1 mr-1.5 mb-1 px-2 py-0.5 rounded-full bg-white border border-amber-200 text-xs text-amber-800">{e}</span>
                          ))}
                        </div>
                      )}
                      {Object.entries(questionnaire).map(([k, v]) => v ? (
                        <ReviewRow key={k}
                          label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())}
                          value={String(v)} />
                      ) : null)}
                    </ReviewCard>
                  )}

                  <p className="text-xs text-gray-400 text-center">
                    By submitting, you confirm the information is accurate.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!submitted && (
          <div className="shrink-0 px-6 py-4 border-t border-gray-200 bg-white flex items-center justify-between gap-3">
            {step > 0 ? (
              <button onClick={handleBack} className="btn-outline flex items-center gap-2">
                <ChevronLeft className="w-4 h-4" /> Back
              </button>
            ) : <div />}
            <div className="flex items-center gap-3">
              <button onClick={resetAndClose} className="btn-secondary">Cancel</button>
              {step < CURRENT_STEPS.length - 1 ? (
                currentStepName === 'PIN' ? (
                  <button onClick={handleVerifyPin} disabled={pin.length < 4 || pinChecking}
                    className="btn-primary flex items-center gap-2 disabled:opacity-50">
                    {pinChecking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
                    {pinChecking ? 'Verifying…' : 'Verify PIN'}
                  </button>
                ) : (
                  <button onClick={handleNext} disabled={!canNext()}
                    className="btn-primary flex items-center gap-2 disabled:opacity-50">
                    Continue <ChevronRight className="w-4 h-4" />
                  </button>
                )
              ) : (
                <button onClick={handleSubmit} disabled={submitting}
                  className="btn-primary flex items-center gap-2 disabled:opacity-60">
                  <Send className="w-4 h-4" />
                  {submitting
                    ? 'Submitting…'
                    : whoFills === 'client' ? 'Send Link to Client' : 'Submit Lead'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); }
          to   { transform: translateX(0); }
        }
      `}</style>
    </>
  );
}

/* ─── Sub-components ───────────────────────────────────────── */
function typeEmoji(type) {
  const map = {
    'Auto Insurance': '🚗', 'Home Insurance': '🏠', 'Commercial Insurance': '🏢',
    'Life Insurance': '💛', 'Travel Insurance': '✈️', 'Vacant Land': '🌿',
    'Snow Removal': '❄️', 'Trades & Contractors': '🔧',
  };
  return map[type] || '📋';
}

function typeTheme(type) {
  const themes = {
    'Auto Insurance':        { bg: 'bg-blue-50',   border: 'border-blue-400',   iconBg: 'bg-blue-100',   text: 'text-blue-700',   divider: 'border-blue-100',   selectedBg: 'bg-blue-600',   selectedText: 'text-white', selectedBorder: 'border-blue-600',   unselectedBorder: 'border-blue-100' },
    'Home Insurance':        { bg: 'bg-emerald-50', border: 'border-emerald-400',iconBg: 'bg-emerald-100',text: 'text-emerald-700',divider: 'border-emerald-100',selectedBg: 'bg-emerald-600',selectedText: 'text-white', selectedBorder: 'border-emerald-600',unselectedBorder: 'border-emerald-100' },
    'Commercial Insurance':  { bg: 'bg-orange-50',  border: 'border-orange-400', iconBg: 'bg-orange-100', text: 'text-orange-700', divider: 'border-orange-100', selectedBg: 'bg-orange-500', selectedText: 'text-white', selectedBorder: 'border-orange-500', unselectedBorder: 'border-orange-100' },
    'Life Insurance':        { bg: 'bg-pink-50',    border: 'border-pink-400',   iconBg: 'bg-pink-100',   text: 'text-pink-700',   divider: 'border-pink-100',   selectedBg: 'bg-pink-600',   selectedText: 'text-white', selectedBorder: 'border-pink-600',   unselectedBorder: 'border-pink-100' },
    'Travel Insurance':      { bg: 'bg-sky-50',     border: 'border-sky-400',    iconBg: 'bg-sky-100',    text: 'text-sky-700',    divider: 'border-sky-100',    selectedBg: 'bg-sky-600',    selectedText: 'text-white', selectedBorder: 'border-sky-600',    unselectedBorder: 'border-sky-100' },
    'Vacant Land':           { bg: 'bg-green-50',   border: 'border-green-400',  iconBg: 'bg-green-100',  text: 'text-green-700',  divider: 'border-green-100',  selectedBg: 'bg-green-600',  selectedText: 'text-white', selectedBorder: 'border-green-600',  unselectedBorder: 'border-green-100' },
    'Snow Removal':          { bg: 'bg-cyan-50',    border: 'border-cyan-400',   iconBg: 'bg-cyan-100',   text: 'text-cyan-700',   divider: 'border-cyan-100',   selectedBg: 'bg-cyan-600',   selectedText: 'text-white', selectedBorder: 'border-cyan-600',   unselectedBorder: 'border-cyan-100' },
    'Trades & Contractors':  { bg: 'bg-amber-50',   border: 'border-amber-400',  iconBg: 'bg-amber-100',  text: 'text-amber-700',  divider: 'border-amber-100',  selectedBg: 'bg-amber-500',  selectedText: 'text-white', selectedBorder: 'border-amber-500',  unselectedBorder: 'border-amber-100' },
  };
  return themes[type] || { bg: 'bg-indigo-50', border: 'border-indigo-400', iconBg: 'bg-indigo-100', text: 'text-indigo-700', divider: 'border-indigo-100', selectedBg: 'bg-indigo-600', selectedText: 'text-white', selectedBorder: 'border-indigo-600', unselectedBorder: 'border-indigo-100' };
}

function SectionHeader({ icon, title, subtitle, tag, tagColor }) {
  const tagColors = { indigo: 'bg-indigo-100 text-indigo-700', amber: 'bg-amber-100 text-amber-700', green: 'bg-emerald-100 text-emerald-700' };
  return (
    <div className="flex items-start gap-3 pb-2 mb-2 border-b border-gray-100">
      <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center shrink-0 mt-0.5">{icon}</div>
      <div className="flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-bold text-gray-900">{title}</h3>
          {tag && <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${tagColors[tagColor] || tagColors.indigo}`}>{tag}</span>}
        </div>
        <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>
      </div>
    </div>
  );
}

function FieldRow({ label, children }) {
  return <div><label className="label">{label}</label>{children}</div>;
}

function InputWithIcon({ icon, onChange, ...props }) {
  return (
    <div className="relative">
      <div className="absolute left-3 top-1/2 -translate-y-1/2">{icon}</div>
      <input {...props} className="input pl-9" onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function DrawerClaimsSection({ claims, onChange }) {
  const add    = () => onChange([...claims, { claimDate: '', claimType: '', atFault: '' }]);
  const remove = (i) => onChange(claims.filter((_, idx) => idx !== i));
  const update = (i, f, v) => { const u = [...claims]; u[i] = { ...u[i], [f]: v }; onChange(u); };
  return (
    <div className="space-y-2 pl-2 border-l-2 border-indigo-200">
      {claims.map((c, i) => (
        <div key={i} className="bg-indigo-50 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-700">Claim {i + 1}</span>
            <button type="button" onClick={() => remove(i)} className="text-red-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <input type="date" value={c.claimDate} onChange={(e) => update(i, 'claimDate', e.target.value)} className="input text-sm" placeholder="Claim Date" />
          <input type="text" value={c.claimType} onChange={(e) => update(i, 'claimType', e.target.value)} className="input text-sm" placeholder="Reason / Type of Claim" />
          <select value={c.atFault} onChange={(e) => update(i, 'atFault', e.target.value)} className="input text-sm">
            <option value="">At Fault? — Select</option>
            <option>Yes</option><option>No</option>
          </select>
        </div>
      ))}
      <button type="button" onClick={add} className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 border border-dashed border-indigo-300 rounded-lg px-3 py-2 w-full justify-center">
        <Plus className="w-3.5 h-3.5" /> Add Claim
      </button>
    </div>
  );
}

function DrawerTicketsSection({ tickets, onChange }) {
  const add    = () => onChange([...tickets, { ticketDate: '', ticketType: '' }]);
  const remove = (i) => onChange(tickets.filter((_, idx) => idx !== i));
  const update = (i, f, v) => { const u = [...tickets]; u[i] = { ...u[i], [f]: v }; onChange(u); };
  return (
    <div className="space-y-2 pl-2 border-l-2 border-amber-200">
      {tickets.map((t, i) => (
        <div key={i} className="bg-amber-50 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700">Ticket {i + 1}</span>
            <button type="button" onClick={() => remove(i)} className="text-red-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <input type="date" value={t.ticketDate} onChange={(e) => update(i, 'ticketDate', e.target.value)} className="input text-sm" placeholder="Ticket Date" />
          <input type="text" value={t.ticketType} onChange={(e) => update(i, 'ticketType', e.target.value)} className="input text-sm" placeholder="Reason / Type" />
        </div>
      ))}
      <button type="button" onClick={add} className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 hover:text-amber-800 border border-dashed border-amber-300 rounded-lg px-3 py-2 w-full justify-center">
        <Plus className="w-3.5 h-3.5" /> Add Ticket / Conviction
      </button>
    </div>
  );
}

function QuestionField({ question: q, value, onChange }) {
  if (q.type === 'select') return (
    <div>
      <label className="label text-gray-600">{q.label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="input">
        <option value="">— Select —</option>
        {q.options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
  if (q.type === 'textarea') return (
    <div>
      <label className="label text-gray-600">{q.label}</label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} className="input resize-none" rows={3} placeholder={q.label} />
    </div>
  );
  return (
    <div>
      <label className="label text-gray-600">{q.label}</label>
      <input type={q.type} value={value} onChange={(e) => onChange(e.target.value)} className="input" placeholder={q.label} />
    </div>
  );
}

function ReviewCard({ title, color, children }) {
  const colors = { indigo: 'border-indigo-200 bg-indigo-50', amber: 'border-amber-200 bg-amber-50' };
  const headerColors = { indigo: 'bg-indigo-100 text-indigo-800', amber: 'bg-amber-100 text-amber-800' };
  return (
    <div className={`rounded-xl border overflow-hidden ${colors[color]}`}>
      <div className={`px-4 py-2 text-xs font-bold uppercase tracking-wider ${headerColors[color]}`}>{title}</div>
      <div className="divide-y divide-gray-100">{children}</div>
    </div>
  );
}

function ReviewRow({ label, value }) {
  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <span className="text-xs text-gray-500 w-32 shrink-0 pt-0.5">{label}</span>
      <span className="text-sm font-medium text-gray-800 break-words flex-1">{value}</span>
    </div>
  );
}

function SuccessView({ onClose, sentTo = [], mode, clientName }) {
  const isClientMode = mode === 'client';
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center gap-4">
      <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
        <CheckCircle2 className="w-9 h-9 text-emerald-600" />
      </div>
      <h3 className="text-xl font-bold text-gray-900">
        {isClientMode ? 'Link Sent!' : 'Lead Submitted!'}
      </h3>
      <p className="text-sm text-gray-500 max-w-xs">
        {isClientMode
          ? `A unique intake form link has been sent to ${sentTo[0] || 'the client'}. It expires in 48 hours.`
          : 'Client details saved to the CRM database.'}
      </p>
      {!isClientMode && sentTo.length > 0 && (
        <div className="w-full max-w-xs bg-indigo-50 rounded-xl border border-indigo-100 p-4 text-left">
          <p className="text-xs font-bold text-indigo-700 uppercase tracking-wide mb-2">Questionnaire emailed to:</p>
          {sentTo.map((e) => (
            <div key={e} className="flex items-center gap-2 py-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="text-xs text-indigo-800 truncate">{e}</span>
            </div>
          ))}
        </div>
      )}
      {isClientMode && (
        <div className="w-full max-w-xs bg-amber-50 rounded-xl border border-amber-200 p-4 text-left">
          <p className="text-xs font-bold text-amber-700 uppercase tracking-wide mb-1">What happens next</p>
          <p className="text-xs text-amber-700 leading-relaxed">
            {clientName} will receive an email with the link to fill the insurance questionnaire. Once submitted, you'll receive their responses.
          </p>
        </div>
      )}
      <button onClick={onClose} className="btn-primary mt-2">Done</button>
    </div>
  );
}
