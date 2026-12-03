import { useCallback, useEffect, useState } from 'react';
import { DeleteBtn } from './ui.jsx';
import { Flash, confirm, toast } from './alerts.jsx';
import { fmtDateTime } from '../format.js';
import UnauthorizedView from './UnauthorizedView.jsx';

/*
 * IP control. School: approved addresses of its admin areas and its block list. Vendor console: the same for every
 * school, the global block list, and the console's own approved addresses.
 */
const MODES = [
  ['Off', 'No check.', '#64748b'],
  ['Test', 'Nobody is refused. The API Monitor marks who would be.', '#b7791f'],
  ['Enforce', 'Only approved addresses may open the area.', '#c4372f'],
];
const KIND = { Admin: 'Approved · admin areas', Console: 'Approved · Super Admin console', Role: 'Approved · role', User: 'Approved · user', Block: 'Blocked' };
const ROLE_MODES = [['Off', 'Anywhere', 'This role may sign in from any address.'], ['Test', 'Test', 'Nobody is refused; strangers are listed in Unauthorized access.'], ['Enforce', 'Approved only', 'Only from approved addresses.']];

export default function IpControlView({ http, base, errText, superAdmin = false, schools = [], canAdd = true, canEdit = true, canDelete = true }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const blank = { scope: superAdmin ? 'Block' : 'Admin', cidr: '', note: '', expiresAt: '', schoolCode: '', targetId: '' };
  const [tab, setTab] = useState('rules');
  const [targets, setTargets] = useState({ roles: [], users: [] });
  const [f, setF] = useState(blank);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const load = useCallback(() => http.get(base).then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errText(e))), [http, base, errText]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!superAdmin) http.get(`${base}/targets`).then((r) => setTargets(r.data)).catch(() => {}); }, [http, base, superAdmin]);

  async function run(work) {
    setBusy(true);
    try { const r = await work(); toast(r.data.message); await load(); return true; } catch (e) { toast(errText(e), 'error'); return false; } finally { setBusy(false); }
  }
  async function add(e) {
    e.preventDefault();
    if (f.scope === 'Block' && !(await confirm({ title: `Block ${f.cidr}?`, text: 'Many homes, offices and mobile networks share one address: everyone using it is refused.', confirmText: 'Block', danger: true }))) return;
    if (await run(() => http.post(base, { ...f, expiresAt: f.expiresAt || null, targetId: Number(f.targetId) || 0 }))) setF(blank);
  }
  async function mode(m, extra = {}) {
    if (m === 'Enforce' && !(await confirm({ title: 'Enforce approved addresses?', text: `${extra.scope === 'Admin' || !superAdmin ? 'Admins' : 'The Super Admin'} can work only from the approved addresses. If the internet address changes, access stops until it is approved again (on the server, the unlock file opens it).`, confirmText: 'Enforce', danger: true }))) return;
    await run(() => http.put(`${base}/mode`, { mode: m, ...extra }));
  }
  async function roleMode(r, m) {
    if (m === 'Enforce' && !(await confirm({ title: `${r.name}: approved addresses only?`, text: 'Everyone with this role is refused from any other address, also those working now.', confirmText: 'Enforce', danger: true }))) return;
    await run(() => http.put(`${base}/role-mode`, { mode: m, targetId: r.id }));
  }
  async function remove(r) {
    if (await confirm({ title: `Remove ${r.cidr}?`, text: r.note, confirmText: 'Remove', danger: true })) await run(() => http.delete(`${base}/${r.ipRuleId}`));
  }

  if (!data) return error ? <Flash error={error} /> : <div className="card muted">Loading…</div>;
  const enforcing = (data.modes ?? []).filter((m) => m.scope !== 'Console' && m.mode === 'Enforce');
  const modeOf = (id) => data.modes?.find((m) => m.scope === 'Role' && m.targetId === id)?.mode ?? 'Off';
  const approvedFor = (id) => data.rules.filter((r) => r.scope === 'Role' && (r.targetId === 0 || r.targetId === id)).length;
  const unknown = !data.myIp;

  return (
    <div className="apm">
      <div className="segmented" role="tablist">
        {[['rules', 'Rules'], ['un', 'Unauthorized access']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <Flash error={error} />
      {tab === 'un' && <UnauthorizedView http={http} base={base} errText={errText} superAdmin={superAdmin} canAdd={canAdd} onPick={(k, ip) => { setF({ ...blank, scope: k === 'block' ? 'Block' : superAdmin ? 'Console' : 'Admin', cidr: ip }); setTab('rules'); }} />}
      {tab === 'rules' && <>
      {data.unlocked && <div className="alert error small">Emergency unlock is on: approved addresses are not checked until the unlock file on the server is deleted.</div>}
      <section className="card apm-sec">
        <div className="hw-toolbar">
          <b>{superAdmin ? 'Super Admin console' : 'Admin areas'}</b>
          <span className="muted small">You are using {unknown ? 'an unknown address' : <b>{data.myIp}</b>}</span>
          <span className={`tag ${data.myIpApproved ? 'ok' : 'bad'}`}>{data.myIpApproved ? 'approved' : 'not approved'}</span>
          <div className="spacer" />
          <div className="segmented" role="group" aria-label="Mode">
            {MODES.map(([m, t]) => <button key={m} type="button" title={t} disabled={busy || !canEdit} className={data.mode === m ? 'on' : ''} onClick={() => data.mode !== m && mode(m)}>{m}</button>)}
          </div>
        </div>
        <p className="muted small">{MODES.find(([m]) => m === data.mode)?.[1]} {superAdmin ? 'Covers the console only.' : 'Covers Admin logins and the user, rights, role, password, school-profile and IP screens. Other roles are set below; blocks apply to everyone.'}</p>
        {superAdmin && enforcing.length > 0 && (
          <div className="small">Schools enforcing: {enforcing.map((m) => <span key={m.schoolCode + m.scope + m.targetId} className="apm-school">{m.schoolCode} {m.scope === 'Role' ? `role ${m.targetId}` : 'admin areas'} <button type="button" className="link-btn" disabled={busy} onClick={() => mode('Test', { scope: m.scope, schoolCode: m.schoolCode, targetId: m.targetId })}>set to Test</button></span>)}</div>)}
      </section>

      {!superAdmin && targets.roles.length > 0 && (
        <section className="card apm-sec"><b>Other roles</b>
          {targets.roles.filter((r) => r.name !== 'Admin').map((r) => (
            <div key={r.id} className="hw-toolbar"><span>{r.name} <span className="muted small">{approvedFor(r.id)} approved</span></span><div className="spacer" />
              <div className="segmented" role="group" aria-label={`Mode of ${r.name}`}>
                {ROLE_MODES.map(([m, l, t]) => <button key={m} type="button" title={t} disabled={busy || !canEdit} className={modeOf(r.id) === m ? 'on' : ''} onClick={() => modeOf(r.id) !== m && roleMode(r, m)}>{l}</button>)}
              </div></div>))}
          <p className="muted small">Home and mobile addresses change often: keep Teacher and Student on Anywhere or Test unless they work only at school.</p>
        </section>)}

      {canAdd && (
        <form className="card apm-filter" onSubmit={add}>
          <label>Kind<select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value, targetId: '' })}>
            <option value="Admin">Approve for admin areas</option>{superAdmin ? <option value="Console">Approve for the console</option> : <><option value="Role">Approve for a role</option><option value="User">Approve for one user</option></>}<option value="Block">Block</option></select></label>
          {superAdmin && f.scope !== 'Console' && <label>School<select value={f.schoolCode} onChange={set('schoolCode')}><option value="">All schools</option>
            {schools.map((s) => <option key={s.schoolCode} value={s.schoolCode}>{s.schoolName} ({s.schoolCode})</option>)}</select></label>}
          {f.scope === 'Role' && <label>Role<select value={f.targetId} onChange={set('targetId')}><option value="">All roles except Admin</option>{targets.roles.filter((r) => r.name !== 'Admin').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
          {f.scope === 'User' && <label>User<select value={f.targetId} onChange={set('targetId')} required><option value="">Choose…</option>{targets.users.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}</select></label>}
          <label>Address or range<input value={f.cidr} onChange={set('cidr')} required maxLength={50} placeholder="49.36.10.7 or 49.36.10.0/24" /></label>
          <label>What is it?<input value={f.note} onChange={set('note')} required minLength={3} maxLength={200} placeholder="School office broadband" /></label>
          <label>Until (optional)<input type="datetime-local" value={f.expiresAt} onChange={set('expiresAt')} /></label>
          <div className="apm-filter-act"><button className="btn primary small" disabled={busy}>Add</button>
            {!unknown && f.scope !== 'Block' && <button type="button" className="btn small" onClick={() => setF({ ...f, cidr: data.myIp })}>Use my address</button>}</div>
        </form>)}

      <div className="card"><div className="table-wrap"><table className="grid">
        <thead><tr><th>Kind</th>{superAdmin && <th>School</th>}<th>Address</th><th>Note</th><th>Until</th><th>Added by</th><th /></tr></thead>
        <tbody>
          {data.rules.map((r) => (
            <tr key={r.ipRuleId}><td><span className="apm-out" style={{ '--c': r.scope === 'Block' ? '#c4372f' : '#1f8a4c' }}>{KIND[r.scope]}</span>{r.targetName && <div className="muted small">{r.targetName}</div>}</td>
              {superAdmin && <td className="small">{r.schoolCode || 'All'}</td>}<td className="nowrap"><b>{r.cidr.replace(/\/(32|128)$/, '')}</b></td><td>{r.note}</td>
              <td className="small nowrap">{r.expiresAt ? fmtDateTime(r.expiresAt) : 'No end'}</td><td className="small">{r.createdBy}<div className="muted">{fmtDateTime(r.createdDateTime)}</div></td>
              <td className="right">{canDelete && <DeleteBtn label="Remove" disabled={busy} onClick={() => remove(r)} />}</td></tr>))}
          {data.rules.length === 0 && <tr><td colSpan={superAdmin ? 7 : 6} className="muted center">No addresses yet.</td></tr>}
        </tbody></table></div></div>

      <details className="card apm-sec"><summary><b>History of changes</b></summary>
        <div className="table-wrap"><table className="grid"><tbody>
          {data.audit.map((a) => <tr key={a.ipAuditId}><td className="small nowrap">{fmtDateTime(a.actionDateTime)}</td>{superAdmin && <td className="small">{a.schoolCode || 'All'}</td>}<td>{a.action}</td><td className="small">{a.actionBy}</td><td className="small muted">{a.actionIp}</td></tr>)}
          {data.audit.length === 0 && <tr><td className="muted">Nothing yet.</td></tr>}
        </tbody></table></div>
      </details>
      </>}
    </div>
  );
}
