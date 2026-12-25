import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useAuth } from '../auth.jsx';
import { errorText, isPhone } from '../api.js';
import { Flash, notify } from '../components/alerts.jsx';

const WRONG = 'The School Code, Username, or Password is incorrect.';
import AuthShell, { DESKTOP, ICON, IconField, LoginTop } from '../components/AuthShell.jsx';
import { errId, rules, signInError } from '../components/loginRules.js';
import { ModuleShell } from './Portal.jsx';
import { setPortalKey } from '../portal.jsx';
import { ARROW, BackHome, GbsCardHead } from '../components/GbsFrame.jsx';

const FIELDS = ['schoolCode', 'userName', 'password'];

const REMEMBER = 'erp.rememberSchool';

/** Staff sign-in. With `module` (from /login/:module) it is that module's page and the menu then shows only that module. */
export default function Login({ module = null }) {
  const Shell = module ? ModuleShell : AuthShell;
  const shellProps = module ? { module } : {};
  const portalName = module ? module.title : 'School';
  const Top = () => (module ? null : <LoginTop />);
  const { session, login, loginOtp } = useAuth();
  const [step, setStep] = useState(null);        // { ticket }: the password was right, the code is asked
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const nav = useNavigate();
  const location = useLocation();
  const remembered = localStorage.getItem(REMEMBER) !== '0';
  const [form, setForm] = useState({
    schoolCode: location.state?.schoolCode ?? (remembered ? localStorage.getItem('erp.lastSchoolCode') : '') ?? '',
    userName: location.state?.userName ?? '',
    password: '',
  });
  const [remember, setRemember] = useState(remembered);
  const [keep, setKeep] = useState(() => localStorage.getItem('erp.keepPhone') !== '0');   // phones only
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState('');
  const [quiet, setQuiet] = useState(false);       // the error was shown as a toast: no pop-up as well
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState({});
  const [wait, setWait] = useState(0);              // seconds before the next try, after too many attempts
  const formRef = useRef(null);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // a just-registered school: show its code in a pop-up
  useEffect(() => {
    if (!location.state?.registered) return;
    Swal.fire({
      icon: 'success', title: 'School registered',
      html: `Your School Code is <b style="font-size:1.25em;letter-spacing:.06em">${location.state.schoolCode}</b>.<br/>Keep it safe — you need it every time you sign in.`,
      confirmButtonText: 'Continue to sign in',
      theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
    });
  }, [location.state]);

  // back to the page asked for before sign-in (only pages of this app)
  const nextPage = typeof location.state?.next === 'string' && location.state.next.startsWith('/app/') ? location.state.next : '/app';
  if (session) return <Navigate to={nextPage} replace />;

  const set = (k) => (e) => { setError(''); setForm({ ...form, [k]: k === 'schoolCode' ? e.target.value.toUpperCase().replace(/\s/g, '') : e.target.value }); };
  const errors = Object.fromEntries(FIELDS.map((k) => [k, rules[k](form[k])]));
  const shown = (k) => (touched[k] ? errors[k] : null);
  const blur = (k) => () => setTouched((t) => ({ ...t, [k]: true }));
  const aria = (k) => ({ 'aria-invalid': !!shown(k), 'aria-describedby': shown(k) ? errId(k) : undefined, onBlur: blur(k), name: k, id: k });
  const spaced = form.password && form.password !== form.password.trim();
  const capsCheck = (e) => setCaps(e.getModifierState?.('CapsLock') ?? false);

  async function submit(e) {
    e.preventDefault();
    if (busy || wait > 0) return;
    setError('');
    if (!step) {
      setTouched({ schoolCode: true, userName: true, password: true });
      // empty fields: a toast says what to fill in (the fields also show their own message)
      const blank = FIELDS.filter((k) => !String(form[k] ?? '').trim());
      if (blank.length) {
        const names = blank.map((k) => ({ schoolCode: 'School Code', userName: 'Username', password: 'Password' })[k]);
        notify(`Please enter your ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.`, 'warning');
      }
      const first = FIELDS.find((k) => errors[k]);
      if (first) { formRef.current?.querySelector(`#${first}`)?.focus(); return; }
    } else if (!recovery && code.replace(/\s/g, '').length !== 6) { setError('Enter the 6-digit code.'); return; }
    setBusy(true);
    try { sessionStorage.removeItem('erp.student'); } catch { /* private mode */ }
    setPortalKey(module?.key ?? '');   // the module whose menu is shown after sign-in ('' = all)
    try {
      if (step) await loginOtp(step.ticket, code, keep);
      else {
        const next = await login(form.schoolCode.trim(), form.userName.trim(), form.password, keep);
        if (next) { setStep(next); setCode(''); setForm((f) => ({ ...f, password: '' })); return; }
      }
      localStorage.setItem(REMEMBER, remember ? '1' : '0');
      if (!remember) localStorage.removeItem('erp.lastSchoolCode');
      nav(nextPage);
    } catch (err) {
      const wrong = !step && err.response?.status === 401;
      setQuiet(wrong);
      if (wrong) notify(WRONG, 'error');
      setError(signInError(err, step ? errorText(err) : WRONG));
      if (err.response?.status === 429) setWait(60);
      setCode('');
      if (err.response?.data?.code === 'OTP_EXPIRED') setStep(null);
    } finally {
      setBusy(false);
    }
  }

  if (step) return (
    <Shell {...shellProps}>
      <form className="login-card" onSubmit={submit}>
        <GbsCardHead title={recovery ? 'Recovery code' : 'One-time code'} text={recovery ? 'Enter one of the recovery codes you kept. Each works once.' : 'Enter the 6-digit code of the authenticator app on your phone.'} />
        <Flash error={error} inline={false} />
        {error && <div className="login-error" role="alert">{error}</div>}
        <IconField label={recovery ? 'Recovery code' : 'Code'} icon={ICON.lock}>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={recovery ? 'ABCDE-FGHJK' : '123 456'} inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={recovery ? 12 : 7} required autoFocus key={recovery ? 'r' : 'c'} />
        </IconField>
        <button className="login-submit" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" /> Checking…</> : 'Sign in'}</button>
        <button type="button" className="login-secondary" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>{recovery ? 'Use the app' : 'Lost the phone? Use a recovery code'}</button>
        <button type="button" className="login-secondary" onClick={() => { setStep(null); setError(''); }}>Back</button>
        {recovery && <p className="muted small">No recovery codes? Ask another administrator to reset your OTP.</p>}
      </form>
    </Shell>
  );

  return (
    <Shell {...shellProps}>
      <form className="login-card gbs-signin" onSubmit={submit} noValidate ref={formRef}>
        <GbsCardHead text={`Sign in to access your ${portalName} Portal`} />
        <Top />
        <Flash error={quiet ? '' : error} inline={false} />
        {error && <div className="login-error" role="alert">{error}</div>}

        <IconField label="School Code" icon={ICON.school} name="schoolCode" error={shown('schoolCode')}>
          <input value={form.schoolCode} onChange={set('schoolCode')} placeholder="Enter your school code" required maxLength={20} autoFocus={DESKTOP && !form.schoolCode}
            autoComplete="organization" autoCapitalize="characters" spellCheck={false} style={{ textTransform: 'uppercase', letterSpacing: '.04em' }} {...aria('schoolCode')} />
        </IconField>
        <IconField label="Username" icon={ICON.user} name="userName" error={shown('userName')}>
          <input value={form.userName} onChange={set('userName')} placeholder="Enter your username" autoComplete="username" required maxLength={50}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus={DESKTOP && !!form.schoolCode && !form.userName} {...aria('userName')} />
        </IconField>
        <IconField label="Password" icon={ICON.lock} name="password" error={shown('password')}
          hint={(caps || spaced) && <span className="caps-warn">{caps ? 'Caps Lock is on' : 'The password starts or ends with a space'}</span>}>
          <input type={show ? 'text' : 'password'} value={form.password} onChange={set('password')} placeholder="Enter your password" maxLength={100}
            autoComplete="current-password" required onKeyUp={capsCheck} onKeyDown={capsCheck} autoFocus={DESKTOP && !!form.schoolCode && !!form.userName} {...aria('password')} />
          <button type="button" className="ifield-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={show ? ICON.eyeOff : ICON.eye} />
            </svg>
          </button>
        </IconField>

        <div className="login-row">
          <label className="login-check" title="Remembers your School Code on this computer"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me</label>
          <Link to="/forgot-password" className="small">Forgot password?</Link>
        </div>

        {isPhone && <label className="login-check login-keep"><input type="checkbox" checked={keep} onChange={(e) => { setKeep(e.target.checked); localStorage.setItem('erp.keepPhone', e.target.checked ? '1' : '0'); }} /> Keep me signed in on this phone</label>}
        <button className="login-submit" disabled={busy || wait > 0}>
          {busy ? <><span className="spinner" aria-hidden="true" /> Signing in…</> : wait > 0 ? `Try again in ${wait} s` : <>Sign In <span className="gbs-arrow">{ARROW}</span></>}
        </button>
        <p className="login-safe"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></svg> Encrypted sign-in. Five wrong attempts lock the account for 15 minutes.</p>

        <BackHome />
        {!module && <Link to="/register" className="gbs-register">New school? <b>Register your school</b></Link>}
      </form>
    </Shell>
  );
}
