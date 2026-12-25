import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { confirm, toast, warn } from './alerts.jsx';
import Drawer from './Drawer.jsx';
import { fmtDateTime } from '../format.js';

/*
 * Phones that stay signed in (server: Services/PhoneSignIn.cs).
 *   DevicesDrawer  "My devices" in the profile menu: a person's own phones
 *   PhonesDrawer   User Management: find a person, sign out a phone, make the code for a parent's new phone
 */
function PhoneRows({ rows, current, onEnd }) {
  if (!rows) return <p className="muted">Loading…</p>;
  if (!rows.length) return <p className="muted small">No phone stays signed in.</p>;
  return (
    <ul className="dv-list">
      {rows.map((d) => (
        <li key={d.deviceId}>
          <span className="dv-ico" aria-hidden="true">📱</span>
          <div className="dv-text">
            <b>{d.deviceName}</b>{d.deviceId === current && <span className="tag ok">This phone</span>}
            <small className="muted">Last used {fmtDateTime(d.lastSeenDateTime)}</small>
            <small className="muted">Signed in {fmtDateTime(d.createdDateTime)}, until {fmtDateTime(d.expiresDateTime)}</small>
          </div>
          {onEnd && <button type="button" className="btn small" onClick={() => onEnd(d)}>Sign out</button>}
        </li>
      ))}
    </ul>
  );
}

export function DevicesDrawer({ onClose }) {
  const { logout } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/my-devices').then((r) => setData(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const others = (data?.rows ?? []).filter((d) => d.deviceId !== data.current);

  async function end(d) {
    const own = d.deviceId === data.current;
    if (!(await confirm({ title: own ? 'Sign out of this phone?' : `Sign out ${d.deviceName}?`, text: own ? 'You will need to sign in again.' : 'That phone will have to sign in again.', confirmText: 'Sign out', icon: 'question' }))) return;
    if (own) { logout(); return; }
    try { toast((await api.post(`/my-devices/${d.deviceId}/end`)).data.message); } catch (e) { warn(errorText(e)); }
    load();
  }
  async function endOthers() {
    if (!(await confirm({ title: 'Sign out the other phones?', text: 'They will have to sign in again.', confirmText: 'Sign out', icon: 'question' }))) return;
    try { toast((await api.post('/my-devices/end-others')).data.message); } catch (e) { warn(errorText(e)); }
    load();
  }

  return (
    <Drawer kicker="My login" title="My devices" onClose={onClose}
      footer={<>{others.length > 1 && <button type="button" className="btn" onClick={endOthers}>Sign out all others</button>}<div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <p className="muted small">Phones that stay signed in with your login. Lost a phone, or do not know one? Sign it out here.</p>
      {error ? <div className="login-error" role="alert">{error}</div> : <PhoneRows rows={data?.rows} current={data?.current} onEnd={end} />}
    </Drawer>
  );
}

export function PhonesDrawer({ canEdit, onClose }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [person, setPerson] = useState(null);
  const [rows, setRows] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setFound(null); return undefined; }
    let on = true;
    const t = setTimeout(() => api.get('/phones', { params: { search: s } }).then((r) => on && setFound(r.data)).catch((e) => on && warn(errorText(e))), 300);
    return () => { on = false; clearTimeout(t); };
  }, [q]);

  const loadRows = useCallback((p) => {
    setRows(null);
    if (!p.userId) { setRows([]); return; }        // a student who has never signed in
    api.get(`/phones/users/${p.userId}`).then((r) => setRows(r.data)).catch((e) => { setRows([]); warn(errorText(e)); });
  }, []);
  const pick = (p) => { setPerson(p); setCode(''); loadRows(p); };

  async function end(d) {
    if (!(await confirm({ title: `Sign out ${d.deviceName}?`, text: `${person.personName} will have to sign in again on that phone.`, confirmText: 'Sign out', icon: 'question' }))) return;
    try { toast((await api.post(`/phones/${d.deviceId}/end`)).data.message); } catch (e) { warn(errorText(e)); }
    loadRows(person);
  }
  async function makeCode() {
    setBusy(true);
    try { setCode((await api.post(`/phones/code/${person.studentId}`)).data.code); } catch (e) { warn(errorText(e)); } finally { setBusy(false); }
  }

  return (
    <Drawer kicker="User Management" title={person ? person.personName : 'Phones'} onClose={onClose}
      footer={<>{person && <button type="button" className="btn" onClick={() => { setPerson(null); setCode(''); }}>Back</button>}<div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      {!person ? <>
        <p className="muted small">Find a student or a staff member to sign out a phone, or to make the code a parent needs for a new phone.</p>
        <input className="search dv-find" autoFocus placeholder="Name, admission number or username" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a person" />
        {found && !found.length && <p className="muted small">Nobody found.</p>}
        <ul className="dv-list">
          {(found ?? []).map((p) => (
            <li key={`${p.personType}-${p.studentId ?? p.userId}`}>
              <button type="button" className="dv-person" onClick={() => pick(p)}>
                <span className="dv-text"><b>{p.personName}</b><small className="muted">{p.detail}</small></span>
                <small className="muted">{p.phones ? `${p.phones} phone${p.phones === 1 ? '' : 's'}` : p.codeUntil ? 'Code given' : ''}</small>
              </button>
            </li>
          ))}
        </ul>
      </> : <>
        <p className="muted small">{person.detail}</p>
        {person.studentId && canEdit && (
          <div className="dv-code">
            <b>Code for a new phone</b>
            {code ? <>
              <output>{code.slice(0, 3)} {code.slice(3)}</output>
              <p className="muted small">Give this code to the parent. It is shown only now, works once, and lasts 7 days.</p>
            </> : <p className="muted small">The parent enters it once, at the first sign-in on a new phone.{person.codeUntil ? ' A new code replaces the earlier one.' : ''}</p>}
            <button type="button" className={`btn small ${code ? '' : 'primary'}`} disabled={busy} onClick={makeCode}>{code ? 'Make another' : 'Make a code'}</button>
          </div>
        )}
        <div className="lp-sec">Phones signed in</div>
        <PhoneRows rows={rows} onEnd={canEdit ? end : null} />
      </>}
    </Drawer>
  );
}
