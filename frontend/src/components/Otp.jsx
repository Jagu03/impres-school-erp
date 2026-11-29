import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText, tokenStore } from '../api.js';
import { useAuth } from '../auth.jsx';
import { confirm, toast, warn } from './alerts.jsx';
import Drawer from './Drawer.jsx';
import { fmtDateTime } from '../format.js';
import { qrPath } from './qr.js';

/** The caller's password, and the code when OTP is on. */
export function ProofFields({ value, onChange, needCode }) {
  return (
    <div className="form-grid drawer-grid">
      <label className="wide">Your password<input type="password" autoComplete="current-password" maxLength={100} value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} /></label>
      {needCode && <label className="wide">Code of your authenticator app, or a recovery code<input inputMode="text" autoComplete="one-time-code" maxLength={14} value={value.code} onChange={(e) => onChange({ ...value, code: e.target.value })} /></label>}
    </div>
  );
}

function Qr({ text }) {
  const q = useMemo(() => { try { return qrPath(text); } catch { return null; } }, [text]);
  if (!q) return null;
  return <svg className="otp-qr" viewBox={`0 0 ${q.size} ${q.size}`} role="img" aria-label="QR code for the authenticator app" shapeRendering="crispEdges"><rect width={q.size} height={q.size} fill="#fff" /><path d={q.d} fill="#000" /></svg>;
}

function Codes({ codes, onDone }) {
  const [kept, setKept] = useState(false);
  const text = codes.join('\n');
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`School ERP recovery codes (each works once)\r\n\r\n${codes.join('\r\n')}\r\n`], { type: 'text/plain' }));
    a.download = 'school-erp-recovery-codes.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  return (
    <div>
      <h4>Recovery codes</h4>
      <p className="muted small">Shown only now. Each works once, if you lose the phone. Print them or write them down, and keep them away from the phone and the password.</p>
      <div className="otp-codes">{codes.map((c) => <code key={c}>{c}</code>)}</div>
      <div className="hw-toolbar">
        <button type="button" className="btn small" onClick={() => navigator.clipboard?.writeText(text).then(() => toast('Copied.')).catch(() => {})}>Copy</button>
        <button type="button" className="btn small" onClick={download}>Download</button></div>
      <label className="login-check"><input type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} /> I have kept these codes safely</label>
      <p><button type="button" className="btn primary" disabled={!kept} onClick={onDone}>Done</button></p>
    </div>
  );
}

/** Password -> scan -> confirm a code -> recovery codes. */
function Setup({ needCode, onDone }) {
  const [proof, setProof] = useState({ password: '', code: '' });
  const [secret, setSecret] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (work) => { setBusy(true); try { await work(); } catch (e) { warn(errorText(e), 'Please check'); } finally { setBusy(false); } };
  if (codes) return <Codes codes={codes} onDone={onDone} />;
  if (!secret) return (
    <div>
      <p className="small">You need an authenticator app on your phone, for example Google Authenticator or Microsoft Authenticator (both free).</p>
      <ProofFields value={proof} onChange={setProof} needCode={needCode} />
      <p><button type="button" className="btn primary" disabled={busy || !proof.password} onClick={() => run(async () => setSecret((await api.post('/otp/begin', proof)).data))}>Continue</button></p>
    </div>);
  return (
    <div>
      <ol className="otp-steps small">
        <li>Open <b>Google Authenticator</b> (or Microsoft Authenticator). The normal camera, Google Lens and the Google app do not work.</li>
        <li>Delete any older <b>SchoolERP</b> or <b>School ERP</b> entry in it.</li>
        <li>Press <b>+</b>, then <b>Scan a QR code</b>, and hold the phone about 20 cm from the screen.</li>
      </ol>
      <Qr text={secret.uri} />
      <p className="small muted">Cannot scan? In the app press <b>+</b>, <b>Enter a setup key</b>: name SchoolERP, type <b>Time based</b>, key <code className="otp-key">{secret.secret.match(/.{1,4}/g).join(' ')}</code> <button type="button" className="btn small" onClick={() => navigator.clipboard?.writeText(secret.secret).then(() => toast('Key copied.')).catch(() => {})}>Copy key</button></p>
      <p className="small"><a href={secret.uri}>School ERP open on the phone itself? Add to the app</a></p>
      <p className="small">Then enter the 6-digit code the app shows for <b>SchoolERP</b>. Do not share the QR code or key: whoever has it can make your codes.</p>
      <div className="form-grid drawer-grid"><label>Code<input inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} /></label></div>
      <p><button type="button" className="btn primary" disabled={busy || code.replace(/\s/g, '').length !== 6} onClick={() => run(async () => { const { data } = await api.post('/otp/confirm', { code }); tokenStore.set(data.token); setCodes(data.codes); })}>Turn on OTP</button></p>
    </div>);
}

