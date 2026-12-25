import { alertText } from './GpsAlerts.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import Drawer from './Drawer.jsx';
import { DevicesDrawer } from './Devices.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

/*
 * Top bar, right side, for staff and admin logins:
 *   - ProfileMenu: the avatar opens a small menu with the name, Profile details, Change password and Sign out
 *   - NotifyBell: pending work from the screens this login can open (leave requests, complaints, suggestions,
 *     transport incidents). The bell swings gently when something new arrives; the list opens in a panel.
 * Nothing here is stored on the server: "read" is remembered on this browser only (localStorage).
 */

/** Close a popover on a click outside it or on Escape. */
function useDismiss(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const click = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open, setOpen, ref]);
}

/* ------------------------------------------------------------------------------------------- profile */
export function ProfileMenu({ session, portal, onPassword, onSignOut, onCustomize, onOtp }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [devices, setDevices] = useState(false);
  const box = useRef(null);
  useDismiss(open, setOpen, box);
  const u = session.user;
  const initials = u.displayName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const pick = (fn) => () => { setOpen(false); fn(); };
  return (
    <div className="upm" ref={box}>
      <button type="button" className={`upm-btn ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}
        title={`${u.displayName} (${u.role})`}>
        <span className="avatar-chip" aria-hidden="true">{initials}</span>
        <svg className="upm-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="upm-menu" role="menu">
          <div className="upm-who">
            <span className="avatar-chip lg" aria-hidden="true">{initials}</span>
            <div><b>{u.displayName}</b><span>{u.role} · {u.userName}</span></div>
          </div>
          <button type="button" role="menuitem" className="upm-item" onClick={pick(() => setDetails(true))}><span aria-hidden="true">👤</span>Profile details</button>
          {u.role !== 'Student' && <button type="button" role="menuitem" className="upm-item" onClick={pick(onPassword)}><span aria-hidden="true">🔒</span>Change password</button>}
          <button type="button" role="menuitem" className="upm-item" onClick={pick(() => setDevices(true))}><span aria-hidden="true">📱</span>My devices</button>
          {/* also in the top bar on wider screens; on a phone the bar has no room for them */}
          {onOtp && <button type="button" role="menuitem" className="upm-item upm-narrow" onClick={pick(onOtp)}><span aria-hidden="true">🛡️</span>One-time code (OTP)</button>}
          {onCustomize && <button type="button" role="menuitem" className="upm-item upm-narrow" onClick={pick(onCustomize)}><span aria-hidden="true">🎨</span>Customize</button>}
          <div className="upm-sep" />
          <button type="button" role="menuitem" className="upm-item danger" onClick={pick(onSignOut)}><span aria-hidden="true">⎋</span>Sign out</button>
        </div>
      )}
      {/* the top bar's backdrop blur traps position:fixed children, so the drawer is rendered on <body> */}
      {details && createPortal(<ProfileDrawer session={session} portal={portal} onClose={() => setDetails(false)} />, document.body)}
      {devices && createPortal(<DevicesDrawer onClose={() => setDevices(false)} />, document.body)}
    </div>
  );
}

function ProfileDrawer({ session, portal, onClose }) {
  const u = session.user;
  const otp = u.otp ? (u.otp.enabled ? 'On' : 'Off') : '—';
  return (
    <Drawer kicker="My profile" title={u.displayName} onClose={onClose}
      footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <dl className="bd-facts">
        <dt>Name</dt><dd>{u.displayName}</dd>
        <dt>Username</dt><dd>{u.userName}</dd>
        <dt>Role</dt><dd>{u.role}</dd>
        <dt>School</dt><dd>{session.school.schoolName}</dd>
        <dt>School code</dt><dd>{session.school.schoolCode}</dd>
        {portal && <><dt>Module</dt><dd>{portal.title}</dd></>}
        {u.role !== 'Student' && <><dt>One-time code (OTP)</dt><dd>{otp}</dd></>}
        <dt>Screens you can open</dt><dd>{(session.menu ?? []).length}</dd>
      </dl>
    </Drawer>
  );
}

/* ------------------------------------------------------------------------------------- notifications */
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };
const pending = (rows) => (Array.isArray(rows) ? rows : []).filter((r) => r.status === 'Pending');
const plural = (n, w) => `${n} ${w}${Number(n) === 1 ? '' : 's'}`;

/** Where notifications come from. Each source is read only when the login has its screen. */
const SOURCES = [
  { code: 'HOSTEL_STUDENT_LEAVE', dept: 'hostel', kind: 'Hostel leave', icon: '🏠', url: '/hostel-ops/leave', params: () => ({ status: 'Pending' }),
    pick: (d) => pending(d?.rows).map((r) => ({ id: r.studentLeaveId, when: r.createdDateTime, title: `${r.studentName} asked for hostel leave`,
      sub: `${r.classSectionName ?? ''} · ${r.hostelName ?? ''} · from ${fmtDate(r.fromDateTime)}` })) },
  { code: 'HOSTEL_LEAVE_APPROVAL', dept: 'hostel', kind: 'Warden leave', icon: '🛏️', url: '/hostel-staff/leave',
    pick: (d) => pending(d).map((r) => ({ id: r.wardenLeaveId, when: r.createdDateTime, title: `${r.wardenName} asked for leave`,
      sub: `${r.hostelName ?? ''} · ${plural(r.days, 'day')} from ${fmtDate(r.fromDate)}` })) },
  { code: 'LEAVE_APPROVAL', dept: 'school', kind: 'Staff leave', icon: '🧑‍🏫', url: '/leave/requests',
    pick: (d) => pending(d).map((r) => ({ id: r.leaveRequestId, when: r.createdDateTime, title: `${r.staffName} asked for ${r.leaveTypeName ?? 'leave'}`,
      sub: `${r.designation ?? ''} · ${plural(r.totalDays, 'day')} from ${fmtDate(r.fromDate)}` })) },
  { code: 'STUDENT_LEAVE', dept: 'school', kind: 'Student leave', icon: '🎒', url: '/student-leave',
    pick: (d) => (d?.mode === 'student' ? [] : pending(d?.rows)).map((r) => ({ id: r.studentLeaveRequestId, when: r.createdDateTime, title: `${r.studentName} asked for leave`,
      sub: `${r.classSectionName ?? ''} · ${r.leaveCategory ?? ''} · from ${fmtDate(r.fromDate)}` })) },
  { code: 'SUGGESTION', dept: 'school', kind: 'Suggestion', icon: '💡', url: '/suggestions',
    pick: (d) => (d?.isAdmin ? (d.rows ?? []) : []).filter((r) => r.status === 'Open' && !r.isDeleted).map((r) => {
      const complaint = r.category === 'Problem';
      return { id: r.suggestionId, when: r.createdDateTime, kind: complaint ? 'Complaint' : 'Suggestion', icon: complaint ? '📣' : '💡',
        title: r.title, sub: `${complaint ? 'Complaint' : r.category} from ${r.createdByName ?? 'a user'}${r.createdByRole ? ` (${r.createdByRole})` : ''}` };
    }) },
  { code: 'TRANSPORT_INCIDENT', dept: 'transport', kind: 'Transport incident', icon: '🚌', url: '/transport/incidents', params: () => ({ from: daysAgo(30), to: isoDate() }),
    pick: (d) => (Array.isArray(d) ? d : []).filter((r) => r.status !== 'Closed').map((r) => ({ id: r.incidentId, when: r.createdDateTime ?? r.incidentDateTime,
      title: `${r.incidentType ?? 'Incident'} · ${r.vehicleName ?? r.registrationNo ?? ''}`, sub: `${r.severity ? `${r.severity} · ` : ''}${r.status} · ${fmtDate(r.incidentDateTime)}` })) },
  // transport office: over speed, off route, trip not started (components/GpsAlerts.jsx, 43_TransportGpsAlerts.sql)
  { code: 'TRANSPORT_LIVE_MAP', dept: 'transport', kind: 'Bus GPS', icon: '🚨', url: '/transport/gps/alerts',
    pick: (d) => (Array.isArray(d) ? d : []).map((r) => ({ id: r.alertKey, when: r.lastAt ?? r.startedAt, ...alertText(r) })) },  // transport office: students marked "not picked up / not on the bus" today (components/TripBoarding.jsx)
  { code: 'TRANSPORT_LIVE_MAP', dept: 'transport', kind: 'Not picked up', icon: '🚏', url: '/transport/boarding/alerts',
    pick: (d) => (Array.isArray(d) ? d : []).map((r) => ({ id: r.tripBoardingId, when: r.markedAt,
      title: `${r.studentName} was ${r.session === 'Evening' ? 'not on the bus' : 'not picked up'}`,
      sub: `${r.stopName} · ${r.routeCode} · ${r.vehicleName ?? r.registrationNo ?? ''}${r.classSectionName ? ` · ${r.classSectionName}` : ''}` })) },
  // Medical Register: open records that are serious, went to hospital, or whose parent is not told yet
  { code: 'MEDICAL_REGISTER', dept: 'school', kind: 'Medical', icon: '🩺', url: '/medical', params: () => ({ openOnly: true }),
    pick: (d) => (Array.isArray(d) ? d : []).filter((r) => r.severity === 'Serious' || r.outcome === 'Hospital' || !r.parentInformed).map((r) => ({ id: r.medicalIncidentId, when: r.incidentDateTime,
      title: `${r.studentName}: ${r.issue}${r.outcome === 'Hospital' ? ' (hospital)' : r.severity === 'Serious' ? ' (serious)' : ''}`,
      sub: `${r.classSectionName ?? ''}${r.parentInformed ? '' : ' · parent not told yet'}` })) },
  // hostel warden / admin: every check-out and check-in at the hostel gate since yesterday (Gate register)
  { code: 'HOSTEL_GATE', dept: 'hostel', kind: 'Hostel gate', icon: '🚪', url: '/hostel-ops/gate', params: () => ({ since: daysAgo(1) }),
    pick: (d) => (d?.rows ?? []).flatMap((r) => {
      const where = `${r.hostelName ?? ''}${r.roomNo ? ` · Room ${r.roomNo}` : ''}${r.classSectionName ? ` · ${r.classSectionName}` : ''}`;
      const out = { id: `o-${r.movementId}`, when: r.outTime, title: `${r.studentName} ${r.studentLeaveId ? 'went out on leave' : 'checked out of the hostel'}`,
        sub: `${where}${r.purpose ? ` · ${r.purpose}` : ''}${r.expectedReturn ? ` · back by ${fmtDateTime(r.expectedReturn)}` : ''}` };
      const since = new Date(`${daysAgo(1)}T00:00:00`);
      const list = new Date(r.outTime) >= since ? [out] : [];   // an older check-out is not news; its check-in today is
      if (r.inTime) list.push({ id: `i-${r.movementId}`, when: r.inTime, title: `${r.studentName} checked back in`, sub: where });
      return list;
    }) },
  // student: their bus today (picked up / dropped / not picked up)
  { code: 'MY_TRANSPORT', dept: 'personal', kind: 'School bus', icon: '🚌', url: '/transport/boarding/mine',
    pick: (d) => (d?.trips ?? []).filter((t) => t.markedAt).map((t) => ({ id: `${t.tripId}-${t.boardingStatus}`, when: t.markedAt,
      title: t.boardingStatus === 'Missed' ? `Marked ${t.session === 'Evening' ? 'not on the bus' : 'not picked up'} at ${t.stopName}`
        : t.boardingStatus === 'Dropped' ? `Dropped at ${t.stopName}` : `Picked up at ${t.stopName}`,
      sub: `${t.session} · ${t.routeCode} · ${t.vehicleName ?? ''}` })) },
];
const REFRESH_MS = 120000;

/**
 * Departments a role may see in the bell (User Notification Requirements 3-5): hostel roles see only hostel notices,
 * transport roles only transport notices. Other roles (Admin, Principal, office…) see every notice their screens allow.
 * 'personal' notices (a student's own alerts, own bus) are always shown.
 */
const ROLE_DEPTS = [
  [/warden|hostel/i, ['hostel']],
  [/transport|driver|attendant|conductor/i, ['transport']],
];
export function bellDepartments(role) {
  const hit = ROLE_DEPTS.find(([re]) => re.test(String(role ?? '')));
  return hit ? hit[1] : null;   // null = all departments
}

function ago(when) {
  const t = new Date(when).getTime();
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d} day${d === 1 ? '' : 's'} ago` : fmtDate(when);
}

export function NotifyBell({ session }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(null);
  const [ring, setRing] = useState(false);
  const box = useRef(null);
  useDismiss(open, setOpen, box);
  const seenKey = `erp.notify.seen.${session.school.schoolCode}.${session.user.userId}`;
  const [seen, setSeen] = useState(() => { try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; } });
  const codes = useMemo(() => new Set((session.menu ?? []).map((m) => m.screenCode)), [session.menu]);
  const depts = bellDepartments(session.user.role);
  const sources = useMemo(() => SOURCES.filter((s) => codes.has(s.code) && (!depts || s.dept === 'personal' || depts.includes(s.dept))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [codes, depts?.join()]);
  const prevUnread = useRef(0);

  const load = useCallback(async () => {
    const got = await Promise.allSettled(sources.map((s) => api.get(s.url, { params: s.params?.() }).then((r) => s.pick(r.data).map((x) => ({
      kind: s.kind, icon: s.icon, ...x, key: `${s.code}-${x.id}`, to: `/app/${s.code.toLowerCase()}`,
    })))));
    const all = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
    all.sort((a, b) => new Date(b.when) - new Date(a.when));
    setItems(all);
  }, [sources]);

  useEffect(() => {
    if (!sources.length) return undefined;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load, sources.length]);

  const isNew = (x) => new Date(x.when).getTime() > seen;
  const unread = (items ?? []).filter(isNew).length;
  // swing the bell when the number of new items goes up (also once after sign-in when there is something new)
  useEffect(() => {
    if (unread > prevUnread.current) { setRing(true); const t = setTimeout(() => setRing(false), 2600); prevUnread.current = unread; return () => clearTimeout(t); }
    prevUnread.current = unread;
    return undefined;
  }, [unread]);

  if (!sources.length) return null;
  const markRead = () => { const now = Date.now(); setSeen(now); try { localStorage.setItem(seenKey, String(now)); } catch { /* ignore */ } };
  const go = (to) => { setOpen(false); navigate(to); };
  const counts = (items ?? []).reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {});
  const total = items?.length ?? 0;

  return (
    <div className="nb" ref={box}>
      <button type="button" className={`icon-btn nb-btn ${unread ? 'has-new' : ''} ${ring ? 'ring' : ''}`} onClick={() => { if (!open) load(); setOpen(!open); }}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`Notifications${unread ? `, ${unread} new` : ''}`}
        title={unread ? `${unread} new notification${unread === 1 ? '' : 's'}` : 'Notifications'}>
        <svg className="nb-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>
        {unread > 0 && <span className="nb-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="nb-panel" role="dialog" aria-label="Notifications">
          <div className="nb-head">
            <b>Notifications</b>
            {unread > 0 && <span className="nb-new">{unread} new</span>}
            <div className="spacer" />
            {unread > 0 && <button type="button" className="nb-link" onClick={markRead}>Mark all read</button>}
          </div>
          {Object.keys(counts).length > 0 && (
            <div className="nb-kinds">{Object.entries(counts).map(([k, n]) => <span key={k} className="nb-kind">{k} <b>{n}</b></span>)}</div>
          )}
          <div className="nb-list">
            {items === null && <div className="nb-empty">Loading…</div>}
            {items !== null && total === 0 && <div className="nb-empty"><span aria-hidden="true">✅</span>You're all caught up. Nothing is waiting for you.</div>}
            {(items ?? []).slice(0, 20).map((x) => (
              <button key={x.key} type="button" className={`nb-item ${isNew(x) ? 'new' : ''}`} onClick={() => go(x.to)}>
                <span className="nb-item-ico" aria-hidden="true">{x.icon}</span>
                <span className="nb-item-text">
                  <b>{x.title}</b>
                  <small>{x.sub}</small>
                  <small className="nb-meta">{x.kind} · {ago(x.when)}</small>
                </span>
                {isNew(x) && <span className="nb-dot" aria-label="new" />}
              </button>
            ))}
          </div>
          {total > 20 && <div className="nb-foot muted small">Showing the latest 20 of {total}. Open a screen to see all.</div>}
        </div>
      )}
    </div>
  );
}
