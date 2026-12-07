import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';

const RIGHTS = [['canView', 'View'], ['canAdd', 'Add'], ['canEdit', 'Edit'], ['canDelete', 'Delete']];
const ROLE_COLOR = { Admin: '#c4372f', Teacher: '#2457c5', Student: '#1f8a4c' };
const MODULE_ICON = { Administration: '🛡️', 'Academic Management': '📘', 'Student Management': '🎓', 'Staff Management': '🧑‍🏫', 'Hostel Management': '🏨', 'Transport Management': '🚌', 'Fees & Billing': '💰' };
const sig = (rows) => JSON.stringify(rows.map((r) => [r.screenId, r.canView, r.canAdd, r.canEdit, r.canDelete]));

/**
 * Screen Rights / Access Control: role tabs, one card per module with a switch for View / Add / Edit / Delete on each
 * screen (column switches set the whole module), quick presets, search, and a save bar for unsaved changes.
 */
export default function ScreenRights({ rights }) {
  const { session } = useAuth();
  const [tab, setTab] = useState('role');
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState('');
  const [custom, setCustom] = useState(false);
  const [savedCustom, setSavedCustom] = useState(false);
  const [uq, setUq] = useState('');
  const byUser = tab === 'user';
  const [roles, setRoles] = useState([]);
  const [roleId, setRoleId] = useState('');
  const [rows, setRows] = useState([]);
  const [saved, setSaved] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newRole, setNewRole] = useState('');
  const [busy, setBusy] = useState(false);

  const loadRoles = () => api.get('/screen-rights/roles').then((r) => {
    setRoles(r.data);
    setRoleId((cur) => cur || String(r.data.find((x) => x.roleName !== 'Admin')?.roleId ?? ''));
    return r.data;
  }).catch((e) => setError(errorText(e)));
  useEffect(() => { loadRoles(); }, []);

  useEffect(() => {
    if (byUser || !roleId) return;
    setNotice(''); setRows([]);
    api.get(`/screen-rights/${roleId}`).then((r) => { setRows(r.data); setSaved(sig(r.data)); }).catch((e) => setError(errorText(e)));
  }, [roleId, byUser]);

  const loadUsers = () => api.get('/screen-rights/users').then((r) => { setUsers(r.data); setUserId((cur) => cur || String(r.data[0]?.userId ?? '')); return r.data; }).catch((e) => setError(errorText(e)));
  useEffect(() => { if (byUser) loadUsers(); }, [byUser]);
  const user = users.find((u) => String(u.userId) === userId);
  const loadUser = () => {
    if (!byUser || !userId) return undefined;
    let live = true;
    setRows([]);
    api.get(`/screen-rights/users/${userId}`).then((r) => {
      if (!live) return;
      const c = !!users.find((u) => String(u.userId) === userId)?.hasCustomRights;
      setRows(r.data); setSaved(sig(r.data)); setCustom(c); setSavedCustom(c);
    }).catch((e) => setError(errorText(e)));
    return () => { live = false; };
  };
  useEffect(loadUser, [byUser, userId, users]); // eslint-disable-line react-hooks/exhaustive-deps

  const role = roles.find((r) => String(r.roleId) === roleId);
  const isAdmin = !byUser && role?.roleName === 'Admin';
  const own = byUser && user?.userId === session.user.userId;
  const locked = isAdmin || !rights.canEdit || own || (byUser && !custom);
  const dirty = rows.length > 0 && (sig(rows) !== saved || (byUser && custom !== savedCustom));
  const target = byUser ? user?.displayName : role?.roleName;

  const groups = useMemo(() => {
    const g = new Map();
    const t = q.trim().toLowerCase();
    rows.forEach((r, i) => {
      if (t && !r.screenName.toLowerCase().includes(t)) return;
      if (!g.has(r.moduleName)) g.set(r.moduleName, []);
      g.get(r.moduleName).push(i);
    });
    return [...g.entries()];
  }, [rows, q]);

  const apply = (r, key, value) => {
    if (byUser && r.screenCode === 'DASHBOARD' && key === 'canView') return r;   // the landing page always stays
    const next = { ...r, [key]: value };
    if (key !== 'canView' && value) next.canView = true;               // any right needs View
    if (key === 'canView' && !value) Object.assign(next, { canAdd: false, canEdit: false, canDelete: false });
    return next;
  };
  const toggle = (i, key, value) => setRows(rows.map((r, j) => (j === i ? apply(r, key, value) : r)));
  const toggleMany = (indexes, key, value) => setRows(rows.map((r, j) => (indexes.includes(j) ? apply(r, key, value) : r)));
  const preset = (indexes, kind) => setRows(rows.map((r, j) => (!indexes.includes(j) ? r : {
    ...r, canView: kind !== 'none' || (byUser && r.screenCode === 'DASHBOARD'), canAdd: kind === 'full', canEdit: kind === 'full', canDelete: kind === 'full',
  })));

  const asRole = (list) => list.map((r) => ({ ...r, canView: r.screenCode === 'DASHBOARD' || r.roleView, canAdd: r.roleAdd, canEdit: r.roleEdit, canDelete: r.roleDelete }));
  const discard = async () => !dirty || confirm({ title: 'Discard changes?', text: `Unsaved changes for ${target} will be lost.`, confirmText: 'Discard', danger: true });
  async function switchTab(t) { if (t !== tab && await discard()) { setNotice(''); setError(''); setRows([]); setTab(t); } }
  async function switchUser(id) { if (String(id) !== userId && await discard()) { setNotice(''); setUserId(String(id)); } }
  function switchMode(c) { setCustom(c); if (!c) setRows(asRole(rows)); }
  async function copyFrom(id) {
    if (!id) return;
    try {
      const { data } = await api.get(`/screen-rights/users/${id}`);
      const by = new Map(data.map((x) => [x.screenId, x]));
      setRows(rows.map((r) => { const x = by.get(r.screenId); return x ? { ...r, canView: x.canView, canAdd: x.canAdd, canEdit: x.canEdit, canDelete: x.canDelete } : r; }));
    } catch (e) { setError(errorText(e)); }
  }

  async function switchRole(id) {
    if (dirty && !(await confirm({ title: 'Discard changes?', text: `Unsaved changes for ${role?.roleName} will be lost.`, confirmText: 'Discard', danger: true }))) return;
    setRoleId(String(id));
  }

  async function save() {
    setError(''); setBusy(true);
    try {
      // HR.MergeRoleScreenRights reads this JSON with OPENJSON, whose paths are case-sensitive
      const body = rows.map((r) => ({ ScreenId: r.screenId, CanView: r.canView, CanAdd: r.canAdd, CanEdit: r.canEdit, CanDelete: r.canDelete }));
      const { data } = byUser ? await api.put(`/screen-rights/users/${userId}`, { custom, rows: body }) : await api.put(`/screen-rights/${roleId}`, body);
      setNotice(data.message);
      setSaved(sig(rows));
      if (byUser) { setSavedCustom(custom); await loadUsers(); }
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function addRole(e) {
    e.preventDefault();
    const name = newRole.trim();
    if (name.length < 3) { setError('Role name: at least 3 characters.'); return; }
    setError(''); setNotice('');
    try {
      const { data } = await api.post('/screen-rights/roles', { roleId: 0, roleName: name, isActive: true });
      setNewRole('');
      setNotice(data.message);
      const list = await loadRoles();
      const added = list?.find((r) => r.roleName === name);
      if (added) setRoleId(String(added.roleId));
    } catch (err) { setError(errorText(err)); }
  }

  const count = (k) => (isAdmin ? rows.length : rows.filter((r) => r[k]).length);

  return (
    <div className="sx">
      <div className="page-head">
        <h2>Screen Rights / Access Control</h2>
        <div className="segmented"><button className={byUser ? '' : 'on'} onClick={() => switchTab('role')}>By role</button><button className={byUser ? 'on' : ''} onClick={() => switchTab('user')}>By staff member</button></div>
        <div className="spacer" />
        <input className="search" placeholder="Find a screen…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">{byUser ? 'Choose a staff member, pick "Assigned screens only", then switch on the screens they may use. Nothing else shows in their login.' : 'Choose a role, then switch on what it may do on each screen.'} Add, Edit and Delete switch on View too; switching View off clears the rest.</p>
      <Flash error={error} notice={notice} />

      {!byUser && <div className="sx-roles">
        {roles.map((r) => (
          <button key={r.roleId} type="button" className={`sx-role ${String(r.roleId) === roleId ? 'on' : ''}`} style={{ '--rc': ROLE_COLOR[r.roleName] ?? '#7b4fc4' }}
            onClick={() => switchRole(r.roleId)}>
            <span className="sx-role-av">{r.roleName.slice(0, 2).toUpperCase()}</span>{r.roleName}
          </button>
        ))}
        {rights.canAdd && (
          <form className="sx-add" onSubmit={addRole}>
            <input placeholder="New role, e.g. Accountant" value={newRole} onChange={(e) => setNewRole(e.target.value)} maxLength={50} />
            <button className="btn">+ Add role</button>
          </form>
        )}
      </div>}

      <div className={byUser ? 'su-layout' : ''}>
      {byUser && <div>
        <input className="search" placeholder="Find staff…" value={uq} onChange={(e) => setUq(e.target.value)} />
        <div className="su-users">
          {users.filter((u) => !uq.trim() || `${u.displayName} ${u.userName} ${u.designation ?? ''}`.toLowerCase().includes(uq.trim().toLowerCase())).map((u) => (
            <button key={u.userId} type="button" className={`su-user ${String(u.userId) === userId ? 'on' : ''}`} onClick={() => switchUser(u.userId)}>
              <span className="se-av">{(u.displayName ?? '?').slice(0, 2).toUpperCase()}</span>
              <span><b>{u.displayName}</b><span className="muted small">{u.designation ?? u.roleName} · {u.screenCount} screens</span></span>
              {u.hasCustomRights && <span className="tag ok">own</span>}
            </button>
          ))}
          {users.length === 0 && <div className="muted small">No staff logins yet (create them in Staff Details or User Management).</div>}
        </div>
      </div>}
      <div>
      {byUser && user && <div className="card su-mode">
        <b>{user.displayName}</b>
        <div className="segmented">
          <button type="button" className={custom ? '' : 'on'} disabled={!rights.canEdit || own} onClick={() => switchMode(false)}>Same as {user.roleName} role</button>
          <button type="button" className={custom ? 'on' : ''} disabled={!rights.canEdit || own} onClick={() => switchMode(true)}>Assigned screens only</button>
        </div>
        {custom && !locked && <select value="" onChange={(e) => copyFrom(e.target.value)} aria-label="Copy screens from"><option value="">Copy screens from…</option>{users.filter((u) => u.userId !== user.userId).map((u) => <option key={u.userId} value={u.userId}>{u.displayName}</option>)}</select>}
        {own && <span className="muted small">You cannot change your own access.</span>}
      </div>}
      {isAdmin && <div className="alert info">Admin always has full rights on every screen.</div>}

      {rows.length > 0 && (
        <div className="hw-tiles">
          {RIGHTS.map(([k, label], i) => (
            <div key={k} className="hw-tile static" style={{ '--c': ['#2457c5', '#1f8a4c', '#b7791f', '#c4372f'][i] }}><b>{count(k)}<small>/{rows.length}</small></b><span>Screens with {label}</span></div>
          ))}
        </div>
      )}

      {groups.map(([module, idx]) => {
        const closed = open[module] === false;
        const on = idx.filter((i) => rows[i].canView).length;
        return (
          <section key={module} className="card sx-mod">
            <header className="sx-mod-head">
              <button type="button" className="sx-fold" onClick={() => setOpen({ ...open, [module]: closed })} aria-expanded={!closed}>
                <span aria-hidden="true">{MODULE_ICON[module] ?? '📁'}</span>
                <b>{module}</b>
                <span className="chip-n">{isAdmin ? idx.length : on}/{idx.length} visible</span>
                <span className="sx-caret" aria-hidden="true">{closed ? '▸' : '▾'}</span>
              </button>
              {!locked && (
                <div className="sx-presets">
                  <button type="button" className="chip" onClick={() => preset(idx, 'full')}>Full</button>
                  <button type="button" className="chip" onClick={() => preset(idx, 'view')}>View only</button>
                  <button type="button" className="chip" onClick={() => preset(idx, 'none')}>None</button>
                </div>
              )}
            </header>
            {!closed && (
              <div className="sx-table">
                <div className="sx-row sx-head">
                  <span>Screen</span>
                  {RIGHTS.map(([k, label]) => (
                    <label key={k} className="sx-cell">
                      {label}
                      {!locked && <input type="checkbox" className="sx-switch sm" title={`All ${label}`} aria-label={`${label} for all ${module} screens`}
                        checked={idx.every((i) => rows[i][k])} onChange={(e) => toggleMany(idx, k, e.target.checked)} />}
                    </label>
                  ))}
                </div>
                {idx.map((i) => {
                  const r = rows[i];
                  return (
                    <div key={r.screenId} className={`sx-row ${r.canView || isAdmin ? '' : 'off'}`}>
                      <span className="sx-name">{r.screenName}{!r.isImplemented && <span className="tag">soon</span>}</span>
                      {RIGHTS.map(([k, label]) => (
                        <span key={k} className="sx-cell">
                          <input type="checkbox" className="sx-switch" disabled={locked} aria-label={`${label}: ${r.screenName}`}
                            checked={isAdmin ? true : !!r[k]} onChange={(e) => toggle(i, k, e.target.checked)} />
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {rows.length > 0 && groups.length === 0 && <div className="card mp-empty"><b>No screen matches “{q}”</b></div>}

      </div></div>
      {rights.canEdit && !isAdmin && !own && dirty && (
        <div className="se-savebar">
          <span>Unsaved changes for <b>{target}</b></span>
          <div className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={() => { setCustom(savedCustom); setRows(JSON.parse(JSON.stringify(rows)).map((r) => {
            const s = JSON.parse(saved).find(([id]) => id === r.screenId);
            return s ? { ...r, canView: s[1], canAdd: s[2], canEdit: s[3], canDelete: s[4] } : r;
          })); }}>Undo</button>
          <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save rights'}</button>
        </div>
      )}
    </div>
  );
}
