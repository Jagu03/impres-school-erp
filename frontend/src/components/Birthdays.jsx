import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthImg, photoUrl } from './photo.jsx';
import Drawer from './Drawer.jsx';
import { toast } from './alerts.jsx';
import { useGo } from './DashLink.jsx';
import { fmtDate } from '../format.js';

/*
 * Birthday wishes on the dashboard: one slim card, so it never pushes the important numbers down.
 *   - "Happy Birthday!" with today's people as small chips (photo + name); each chip opens the person's details
 *   - the rest of this week's birthdays follow in the same row, each with its day (Tomorrow, Friday 19 Dec, …)
 *   - "Copy wishes" puts a ready greeting on the clipboard (for WhatsApp / the circular / the assembly)
 *   - "This week" opens a side panel with everyone, search and Students / Staff
 * rows: SchoolAcad.FetchBirthdays (personType, personId, personName, gender, photoPath, detail, rollNo, className,
 * sectionName, department, nextBirthday, daysAway, turningAge)
 */
const CHIPS_SHOWN = 8;        // chips in the row; the rest are behind "+N more"
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const dayLabel = (iso, away) => (away === 0 ? 'Today' : away === 1 ? 'Tomorrow'
  : new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }));
const short = (p) => (p.personType === 'Student' ? `${p.className}-${p.sectionName}` : p.detail);

function Avatar({ p, size = 'md' }) {
  const kind = p.personType === 'Student' ? 'student' : 'staff';
  return (
    <AuthImg url={photoUrl(kind, p.personId, p.photoPath)} alt="" className={`bd-photo ${size}`}
      fallback={<span className={`bd-photo ${size} none ${p.gender === 'Female' ? 'f' : ''}`}>{initials(p.personName)}</span>} />
  );
}

/** Details of one person, opened from a chip. */
function PersonDrawer({ p, school, onClose }) {
  const go = useGo();
  const student = p.personType === 'Student';
  // the record screens search first name OR last name, so the link searches by the first name
  const first = encodeURIComponent(String(p.personName ?? '').trim().split(/\s+/)[0] ?? '');
  const to = student ? go('STUDENT_RECORD', `?q=${first}`) : go('STAFF', `?q=${first}`);
  const today = p.daysAway === 0;
  return (
    <Drawer kicker={`🎂 Birthday ${today ? 'today' : dayLabel(p.nextBirthday, p.daysAway).toLowerCase()} · ${student ? 'Student' : 'Staff'}`} title={p.personName} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={() => copyWishes([p], school)}>📋 Copy wish</button><div className="spacer" />
        {to && <Link className="btn" to={to}>Open {student ? 'student record' : 'staff record'} →</Link>}
        <button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <div className="bd-person" style={{ '--pa': student ? '#2563eb' : '#7c3aed' }}>
        <Avatar p={p} size="lg" />
        <b className="bd-person-name">{p.personName}</b>
        {p.turningAge > 0 && <span className="bd-age">{today ? `Turns ${p.turningAge} today` : `Turns ${p.turningAge}`} · {ordinal(p.turningAge)} birthday</span>}
      </div>
      <dl className="bd-facts">
        {student ? <>
          <dt>Class</dt><dd>{p.className}</dd>
          <dt>Section</dt><dd>{p.sectionName}</dd>
          {p.rollNo != null && <><dt>Roll no</dt><dd>{p.rollNo}</dd></>}
        </> : <>
          <dt>Designation</dt><dd>{p.detail || '—'}</dd>
          {p.department && <><dt>Department</dt><dd>{p.department}</dd></>}
        </>}
        <dt>Birthday</dt><dd>{fmtDate(p.nextBirthday)}</dd>
      </dl>
    </Drawer>
  );
}

function wishesText(list, school) {
  const students = list.filter((p) => p.personType === 'Student');
  const staff = list.filter((p) => p.personType !== 'Student');
  const lines = [`🎉 Happy Birthday! 🎂 — ${school}`, ''];
  if (students.length) {
    lines.push('Students:');
    students.forEach((p) => lines.push(`• ${p.personName} (${p.className} - ${p.sectionName})`));
  }
  if (staff.length) {
    if (students.length) lines.push('');
    lines.push('Staff:');
    staff.forEach((p) => lines.push(`• ${p.personName} (${p.detail})`));
  }
  lines.push('', 'Wishing you a wonderful year ahead! 🎈');
  return lines.join('\n');
}

async function copyWishes(list, school) {
  try { await navigator.clipboard.writeText(wishesText(list, school)); toast('Birthday wishes copied. Paste them in WhatsApp, an announcement or the circular.'); }
  catch { toast('Could not copy. Select the names and copy them instead.', 'error'); }
}

