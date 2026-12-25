import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { GridTable, TypeBadge, YesNo, YesNoToggle, useGrid, EditBtn } from '../components/ui.jsx';
import Drawer from '../components/Drawer.jsx';
import { PhonesDrawer } from '../components/Devices.jsx';
import { fmtDateTime } from '../format.js';

const USER_COLUMNS = [
  { key: 'userName', label: 'Username', text: (u) => u.userName },
  { key: 'displayName', label: 'Display name', text: (u) => u.displayName },
  { key: 'roleName', label: 'Role', text: (u) => u.roleName, filter: 'select', cell: (u) => <TypeBadge name={u.roleName} /> },
  { key: 'staffCode', label: 'Staff code', text: (u) => u.staffCode },
  { key: 'mobileNo', label: 'Mobile', text: (u) => u.mobileNo },
  { key: 'isActive', label: 'Active', text: (u) => (u.isActive ? 'Yes' : 'No'), filter: 'select', cell: (u) => <YesNo value={u.isActive} tone="active" /> },
  { key: 'lastLogin', label: 'Last login', text: (u) => (u.lastLoginDateTime ? fmtDateTime(u.lastLoginDateTime) : '') },
];
const ROLE_COLOR = { Admin: '#c4372f', Teacher: '#2457c5', Student: '#1f8a4c' };
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const empty = { userId: 0, userName: '', displayName: '', email: '', mobileNo: '', roleId: '', isActive: true, password: '' };

