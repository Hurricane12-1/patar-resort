import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../lib/api.ts';
import { toast } from '../components/Toasts.tsx';
import { getDefaultStaffPath, formatDepartmentBadge, normalizeRole } from '../lib/rbac.ts';
import '../styles/staff-portal.css';

type Mode = 'login' | 'recover-email' | 'recover-reset';

const MIN_NEW_PASSWORD_LENGTH = 8;

// Server messages for a bad request or code are useful to staff; connection and server faults are not.
const recoveryErrorText = (err: any, fallback: string): string =>
  err?.status && err.status < 500 && err.message ? err.message : fallback;

export default function StaffLogin() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get('redirect');

  const { staffSignIn, staffProfile, adminProfile } = useAuth();
  const [email, setEmail]                       = useState('');
  const [password, setPassword]                 = useState('');
  const [showPassword, setShowPassword]         = useState(false);
  const [submitting, setSubmitting]             = useState(false);

  const [mode, setMode]                         = useState<Mode>('login');
  const [recoveryEmail, setRecoveryEmail]       = useState('');
  const [recoveryCode, setRecoveryCode]         = useState('');
  const [newPassword, setNewPassword]           = useState('');
  const [showNewPassword, setShowNewPassword]   = useState(false);
  const [recoveryBusy, setRecoveryBusy]         = useState(false);

  const activeEmployee = staffProfile || adminProfile;

  React.useEffect(() => {
    if (activeEmployee && normalizeRole(activeEmployee.role) !== 'customer') {
      const target = redirectTarget || getDefaultStaffPath(activeEmployee);
      navigate(target, { replace: true });
    }
  }, [activeEmployee, redirectTarget, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      toast('Please enter your employee email and password.', true);
      return;
    }
    setSubmitting(true);
    try {
      const res = await staffSignIn(email.trim(), password);
      if (res?.error) throw res.error;

      const user = res?.data?.profile || res?.data?.user;
      const role = normalizeRole(user?.role);
      if (role === 'customer') {
        toast('Access denied: Guest accounts cannot access the staff portal.', true);
        return;
      }
      const deptLabel = formatDepartmentBadge(user);
      toast(`✦ Clearance granted — Welcome, ${user?.full_name || 'Team Member'} (${deptLabel})`);
      const destination = redirectTarget || (role === 'administrator' ? '/staff/operations?view=dashboard' : getDefaultStaffPath(user));
      navigate(destination, { replace: true });
    } catch (err: any) {
      toast(err.message || 'Authentication failed. Please check your credentials.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const openRecovery = () => {
    setRecoveryEmail(email.includes('@') ? email.trim() : '');
    setRecoveryCode('');
    setNewPassword('');
    setMode('recover-email');
  };

  const backToSignIn = () => {
    setRecoveryCode('');
    setNewPassword('');
    setShowNewPassword(false);
    setMode('login');
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = recoveryEmail.trim();
    if (!target.includes('@')) {
      toast('Enter the email address on your staff account.', true);
      return;
    }
    setRecoveryBusy(true);
    try {
      await api.forgotPassword(target);
      toast('If that email belongs to a staff account, a 6-digit code is on its way.');
      setMode('recover-reset');
    } catch (err: any) {
      toast(recoveryErrorText(err, 'The code could not be sent right now. Try again in a moment.'), true);
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(recoveryCode)) {
      toast('Enter the 6-digit code from your email.', true);
      return;
    }
    if (newPassword.length < MIN_NEW_PASSWORD_LENGTH) {
      toast(`Your new password needs at least ${MIN_NEW_PASSWORD_LENGTH} characters.`, true);
      return;
    }
    setRecoveryBusy(true);
    try {
      await api.resetPassword(recoveryEmail.trim(), recoveryCode, newPassword);
      toast('Password changed. Sign in with your new password.');
      setEmail(recoveryEmail.trim());
      setPassword('');
      backToSignIn();
    } catch (err: any) {
      toast(recoveryErrorText(err, 'The password was not changed. Check the code and try again.'), true);
    } finally {
      setRecoveryBusy(false);
    }
  };

  const heading =
    mode === 'login' ? 'Staff Sign In' : mode === 'recover-email' ? 'Reset your password' : 'Enter your code';

  return (
    <div className="sl-viewport">
      {/* Ambient glows — purely decorative */}
      <div className="sl-glow sl-glow--top"    aria-hidden="true" />
      <div className="sl-glow sl-glow--bottom" aria-hidden="true" />

      <div className="sl-card">

        {/* ── Top bar ── */}
        <div className="sl-topbar">
          <span className="sl-topbar__badge">
            <i className="fas fa-shield-halved" />
            Staff Portal
          </span>
          <span className="sl-topbar__brand">
            ✦ ROCK VIEW RESORT
          </span>
        </div>

        {/* ── Icon + Title ── */}
        <div className="sl-hero">
          <div className="sl-hero__icon">
            <i className={`fas ${mode === 'login' ? 'fa-clipboard-user' : 'fa-key'}`} aria-hidden="true" />
          </div>
          <h1 className="sl-hero__title">
            {heading}
          </h1>
          <p className="sl-hero__subtitle">
            {mode === 'login' && (
              <>
                Operational clearance required. Authenticate with your&nbsp;employee
                credentials to access the staff portal.
              </>
            )}
            {mode === 'recover-email' && (
              <>
                Enter the email on your staff account and we will send it a 6-digit code.
                If your account has no email, ask an administrator to reset your password.
              </>
            )}
            {mode === 'recover-reset' && (
              <>
                We sent a 6-digit code to {recoveryEmail.trim()}. It works for 15 minutes.
              </>
            )}
          </p>
        </div>

        {/* ── Login form ── */}
        {mode === 'login' && (
          <form onSubmit={handleSubmit} className="sl-form" noValidate>
            {/* Email */}
            <div className="sl-field">
              <label className="sl-field__label" htmlFor="sl-email">
                Employee Email / ID
              </label>
              <div className="sl-field__wrap">
                <i className="fas fa-envelope sl-field__icon" />
                <input
                  id="sl-email"
                  type="text"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="Your work email or employee ID"
                  className="sl-field__input"
                />
              </div>
            </div>

            {/* Password */}
            <div className="sl-field">
              <label className="sl-field__label" htmlFor="sl-password">
                Password
              </label>
              <div className="sl-field__wrap">
                <i className="fas fa-lock sl-field__icon" />
                <input
                  id="sl-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter account password"
                  className="sl-field__input sl-field__input--padded-right"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="sl-field__eye"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <i className={`fas ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                </button>
              </div>
            </div>

            <div className="sl-forgot-row">
              <button type="button" className="sl-linkbtn" onClick={openRecovery}>
                Forgot your password?
              </button>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={submitting}
              className="sl-submit"
            >
              {submitting ? (
                <>
                  <i className="fas fa-spinner fa-spin" />
                  <span>Verifying Clearance…</span>
                </>
              ) : (
                <>
                  <i className="fas fa-right-to-bracket" />
                  <span>Sign In to Staff Portal</span>
                </>
              )}
            </button>
          </form>
        )}

        {mode === 'recover-email' && (
          <form onSubmit={handleSendCode} className="sl-form" noValidate>
            <div className="sl-field">
              <label className="sl-field__label" htmlFor="sl-recovery-email">
                Employee email
              </label>
              <div className="sl-field__wrap">
                <i className="fas fa-envelope sl-field__icon" aria-hidden="true" />
                <input
                  id="sl-recovery-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={recoveryEmail}
                  onChange={e => setRecoveryEmail(e.target.value)}
                  className="sl-field__input"
                />
              </div>
            </div>

            <button type="submit" disabled={recoveryBusy} className="sl-submit">
              {recoveryBusy ? (
                <>
                  <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                  <span>Sending code…</span>
                </>
              ) : (
                <span>Send code</span>
              )}
            </button>

            <button type="button" className="sl-linkbtn sl-linkbtn--center" onClick={backToSignIn}>
              Back to sign in
            </button>
          </form>
        )}

        {mode === 'recover-reset' && (
          <form onSubmit={handleResetPassword} className="sl-form" noValidate>
            <div className="sl-field">
              <label className="sl-field__label" htmlFor="sl-recovery-code">
                6-digit code
              </label>
              <div className="sl-field__wrap">
                <i className="fas fa-hashtag sl-field__icon" aria-hidden="true" />
                <input
                  id="sl-recovery-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  autoComplete="one-time-code"
                  autoFocus
                  value={recoveryCode}
                  onChange={e => setRecoveryCode(e.target.value.replace(/\D/g, ''))}
                  className="sl-field__input"
                />
              </div>
            </div>

            <div className="sl-field">
              <label className="sl-field__label" htmlFor="sl-new-password">
                New password
              </label>
              <div className="sl-field__wrap">
                <i className="fas fa-lock sl-field__icon" aria-hidden="true" />
                <input
                  id="sl-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="sl-field__input sl-field__input--padded-right"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(v => !v)}
                  className="sl-field__eye"
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                >
                  <i className={`fas ${showNewPassword ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" />
                </button>
              </div>
              <span className="sl-field__hint">At least {MIN_NEW_PASSWORD_LENGTH} characters.</span>
            </div>

            <button type="submit" disabled={recoveryBusy} className="sl-submit">
              {recoveryBusy ? (
                <>
                  <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                  <span>Changing password…</span>
                </>
              ) : (
                <span>Change password</span>
              )}
            </button>

            <button type="button" className="sl-linkbtn sl-linkbtn--center" onClick={() => setMode('recover-email')}>
              Send a new code
            </button>
            <button type="button" className="sl-linkbtn sl-linkbtn--center" onClick={backToSignIn}>
              Back to sign in
            </button>
          </form>
        )}

        {/* ── Cross-nav: Hidden from employees any admin access ── */}
        <div className="sl-footnav">
          <div className="sl-footnav__row">
            <span className="sl-footnav__hint">Visiting as a guest?</span>
            <Link to="/" className="sl-footnav__link">
              &larr; Return to Guest Portal
            </Link>
          </div>
        </div>

      </div>
    </div>
  );
}