/** "This week" side panel: everyone from today to the next 7 days, search, Students / Staff, grouped by day. */
function WeekDrawer({ rows, school, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const t = q.trim().toLowerCase();
  const list = rows.filter((p) => (!kind || (kind === 'Student') === (p.personType === 'Student'))
    && (!t || `${p.personName} ${short(p)} ${p.department ?? ''} ${p.rollNo ?? ''}`.toLowerCase().includes(t)));
  const byDay = list.reduce((m, p) => { (m[p.daysAway] ??= []).push(p); return m; }, {});
  const count = (k) => rows.filter((p) => (k === 'Student') === (p.personType === 'Student')).length;
  return (
    <Drawer kicker="🎂 Birthdays" title={`This week · ${rows.length}`} onClose={onClose}
      footer={<><span className="muted small">{list.length} shown</span><div className="spacer" />
        <button type="button" className="btn" onClick={() => copyWishes(list.filter((p) => p.daysAway === 0), school)} disabled={!list.some((p) => p.daysAway === 0)}>📋 Copy today's wishes</button>
        <button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <input className="search" placeholder="Name, class, designation…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="hw-chips">
        <button type="button" className={`chip ${kind === '' ? 'on' : ''}`} onClick={() => setKind('')}>All <span className="chip-n">{rows.length}</span></button>
        <button type="button" className={`chip ${kind === 'Student' ? 'on' : ''}`} onClick={() => setKind('Student')}>Students <span className="chip-n">{count('Student')}</span></button>
        <button type="button" className={`chip ${kind === 'Staff' ? 'on' : ''}`} onClick={() => setKind('Staff')}>Staff <span className="chip-n">{count('Staff')}</span></button>
      </div>
      {Object.entries(byDay).map(([away, ps]) => (
        <div key={away} className="bd-group">
          <div className="lp-sec">{dayLabel(ps[0].nextBirthday, Number(away))} · {ps.length}</div>
          {ps.map((p) => (
            <button key={`${p.personType}${p.personId}`} type="button" className="bd-row bd-row-btn" onClick={() => onPick(p)}>
              <Avatar p={p} size="sm" />
              <div className="bd-row-who"><b>{p.personName}</b>
                <span className="muted small">{short(p)}{p.turningAge > 0 ? ` · ${ordinal(p.turningAge)} birthday` : ''}</span>
              </div>
              <span aria-hidden="true">🎂</span>
            </button>
          ))}
        </div>
      ))}
      {list.length === 0 && <div className="muted">No one matches.</div>}
    </Drawer>
  );
}

export default function Birthdays({ rows, schoolName = 'our school' }) {
  const [week, setWeek] = useState(false);
  const [picked, setPicked] = useState(null);     // the person whose details are open
  const sorted = useMemo(() => [...rows].sort((a, b) => a.daysAway - b.daysAway || String(a.personName).localeCompare(String(b.personName))), [rows]);
  const today = sorted.filter((r) => r.daysAway === 0);
  const nStudents = today.filter((p) => p.personType === 'Student').length;
  const nStaff = today.length - nStudents;
  const shown = sorted.slice(0, CHIPS_SHOWN);
  const more = sorted.length - shown.length;

  let line;
  if (today.length) line = <>Today: <b>{nStudents} student{nStudents === 1 ? '' : 's'}</b>{nStaff > 0 && <> and <b>{nStaff} staff</b></>}. Many happy returns!</>;
  else if (sorted.length) line = <>No birthdays today · <b>{sorted.length}</b> coming up this week</>;
  else line = 'No birthdays this week.';

  return (
    <section className={`bdc ${today.length ? 'has-today' : ''}`} aria-label="Birthdays this week">
      <div className="bdc-head">
        <span className="bdc-cake" aria-hidden="true">🎂</span>
        <div className="bdc-title">
          <b>{today.length ? 'Happy Birthday!' : 'Birthdays this week'}</b>
          <span>{line}</span>
        </div>
        <div className="spacer" />
        {today.length > 0 && <button type="button" className="btn sm" onClick={() => copyWishes(today, schoolName)} title="Copy a greeting for today's birthdays">📋 Copy wishes</button>}
        {sorted.length > 0 && <button type="button" className="btn sm" onClick={() => setWeek(true)}>This week ({sorted.length}) →</button>}
      </div>
      {shown.length > 0 && (
        <div className="bdc-row">
          {shown.map((p) => (
            <button key={`${p.personType}${p.personId}`} type="button" className={`bdc-chip ${p.daysAway === 0 ? 'today' : ''}`} onClick={() => setPicked(p)} title={`${p.personName}: see details`}>
              <Avatar p={p} size="xs" />
              <span className="bdc-chip-text"><b>{p.personName}</b><small>{p.daysAway === 0 ? '🎉 Today' : dayLabel(p.nextBirthday, p.daysAway)} · {short(p)}</small></span>
            </button>
          ))}
          {more > 0 && <button type="button" className="bdc-chip more" onClick={() => setWeek(true)}>+{more} more</button>}
        </div>
      )}
      {week && <WeekDrawer rows={sorted} school={schoolName} onPick={setPicked} onClose={() => setWeek(false)} />}
      {picked && <PersonDrawer p={picked} school={schoolName} onClose={() => setPicked(null)} />}
    </section>
  );
}
