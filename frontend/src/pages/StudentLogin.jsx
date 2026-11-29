import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthShell, { DESKTOP, ICON, IconField, LoginTop } from '../components/AuthShell.jsx';
import { errId, rules, signInError } from '../components/loginRules.js';
import { DateInput } from '../components/inputs.jsx';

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

  async function submit(e) {
    e.preventDefault();
    setError('');
    const login = form.login.trim();
    if (busy) return;
    setTouched({ schoolCode: true, login: true, dob: true });
    const first = ['schoolCode', 'login', 'dob'].find((k) => errors[k]);
    if (first) { document.getElementById(`st-${first}`)?.focus(); return; }
    setBusy(true);
    try {
      await loginStudent(form.schoolCode.trim(), login, form.dob, csa ? Number(csa) : undefined, mode);
      nav('/app');
    } catch (err) {
      if (err.response?.status === 409) setChoices(err.response.data.classSections);
      else setError(signInError(err, `No student found with this School Code, ${m.label.toLowerCase()} and date of birth.`));
    } finally {
      setBusy(false);
    }
  }

  const maxDob = new Date(Date.now() - 2 * 365 * 864e5).toISOString().slice(0, 10);

  return (
    <AuthShell student>
      <form className="login-card student" onSubmit={submit} noValidate>
        <LoginTop student />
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

        <button className="login-submit" disabled={busy || (choices && !csa)}>
          {busy ? <><span className="spinner" aria-hidden="true" /> Signing in…</> : choices ? 'Continue' : 'Sign in'}
        </button>

      </form>
    </AuthShell>
  );
}
