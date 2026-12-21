import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDate, isoDate } from '../format.js';

/*
 * Admin dashboard: today's figures from the other modules (staff attendance, fees, hostel, transport), the requests waiting
 * for an answer and the current announcements. Each part is read from that module's own API and only when the login
 * has the screen, so nobody sees more here than on the screens themselves. A part that cannot be read is left out.
 */
const rs = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');
const share = (a, b) => (Number(b) ? Math.min(100, Math.round((Number(a) * 100) / Number(b))) : 0);
const pendingOf = (d) => (Array.isArray(d) ? d : d?.rows ?? []).filter((r) => r.status === 'Pending').length;

const SOURCES = [
  ['staff', 'STAFF_ATTENDANCE', '/staff-attendance/day', () => ({ date: isoDate() }), 'canEdit'],
  ['fees', 'FEE_DASHBOARD', '/fees/dashboard'],
  ['hostel', 'HOSTEL_DASHBOARD', '/hostel/dashboard'],
  ['transport', 'TRANSPORT_DASHBOARD', '/transport/dashboard'],
  ['staffLeave', 'LEAVE_APPROVAL', '/leave/requests'],
  ['studentLeave', 'STUDENT_LEAVE', '/student-leave'],
  ['news', 'ANNOUNCEMENT', '/data/ANNOUNCEMENT'],
];

/** { staff, fees, hostel, transport, staffLeave, studentLeave, news }: each undefined until read, and when not allowed. */
export function useSchoolToday() {
  const { rights } = useAuth();
  const [d, setD] = useState({});
  useEffect(() => {
    let live = true;
    SOURCES.forEach(([key, code, url, params, need]) => {
      const r = rights(code);
      if (!r || (need && !r[need])) return;
      api.get(url, { params: params?.() }).then((x) => live && setD((o) => ({ ...o, [key]: x.data }))).catch(() => { /* left out */ });
    });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return d;
}

/** Extra rows for "Needs attention": [label, count, screen code]. */
export function waitingRows(d) {
  const rows = [];
  if (d.staffLeave) rows.push(['Staff leave to approve', pendingOf(d.staffLeave), 'LEAVE_APPROVAL']);
  if (d.studentLeave && d.studentLeave.mode !== 'student') rows.push(['Student leave to approve', pendingOf(d.studentLeave), 'STUDENT_LEAVE']);
  if (d.hostel) rows.push(['Hostel leave requests', (d.hostel.today ?? []).reduce((a, x) => a + Number(x.pendingStudentLeave ?? 0), 0), 'HOSTEL_STUDENT_LEAVE']);
  return rows;
}

const QUICK = [['ATTENDANCE', 'Mark attendance'], ['STAFF_ATTENDANCE', 'Staff attendance'], ['STUDENT_ADMISSION', 'New admission'], ['FEE_COLLECTION', 'Collect fees'], ['ANNOUNCEMENT', 'Announcement'], ['TIMETABLE', 'Timetable']];
export function QuickActions() {
  const { rights } = useAuth();
  const list = QUICK.filter(([code]) => rights(code));
  if (!list.length) return null;
  return <nav className="dsh-quick" aria-label="Quick actions">{list.map(([code, label]) => <Link key={code} className="btn" to={`/app/${code.toLowerCase()}`}>{label}</Link>)}</nav>;
}

function AreaCard({ title, code, big, unit, bar, facts }) {
  return (
    <Link className="dsh-card" to={`/app/${code.toLowerCase()}`}>
      <header>{title}<span>Open</span></header>
      <div className="dsh-big"><b>{big}</b><span>{unit}</span></div>
      {bar != null && <div className="dsh-bar" role="img" aria-label={`${bar}%`}><i style={{ width: `${bar}%` }} /></div>}
      <dl className="dsh-facts">{facts.map(([k, v, tone]) => <div key={k}><dt>{k}</dt><dd className={tone && Number(String(v).replace(/[^\d.]/g, '')) > 0 ? tone : ''}>{v}</dd></div>)}</dl>
    </Link>
  );
}

export function AreaCards({ d }) {
  const cards = [];
  if (d.staff) {
    const rows = d.staff.rows ?? []; const total = d.staff.staff?.length ?? 0;
    const c = (s) => rows.filter((r) => r.status === s).length;
    const here = c('Present') + c('On Duty') + c('Half Day');
    cards.push(<AreaCard key="staff" title="Staff today" code="STAFF_ATTENDANCE" big={rows.length ? n(here) : '—'} unit={rows.length ? `of ${n(total)} at work` : 'not marked yet today'} bar={share(here, total)}
      facts={[['Absent', n(c('Absent')), 'bad'], ['On leave', n(c('Leave')), 'warn'], ['Not marked', n(Math.max(0, total - rows.length))]]} />);
  }
  if (d.fees) {
    const t = d.fees.tiles ?? {};
    cards.push(<AreaCard key="fees" title={`Fees ${t.yearName ?? ''}`} code="FEE_DASHBOARD" big={rs(t.collected)} unit={Number(t.demand) ? `${share(t.collected, t.demand)}% collected` : 'no fees raised yet'} bar={share(t.collected, t.demand)}
      facts={[['Collected today', rs(t.todayCollected)], ['Balance', rs(t.balance)], ['Overdue', rs(t.overdue), 'bad']]} />);
  }
  if (d.hostel) {
    const t = d.hostel.totals ?? {}; const sum = (k) => (d.hostel.today ?? []).reduce((a, x) => a + Number(x[k] ?? 0), 0);
    cards.push(<AreaCard key="hostel" title="Hostel" code="HOSTEL_DASHBOARD" big={n(t.occupiedBeds)} unit={`of ${n(t.beds)} beds filled`} bar={share(t.occupiedBeds, t.beds)}
      facts={[['Beds free', n(t.availableBeds)], ['Students out now', n(sum('studentsOut'))], ['Open repairs', n(sum('openMaintenance')), 'warn']]} />);
  }
  if (d.transport) {
    const t = d.transport.totals ?? {};
    cards.push(<AreaCard key="transport" title="Transport" code="TRANSPORT_DASHBOARD" big={n(t.studentsUsing)} unit="students by bus" bar={share(t.studentsUsing, t.seatsOnRoutes)}
      facts={[['Routes', n(t.routes)], ['Vehicles', n(t.vehicles)], ['Licences expiring', n(t.licensesExpiring), 'warn']]} />);
  }
  return cards.length ? <div className="dsh-area">{cards}</div> : null;
}

/** Announcements shown to the school right now; null when the login has no Announcement screen. */
export const currentNews = (d) => (Array.isArray(d.news) ? d.news.filter((a) => a.isCurrent && a.isPublished && a.isActive) : null);
export function NewsList({ rows }) {
  if (!rows.length) return <div className="muted small">No announcements right now.</div>;
  return <ul className="dsh-news">{rows.slice(0, 4).map((a) => <li key={a.announcementId}><b>{a.title}</b><p>{a.message}</p><small>{a.classSectionName} · until {fmtDate(a.endDate)}</small></li>)}</ul>;
}
