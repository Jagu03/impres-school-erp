import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { api, errorText } from '../api.js';
import AuthShell, { DESKTOP, ICON, IconField, LoginTop } from '../components/AuthShell.jsx';

/*
 * Forgot password (staff): 1 School Code + registered e-mail -> 2 the 6-digit code from the e-mail
 * -> 3 new password twice (and the authenticator code when OTP is on for the login).
 */
const STEPS = ['Your e-mail', 'Code', 'New password'];

export default function ForgotPassword() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ schoolCode: localStorage.getItem('erp.lastSchoolCode') ?? '', email: '', code: '', password: '', confirm: '', auth: '' });
  const [ticket, setTicket] = useState(null);       // { ticket, needAuthenticator, userName }
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: k === 'schoolCode' ? e.target.value.toUpperCase() : e.target.value });

  async function run(work) {
    setError(''); setBusy(true);
    try { await work(); } catch (e) {
      setError(errorText(e));
      if (e.response?.data?.code === 'RESET_EXPIRED') { setStep(0); setTicket(null); setInfo(''); }
    } finally { setBusy(false); }
  }

  const sendCode = () => run(async () => {
    const { data } = await api.post('/auth/forgot/request', { schoolCode: f.schoolCode.trim(), email: f.email.trim() });
    setInfo(data.message); setF((x) => ({ ...x, code: '' })); setStep(1);
  });
  const verify = () => run(async () => {
    const { data } = await api.post('/auth/forgot/verify', { schoolCode: f.schoolCode.trim(), email: f.email.trim(), code: f.code });
    setTicket(data); setStep(2);
  });
  const save = () => run(async () => {
    if (f.password !== f.confirm) throw new Error('The two passwords are not the same.');
    const { data } = await api.post('/auth/forgot/reset', { ticket: ticket.ticket, newPassword: f.password, confirmPassword: f.confirm, authenticatorCode: f.auth });
    await Swal.fire({ icon: 'success', title: 'Password changed', text: data.message, confirmButtonText: 'Sign in',
      theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light' });
    nav('/login', { state: { schoolCode: f.schoolCode.trim(), userName: ticket.userName } });
  });

  const submit = (e) => { e.preventDefault(); [sendCode, verify, save][step](); };
  const strong = f.password.length >= 8 && /[A-Za-z]/.test(f.password) && /\d/.test(f.password);

  return (
    <AuthShell>
      <form className="login-card" onSubmit={submit}>
        <LoginTop />
        <div className="login-card-head">
          <h2>Forgot password</h2>
          <p>Step {step + 1} of 3: {STEPS[step]}</p>
        </div>
        <ol className="fp-steps" aria-label="Steps">{STEPS.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{s}</li>)}</ol>
        {error && <div className="login-error" role="alert">{error}</div>}

        {step === 0 && <>
          <IconField label="School Code" icon={ICON.school}>
            <input value={f.schoolCode} onChange={set('schoolCode')} placeholder="e.g. SCH00001" required autoComplete="organization" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }} autoFocus={DESKTOP && !f.schoolCode} />
          </IconField>
          <IconField label="Registered e-mail" icon={ICON.user}>
            <input type="email" value={f.email} onChange={set('email')} placeholder="name@example.com" required maxLength={150} autoComplete="email" autoFocus={DESKTOP && !!f.schoolCode} />
          </IconField>
          <p className="muted small">For staff logins. Students sign in with the date of birth.</p>
          <button className="login-submit" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
        </>}

        {step === 1 && <>
          <div className="fp-info" role="status">{info}</div>
          <IconField label="6-digit code from the e-mail" icon={ICON.lock}>
            <input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^\d]/g, '').slice(0, 6) })} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required autoFocus />
          </IconField>
          <p className="muted small">Not there? Check the spam folder, wait a minute, or send a new code (at most 3 an hour).</p>
          <button className="login-submit" disabled={busy || f.code.length !== 6}>{busy ? 'Checking…' : 'Verify code'}</button>
          <button type="button" className="login-secondary" disabled={busy} onClick={sendCode}>Send a new code</button>
        </>}

        {step === 2 && <>
          <IconField label="New password" icon={ICON.lock} hint={f.password && !strong && <span className="caps-warn">At least 8 characters with a letter and a digit</span>}>
            <input type={show ? 'text' : 'password'} value={f.password} onChange={set('password')} required maxLength={100} autoComplete="new-password" autoFocus />
            <button type="button" className="ifield-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={show ? ICON.eyeOff : ICON.eye} /></svg>
            </button>
          </IconField>
          <IconField label="Confirm new password" icon={ICON.lock} hint={f.confirm && f.confirm !== f.password && <span className="caps-warn">Not the same</span>}>
            <input type={show ? 'text' : 'password'} value={f.confirm} onChange={set('confirm')} required maxLength={100} autoComplete="new-password" />
          </IconField>
          {ticket?.needAuthenticator && (
            <IconField label="Code from your authenticator app" icon={ICON.lock}>
              <input value={f.auth} onChange={set('auth')} inputMode="numeric" autoComplete="one-time-code" placeholder="123 456 or a recovery code" required maxLength={14} />
            </IconField>)}
          <p className="muted small">You are signed out everywhere, and an e-mail tells you the password was changed.</p>
          <button className="login-submit" disabled={busy || !strong || f.password !== f.confirm}>{busy ? 'Saving…' : 'Change password'}</button>
        </>}

        <Link to="/login" className="login-secondary">Back to sign in</Link>
      </form>
    </AuthShell>
  );
}
