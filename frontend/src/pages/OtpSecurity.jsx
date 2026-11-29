import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, toast, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { ProofFields } from '../components/Otp.jsx';
import { fmtDateTime } from '../format.js';

const MODES = [['Off', 'Not used'], ['Optional', 'Optional'], ['Required', 'Required']];

/** OTP of the school: which roles, who has it on, reset for a lost phone. */
export default function OtpSecurity({ rights }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [act, setAct] = useState(null);          // { kind: 'policy', role, mode } | { kind: 'reset', user }
  const [proof, setProof] = useState({ password: '', code: '' });
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/otp-admin').then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const open = (a) => { setProof({ password: '', code: '' }); setReason(''); setDays(7); setAct(a); };

  async function submit(e) {
    e.preventDefault(); setBusy(true);
    try {
      const r = act.kind === 'policy' ? await api.put('/otp-admin/policy', { roleId: act.role.roleId, mode: act.mode, graceDays: Number(days) || 0, ...proof })
        : await api.post(`/otp-admin/reset/${act.user.userId}`, { reason, ...proof });
      toast(r.data.message); setAct(null); load();
    } catch (x) { warn(errorText(x), 'Please check'); } finally { setBusy(false); }
  }

  return (
    <div className="apm">
      <div className="page-head"><h2>OTP Security</h2></div>
      <Flash error={error} />
      {!data ? !error && <div className="card muted">Loading…</div> : <>
        <section className="card apm-sec"><b>Roles</b>
          {data.policy.map((r) => (
            <div key={r.roleId} className="hw-toolbar"><span>{r.roleName}{r.mode === 'Required' && r.graceUntil && <span className="muted small"> from {fmtDateTime(r.graceUntil)}</span>}</span><div className="spacer" />
              <div className="segmented" role="group" aria-label={`OTP of ${r.roleName}`}>{MODES.map(([m, l]) => <button key={m} type="button" disabled={!data.canPolicy || !rights?.canEdit} className={r.mode === m ? 'on' : ''} onClick={() => r.mode !== m && open({ kind: 'policy', role: r, mode: m })}>{l}</button>)}</div></div>))}
          <p className="muted small">Optional: each person may turn it on with the OTP button at the top. Required: after the days you give, nothing opens until it is set up. Keep Admin on Optional until two administrators have it on.</p>
        </section>
        <div className="card"><div className="table-wrap"><table className="grid">
          <thead><tr><th>User</th><th>Role</th><th>OTP</th><th className="right">Recovery codes left</th><th>Last sign-in</th><th /></tr></thead>
          <tbody>{data.users.map((u) => (
            <tr key={u.userId}><td>{u.displayName}<div className="muted small">{u.userName}</div></td><td className="small">{u.roleName}</td>
              <td><span className={`tag ${u.enabled ? 'ok' : ''}`}>{u.enabled ? 'on' : 'off'}</span>{u.enabled && <div className="muted small">{fmtDateTime(u.enabledAt)}</div>}</td>
              <td className="right">{u.enabled ? u.recoveryLeft : '—'}</td><td className="small nowrap">{u.lastLoginDateTime ? fmtDateTime(u.lastLoginDateTime) : '—'}</td>
              <td className="right">{u.enabled && rights?.canEdit && <button type="button" className="btn small" onClick={() => open({ kind: 'reset', user: u })}>Reset (lost phone)</button>}</td></tr>))}
            {data.users.length === 0 && <tr><td colSpan={6} className="muted center">Nobody yet.</td></tr>}</tbody></table></div></div>
        <details className="card apm-sec"><summary><b>History</b></summary><div className="table-wrap"><table className="grid"><tbody>
          {data.audit.map((a) => <tr key={a.otpAuditId}><td className="small nowrap">{fmtDateTime(a.actionDateTime)}</td><td>{a.userName}</td><td>{a.action}</td><td className="small">{a.actionBy}</td><td className="small muted">{a.actionIp}</td></tr>)}
          {data.audit.length === 0 && <tr><td className="muted">Nothing yet.</td></tr>}</tbody></table></div></details>
      </>}
      {act && (
        <Drawer kicker="OTP Security" title={act.kind === 'policy' ? `${act.role.roleName}: ${MODES.find(([m]) => m === act.mode)[1]}` : `Reset OTP of ${act.user.displayName}`} onClose={() => setAct(null)} onSubmit={submit}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setAct(null)}>Cancel</button><button className="btn primary" disabled={busy || !proof.password}>{act.kind === 'policy' ? 'Save' : 'Reset'}</button></>}>
          {act.kind === 'reset' && <><p className="small">First make sure, in person or by a call you make, that it really is them. They are signed out, and sign in with the password until OTP is set up again.</p>
            <div className="form-grid drawer-grid"><label className="wide">Reason<input value={reason} maxLength={150} onChange={(e) => setReason(e.target.value)} placeholder="Phone lost, spoke in person" /></label></div></>}
          {act.mode === 'Required' && <div className="form-grid drawer-grid"><label>Days to set it up<input type="number" min="0" max="60" value={days} onChange={(e) => setDays(e.target.value)} /></label></div>}
          <ProofFields value={proof} onChange={setProof} needCode={data.myOtp} />
        </Drawer>)}
    </div>
  );
}
