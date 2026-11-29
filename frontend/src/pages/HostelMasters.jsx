import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { fmtDateTime, fmtTime } from '../format.js';
import { BuildingArt, GenderBadge, HostelBanner, PersonChip, ShiftArt, shiftKind } from '../components/HostelArt.jsx';
import { ConfigIcon, FacilityBadge, RoomTypeBadge, facilityList, roomTypeTone } from '../components/HostelIcons.jsx';

/*
 * Card layouts for the hostel master screens (used as `renderList` by MasterPage, so Add / Edit / Delete / filters stay the
 * shared ones), and the Warden Admin Accounts screen.
 */

/* ------------------------------------------------------------------------------------------ Hostel Master */
export function HostelCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  // the rooms draw the windows of each building
  const [rooms, setRooms] = useState([]);
  useEffect(() => { api.get('/data/HOSTEL_ROOM').then((r) => setRooms(r.data.filter((x) => x.isActive))).catch(() => {}); }, [rows]);
  return (
    <>
      {toolbar}
      <div className="hm-grid">
        {rows.map((h) => {
          const pct = Number(h.beds) ? Math.round((Number(h.occupiedStudents) / Number(h.beds)) * 100) : 0;
          return (
            <article key={h.hostelId} className={`card hm-card ${h.hostelType === 'Girls' ? 'girls' : 'boys'} ${h.isActive ? '' : 'inactive'}`}>
              <div className="hm-art"><BuildingArt name={h.hostelName} type={h.hostelType} rooms={rooms.filter((x) => x.hostelId === h.hostelId)} idKey={`hm${h.hostelId}`} /></div>
              <div className="hm-body">
                <header><h4>{h.hostelName}</h4><GenderBadge type={h.hostelType} size={34} /></header>
                <span className="muted small">{h.blockFloorInfo || 'Blocks / floors not set'}{!h.isActive && ' · Inactive'}</span>
                <div className="hm-stats">
                  {[['Total capacity', h.capacity, 'cap'], ['Total rooms', h.rooms, 'room'], ['Total beds', h.beds, 'bed'], ['Total students', h.occupiedStudents, 'stu']].map(([l, v, k]) => (
                    <div key={k} className={`hm-stat s-${k}`}><span className="hm-stat-ico"><StatIcon kind={k} /></span><b>{v}</b><small>{l}</small></div>
                  ))}
                </div>
                <span className="muted small">{h.freeBeds} free bed{h.freeBeds === 1 ? '' : 's'} · {pct}% of beds occupied</span>
                <div className="hostel-meter" title={`${pct}% of beds occupied`}><i style={{ width: `${pct}%` }} /></div>
                <div className="hm-warden">{h.wardenName ? <PersonChip name={h.wardenName} sub="Warden" tone={h.hostelType === 'Girls' ? 'f' : 'm'} /> : <span className="muted small">No warden set</span>}</div>
                {h.facilities && <div className="fac-list">{facilityList(h.facilities).slice(0, 10).map((x) => <FacilityBadge key={x} name={x} />)}</div>}
                <footer>
                  {rights?.canEdit && <button type="button" className="btn small" onClick={() => onEdit(h)}>Edit</button>}
                  {onDelete && <button type="button" className="btn small danger" onClick={() => onDelete(h)}>Delete</button>}
                </footer>
              </div>
            </article>
          );
        })}
      </div>
      {loaded && rows.length === 0 && <div className="card muted center">No hostels match.</div>}
    </>
  );
}

/* ------------------------------------------------------------------------------------------ Warden Shifts */
export function ShiftCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  const hhmm = (v) => fmtTime(v);   // 12-hour, e.g. 2:00 PM
  return (
    <>
      {toolbar}
      <div className="shift-grid">
        {rows.map((s) => (
          <article key={s.shiftId} className={`card shift-card k-${shiftKind(s.shiftName, s.startTime)} ${s.isActive ? '' : 'inactive'}`}>
            <ShiftArt name={s.shiftName} start={s.startTime} size={84} />
            <div className="shift-body">
              <h4>{s.shiftName} shift</h4>
              <div className="shift-time"><b>{hhmm(s.startTime)}</b><span>to</span><b>{hhmm(s.endTime)}</b>{s.overnight && <em>next day</em>}</div>
              <span className="muted small">{s.wardens} {s.wardens === 1 ? 'person' : 'people'} on this shift{!s.isActive && ' · Inactive'}</span>
              <footer>
                {rights?.canEdit && <button type="button" className="btn small" onClick={() => onEdit(s)}>Edit</button>}
                {onDelete && <button type="button" className="btn small danger" onClick={() => onDelete(s)}>Delete</button>}
              </footer>
            </div>
          </article>
        ))}
      </div>
      {loaded && rows.length === 0 && <div className="card muted center">No shifts match.</div>}
    </>
  );
}