/** "One-time code (OTP)" side panel (top bar). */
export function OtpDrawer({ onClose }) {
  const { otpChanged } = useAuth();
  const [s, setS] = useState(null);
  const [mode, setMode] = useState('');          // '' | setup | recovery | off
  const [proof, setProof] = useState({ password: '', code: '' });
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/otp').then((r) => setS(r.data)).catch((e) => warn(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const back = () => { setMode(''); setCodes(null); setProof({ password: '', code: '' }); load(); };

  async function send() {
    if (mode === 'off' && !(await confirm({ title: 'Turn OTP off?', text: 'The password alone will open your login.', confirmText: 'Turn off', danger: true }))) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/otp/${mode}`, proof);
      toast(data.message);
      if (data.codes) setCodes(data.codes); else { otpChanged({ enabled: false }); back(); }
    } catch (e) { warn(errorText(e), 'Please check'); } finally { setBusy(false); }
  }

  return (
    <Drawer kicker="My login" title="One-time code (OTP)" onClose={onClose}>
      {!s ? <p className="muted">Loading…</p> : codes ? <Codes codes={codes} onDone={back} />
        : mode === 'setup' ? <Setup needCode={s.enabled} onDone={() => { otpChanged({ enabled: true, mustSetup: false }); back(); }} />
          : mode ? <>
            <p className="small">{mode === 'off' ? 'Turn OTP off for your login.' : 'Make new recovery codes. The old ones stop working.'}</p>
            <ProofFields value={proof} onChange={setProof} needCode />
            <div className="hw-toolbar"><button type="button" className="btn" onClick={back}>Back</button><button type="button" className="btn primary" disabled={busy || !proof.password || !proof.code} onClick={send}>{mode === 'off' ? 'Turn off' : 'Make new codes'}</button></div></>
            : <>
              <p><span className={`tag ${s.enabled ? 'ok' : 'bad'}`}>{s.enabled ? 'OTP is on' : 'OTP is off'}</span></p>
              {s.enabled
                ? <><p className="small">On since {fmtDateTime(s.enabledAt)}. {s.recoveryLeft} recovery codes left.{s.recoveryLeft < 3 ? ' Make new ones now.' : ''}</p>
                  <div className="hw-toolbar"><button type="button" className="btn" onClick={() => setMode('setup')}>Move to a new phone</button><button type="button" className="btn" onClick={() => setMode('recovery')}>New recovery codes</button>
                    {s.mode !== 'Required' && <button type="button" className="btn" onClick={() => setMode('off')}>Turn off</button>}</div></>
                : <><p className="small">After the password, the sign-in also asks for a code from an app on your phone. A stolen password alone then opens nothing.</p>
                  {s.mode === 'Required' && s.graceUntil && <p className="small"><b>Required for your role from {fmtDateTime(s.graceUntil)}.</b></p>}
                  {s.mode === 'Off' ? <p className="muted small">OTP is not used for your role.</p> : <button type="button" className="btn primary" onClick={() => setMode('setup')}>Set up OTP</button>}</>}
            </>}
    </Drawer>
  );
}

/** Shown instead of the application when OTP is required and not set up. */
export function MustSetupOtp() {
  const { otpChanged, logout, session } = useAuth();
  return (
    <div className="center-page"><div className="login-card mc-card">
      <div className="login-card-head"><h2>Set up the one-time code</h2><p>Hello {session.user.displayName}. Your school requires a code from your phone at sign-in.</p></div>
      <Setup onDone={() => otpChanged({ enabled: true, mustSetup: false })} />
      <button type="button" className="login-secondary" onClick={logout}>Sign out</button>
    </div></div>
  );
}
