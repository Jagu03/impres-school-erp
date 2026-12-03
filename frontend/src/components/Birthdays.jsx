import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthImg, photoUrl } from './photo.jsx';
import Drawer from './Drawer.jsx';
import { toast } from './alerts.jsx';
import { useGo } from './DashLink.jsx';
import { fmtDate } from '../format.js';

/*
 * Birthday wishes on the admin dashboard, built for large schools (500+ students, 50+ staff):
 *   - a celebration header with today's counts (balloons / confetti; still when the device asks for reduced motion)
 *   - two equal panels side by side: Students (photo, name, class, section, roll) and Staff (photo, name, designation)
 *   - each panel is one row; when the cards do not fit it scrolls by itself right → left (Marquee). It pauses on mouse-over,
 *     keyboard focus, the Pause button, and while a person's details or "View all" is open; it moves again when they close
 *   - "View all" opens a side panel with search and grouping by class / department
 *   - "Copy wishes" puts a ready greeting on the clipboard (for WhatsApp / the circular / the assembly)
 *   - this week's upcoming birthdays, Students / Staff tabs, grouped by day
 * rows: SchoolAcad.FetchBirthdays (personType, personId, personName, gender, photoPath, detail, rollNo, className,
 * sectionName, department, nextBirthday, daysAway, turningAge)
 */
const SECONDS_PER_CARD = 3;   // carousel speed: the same pace for 3 or 300 people
const BALLOONS = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
const CONFETTI = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#facc15'];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const dayLabel = (iso, away) => (away === 1 ? 'Tomorrow' : new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }));

function Avatar({ p, size = 'md' }) {
  const kind = p.personType === 'Student' ? 'student' : 'staff';
  return (
    <AuthImg url={photoUrl(kind, p.personId, p.photoPath)} alt="" className={`bd-photo ${size}`}
      fallback={<span className={`bd-photo ${size} none ${p.gender === 'Female' ? 'f' : ''}`}>{initials(p.personName)}</span>} />
  );
}

/** One person card (a button: it opens the details): students show class + section + roll, staff show designation (+ department).
 *  `copy` is the second, repeated set in a moving row: hidden from screen readers and the Tab key. */
function PersonCard({ p, onPick, copy = false }) {
  const student = p.personType === 'Student';
  return (
    <button type="button" className={`bd-card ${student ? 'student' : 'staff'}`} onClick={() => onPick(p)}
      aria-hidden={copy || undefined} tabIndex={copy ? -1 : undefined} title={`${p.personName}: see details`}>
      <span className="bd-photo-wrap"><Avatar p={p} /><span className="bd-cake" aria-hidden="true">🎂</span></span>
      <b className="bd-name">{p.personName}</b>
      {student ? (
        <span className="bd-detail"><b>{p.className}</b> · Section {p.sectionName}{p.rollNo != null ? ` · Roll ${p.rollNo}` : ''}</span>
      ) : (
        <span className="bd-detail"><b>{p.detail}</b>{p.department ? ` · ${p.department}` : ''}</span>
      )}
      {p.turningAge > 0 && <span className="bd-age">{ordinal(p.turningAge)} birthday</span>}
    </button>
  );
}

/**
 * One row of cards. When they do not fit, the list is drawn twice and the row slides left by one set, again and again,
 * so it never jumps (CSS animation; speed = SECONDS_PER_CARD per person). When they fit, it stands still.
 * Paused: mouse over / keyboard focus (CSS), `paused` (details or View all open, or the Pause button), and on devices
 * that ask for reduced motion, where the row is scrolled by hand instead.
 */