/** User Management: login cards grouped by role (or the table), add / edit in a side panel. */
export default function Users({ rights }) {
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState('cards');
  const [busy, setBusy] = useState(false);
  const [phones, setPhones] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lookups = useLookups(['roles']);

  const load = useCallback(() => {
    api.get('/users').then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  const roles = useMemo(() => {
    const m = new Map();
    rows.forEach((u) => m.set(u.roleName, (m.get(u.roleName) ?? 0) + 1));
    return [...m.entries()];
  }, [rows]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((u) => (!role || u.roleName === role) && (!t || `${u.userName} ${u.displayName} ${u.staffCode ?? ''} ${u.mobileNo ?? ''}`.toLowerCase().includes(t)));
  }, [rows, role, q]);
  const grid = useGrid(list, USER_COLUMNS, { id: 'USERS', title: 'Users' });

  const set = (k, v) => setEditing({ ...editing, [k]: v });
  const open = (u) => { setNotice(''); setError(''); setEditing(u ? { ...u, password: '' } : { ...empty }); };

  async function save(e) {
    e.preventDefault();
    const errs = [];
    if ((editing.userName ?? '').trim().length < 3) errs.push('Username: at least 3 characters.');
    if (/\s/.test(editing.userName ?? '')) errs.push('Username: no spaces.');
    if (!(editing.displayName ?? '').trim()) errs.push('Display name is required.');
    if (!editing.roleId) errs.push('Choose a role.');
    if (editing.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editing.email)) errs.push('Email is not valid.');
    if (editing.mobileNo && !/^[6-9]\d{9}$/.test(editing.mobileNo)) errs.push('Mobile: 10 digits starting with 6–9.');
    if (!editing.userId && (editing.password ?? '').length < 8) errs.push('Password: at least 8 characters.');
    if (editing.userId && editing.password && editing.password.length < 8) errs.push('New password: at least 8 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/users', { ...editing, roleId: Number(editing.roleId) });
      setNotice(data.message);
      setEditing(null);
      load();
    } catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }

  const active = rows.filter((u) => u.isActive).length;

  return (
    <div className="us">
      <div className="page-head">
        <h2>User Management</h2>
        <div className="spacer" />
        <input className="search" placeholder="Name, username, mobile…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" onClick={() => setPhones(true)}><span aria-hidden="true">📱</span> Phones</button>
        {rights.canAdd && <button className="btn primary" onClick={() => open(null)}>+ Add user</button>}
      </div>
      <p className="muted small">Logins for administrators and other office users. Staff logins are created in Staff Details; student logins during admission.
        For staff logins, change the role or reset the password here; their name, email, mobile and active status follow the staff record.</p>
      <Flash error={error} notice={notice} />

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${role === '' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setRole('')}><b>{rows.length}</b><span>All users · {active} active</span></button>
        {roles.map(([r, n]) => (
          <button key={r} type="button" className={`hw-tile ${role === r ? 'on' : ''}`} style={{ '--c': ROLE_COLOR[r] ?? '#7b4fc4' }} onClick={() => setRole(r)}><b>{n}</b><span>{r}</span></button>
        ))}
      </div>

      <div className="hw-toolbar">
        <span className="muted small">{list.length} shown</span>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(u) => u.userId} rowClass={(u) => (u.isActive ? '' : 'row-muted')} total={list.length}
          actions={rights.canEdit ? (u) => <EditBtn onClick={() => open(u)} /> : null} />
      ) : (
        <div className="mp-grid">
          {list.map((u) => (
            <article key={u.userId} className={`mp-card us-card ${u.isActive ? '' : 'off'}`} style={{ '--mc': ROLE_COLOR[u.roleName] ?? '#7b4fc4' }}>
              <div className="mp-card-head">
                <span className="us-av">{initials(u.displayName || u.userName)}</span>
                <div className="mp-card-title">
                  <b>{u.displayName}</b>
                  <span className="muted small">@{u.userName}{u.staffCode ? ` · ${u.staffCode}` : ''}</span>
                </div>
                <TypeBadge name={u.roleName} />
              </div>
              <dl className="mp-facts">
                {u.email && <><dt>Email</dt><dd title={u.email}>{u.email}</dd></>}
                {u.mobileNo && <><dt>Mobile</dt><dd>{u.mobileNo}</dd></>}
                <dt>Last login</dt><dd>{u.lastLoginDateTime ? fmtDateTime(u.lastLoginDateTime) : <span className="muted">never</span>}</dd>
              </dl>
              <div className="mp-card-foot">
                {rights.canEdit && <EditBtn onClick={() => open(u)} />}
                <span className={`mp-flag ${u.isActive ? '' : 'off'}`}>{u.isActive ? 'Active' : 'Inactive'}</span>
              </div>
            </article>
          ))}
          {list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">👤</div><b>No users match</b></div>}
        </div>
      )}

      {phones && <PhonesDrawer canEdit={rights.canEdit} onClose={() => setPhones(false)} />}
      {editing && (
        <Drawer kicker="User Management" title={editing.userId ? `Edit ${editing.displayName || 'user'}` : 'New user'} onClose={() => setEditing(null)} onSubmit={save}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : editing.userId ? 'Save changes' : 'Add user'}</button></>}>
          <div className="lp-sec">Sign-in</div>
          <div className="form-grid drawer-grid">
            <label>Username <span className="req">*</span><input minLength={3} maxLength={50} autoComplete="off" value={editing.userName} onChange={(e) => set('userName', e.target.value)} /></label>
            <label>Role <span className="req">*</span>
              <select value={editing.roleId} onChange={(e) => set('roleId', e.target.value)}>
                <option value="">— Select —</option>
                {(lookups.roles ?? []).filter((r) => r.name !== 'Student').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="wide">{editing.userId ? 'New password' : 'Password'} {!editing.userId && <span className="req">*</span>}
              <input type="password" minLength={8} autoComplete="new-password" value={editing.password ?? ''} onChange={(e) => set('password', e.target.value)}
                placeholder={editing.userId ? 'Leave blank to keep the current password' : 'At least 8 characters'} />
            </label>
          </div>
          <div className="lp-sec">Person</div>
          <div className="form-grid drawer-grid">
            <label className="wide">Display name <span className="req">*</span><input maxLength={150} value={editing.displayName} onChange={(e) => set('displayName', e.target.value)} /></label>
            <label>Email<input type="email" maxLength={150} value={editing.email ?? ''} onChange={(e) => set('email', e.target.value)} /></label>
            <label>Mobile<input maxLength={15} inputMode="numeric" value={editing.mobileNo ?? ''} onChange={(e) => set('mobileNo', e.target.value)} /></label>
          </div>
          <div className="drawer-toggles">
            <div className="yn-field"><span className="yn-label">Active (can sign in)</span><YesNoToggle value={!!editing.isActive} tone="active" onChange={(v) => set('isActive', v)} /></div>
          </div>
          {editing.lastLoginDateTime && <p className="muted small drawer-audit">Last signed in {fmtDateTime(editing.lastLoginDateTime)}.</p>}
        </Drawer>
      )}
    </div>
  );
}
