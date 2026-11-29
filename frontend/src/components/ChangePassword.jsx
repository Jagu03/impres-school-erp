import { useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast, warn } from './alerts.jsx';
import Drawer from './Drawer.jsx';

function useChange(done) {
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const errs = [];
    if (!f.current) errs.push('Enter the current password.');
    if (f.next.length < 8 || !/[A-Za-z]/.test(f.next) || !/\d/.test(f.next)) errs.push('New password: at least 8 characters with a letter and a digit.');
    if (f.next !== f.again) errs.push('The two new passwords are not the same.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try { const { data } = await api.post('/auth/change-password', { currentPassword: f.current, newPassword: f.next }); toast(data.message); done(); }
    catch (err) { warn(errorText(err), 'Could not change'); } finally { setBusy(false); }
  }
  const box = (k, label, ac) => <label className="wide">{label}<input type="password" autoComplete={ac} maxLength={100} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  const fields = <div className="form-grid drawer-grid">{box('current', 'Current password', 'current-password')}{box('next', 'New password', 'new-password')}{box('again', 'New password again', 'new-password')}</div>;
  return { submit, busy, fields };
}

/** "Change password" side panel (top bar). */
export function ChangePasswordDrawer({ onClose }) {
  const { submit, busy, fields } = useChange(onClose);
  return <Drawer kicker="My login" title="Change password" onClose={onClose} onSubmit={submit}
    footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Change password</button></>}>{fields}
    <p className="muted small">Other devices signed in with your login are signed out.</p></Drawer>;
}

/** Shown instead of the application after an administrator reset the password. */
export function MustChangePassword() {
  const { passwordChanged, logout, session } = useAuth();
  const { submit, busy, fields } = useChange(passwordChanged);
  return (
    <div className="center-page"><form className="login-card mc-card" onSubmit={submit} noValidate>
      <div className="login-card-head"><h2>Choose your own password</h2><p>Hello {session.user.displayName}. Your password was reset by the school. Enter it as the current password and choose a new one.</p></div>
      {fields}
      <button className="login-submit" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
      <button type="button" className="login-secondary" onClick={logout}>Sign out</button>
    </form></div>
  );
}
