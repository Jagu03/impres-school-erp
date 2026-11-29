import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import AuthShell, { ICON, IconField } from '../components/AuthShell.jsx';

export default function Register() {
  const nav = useNavigate();
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState({ schoolName: '', userName: '', password: '', confirm: '', email: '', phone: '', address: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/registration/config').then((r) => setCfg(r.data)).catch(() => setCfg({ allowRegistration: true })); }, []);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const { confirm, ...body } = form;
      const { data } = await api.post('/registration', body);
      nav('/login', { state: { registered: true, schoolCode: data.schoolCode, userName: data.userName } });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (cfg && !cfg.allowRegistration) {
    return (
      <AuthShell>
        <div className="login-card">
          <div className="login-card-head">
            <h2>Registration closed</h2>
            <p>This server is set up for a single school. Ask your administrator for your School Code.</p>
          </div>
          <Link to="/login" className="login-secondary">Back to sign in</Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell wide>
      <form className="login-card" onSubmit={submit}>
        <div className="login-card-head">
          <h2>Register your school</h2>
          <p>A School Code and a separate database are created for your school.</p>
        </div>
        <Flash error={error} inline={false} />
        {error && <div className="login-error" role="alert">{error}</div>}
        <IconField label="School name" icon={ICON.school}>
          <input value={form.schoolName} onChange={set('schoolName')} placeholder="e.g. Sri Vidya Mandir" required maxLength={200} />
        </IconField>
        <div className="login-grid2">
          <IconField label="Admin username" icon={ICON.user}>
            <input value={form.userName} onChange={set('userName')} required minLength={3} maxLength={50} autoComplete="username" />
          </IconField>
          <IconField label="Email" icon={ICON.mail}>
            <input type="email" value={form.email} onChange={set('email')} autoComplete="email" />
          </IconField>
          <IconField label="Password" icon={ICON.lock}>
            <input type="password" value={form.password} onChange={set('password')} required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" />
          </IconField>
          <IconField label="Confirm password" icon={ICON.lock}>
            <input type="password" value={form.confirm} onChange={set('confirm')} required autoComplete="new-password" />
          </IconField>
          <IconField label="Phone" icon={ICON.phone}>
            <input value={form.phone} onChange={set('phone')} autoComplete="tel" />
          </IconField>
          <IconField label="Address" icon={ICON.pin}>
            <input value={form.address} onChange={set('address')} autoComplete="street-address" />
          </IconField>
        </div>
        <button className="login-submit" disabled={busy}>
          {busy ? <><span className="spinner" aria-hidden="true" /> Creating your school… (a few seconds)</> : 'Register school'}
        </button>
        <div className="login-divider"><span>Already registered?</span></div>
        <Link to="/login" className="login-secondary">Sign in</Link>
      </form>
    </AuthShell>
  );
}
