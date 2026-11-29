import { useMemo, useState } from 'react';
import { AuthImg, photoUrl } from './photo.jsx';
import Drawer from './Drawer.jsx';
import { toast } from './alerts.jsx';
import { fmtDate } from '../format.js';

/*
 * Birthday wishes on the admin dashboard, built for large schools (500+ students, 50+ staff):
 *   - a celebration header with today's counts (balloons / confetti; still when the device asks for reduced motion)
 *   - two panels side by side: Students (photo, name, class, section, roll) and Staff (photo, name, designation)
 *   - each panel shows up to 6 people; "View all" opens a side panel with search and grouping by class / department
 *   - "Copy wishes" puts a ready greeting on the clipboard (for WhatsApp / the circular / the assembly)
 *   - this week's upcoming birthdays, Students / Staff tabs, grouped by day
 * rows: SchoolAcad.FetchBirthdays (personType, personId, personName, gender, photoPath, detail, rollNo, className,
 * sectionName, department, nextBirthday, daysAway, turningAge)
 */
const SHOW = 6;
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

/** One person card: students show class + section + roll, staff show designation (+ department). */
function PersonCard({ p }) {
  const student = p.personType === 'Student';
  return (
    <div className={`bd-card ${student ? 'student' : 'staff'}`}>
      <div className="bd-photo-wrap"><Avatar p={p} /><span className="bd-cake" aria-hidden="true">🎂</span></div>
      <b className="bd-name" title={p.personName}>{p.personName}</b>
      {student ? (
        <span className="bd-detail"><b>{p.className}</b> · Section {p.sectionName}{p.rollNo != null ? ` · Roll ${p.rollNo}` : ''}</span>
      ) : (
        <span className="bd-detail"><b>{p.detail}</b>{p.department ? ` · ${p.department}` : ''}</span>
      )}
      {p.turningAge > 0 && <span className="bd-age">{ordinal(p.turningAge)} birthday</span>}
    </div>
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

/** A panel (Students or Staff) with the first 6 and "View all". */
function Panel({ title, icon, people, onAll, empty, accent }) {
  return (
    <section className="bd-panel" style={{ '--pa': accent }}>
      <header>
        <span className="bd-panel-ico" aria-hidden="true">{icon}</span>
        <b>{title}</b>
        <span className="bd-count">{people.length}</span>
        {people.length > SHOW && <button type="button" className="bd-link" onClick={onAll}>View all {people.length} →</button>}
      </header>
      {people.length === 0 ? <div className="bd-empty">{empty}</div> : (
        <div className="bd-cards">{people.slice(0, SHOW).map((p) => <PersonCard key={`${p.personType}${p.personId}`} p={p} />)}</div>
      )}
      {people.length > SHOW && <button type="button" className="bd-more" onClick={onAll}>+ {people.length - SHOW} more</button>}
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
          {today.length > 0 && <button type="button" className="btn bd-copy" onClick={() => copyWishes(today, schoolName)}>📋 Copy wishes</button>}
        </div>

        {today.length > 0 && (
          <div className="bd-panels">
            <Panel title="Students" icon="🎓" people={students} accent="#2563eb" onAll={() => setAll('Student')} empty="No student birthdays today." />
            <Panel title="Staff" icon="🧑‍🏫" people={staff} accent="#7c3aed" onAll={() => setAll('Staff')} empty="No staff birthdays today." />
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
    </section>
  );
}
