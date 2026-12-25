import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { isPhone } from '../api.js';
import AuthShell, { DESKTOP, ICON, IconField, LoginTop } from '../components/AuthShell.jsx';
import { errId, rules, signInError } from '../components/loginRules.js';
import { DateInput } from '../components/inputs.jsx';
import { BackHome } from '../components/GbsFrame.jsx';

const MODES = {
  Roll: { tab: 'Roll number', label: 'Roll number', placeholder: 'e.g. 12', inputMode: 'numeric', hint: 'As in the class register. If two classes match, you pick yours next.' },
  Admission: { tab: 'Admission number', label: 'Admission number', placeholder: 'e.g. ADM2026-0001', inputMode: 'text', hint: 'Printed on the admission receipt and ID card.' },
};

/**
 * Student / parent sign-in: School Code + (roll number OR admission number) + date of birth. No password.
 * Built for phones first: large fields, numeric keypad for the roll number, one tap to switch the option.
 */
export default function StudentLogin() {
  const { session, loginStudent } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('erp.studentLoginMode') || 'Roll'; } catch { return 'Roll'; } });
  const [form, setForm] = useState({ schoolCode: localStorage.getItem('erp.lastSchoolCode') ?? '', login: '', dob: '' });
  const [choices, setChoices] = useState(null);   // class-sections when two students share roll no + DOB
  const [csa, setCsa] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(() => localStorage.getItem('erp.keepPhone') !== '0');   // phones only
  const [askCode, setAskCode] = useState(false);   // a new phone: the code of the school office
  const [phoneCode, setPhoneCode] = useState('');
  const [touched, setTouched] = useState({});

  if (session) return <Navigate to="/app" replace />;
  const m = MODES[mode];
  const errors = { schoolCode: rules.schoolCode(form.schoolCode), login: mode === 'Roll' ? rules.rollNo(form.login) : rules.admissionNo(form.login), dob: rules.dob(form.dob) };
  const shown = (k) => (touched[k] ? errors[k] : null);
  const aria = (k) => ({ 'aria-invalid': !!shown(k), 'aria-describedby': shown(k) ? errId(k) : undefined, onBlur: () => setTouched((t) => ({ ...t, [k]: true })), name: k, id: `st-${k}` });
  const set = (k) => (e) => { setChoices(null); setCsa(''); setError(''); setForm({ ...form, [k]: k === 'schoolCode' ? e.target.value.toUpperCase() : e.target.value }); };
  const switchMode = (k) => {
    setMode(k); setChoices(null); setCsa(''); setError(''); setForm((f) => ({ ...f, login: '' })); setTouched((t) => ({ ...t, login: false }));
    try { localStorage.setItem('erp.studentLoginMode', k); } catch { /* private mode */ }
  };

  async function submit(e, todayOnly = false) {
    e.preventDefault();
    setError('');
    const login = form.login.trim();
    if (busy) return;
    setTouched({ schoolCode: true, login: true, dob: true });
    const first = ['schoolCode', 'login', 'dob'].find((k) => errors[k]);
    if (first) { document.getElementById(`st-${first}`)?.focus(); return; }
    if (askCode && !todayOnly && phoneCode.replace(/\D/g, '').length !== 6) { setError('Enter the 6-digit code.'); return; }
    setBusy(true);
    try {
      if (await loginStudent(form.schoolCode.trim(), login, form.dob, csa ? Number(csa) : undefined, mode, keep && !todayOnly, askCode && !todayOnly ? phoneCode : undefined)) { setAskCode(true); return; }
      try { sessionStorage.setItem('erp.student', '1'); } catch { /* private mode */ }   // signing out comes back to this page
      nav('/app');
    } catch (err) {
      if (err.response?.status === 409) setChoices(err.response.data.classSections);
      else setError(signInError(err, `No student found with this School Code, ${m.label.toLowerCase()} and date of birth.`));
    } finally {
      setBusy(false);
    }
  }

  const maxDob = new Date(Date.now() - 2 * 365 * 864e5).toISOString().slice(0, 10);

  if (askCode) return (
    <AuthShell student>
      <form className="login-card student" onSubmit={submit} noValidate>
        <div className="login-card-head">
          <h2>New phone</h2>
          <p>To stay signed in on this phone, enter the 6-digit code from the school office. You need it only once on this phone.</p>
        </div>
        {error && <div className="login-error" role="alert">{error}</div>}
        <IconField label="Code from the school office" icon={ICON.lock}>
          <input value={phoneCode} onChange={(e) => { setError(''); setPhoneCode(e.target.value.replace(/[^\d ]/g, '')); }} placeholder="123 456" inputMode="numeric" autoComplete="off" maxLength={7} autoFocus />
        </IconField>
        <button className="login-submit" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" /> Signing in…</> : 'Sign in'}</button>
        <button type="button" className="login-secondary" disabled={busy} onClick={(e) => submit(e, true)}>No code? Sign in for today only</button>
        <button type="button" className="login-secondary" onClick={() => { setAskCode(false); setPhoneCode(''); setError(''); }}>Back</button>
      </form>
    </AuthShell>
  );

  return (
    <AuthShell student>
      <form className="login-card student" onSubmit={submit} noValidate>
        <LoginTop />
        <div className="login-card-head">
          <h2>Student sign in</h2>
          <p>Sign in with the roll number <i>or</i> the admission number, and the student's date of birth. No password needed.</p>
        </div>

        <div className="sl-modes" role="tablist" aria-label="Sign in with">
          {Object.entries(MODES).map(([k, v]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => switchMode(k)}>
              <span aria-hidden="true">{k === 'Roll' ? '#' : '🪪'}</span>{v.tab}
            </button>
          ))}
        </div>
        {error && <div className="login-error" role="alert">{error}</div>}

        <IconField label="School Code" icon={ICON.school} name="schoolCode" error={shown('schoolCode')}>
          <input value={form.schoolCode} onChange={set('schoolCode')} placeholder="e.g. SCH00001" autoFocus={DESKTOP && !form.schoolCode} maxLength={20}
            style={{ textTransform: 'uppercase', letterSpacing: '.04em' }} autoComplete="organization" autoCapitalize="characters" spellCheck={false} {...aria('schoolCode')} />
        </IconField>
        <IconField label={m.label} icon={ICON.user} name="login" error={shown('login')} hint={<span className="muted small">{m.hint}</span>}>
          <input key={mode} value={form.login} onChange={set('login')} placeholder={m.placeholder} inputMode={m.inputMode} autoComplete="off" spellCheck={false}
            autoFocus={DESKTOP && !!form.schoolCode} maxLength={mode === 'Roll' ? 3 : 30} style={mode === 'Admission' ? { textTransform: 'uppercase' } : undefined} {...aria('login')} />
        </IconField>
        <IconField label="Date of birth" icon={ICON.cake} name="dob" error={shown('dob')}>
          <DateInput value={form.dob} onChange={(e) => { set('dob')(e); setTouched((t) => ({ ...t, dob: true })); }} max={maxDob} id="st-dob" />
        </IconField>

        {choices && (
          <div className="choose-class" role="group" aria-label="Choose the class">
            <div className="choose-class-title">Two students match. Which class is yours?</div>
            {choices.map((c) => (
              <label key={c.classSectionAllotmentId} className={`class-option ${String(csa) === String(c.classSectionAllotmentId) ? 'on' : ''}`}>
                <input type="radio" name="csa" value={c.classSectionAllotmentId} checked={String(csa) === String(c.classSectionAllotmentId)}
                  onChange={(e) => setCsa(e.target.value)} />
                {c.classSectionName}
              </label>
            ))}
          </div>
        )}

        {isPhone && <label className="login-check login-keep"><input type="checkbox" checked={keep} onChange={(e) => { setKeep(e.target.checked); localStorage.setItem('erp.keepPhone', e.target.checked ? '1' : '0'); }} /> Keep me signed in on this phone</label>}
        <button className="login-submit" disabled={busy || (choices && !csa)}>
          {busy ? <><span className="spinner" aria-hidden="true" /> Signing in…</> : choices ? 'Continue' : 'Sign in'}
        </button>

        <BackHome />
      </form>
    </AuthShell>
  );
}
