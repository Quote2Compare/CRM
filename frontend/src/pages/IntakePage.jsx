/**
 * IntakePage — Public client self-service questionnaire
 * URL: /intake/:token
 * No login required — accessed via unique link sent by producer
 */
import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, ChevronRight, ChevronLeft, Send, Loader2 } from 'lucide-react';
import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || '';
const intakeApi = axios.create({ baseURL: `${API_URL}/api/v1`, headers: { 'Content-Type': 'application/json' } });

/* ── Read-only display field ─────────────────────────────── */
function ReadOnlyField({ label, value }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">{label}</label>
      <div className="w-full rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-800 font-medium min-h-[46px] flex items-center">
        {value || <span className="text-gray-400 font-normal">—</span>}
      </div>
    </div>
  );
}

/* ── Question field renderer ─────────────────────────────── */
function QuestionField({ q, value, onChange }) {
  const base = 'w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all';

  if (q.type === 'select') return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{q.label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={base} style={{ appearance:'none' }}>
        <option value="">— Select —</option>
        {q.options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
  if (q.type === 'textarea') return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{q.label}</label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} className={`${base} resize-none`} rows={3} />
    </div>
  );
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{q.label}</label>
      <input type={q.type} value={value} onChange={(e) => onChange(e.target.value)} className={base} />
    </div>
  );
}

