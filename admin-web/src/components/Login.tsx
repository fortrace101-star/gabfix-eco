import { useEffect, useRef, useState, type FormEvent } from 'react';
import logoUrl from '../assets/gabfix-logo.png';
import { completeSignIn, type AdminUser } from '../lib/auth';
import { staffApi, StaffApiError, type Challenge } from '../lib/staff-api';
import { Icon } from './Icon';
import { Button, Field } from './ui';

type View = 'signin' | 'signup' | 'recover' | 'otp';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof StaffApiError || error instanceof Error ? error.message : fallback;

/** Staff access: password check, then a one-time code sent by SMS. */
export function Login({ onSignedIn }: { onSignedIn: (user: AdminUser) => void }) {
  const [view, setView] = useState<View>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [accessCode, setAccessCode] = useState('');
  type CodeStatus = 'idle' | 'checking' | 'valid' | 'invalid';
  const [codeStatus, setCodeStatus] = useState<CodeStatus>('idle');
  const codeCheckSeq = useRef(0);

  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [otp, setOtp] = useState('');
  const [seconds, setSeconds] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const otpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (view !== 'otp' || seconds <= 0) return;
    const timer = window.setInterval(() => setSeconds((current) => (current <= 1 ? 0 : current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [view, seconds]);

  useEffect(() => {
    if (view === 'otp') otpRef.current?.focus();
  }, [view]);

  // Live validity check for the access/recovery code as the user types.
  useEffect(() => {
    if (view !== 'signup' && view !== 'recover') {
      setCodeStatus('idle');
      return;
    }
    const trimmed = accessCode.trim();
    if (!trimmed) {
      setCodeStatus('idle');
      return;
    }
    setCodeStatus('checking');
    const seq = ++codeCheckSeq.current;
    const handle = window.setTimeout(async () => {
      try {
        const result = await staffApi.checkCode(accessCode);
        if (seq !== codeCheckSeq.current) return;
        setCodeStatus(result.valid ? 'valid' : 'invalid');
      } catch {
        if (seq !== codeCheckSeq.current) return;
        setCodeStatus('invalid');
      }
    }, 400);
    return () => window.clearTimeout(handle);
  }, [accessCode, view]);

  const finishSignIn = async (tokens: { accessToken: string; refreshToken: string }) => {
    const result = await completeSignIn(tokens);
    if ('error' in result) {
      setError(result.error);
      setView('signin');
      setBusy(false);
      return;
    }
    onSignedIn(result.user);
  };

  const startOtp = (next: Challenge) => {
    setChallenge(next);
    setOtp('');
    setSeconds(next.resendAfterSeconds);
    setView('otp');
  };

  const submitCredentials = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      startOtp(await staffApi.signIn(email, password));
    } catch (err) {
      setError(errorMessage(err, 'Sign in failed. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const submitSignUp = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match. Enter the same password twice.');
      return;
    }
    setBusy(true);
    try {
      startOtp(await staffApi.signUp({ code: accessCode, fullName, email, phone, password }));
    } catch (err) {
      setError(errorMessage(err, 'We could not start that sign-up.'));
    } finally {
      setBusy(false);
    }
  };

  const submitRecovery = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match. Enter the same password twice.');
      return;
    }
    setBusy(true);
    try {
      startOtp(await staffApi.recover({ code: accessCode, email, newPassword: password }));
    } catch (err) {
      setError(errorMessage(err, 'We could not start that recovery.'));
    } finally {
      setBusy(false);
    }
  };

  const submitOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!challenge) return;
    setError(null);
    setBusy(true);
    try {
      await finishSignIn(await staffApi.verifyOtp(challenge.challengeId, otp));
    } catch (err) {
      setError(errorMessage(err, 'That code did not work. Try again.'));
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!challenge) return;
    setError(null);
    setBusy(true);
    try {
      const next = await staffApi.resendOtp(challenge.challengeId);
      setChallenge(next);
      setSeconds(next.resendAfterSeconds);
      setOtp('');
    } catch (err) {
      setError(errorMessage(err, 'We could not resend the code.'));
    } finally {
      setBusy(false);
    }
  };

  const goTo = (next: View) => {
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setAccessCode('');
    setView(next);
  };

  const useAccount = (nextEmail: string, nextPassword: string) => {
    setEmail(nextEmail);
    setPassword(nextPassword);
    setError(null);
    setView('signin');
  };

  const headings: Record<View, { eyebrow: string; title: string; copy: string }> = {
    signin: {
      eyebrow: 'Staff access',
      title: 'Sign in',
      copy: 'Use your Gabfix work account. We text a code to the phone on your profile.',
    },
    signup: {
      eyebrow: 'New staff',
      title: 'Create your account',
      copy: 'Enter the access code an owner gave you, then confirm your phone.',
    },
    recover: {
      eyebrow: 'Password reset',
      title: 'Reset your password',
      copy: 'Use the recovery code an owner issued you, or the owner code.',
    },
    otp: {
      eyebrow: 'One more step',
      title: 'Enter your code',
      copy: challenge ? `We sent a ${challenge.otpLength}-digit code to ${challenge.phoneMasked}.` : '',
    },
  };

  return (
    <div className="auth-shell">
      <aside className="auth-brand">
        <div className="auth-brand-top">
          <span className="brand-mark" aria-hidden="true">
            <img className="brand-logo" src={logoUrl} alt="" />
          </span>
          <span className="brand-copy">
            <strong>Gabfix</strong>
            <span>Operations</span>
          </span>
        </div>

        <div className="auth-brand-message">
          <h2>Run the day from one clean desk.</h2>
          <p>
            Confirm bookings, dispatch cleaners and follow every shilling from deposit to
            remittance — without switching between five tools.
          </p>
          <ul className="auth-brand-list">
            <li>
              <Icon name="check" size={16} /> Live bookings and dispatch
            </li>
            <li>
              <Icon name="check" size={16} /> Payments, cash and reconciliations
            </li>
            <li>
              <Icon name="check" size={16} /> Catalogue, quotes and support
            </li>
          </ul>
        </div>
      </aside>

      <div className="auth-side">
        <section className="auth-card" aria-labelledby="signin-title">
          <header className="auth-head">
            <span className="auth-eyebrow">{headings[view].eyebrow}</span>
            <h1 id="signin-title">{headings[view].title}</h1>
            <p>{headings[view].copy}</p>
          </header>

          {view === 'signin' ? (
            <form className="auth-form" onSubmit={submitCredentials}>
              <Field label="Work email" htmlFor="admin-email">
                <input
                  id="admin-email"
                  className="text-input"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  placeholder="you@gabfix.ug"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>
              <Field label="Password" htmlFor="admin-password">
                <div className="password-field">
                  <input
                    id="admin-password"
                    className="text-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}>
                    <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>

              {error ? (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              ) : null}

              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Checking…' : 'Continue'}
              </Button>

              <div className="auth-links">
                <button type="button" className="auth-link" onClick={() => goTo('signup')}>
                  New here? Use an access code
                </button>
                <button type="button" className="auth-link" onClick={() => goTo('recover')}>
                  Forgot your password?
                </button>
              </div>
            </form>
          ) : null}

          {view === 'signup' ? (
            <form className="auth-form" onSubmit={submitSignUp}>
              <Field label="Access code" htmlFor="signup-code">
                <input
                  id="signup-code"
                  className="text-input code-input"
                  placeholder="XXXX-XXXX-XXXX"
                  autoComplete="off"
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value.toUpperCase())}
                  required
                />
              </Field>
              {accessCode.trim() ? (
                <p
                  className={codeStatus === 'invalid' ? 'auth-error' : 'auth-note'}
                  role={codeStatus === 'invalid' ? 'alert' : undefined}
                  data-testid="access-code-status"
                >
                  {codeStatus === 'checking'
                    ? 'Checking code…'
                    : codeStatus === 'valid'
                      ? '✓ Valid access code'
                      : codeStatus === 'invalid'
                        ? '✗ Invalid access code'
                        : ''}
                </p>
              ) : null}
              <Field label="Full name" htmlFor="signup-name">
                <input
                  id="signup-name"
                  className="text-input"
                  autoComplete="name"
                  placeholder="Your full name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                />
              </Field>
              <Field label="Work email" htmlFor="signup-email">
                <input
                  id="signup-email"
                  className="text-input"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@gabfix.ug"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>
              <Field label="Phone" htmlFor="signup-phone">
                <input
                  id="signup-phone"
                  className="text-input"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="07XX XXX XXX"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  required
                />
              </Field>
              <Field label="Password" htmlFor="signup-password">
                <div className="password-field">
                  <input
                    id="signup-password"
                    className="text-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="At least 8 characters, a letter and a digit"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}>
                    <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>
              <Field label="Re-enter password" htmlFor="signup-confirm-password">
                <div className="password-field">
                  <input
                    id="signup-confirm-password"
                    className="text-input"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Enter the same password again"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    aria-invalid={confirmPassword.length > 0 && confirmPassword !== password}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowConfirmPassword((value) => !value)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showConfirmPassword}>
                    <Icon name={showConfirmPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>
              {confirmPassword.length > 0 && confirmPassword !== password ? (
                <p className="auth-error" role="alert">Passwords do not match.</p>
              ) : null}

              {error ? (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              ) : null}

              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Checking the code…' : 'Continue'}
              </Button>
              <div className="auth-links">
                <button type="button" className="auth-link" onClick={() => goTo('signin')}>
                  Back to sign in
                </button>
              </div>
            </form>
          ) : null}

          {view === 'recover' ? (
            <form className="auth-form" onSubmit={submitRecovery}>
              <Field label="Recovery code" htmlFor="recover-code">
                <input
                  id="recover-code"
                  className="text-input code-input"
                  placeholder="XXXX-XXXX-XXXX"
                  autoComplete="off"
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value.toUpperCase())}
                  required
                />
              </Field>
              {accessCode.trim() ? (
                <p
                  className={codeStatus === 'invalid' ? 'auth-error' : 'auth-note'}
                  role={codeStatus === 'invalid' ? 'alert' : undefined}
                  data-testid="access-code-status"
                >
                  {codeStatus === 'checking'
                    ? 'Checking code…'
                    : codeStatus === 'valid'
                      ? '✓ Valid access code'
                      : codeStatus === 'invalid'
                        ? '✗ Invalid access code'
                        : ''}
                </p>
              ) : null}
              <Field label="Work email" htmlFor="recover-email">
                <input
                  id="recover-email"
                  className="text-input"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@gabfix.ug"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>
              <Field label="New password" htmlFor="recover-password">
                <div className="password-field">
                  <input
                    id="recover-password"
                    className="text-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="At least 8 characters, a letter and a digit"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}>
                    <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>
              <Field label="Re-enter new password" htmlFor="recover-confirm-password">
                <div className="password-field">
                  <input
                    id="recover-confirm-password"
                    className="text-input"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Enter the same password again"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    aria-invalid={confirmPassword.length > 0 && confirmPassword !== password}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowConfirmPassword((value) => !value)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showConfirmPassword}>
                    <Icon name={showConfirmPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>
              {confirmPassword.length > 0 && confirmPassword !== password ? (
                <p className="auth-error" role="alert">Passwords do not match.</p>
              ) : null}

              {error ? (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              ) : null}

              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Checking the code…' : 'Continue'}
              </Button>
              <div className="auth-links">
                <button type="button" className="auth-link" onClick={() => goTo('signin')}>
                  Back to sign in
                </button>
              </div>
            </form>
          ) : null}

          {view === 'otp' ? (
            <form className="auth-form" onSubmit={submitOtp}>
              <Field label="Code" htmlFor="admin-otp">
                <input
                  id="admin-otp"
                  ref={otpRef}
                  className="text-input otp-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={challenge?.otpLength ?? 6}
                  placeholder={'•'.repeat(challenge?.otpLength ?? 6)}
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/[^0-9]/g, ''))}
                  required
                />
              </Field>

              {error ? (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              ) : null}

              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify and sign in'}
              </Button>

              {challenge?.debugCode ? (
                <p className="auth-note" data-testid="debug-otp">
                  Local stack — your code is {challenge.debugCode}
                </p>
              ) : null}

              <div className="auth-links">
                <button type="button" className="auth-link" onClick={resend} disabled={busy || seconds > 0}>
                  {seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
                </button>
                <button type="button" className="auth-link" onClick={() => goTo('signin')}>
                  Start over
                </button>
              </div>
            </form>
          ) : null}

          {import.meta.env.DEV && view === 'signin' ? (
            <div className="auth-demo">
              <strong>Seeded desk accounts</strong>
              <button type="button" onClick={() => useAccount('admin@gabfix.ug', 'gabfix2026')}>
                Owner · admin@gabfix.ug
              </button>
              <button type="button" onClick={() => useAccount('manager@gabfix.ug', 'gabfix2026')}>
                Manager · manager@gabfix.ug
              </button>
              <button type="button" onClick={() => useAccount('desk@gabfix.ug', 'gabfix2026')}>
                Customer support · desk@gabfix.ug
              </button>
              <span>Local seed passwords only; production accounts come from staff invites.</span>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
