import { useState, useRef, useEffect } from 'react';
import {
  User, Mail, Phone, Globe, Lock, Eye, EyeOff,
  Camera, CheckCircle2, AlertTriangle, Save, Shield,
} from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Spinner } from '../components/ui.jsx';

const ROLE_COLORS = {
  admin:    'bg-indigo-600',
  manager:  'bg-purple-600',
  producer: 'bg-emerald-600',
};
const ROLE_LABELS = { admin: 'Administrator', manager: 'Manager', producer: 'Producer' };

export default function Profile() {
  const { user, refreshUser } = useAuth();

  /* ── Profile fields ─────────────────────────────── */
  const [profile, setProfile] = useState({
    firstName: user?.firstName || '',
    lastName:  user?.lastName  || '',
    email:     user?.email     || '',
    phone:     user?.phone     || '',
    country:   user?.country   || '',
  });
  const [profileSaving,  setProfileSaving]  = useState(false);
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError,   setProfileError]   = useState('');

  /* ── Password fields ────────────────────────────── */
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [showPw,    setShowPw]    = useState(false);
  const [pwSaving,  setPwSaving]  = useState(false);
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError,   setPwError]   = useState('');

  /* ── PIN fields (producer only) ─────────────────── */
  const [pinForm, setPinForm]   = useState({ currentPin: '', newPin: '', confirmPin: '' });
  const [showPin,    setShowPin]    = useState(false);
  const [pinSaving,  setPinSaving]  = useState(false);
  const [pinSuccess, setPinSuccess] = useState('');
  const [pinError,   setPinError]   = useState('');

  /* ── Avatar ─────────────────────────────────────── */
  const [avatarUrl,     setAvatarUrl]     = useState(user?.avatarUrl || '');
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [avatarError,   setAvatarError]   = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    setProfile({
      firstName: user?.firstName || '',
      lastName:  user?.lastName  || '',
      email:     user?.email     || '',
      phone:     user?.phone     || '',
      country:   user?.country   || '',
    });
    setAvatarUrl(user?.avatarUrl || '');
  }, [user]);

  /* ── Handlers ───────────────────────────────────── */
  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileSaving(true); setProfileError(''); setProfileSuccess('');
    try {
      await api.put('/users/me/profile', profile);
      await refreshUser();
      setProfileSuccess('Profile updated successfully.');
    } catch (err) {
      setProfileError(err.response?.data?.message || 'Failed to update profile.');
    } finally { setProfileSaving(false); }
  };
  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwError(''); setPwSuccess('');
    if (pwForm.newPassword.length < 6) { setPwError('New password must be at least 6 characters.'); return; }
    if (pwForm.newPassword !== pwForm.confirm) { setPwError('Passwords do not match.'); return; }
    setPwSaving(true);
    try {
      await api.post('/users/me/change-password', {
        currentPassword: pwForm.currentPassword,
        newPassword:     pwForm.newPassword,
      });
      setPwSuccess('Password changed! Other sessions have been signed out.');
      setPwForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      setPwError(err.response?.data?.message || 'Failed to change password.');
    } finally { setPwSaving(false); }
  };

  const handlePinSave = async (e) => {
    e.preventDefault();
    setPinError(''); setPinSuccess('');
    if (!/^\d{4,6}$/.test(pinForm.newPin)) { setPinError('PIN must be 4 to 6 digits.'); return; }
    if (pinForm.newPin !== pinForm.confirmPin) { setPinError('PINs do not match.'); return; }
    setPinSaving(true);
    try {
      await api.put('/users/me/pin', {
        pin:        pinForm.newPin,
        currentPin: pinForm.currentPin || undefined,
      });
      setPinSuccess('PIN updated successfully.');
      setPinForm({ currentPin: '', newPin: '', confirmPin: '' });
      await refreshUser();
    } catch (err) {
      setPinError(err.response?.data?.message || 'Failed to update PIN.');
    } finally { setPinSaving(false); }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarLoading(true); setAvatarError('');
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await api.post('/users/me/avatar', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setAvatarUrl(res.data.avatarUrl);
      await refreshUser();
    } catch (err) {
      setAvatarError(err.response?.data?.message || 'Failed to upload avatar.');
    } finally { setAvatarLoading(false); }
  };

  const initials = `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`;

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-10">

      {/* ── Page header ─────────────────────────────── */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">My Profile</h1>
        <p className="text-sm text-gray-400 mt-0.5">Manage your account details, photo, and password.</p>
      </div>

      {/* ── Avatar card ─────────────────────────────── */}
      <div className="card p-6 flex items-center gap-6">
        {/* Avatar circle */}
        <div className="relative shrink-0">
          <div className={`w-24 h-24 rounded-2xl flex items-center justify-center text-white text-2xl font-bold overflow-hidden ${!avatarUrl ? (ROLE_COLORS[user?.role] || 'bg-indigo-600') : ''}`}>
            {avatarUrl ? (
              <img src={avatarUrl} alt="avatar" className="w-full h-full object-cover" />
            ) : initials}
          </div>
          {/* Upload overlay */}
          <button
            onClick={() => fileRef.current?.click()}
            className="absolute -bottom-1 -right-1 w-8 h-8 bg-indigo-600 hover:bg-indigo-700
              text-white rounded-xl flex items-center justify-center shadow-md transition-colors"
            title="Change photo"
          >
            {avatarLoading ? <Spinner className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp"
            className="hidden" onChange={handleAvatarChange} />
        </div>

        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-gray-900">{user?.firstName} {user?.lastName}</h2>
          <p className="text-sm text-gray-500">{user?.email}</p>
          <div className="flex items-center gap-2 mt-2">
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full text-white ${ROLE_COLORS[user?.role] || 'bg-indigo-600'}`}>
              <Shield className="w-3 h-3" />
              {ROLE_LABELS[user?.role] || user?.role}
            </span>
            {user?.lastLoginAt && (
              <span className="text-xs text-gray-400">
                Last login {new Date(user.lastLoginAt).toLocaleDateString()}
              </span>
            )}
          </div>
          {avatarError && <p className="text-xs text-red-600 mt-1">{avatarError}</p>}
          <p className="text-xs text-gray-400 mt-1">JPG, PNG or WebP · Max 5 MB</p>
        </div>
      </div>

      {/* ── Personal info form ───────────────────────── */}
      <div className="card">
        <div className="px-6 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">Personal Information</h3>
        </div>
        <form onSubmit={handleProfileSave} className="p-6 space-y-4">
          {profileError   && <Alert type="error"   msg={profileError} />}
          {profileSuccess && <Alert type="success" msg={profileSuccess} />}

          <div className="grid grid-cols-2 gap-4">
            <Field label="First Name" icon={<User className="w-4 h-4 text-gray-400" />}>
              <input value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                className="input pl-9" placeholder="First name" required />
            </Field>
            <Field label="Last Name" icon={<User className="w-4 h-4 text-gray-400" />}>
              <input value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                className="input pl-9" placeholder="Last name" required />
            </Field>
          </div>

          <Field label="Email Address" icon={<Mail className="w-4 h-4 text-gray-400" />}>
            <input
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              className="input pl-9"
              placeholder="your@email.com"
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Phone" icon={<Phone className="w-4 h-4 text-gray-400" />}>
              <input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                className="input pl-9" placeholder="+1 (555) 000-0000" />
            </Field>
            <Field label="Country / Region" icon={<Globe className="w-4 h-4 text-gray-400" />}>
              <input value={profile.country} onChange={(e) => setProfile({ ...profile, country: e.target.value })}
                className="input pl-9" placeholder="e.g. Canada" />
            </Field>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={profileSaving} className="btn-primary gap-2">
              {profileSaving ? <Spinner className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {profileSaving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>

      {/* ── Change password form ─────────────────────── */}
      <div className="card">
        <div className="px-6 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">Change Password</h3>
        </div>
        <form onSubmit={handlePasswordChange} className="p-6 space-y-4">
          {pwError   && <Alert type="error"   msg={pwError} />}
          {pwSuccess && <Alert type="success" msg={pwSuccess} />}

          <Field label="Current Password" icon={<Lock className="w-4 h-4 text-gray-400" />}>
            <input type={showPw ? 'text' : 'password'}
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="input pl-9 pr-10" placeholder="Your current password" required />
            <ShowHideBtn show={showPw} toggle={() => setShowPw((s) => !s)} />
          </Field>

          <Field label="New Password" icon={<Lock className="w-4 h-4 text-gray-400" />}>
            <input type={showPw ? 'text' : 'password'}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="input pl-9 pr-10" placeholder="At least 6 characters" required />
          </Field>

          {/* Strength bar */}
          {pwForm.newPassword && (
            <div className="flex gap-1.5">
              {[6, 8, 12].map((len) => (
                <div key={len} className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                  pwForm.newPassword.length >= len ? 'bg-indigo-500' : 'bg-gray-200'
                }`} />
              ))}
              <span className="text-xs text-gray-400 ml-1">
                {pwForm.newPassword.length < 6 ? 'Weak' : pwForm.newPassword.length < 10 ? 'Fair' : 'Strong'}
              </span>
            </div>
          )}

          <Field label="Confirm New Password" icon={<Lock className="w-4 h-4 text-gray-400" />}>
            <input type={showPw ? 'text' : 'password'}
              value={pwForm.confirm}
              onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
              className={`input pl-9 ${pwForm.confirm && pwForm.confirm !== pwForm.newPassword ? 'input-error' : ''}`}
              placeholder="Re-enter new password" required />
            {pwForm.confirm && pwForm.confirm !== pwForm.newPassword && (
              <p className="field-error">Passwords do not match</p>
            )}
          </Field>

          <div className="flex justify-end">
            <button type="submit" disabled={pwSaving} className="btn-primary gap-2">
              {pwSaving ? <Spinner className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {pwSaving ? 'Changing…' : 'Change Password'}
            </button>
          </div>
        </form>
      </div>

      {/* ── PIN setup (producer only) ────────────────── */}
      {user?.role === 'producer' && (
        <div className="card">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-gray-800">Lead Form PIN</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                4–6 digit PIN required when someone adds a lead for you on the public form
              </p>
            </div>
            {user?.hasPin && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="w-3 h-3" /> PIN set
              </span>
            )}
          </div>
          <form onSubmit={handlePinSave} className="p-6 space-y-4">
            {pinError   && <Alert type="error"   msg={pinError} />}
            {pinSuccess && <Alert type="success" msg={pinSuccess} />}

            {user?.hasPin && (
              <Field label="Current PIN" icon={<Lock className="w-4 h-4 text-gray-400" />}>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  value={pinForm.currentPin}
                  onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value.replace(/\D/g, '') })}
                  className="input pl-9 pr-10 tracking-widest text-center font-bold"
                  placeholder="••••"
                  required
                />
                <ShowHideBtn show={showPin} toggle={() => setShowPin((s) => !s)} />
              </Field>
            )}

            <div className="grid grid-cols-2 gap-4">
              <Field label="New PIN" icon={<Lock className="w-4 h-4 text-gray-400" />}>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  value={pinForm.newPin}
                  onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value.replace(/\D/g, '') })}
                  className="input pl-9 pr-10 tracking-widest text-center font-bold"
                  placeholder="••••"
                  required
                />
                {!user?.hasPin && <ShowHideBtn show={showPin} toggle={() => setShowPin((s) => !s)} />}
              </Field>
              <Field label="Confirm New PIN" icon={<Lock className="w-4 h-4 text-gray-400" />}>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  value={pinForm.confirmPin}
                  onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value.replace(/\D/g, '') })}
                  className={`input pl-9 tracking-widest text-center font-bold ${pinForm.confirmPin && pinForm.confirmPin !== pinForm.newPin ? 'input-error' : ''}`}
                  placeholder="••••"
                  required
                />
                {pinForm.confirmPin && pinForm.confirmPin !== pinForm.newPin && (
                  <p className="field-error">PINs do not match</p>
                )}
              </Field>
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={pinSaving} className="btn-primary gap-2">
                {pinSaving ? <Spinner className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
                {pinSaving ? 'Saving…' : user?.hasPin ? 'Update PIN' : 'Set PIN'}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}

/* ── Helpers ──────────────────────────────────────────────────── */
function Field({ label, icon, children }) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="relative">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10">{icon}</div>
        {children}
      </div>
    </div>
  );
}

function ShowHideBtn({ show, toggle }) {
  return (
    <button type="button" onClick={toggle}
      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 z-10">
      {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );
}

function Alert({ type, msg }) {
  const styles = {
    error:   'bg-red-50 border-red-200 text-red-700',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  };
  const Icon = type === 'error' ? AlertTriangle : CheckCircle2;
  return (
    <div className={`flex items-center gap-2 p-3 rounded-xl border text-sm ${styles[type]}`}>
      <Icon className="w-4 h-4 shrink-0" />
      {msg}
    </div>
  );
}