/* ------------------------------------------------------------------------------------ Warden Admin accounts */
function OncePassword({ value, onClose }) {
  return (
    <Drawer kicker="Warden Admin" title="Password to hand over" onClose={onClose}
      footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Done</button></>}>
      <p>Give this password to the person. It is shown only now; they must change it when they first sign in.</p>
      <div className="wa-pass"><code>{value}</code><button type="button" className="btn small" onClick={() => navigator.clipboard?.writeText(value)}>Copy</button></div>
    </Drawer>
  );
}

function CreateDrawer({ staff, onClose, onDone }) {
  const [staffId, setStaffId] = useState('');
  const [userName, setUserName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const s = staff.find((x) => String(x.staffId) === staffId);
  const suggest = (x) => (x?.staffName ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 30);
  async function submit(e) {
    e.preventDefault();
    if (!s) { setError('Choose the staff member.'); return; }
    if (!s.userId && !/^[A-Za-z0-9._-]{3,50}$/.test(userName)) { setError('Username: at least 3 letters, digits, dot, dash or underscore.'); return; }
    if (s.userId && !(await confirm({ title: `Make ${s.staffName} a Warden Admin?`, text: `Their login "${s.userName}" changes from ${s.currentRole} to Warden Admin: they get the hostel screens and lose the screens of their old role.`, confirmText: 'Make Warden Admin', icon: 'question' }))) return;
    setBusy(true); setError('');
    try {
      const { data } = s.userId ? await api.post('/warden-admins/promote', { staffId: s.staffId }) : await api.post('/warden-admins', { staffId: s.staffId, userName, generate: true });
      saved(data.message); onDone(data.password ?? null);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Hostel Management" title="New Warden Admin" onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{s?.userId ? 'Make Warden Admin' : 'Create login'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Staff member <span className="req">*</span>
          <select value={staffId} onChange={(e) => { setStaffId(e.target.value); const x = staff.find((y) => String(y.staffId) === e.target.value); setUserName(x && !x.userId ? suggest(x) : ''); }}>
            <option value="">Choose</option>
            {staff.map((x) => <option key={x.staffId} value={x.staffId}>{x.staffName} · {x.staffCode}{x.designation ? ` · ${x.designation}` : ''}{x.userId ? ` (login: ${x.currentRole})` : ' (no login)'}</option>)}
          </select>
        </label>
        {s && !s.userId && <label className="wide">Username <span className="req">*</span><input value={userName} maxLength={50} onChange={(e) => setUserName(e.target.value)} autoComplete="off" /></label>}
      </div>
      {s && (s.userId
        ? <p className="muted small">This person already signs in as <b>{s.userName}</b> ({s.currentRole}). Their password stays the same.</p>
        : <p className="muted small">A strong password is generated and shown once. It must be changed at the first sign-in. Name, e-mail and mobile come from Staff Details.</p>)}
    </Drawer>
  );
}

export default function WardenAdmins({ rights }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [password, setPassword] = useState(null);
  const load = useCallback(() => api.get('/warden-admins').then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData({ admins: [], staff: [] }); }), []);
  useEffect(() => { load(); }, [load]);

  async function toggle(u) {
    const on = !u.isActive;
    if (!(await confirm({ title: `${on ? 'Activate' : 'Deactivate'} ${u.displayName}?`, text: on ? 'They can sign in again.' : 'They can no longer sign in. Nothing they recorded is removed.', confirmText: on ? 'Activate' : 'Deactivate', danger: !on, icon: 'question' }))) return;
    try { const r = await api.post(`/warden-admins/${u.userId}/active`, { active: on }); saved(r.data.message); load(); } catch (e) { setError(errorText(e)); }
  }
  async function reset(u) {
    if (!(await confirm({ title: `New password for ${u.displayName}?`, text: 'A new password is generated and shown once. Their other sign-ins end and they must change it at the next sign-in.', confirmText: 'Generate', icon: 'question' }))) return;
    try { const r = await api.post(`/warden-admins/${u.userId}/password`, { generate: true }); saved(r.data.message); setPassword(r.data.password); load(); } catch (e) { setError(errorText(e)); }
  }

  const admins = data?.admins ?? [];
  return (
    <div className="hostel-page">
      <HostelBanner tone="rose" title="Warden Admin Accounts" text="Logins for the people who run the hostels. A Warden Admin gets every Hostel screen — including approving warden leave — and nothing else unless you add it in Screen Rights."
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="wa-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#db2777" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#wa-g)" /><path d="M32 12l15 6v10c0 10-6.5 16-15 19-8.5-3-15-9-15-19V18z" fill="#fff" opacity="0.95" /><circle cx="32" cy="27" r="5" fill="#db2777" /><path d="M24 39a8 8 0 0 1 16 0" fill="#db2777" /></svg>}>
        <div className="hb-stats"><span><b>{admins.filter((a) => a.isActive).length}</b> active</span><span><b>{admins.filter((a) => !a.isActive).length}</b> inactive</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setCreating(true)} disabled={!data}>+ New Warden Admin</button>}
      </HostelBanner>
      <Flash error={error} />
      <div className="wa-grid">
        {admins.map((u) => (
          <article key={u.userId} className={`card wa-card ${u.isActive ? '' : 'inactive'}`}>
            <header>
              <span className="wa-av">
                <AuthImg url={photoUrl('staff', u.staffId, u.photoPath)} alt={u.displayName} className="wa-img" fallback={<span className="av-initials av-v" style={{ width: 54, height: 54, fontSize: 19 }}>{u.displayName.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>} />
              </span>
              <div><b>{u.displayName}</b><span className="muted small">{u.staffCode ?? ''}{u.designation ? ` · ${u.designation}` : ''}</span></div>
              <span className={`status ${u.isActive ? 's-ok' : 's-done'}`}>{u.isActive ? 'Active' : 'Inactive'}</span>
            </header>
            <dl>
              <div><dt>Username</dt><dd><code>{u.userName}</code></dd></div>
              <div><dt>Hostel</dt><dd>{u.hostelName ? `${u.hostelName} (${u.hostelRole})` : 'Not in the hostel staff list'}</dd></div>
              <div><dt>Last sign-in</dt><dd>{u.lastLoginDateTime ? fmtDateTime(u.lastLoginDateTime) : 'Never'}{u.mustChangePassword && <span className="status s-warn" style={{ marginLeft: 6 }}>Must change password</span>}</dd></div>
              <div><dt>Contact</dt><dd>{[u.email, u.mobileNo].filter(Boolean).join(' · ') || '—'}</dd></div>
            </dl>
            {rights?.canEdit && (
              <footer>
                <button type="button" className="btn small" onClick={() => reset(u)} disabled={!u.isActive}>New password</button>
                <button type="button" className={`btn small ${u.isActive ? 'danger' : 'primary'}`} onClick={() => toggle(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
              </footer>
            )}
          </article>
        ))}
      </div>
      {data && admins.length === 0 && <div className="card muted center">No Warden Admin yet. Press “New Warden Admin” and choose a staff member.</div>}
      {creating && <CreateDrawer staff={data?.staff ?? []} onClose={() => setCreating(false)} onDone={(p) => { setCreating(false); load(); if (p) setPassword(p); }} />}
      {password && <OncePassword value={password} onClose={() => setPassword(null)} />}
    </div>
  );
}

const STAT_D = {
  cap: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  room: 'M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M4 21h16M14 12h.01',
  bed: 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2',
  stu: 'M22 10 12 5 2 10l10 5zM6 12v5c3 2 9 2 12 0v-5',
};
function StatIcon({ kind }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={STAT_D[kind]} /></svg>;
}

/* ------------------------------------------------------------------------------------------ Room Types */
export function RoomTypeCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  return (
    <>
      {toolbar}
      <div className="rtc-grid">
        {rows.map((r) => (
          <article key={r.hostelRoomTypeId} className={`card rtc-card ${r.isActive ? '' : 'inactive'}`} style={{ '--rt': roomTypeTone(r.roomTypeName) }}>
            <header><RoomTypeBadge name={r.roomTypeName} /><span className="muted small">{r.rooms} room{r.rooms === 1 ? '' : 's'}{!r.isActive && ' · Inactive'}</span></header>
            {r.configuration && <p className="muted small">{r.configuration}</p>}
            <div className="cfg-list">
              <ConfigIcon kind="beds" label={r.bedCount ? `${r.bedCount} bed${r.bedCount === 1 ? '' : 's'}` : 'Beds not set'} on={!!r.bedCount} />
              <ConfigIcon kind="ac" on={r.hasAC} label={r.hasAC ? 'AC' : 'Non-AC'} />
              <ConfigIcon kind="cupboard" on={r.hasWardrobe} />
              <ConfigIcon kind="desk" on={r.hasStudyDesk} />
              <ConfigIcon kind="wifi" on={r.hasWifi} />
              <ConfigIcon kind="tv" on={r.hasTV} />
              <ConfigIcon kind="bath" on={r.hasAttachedBathroom} />
            </div>
            <footer>
              {rights?.canEdit && <button type="button" className="btn small" onClick={() => onEdit(r)}>Edit</button>}
              {onDelete && <button type="button" className="btn small danger" onClick={() => onDelete(r)}>Delete</button>}
            </footer>
          </article>
        ))}
      </div>
      {loaded && rows.length === 0 && <div className="card muted center">No room types match.</div>}
    </>
  );
}