export default function IntakePage() {
  const { token } = useParams();

  const [status, setStatus]       = useState('loading'); // loading | valid | invalid | submitted
  const [errorMsg, setErrorMsg]   = useState('');
  const [tokenData, setTokenData] = useState(null);

  // Step: 0 = client details, 1 = questionnaire
  const [step, setStep]           = useState(0);
  const [subType, setSubType]     = useState('');
  const [questionnaire, setQuestionnaire] = useState({});
  const [clientDetails, setClientDetails] = useState({
    phone: '', email: '', street: '', city: '', province: '', postalCode: '',
  });
  const [submitting, setSubmitting] = useState(false);

  /* ── Verify token on load ─────────────────────────────── */
  useEffect(() => {
    intakeApi.get(`/intake/${token}`)
      .then((r) => {
        setTokenData(r.data);
        // Pre-fill ALL client details from lead
        const l = r.data.lead;
        setClientDetails({
          phone:      l.phone      || '',
          email:      l.email      || '',
          street:     l.street     || '',
          city:       l.city       || '',
          province:   l.province   || '',
          postalCode: l.postalCode || '',
        });
        // Pre-select subType if already set on the lead
        if (l.subType) setSubType(l.subType);
        setStatus('valid');
      })
      .catch((err) => {
        setErrorMsg(err.response?.data?.message || 'Invalid or expired link.');
        setStatus('invalid');
      });
  }, [token]);

  const setQ = (key, val) => setQuestionnaire((prev) => ({ ...prev, [key]: val }));

  /* ── Submit ───────────────────────────────────────────── */
  const handleSubmit = async () => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      await intakeApi.post(`/intake/${token}/submit`, {
        clientDetails,
        questionnaire,
        subType,
      });
      setStatus('submitted');
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || 'Submission failed. Please try again.';
      setErrorMsg(msg);
    } finally { setSubmitting(false); }
  };

  /* ── Group questions by section ───────────────────────── */
  const grouped = {};
  (tokenData?.policyType?.questions || []).forEach((q) => {
    if (!grouped[q.section]) grouped[q.section] = [];
    grouped[q.section].push(q);
  });

  /* ─────────────────────────────────────────────────────── */
  if (status === 'loading') return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 to-indigo-800">
      <div className="text-center space-y-3">
        <Loader2 className="w-10 h-10 text-white/60 animate-spin mx-auto" />
        <p className="text-white/60 text-sm">Verifying your link…</p>
      </div>
    </div>
  );

  if (status === 'invalid') return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 to-indigo-800 p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-8 h-8 text-red-500" />
        </div>
        <h2 className="text-xl font-bold text-gray-900">Link Unavailable</h2>
        <p className="text-gray-500 text-sm">{errorMsg}</p>
        <p className="text-xs text-gray-400">Please contact your producer to get a new link.</p>
      </div>
    </div>
  );

  if (status === 'submitted') return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 to-indigo-800 p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
        <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 px-8 py-8 text-center">
          <CheckCircle2 className="w-14 h-14 text-white mx-auto mb-3" />
          <h2 className="text-2xl font-bold text-white">Application Submitted!</h2>
          <p className="text-emerald-100 text-sm mt-1">Thank you for completing your insurance application</p>
        </div>
        <div className="px-8 py-6 text-center space-y-3">
          <p className="text-gray-700 text-sm leading-relaxed">
            Your information has been received by{' '}
            <strong>{tokenData?.producer?.firstName} {tokenData?.producer?.lastName}</strong>{' '}
            at <strong>Oracle RMS London North</strong>.
          </p>
          <p className="text-gray-500 text-sm">Your producer will review your application and be in touch shortly.</p>
          <div className="pt-2 pb-1">
            <p className="text-xs text-gray-400">Oracle RMS London North · Private · Authorised use only</p>
          </div>
        </div>
      </div>
    </div>
  );

  /* ── Main form ────────────────────────────────────────── */
  const { lead, producer, policyType } = tokenData;
  const hasQuestions = policyType && policyType.questions?.length > 0;
  const totalSteps   = hasQuestions ? 2 : 1;

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-indigo-900 to-purple-900 p-4 flex items-start justify-center">
      <div className="w-full max-w-xl my-6">

        {/* Header */}
        <div className="text-center mb-6">
          <p className="text-indigo-300 text-xs font-semibold tracking-widest uppercase mb-1">Oracle RMS London North</p>
          <h1 className="text-white text-2xl font-bold">Insurance Application</h1>
          <p className="text-indigo-300 text-sm mt-1">
            {lead.insuranceType} · <strong className="text-white">{lead.clientName}</strong>
            {lead.contactPerson && <span className="text-indigo-300"> · {lead.contactPerson}</span>}
          </p>
        </div>

        {/* Progress */}
        {totalSteps > 1 && (
          <div className="flex items-center gap-3 mb-5">
            {['Your Details', 'Insurance Questions'].map((label, i) => (
              <div key={i} className="flex items-center gap-2 flex-1">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                  i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-white text-indigo-900' : 'bg-white/20 text-white/50'
                }`}>
                  {i < step ? '✓' : i + 1}
                </div>
                <span className={`text-xs font-medium hidden sm:block ${i === step ? 'text-white' : 'text-white/50'}`}>{label}</span>
                {i < totalSteps - 1 && <div className="flex-1 h-px bg-white/20 ml-2" />}
              </div>
            ))}
          </div>
        )}

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">

          {/* Step 0: Client Details */}
          {step === 0 && (
            <div>
              <div className="px-6 py-5 border-b border-gray-100 bg-indigo-50">
                <h2 className="font-bold text-gray-900">Your Contact Details</h2>
                <p className="text-xs text-gray-500 mt-0.5">Your information as provided to your producer</p>
              </div>
              <div className="px-6 py-5 space-y-4">

                {/* Row 1: Business Name + Insurance Type — always locked */}
                <div className="grid grid-cols-2 gap-4">
                  <ReadOnlyField label="Business / Insured's Name" value={lead.clientName}    />
                  <ReadOnlyField label="Insurance Type"  value={lead.insuranceType} />
                </div>

                {/* Contact Person — if set */}
                {lead.contactPerson && (
                  <ReadOnlyField label="Contact Person First Name" value={lead.contactPerson} />
                )}
                {lead.contactPersonLastName && (
                  <ReadOnlyField label="Contact Person Last Name" value={lead.contactPersonLastName} />
                )}

                {/* Row 2: Phone + Email — locked */}
                <div className="grid grid-cols-2 gap-4">
                  <ReadOnlyField label="Phone" value={clientDetails.phone || '—'} />
                  <ReadOnlyField label="Email" value={clientDetails.email || '—'} />
                </div>

                {/* Street */}
                <ReadOnlyField label="Street Address" value={clientDetails.street || '—'} />

                {/* City / Province / Postal */}
                <div className="grid grid-cols-3 gap-3">
                  <ReadOnlyField label="City"        value={clientDetails.city       || '—'} />
                  <ReadOnlyField label="Province"    value={clientDetails.province   || '—'} />
                  <ReadOnlyField label="Postal Code" value={clientDetails.postalCode || '—'} />
                </div>
              </div>
              <div className="px-6 py-4 border-t border-gray-100 flex justify-end">
                {hasQuestions ? (
                  <button onClick={() => setStep(1)}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors">
                    Continue to Questions <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button onClick={handleSubmit} disabled={submitting}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors disabled:opacity-60">
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {submitting ? 'Submitting…' : 'Submit Application'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Step 1: Questionnaire */}
          {step === 1 && hasQuestions && (
            <div>
              <div className="px-6 py-5 border-b border-gray-100 bg-purple-50">
                <h2 className="font-bold text-gray-900">{policyType.type} — Questionnaire</h2>
                <p className="text-xs text-gray-500 mt-0.5">Please answer as accurately as possible</p>
              </div>

              {/* Subtype selector — read-only, pre-selected */}
              {policyType.subtypes?.length > 0 && (
                <div className="px-6 pt-5">
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Policy Subtype</label>
                  <div className="grid grid-cols-2 gap-2 mb-1">
                    {policyType.subtypes.map((s) => (
                      <div key={s}
                        className={`py-2.5 px-3 rounded-xl border-2 text-sm font-medium text-left select-none ${
                          subType === s
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                            : 'border-gray-200 text-gray-400 bg-gray-50'
                        }`}>
                        {s}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Questions grouped by section */}
              <div className="px-6 py-4 space-y-6 max-h-[55vh] overflow-y-auto">
                {Object.entries(grouped).map(([section, qs]) => (
                  <div key={section}>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 mb-3">
                      {section}
                    </h4>
                    <div className="space-y-3">
                      {qs.map((q) => (
                        <QuestionField key={q.key} q={q}
                          value={questionnaire[q.key] || ''}
                          onChange={(v) => setQ(q.key, v)} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {errorMsg && (
                <div className="mx-6 mb-3 p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />{errorMsg}
                </div>
              )}

              <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between">
                <button onClick={() => { setStep(0); setErrorMsg(''); }}
                  className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
                  <ChevronLeft className="w-4 h-4" /> Back
                </button>
                <button onClick={handleSubmit} disabled={submitting}
                  className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors disabled:opacity-60">
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {submitting ? 'Submitting…' : 'Submit Application'}
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-indigo-300/60 text-xs mt-4">
          Oracle RMS London North · Secure · Private · Authorised use only
        </p>
      </div>
    </div>
  );
}