function Marquee({ people, paused, onPick }) {
  const box = useRef(null);
  const track = useRef(null);
  const [moving, setMoving] = useState(false);
  useLayoutEffect(() => {
    const check = () => {
      if (!box.current || !track.current) return;
      const oneSet = track.current.scrollWidth / (moving ? 2 : 1);
      setMoving(oneSet > box.current.clientWidth + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [people, moving]);
  const list = moving ? [...people, ...people] : people;
  return (
    <div ref={box} className={`bd-marquee ${moving ? 'moving' : ''} ${paused ? 'paused' : ''}`} style={{ '--dur': `${Math.max(people.length, 2) * SECONDS_PER_CARD}s` }}>
      <div ref={track} className="bd-track">
        {list.map((p, i) => <PersonCard key={`${p.personType}${p.personId}-${i}`} p={p} onPick={onPick} copy={i >= people.length} />)}
      </div>
    </div>
  );
}

/** Details of one person, opened from a card. While it is open the row does not move. */
function PersonDrawer({ p, school, onClose }) {
  const go = useGo();
  const student = p.personType === 'Student';
  // the record screens search first name OR last name, so the link searches by the first name
  const first = encodeURIComponent(String(p.personName ?? '').trim().split(/\s+/)[0] ?? '');
  const to = student ? go('STUDENT_RECORD', `?q=${first}`) : go('STAFF', `?q=${first}`);
  return (
    <Drawer kicker={`🎂 Birthday today · ${student ? 'Student' : 'Staff'}`} title={p.personName} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={() => copyWishes([p], school)}>📋 Copy wish</button><div className="spacer" />
        {to && <Link className="btn" to={to}>Open {student ? 'student record' : 'staff record'} →</Link>}
        <button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <div className="bd-person" style={{ '--pa': student ? '#2563eb' : '#7c3aed' }}>
        <Avatar p={p} size="lg" />
        <b className="bd-person-name">{p.personName}</b>
        {p.turningAge > 0 && <span className="bd-age">Turns {p.turningAge} today · {ordinal(p.turningAge)} birthday</span>}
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

/** A panel (Students or Staff): everyone in one moving row, "View all" for the searchable list. */
function Panel({ title, icon, people, onAll, empty, accent, paused, onPick }) {
  return (
    <section className="bd-panel" style={{ '--pa': accent }}>
      <header>
        <span className="bd-panel-ico" aria-hidden="true">{icon}</span>
        <b>{title}</b>
        <span className="bd-count">{people.length}</span>
        {people.length > 1 && <button type="button" className="bd-link" onClick={onAll}>View all {people.length} →</button>}
      </header>
      {people.length === 0 ? <div className="bd-empty">{empty}</div> : <Marquee people={people} paused={paused} onPick={onPick} />}
    </section>
  );
}

/** "View all" side panel: search + groups (class-section for students, department for staff). */
function AllDrawer({ kind, people, school, onClose }) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const student = kind === 'Student';
  const keyOf = (p) => (student ? `${p.className} - ${p.sectionName}` : (p.department || p.detail || 'Staff'));
  const groups = useMemo(() => {
    const m = new Map();
    people.forEach((p) => m.set(keyOf(p), (m.get(keyOf(p)) ?? 0) + 1));
    return [...m.entries()];
  }, [people]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = q.trim().toLowerCase();
  const list = people.filter((p) => (!group || keyOf(p) === group) && (!t || `${p.personName} ${keyOf(p)} ${p.rollNo ?? ''}`.toLowerCase().includes(t)));
  const byGroup = list.reduce((m, p) => { (m[keyOf(p)] ??= []).push(p); return m; }, {});
  return (
    <Drawer kicker="Today's birthdays" title={`${student ? 'Students' : 'Staff'} · ${people.length}`} onClose={onClose}
      footer={<><span className="muted small">{list.length} shown</span><div className="spacer" />
        <button type="button" className="btn" onClick={() => copyWishes(list, school)}>📋 Copy wishes</button>
        <button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      <input className="search" placeholder={student ? 'Name, class, roll…' : 'Name, designation, department…'} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="hw-chips">
        <button type="button" className={`chip ${group === '' ? 'on' : ''}`} onClick={() => setGroup('')}>All <span className="chip-n">{people.length}</span></button>
        {groups.map(([g, n]) => <button key={g} type="button" className={`chip ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>{g} <span className="chip-n">{n}</span></button>)}
      </div>
      {Object.entries(byGroup).map(([g, ps]) => (
        <div key={g} className="bd-group">
          <div className="lp-sec">{g} · {ps.length}</div>
          {ps.map((p) => (
            <div key={p.personId} className="bd-row">
              <Avatar p={p} size="sm" />
              <div className="bd-row-who"><b>{p.personName}</b>
                <span className="muted small">{student ? `Section ${p.sectionName}${p.rollNo != null ? ` · Roll ${p.rollNo}` : ''}` : p.detail}{p.turningAge > 0 ? ` · ${ordinal(p.turningAge)} birthday` : ''}</span>
              </div>
              <span aria-hidden="true">🎂</span>
            </div>
          ))}
        </div>
      ))}
      {list.length === 0 && <div className="muted">No one matches.</div>}
    </Drawer>
  );
}

export default function Birthdays({ rows, schoolName = 'our school' }) {
  const [all, setAll] = useState(null);           // 'Student' | 'Staff'
  const [soonTab, setSoonTab] = useState('Student');
  const [picked, setPicked] = useState(null);     // the person whose details are open
  const [stopped, setStopped] = useState(false);  // the Pause button
  const paused = stopped || !!picked || !!all;
  const today = useMemo(() => rows.filter((r) => r.daysAway === 0), [rows]);
  const students = today.filter((p) => p.personType === 'Student');
  const staff = today.filter((p) => p.personType !== 'Student');
  const soon = rows.filter((r) => r.daysAway > 0);
  const soonList = soon.filter((p) => (soonTab === 'Student' ? p.personType === 'Student' : p.personType !== 'Student'));
  const soonByDay = soonList.reduce((m, p) => { (m[p.daysAway] ??= []).push(p); return m; }, {});
  const confetti = useMemo(() => Array.from({ length: 30 }, (_, i) => ({
    left: (i * 37) % 100, delay: ((i * 7) % 30) / 10, color: CONFETTI[i % CONFETTI.length], round: i % 3 === 0,
  })), []);
  const dateText = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section className="bd" aria-label="Birthdays">
      <div className={`bd-hero ${today.length ? '' : 'quiet'}`}>
        {today.length > 0 && (
          <div className="bd-sky" aria-hidden="true">
            {BALLOONS.map((c, i) => <span key={c} className="bd-balloon" style={{ left: `${3 + i * 17}%`, animationDelay: `${i * 0.7}s`, '--bc': c }} />)}
            {confetti.map((c, i) => <span key={i} className={`bd-confetti ${c.round ? 'round' : ''}`} style={{ left: `${c.left}%`, animationDelay: `${c.delay}s`, background: c.color }} />)}
          </div>
        )}
        <div className="bd-top">
          <div>
            <span className="bd-kicker">🎈 {dateText}</span>
            <h3>{today.length ? 'Happy Birthday!' : 'No birthdays today'}</h3>
            <p>
              {today.length
                ? <>Today we celebrate <b>{students.length} student{students.length === 1 ? '' : 's'}</b> and <b>{staff.length} staff member{staff.length === 1 ? '' : 's'}</b>. Many happy returns of the day!</>
                : soon.length ? <>Next: <b>{soon[0].personName}</b> on {fmtDate(soon[0].nextBirthday)}.</> : 'No birthdays in the coming week either.'}
            </p>
          </div>
          {today.length > 0 && <div className="bd-actions">
            <button type="button" className="btn bd-copy" onClick={() => setStopped(!stopped)} aria-pressed={stopped} title={stopped ? 'Start the moving rows again' : 'Stop the moving rows'}>{stopped ? '▶ Play' : '⏸ Pause'}</button>
            <button type="button" className="btn bd-copy" onClick={() => copyWishes(today, schoolName)}>📋 Copy wishes</button>
          </div>}
        </div>

        {today.length > 0 && (
          <div className="bd-panels">
            <Panel title="Students" icon="🎓" people={students} accent="#2563eb" onAll={() => setAll('Student')} empty="No student birthdays today." paused={paused} onPick={setPicked} />
            <Panel title="Staff" icon="🧑‍🏫" people={staff} accent="#7c3aed" onAll={() => setAll('Staff')} empty="No staff birthdays today." paused={paused} onPick={setPicked} />
          </div>
        )}
      </div>

      {soon.length > 0 && (
        <div className="bd-soon">
          <div className="bd-soon-head">
            <b>🎁 Coming up this week</b>
            <div className="hw-chips">
              {[['Student', 'Students'], ['Staff', 'Staff']].map(([k, label]) => (
                <button key={k} type="button" className={`chip ${soonTab === k ? 'on' : ''}`} onClick={() => setSoonTab(k)}>
                  {label} <span className="chip-n">{soon.filter((p) => (k === 'Student' ? p.personType === 'Student' : p.personType !== 'Student')).length}</span>
                </button>
              ))}
            </div>
          </div>
          {Object.entries(soonByDay).map(([away, ps]) => (
            <div key={away} className="bd-soon-day">
              <span className="bd-soon-date">{dayLabel(ps[0].nextBirthday, Number(away))}</span>
              <div className="bd-soon-list">
                {ps.map((p) => (
                  <span key={p.personId} className="bd-chip" title={p.personName}>
                    <Avatar p={p} size="xs" />{p.personName}
                    <span className="muted small">{p.personType === 'Student' ? `${p.className}-${p.sectionName}` : p.detail}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
          {soonList.length === 0 && <div className="muted small">None this week.</div>}
        </div>
      )}

      {all && <AllDrawer kind={all} people={all === 'Student' ? students : staff} school={schoolName} onClose={() => setAll(null)} />}
      {picked && <PersonDrawer p={picked} school={schoolName} onClose={() => setPicked(null)} />}
    </section>
  );
}
