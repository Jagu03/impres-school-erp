import { iconFor } from '../icons.js';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash } from '../components/alerts.jsx';
import { TypeBadge, dayColour } from '../components/ui.jsx';
import { Avatar, BLUE, Card, STATUS, fmtDate, pct } from '../components/dash.jsx';
import { fmtTime } from '../format.js';
import { NoticeFileChips } from '../components/NoticeFiles.jsx';
import { usePhone } from '../components/MobileNav.jsx';
import { FeeDue, StudentShortcuts, holidayToday } from './MobileHome.jsx';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SESSION = { P: ['Present', STATUS.present], A: ['Absent', STATUS.absent], L: ['Leave', STATUS.leave], O: ['On duty', '#7e22ce'] };
const hhmm = fmtTime;
const mins = (t) => { const [h, m] = String(t ?? '0:0').split(':').map(Number); return h * 60 + m; };

const TABS = [
  ['home', 'Home', 'M3 11l9-7 9 7v9H3zM9 20v-6h6v6'],
  ['attendance', 'Attendance', 'M5 12l5 5 9-10'],
  ['timetable', 'Timetable', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  ['work', 'Homework', 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11'],
  ['results', 'Results', 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6'],
];

/** Student / parent dashboard. Mobile first: a tab bar (bottom on phones) switches between sections. */
export default function StudentDashboard() {
  const { session } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(() => { try { return sessionStorage.getItem('erp.studentTab') || 'home'; } catch { return 'home'; } });
  const [day, setDay] = useState(null);
  const phone = usePhone();

  // Home in the phone's bottom menu
  useEffect(() => { const on = () => setTab('home'); window.addEventListener('phone-home', on); return () => window.removeEventListener('phone-home', on); }, []);
  useEffect(() => { api.get('/dashboard/student').then((r) => { setD(r.data); setDay(Math.min(r.data.dayOfWeek ?? 1, 6)); }).catch((e) => setError(errorText(e))); }, []);
  const go = (t) => { setTab(t); try { sessionStorage.setItem('erp.studentTab', t); } catch { /* ignore */ } window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const calc = useMemo(() => {
    if (!d?.linked) return null;
    const att = d.attendance;
    const present = att.reduce((a, r) => a + Number(r.dayValue ?? 0), 0);
    const full = att.filter((r) => Number(r.dayValue) === 1).length;
    const half = att.filter((r) => Number(r.dayValue) === 0.5).length;
    const leave = att.filter((r) => r.forenoonStatus === 'L' && r.afternoonStatus === 'L').length;
    const absent = att.length - full - half - leave;
    const months = new Map();
    [...att].reverse().forEach((r) => {
      const k = r.attendanceDate.slice(0, 7);
      const m = months.get(k) ?? { key: k, days: 0, present: 0 };
      m.days += 1; m.present += Number(r.dayValue ?? 0); months.set(k, m);
    });
    const pendingHw = d.homework.filter((h) => h.submissionStatus === 'Pending');
    const overdue = pendingHw.filter((h) => h.isOverdue);
    const dueAssignments = d.assignments.filter((a) => a.dueDate >= d.today).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
    const onDuty = att.filter((r) => r.forenoonStatus === 'O' || r.afternoonStatus === 'O').length;
    return { present, days: att.length, percent: pct(present, att.length), full, half, leave, absent, onDuty, months: [...months.values()], pendingHw, overdue, dueAssignments };
  }, [d]);

  if (error) return <Flash error={error} />;
  if (!d) return <div className="tw:text-slate-500">Loading…</div>;
  if (!d.linked || !d.profile) return <div className="alert info">This login is not linked to a student record. Please contact the school office.</div>;

  const p = d.profile;
  const c = calc;
  const byPeriod = new Map(d.periods.map((x) => [x.periodId, x]));
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  const todayClasses = d.week.filter((w) => w.dayOfWeek === d.dayOfWeek).map((w) => ({ ...w, period: byPeriod.get(w.periodId) })).filter((w) => w.period);
  const nextClass = todayClasses.find((w) => mins(w.period.endTime) > now);
  const ring = Math.min(100, c.percent);
  const ringColour = c.percent >= 90 ? STATUS.present : c.percent >= 75 ? '#a16207' : STATUS.absent;

  const holiday = phone ? holidayToday(d) : null;

  const home = (
    <>
      {phone && <FeeDue />}
      <div className="stu-stats">
        <button type="button" className="stu-stat" onClick={() => go('attendance')}>
          <span className="stu-ring" style={{ '--p': ring, '--c': ringColour }}><b>{c.days ? `${c.percent}%` : '—'}</b></span>
          <span className="stu-stat-label">Attendance</span>
          <span className="stu-stat-sub">{c.present} / {c.days} days</span>
        </button>
        <button type="button" className="stu-stat" onClick={() => go('results')}>
          <span className="stu-big" style={{ color: '#a16207' }}>{d.result ? `#${d.result.rank}` : '—'}</span>
          <span className="stu-stat-label">Class rank</span>
          <span className="stu-stat-sub">{d.result ? `of ${d.result.outOf} · ${d.result.percent ?? 0}%` : 'No results yet'}</span>
        </button>
        <button type="button" className="stu-stat" onClick={() => go('work')}>
          <span className="stu-big" style={{ color: c.overdue.length ? STATUS.absent : BLUE }}>{c.pendingHw.length}</span>
          <span className="stu-stat-label">Homework due</span>
          <span className="stu-stat-sub">{c.overdue.length ? `${c.overdue.length} overdue` : 'None overdue'}</span>
        </button>
        <button type="button" className="stu-stat" onClick={() => go('work')}>
          <span className="stu-big" style={{ color: '#7e22ce' }}>{c.dueAssignments.length}</span>
          <span className="stu-stat-label">Assignments</span>
          <span className="stu-stat-sub">{c.dueAssignments[0] ? `next ${fmtDate(c.dueAssignments[0].dueDate)}` : 'None due'}</span>
        </button>
      </div>

      {phone && <StudentShortcuts go={go} />}

      {holiday && <Card title="Holiday today"><b>{holiday.eventTitle}</b></Card>}
      {!holiday && <Card title="Today's classes" subtitle={d.dayOfWeek > 6 ? 'Sunday — no classes' : `${todayClasses.length} periods`}
        action={<button type="button" className="btn small" onClick={() => go('timetable')}>Week</button>}>
        {todayClasses.length === 0 && <div className="tw:text-sm tw:text-slate-500">No classes today.</div>}
        <div className="stu-today">
          {todayClasses.map((w) => {
            const state = mins(w.period.endTime) <= now ? 'done' : mins(w.period.startTime) <= now ? 'now' : 'later';
            return (
              <div key={w.periodId} className={`stu-period ${state} ${nextClass === w ? 'next' : ''}`}>
                <span className="stu-period-time">{hhmm(w.period.startTime)}</span>
                <span className="stu-period-sub">{w.title}</span>
                <span className="stu-period-staff">{w.subtitle}</span>
                {state === 'now' && <span className="tl-now">Now</span>}
              </div>
            );
          })}
        </div>
      </Card>}

      {c.pendingHw.length > 0 && (
        <Card title="Homework to do" action={<button type="button" className="btn small" onClick={() => go('work')}>All</button>}>
          {c.pendingHw.slice(0, 3).map((h) => <HomeworkRow key={h.homeworkId} h={h} />)}
        </Card>
      )}

      {d.tests.length > 0 && (
        <Card title="Upcoming tests">
          {d.tests.slice(0, 4).map((t) => <TestRow key={t.testScheduleId} t={t} />)}
        </Card>
      )}

      <Card title="Announcements">
        {d.announcements.length === 0 && <div className="tw:text-sm tw:text-slate-500">No announcements.</div>}
        {d.announcements.map((a) => (
          <div key={a.announcementId} className="dash-row tw:items-start">
            <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900">{a.title}</div><div className="tw:text-xs tw:text-slate-500">{a.message}</div><NoticeFileChips kind="announcement" id={a.announcementId} compact /></div>
            <TypeBadge name={a.priority} />
          </div>
        ))}
      </Card>

      <Card title="Events" subtitle="Next 45 days">
        {d.events.length === 0 && <div className="tw:text-sm tw:text-slate-500">No events coming up.</div>}
        {d.events.map((e) => (
          <div key={e.eventId} className="dash-row" style={{ boxShadow: `inset 3px 0 0 ${e.colorCode || '#888'}` }}>
            <div className="ev-date"><b>{new Date(`${e.startDate}T00:00:00`).getDate()}</b><span>{new Date(`${e.startDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span></div>
            <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{e.isHoliday ? '★ ' : ''}{e.eventTitle}</div>
              <div className="tw:text-xs tw:text-slate-500">{e.categoryName}</div></div>
          </div>
        ))}
      </Card>
    </>
  );

  const attendance = (
    <>
      <Card title="Attendance this year" subtitle="FN and AN sessions: each present session counts as half a day">
        <div className="stu-att-head">
          <span className="stu-ring lg" style={{ '--p': ring, '--c': ringColour }}><b>{c.days ? `${c.percent}%` : '—'}</b></span>
          <div className="stu-att-grid">
            {[['Days present', c.present, STATUS.present], ['Full days', c.full, STATUS.present], ['Half days', c.half, STATUS.half], ['Absent', c.absent, STATUS.absent], ['On leave', c.leave, STATUS.leave], ['On duty', c.onDuty, '#7e22ce'], ['Days marked', c.days, '#475467']].map(([l, v, col]) => (
              <div key={l} className="stu-att-cell"><b style={{ color: col }}>{v}</b><span>{l}</span></div>
            ))}
          </div>
        </div>
        {c.percent > 0 && c.percent < 75 && <div className="alert error" style={{ margin: 0 }}>Attendance is below 75%. Please make sure you attend regularly.</div>}
      </Card>

      {c.months.length > 0 && (
        <Card title="Month by month">
          <div className="stu-months">
            {c.months.map((m) => {
              const mp = pct(m.present, m.days);
              return (
                <div key={m.key} className="stu-month">
                  <span className="stu-month-name">{new Date(`${m.key}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}</span>
                  <div className="stu-month-bar"><div style={{ width: `${mp}%`, background: mp >= 90 ? STATUS.present : mp >= 75 ? '#a16207' : STATUS.absent }} /></div>
                  <span className="stu-month-val">{mp}%</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card title="Day by day" subtitle="Most recent first">
        {d.attendance.length === 0 && <div className="tw:text-sm tw:text-slate-500">No attendance marked yet.</div>}
        <div className="stu-days">
          {d.attendance.slice(0, 60).map((r) => (
            <div key={r.attendanceDate} className="stu-day">
              <div className="stu-day-date"><b>{new Date(`${r.attendanceDate}T00:00:00`).getDate()}</b>
                <span>{new Date(`${r.attendanceDate}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short' })}</span></div>
              <div className="stu-sessions">
                {[['FN', r.forenoonStatus], ['AN', r.afternoonStatus]].map(([s, v]) => (
                  <span key={s} className="stu-session" style={{ '--s': SESSION[v]?.[1] ?? '#98a2b3' }}><small>{s}</small>{SESSION[v]?.[0] ?? '—'}</span>
                ))}
              </div>
              <span className={`day-val ${Number(r.dayValue) === 1 ? 'v1' : Number(r.dayValue) === 0.5 ? 'v05' : 'v0'}`}>{Number(r.dayValue) === 0.5 ? '½' : Number(r.dayValue)}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );

  const timetable = (
    <Card title="Weekly timetable" subtitle={p.classSectionName}>
      <div className="stu-daypick" role="tablist">
        {DAYS.map((n, i) => (
          <button key={n} type="button" role="tab" aria-selected={day === i + 1} className={day === i + 1 ? 'on' : ''}
            style={{ '--dc': dayColour(i + 1) }} onClick={() => setDay(i + 1)}>{n}{i + 1 === d.dayOfWeek && <i>•</i>}</button>
        ))}
      </div>
      <div className="stu-today">
        {d.periods.map((per) => {
          const w = d.week.find((x) => x.dayOfWeek === day && x.periodId === per.periodId);
          if (per.isBreak) return <div key={per.periodId} className="stu-period brk"><span className="stu-period-time">{hhmm(per.startTime)}</span><span className="stu-period-sub">{iconFor(per.periodName) ?? '☕'} {per.periodName}</span></div>;
          return (
            <div key={per.periodId} className="stu-period" style={{ '--dc': dayColour(day) }}>
              <span className="stu-period-time">{hhmm(per.startTime)}<small>{hhmm(per.endTime)}</small></span>
              <span className="stu-period-sub">{w ? w.title : <span className="tw:text-slate-400">Free</span>}</span>
              <span className="stu-period-staff">{w?.subtitle}{w?.note ? ` · Room ${w.note}` : ''}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );

  const work = (
    <>
      <Card title="Homework" subtitle={`${c.pendingHw.length} to do`}>
        {d.homework.length === 0 && <div className="tw:text-sm tw:text-slate-500">No homework yet.</div>}
        {d.homework.map((h) => <HomeworkRow key={h.homeworkId} h={h} />)}
      </Card>
      <Card title="Assignments">
        {d.assignments.length === 0 && <div className="tw:text-sm tw:text-slate-500">No assignments yet.</div>}
        {d.assignments.map((a) => (
          <div key={a.assignmentId} className="dash-row tw:items-start">
            <div className="tw:flex-1 tw:min-w-0">
              <div className="tw:font-semibold tw:text-slate-900">{a.title}</div>
              <div className="tw:text-xs tw:text-slate-500">{a.subjectName} · {a.staffName} · due {fmtDate(a.dueDate)}{a.maxMarks ? ` · ${a.maxMarks} marks` : ''}</div>
              {a.description && <div className="tw:text-xs tw:text-slate-600 tw:mt-1">{a.description}</div>}
            </div>
            <TypeBadge name={a.assignmentType} />
          </div>
        ))}
      </Card>
    </>
  );

  const results = (
    <>
      {!d.result && <Card title="Results"><div className="tw:text-sm tw:text-slate-500">No marks published yet.</div></Card>}
      {d.result && (
        <Card title={d.result.testName} subtitle="Latest test">
          <div className="stu-rank">
            <div className="stu-rank-badge"><small>Rank</small><b>{d.result.rank}</b><small>of {d.result.outOf}</small></div>
            <div className="stu-att-grid">
              <div className="stu-att-cell"><b>{d.result.total}</b><span>Total</span></div>
              <div className="stu-att-cell"><b>{d.result.max}</b><span>Out of</span></div>
              <div className="stu-att-cell"><b style={{ color: BLUE }}>{d.result.percent ?? 0}%</b><span>Percentage</span></div>
            </div>
          </div>
          <div className="stu-marks">
            {d.result.subjects.map((s) => {
              const sp = s.maxMarks ? pct(Number(s.marks ?? 0), Number(s.maxMarks)) : 0;
              return (
                <div key={s.subjectName} className="stu-mark">
                  <div className="tw:flex tw:justify-between tw:gap-2 tw:text-sm">
                    <b className="tw:text-slate-900">{s.subjectName}</b>
                    <span>{s.isAbsent ? <span style={{ color: STATUS.absent }}>Absent</span> : <>{s.marks ?? '—'} / {s.maxMarks}{s.gradeName ? ` · ${s.gradeName}` : ''}</>}</span>
                  </div>
                  <div className="stu-month-bar"><div style={{ width: `${sp}%`, background: s.isPass === false ? STATUS.absent : STATUS.present }} /></div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <Card title="Upcoming tests">
        {d.tests.length === 0 && <div className="tw:text-sm tw:text-slate-500">No tests scheduled.</div>}
        {d.tests.map((t) => <TestRow key={t.testScheduleId} t={t} />)}
      </Card>
    </>
  );

  return (
    <div className="stu-dash">
      <div className="stu-hero">
        <Avatar student={p} />
        <div className="tw:min-w-0 tw:flex-1">
          <div className="stu-hero-name">{p.studentName}</div>
          <div className="stu-hero-sub">{p.classSectionName}{p.rollNo ? ` · Roll ${p.rollNo}` : ''} · Adm {p.admissionNo}</div>
          {p.fatherName && <div className="stu-hero-sub">Parent: {p.fatherName}</div>}
          <Link to="/app/my_profile" className="stu-profile-link">View my profile ›</Link>
        </div>
        {nextClass && <div className="stu-next"><small>{mins(nextClass.period.startTime) <= now ? 'Now' : 'Next'}</small><b>{nextClass.title}</b><span>{hhmm(nextClass.period.startTime)}</span></div>}
      </div>

      {/* the phone home has big buttons for these sections, so the tabs show there only inside a section */}
      {(!phone || tab !== 'home') && <nav className="stu-tabs" aria-label="Student sections">
        {TABS.map(([k, label, icon]) => (
          <button key={k} type="button" className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
            <span>{label}</span>
          </button>
        ))}
      </nav>}

      <div className="stu-body">
        {{ home, attendance, timetable, work, results }[tab] ?? home}
      </div>
      <div className="stu-foot muted small">Signed in as {session.user.displayName || session.user.userName}</div>
    </div>
  );
}

function HomeworkRow({ h }) {
  const colour = h.submissionStatus === 'Checked' ? STATUS.present : h.isOverdue ? STATUS.absent : h.submissionStatus === 'Pending' ? '#a16207' : BLUE;
  return (
    <div className="dash-row tw:items-start">
      <div className="tw:flex-1 tw:min-w-0">
        <div className="tw:font-semibold tw:text-slate-900">{h.title}</div>
        <div className="tw:text-xs tw:text-slate-500">{h.subjectName} · {h.staffName} · due {fmtDate(h.dueDate)}</div>
        {h.teacherRemarks && <div className="tw:text-xs tw:text-slate-600 tw:mt-1">Teacher: {h.teacherRemarks}{h.marksObtained != null ? ` (${h.marksObtained}${h.maxMarks ? ` / ${h.maxMarks}` : ''})` : ''}</div>}
      </div>
      <span className="type-badge" style={{ background: `${colour}1a`, color: colour }}>{h.isOverdue ? 'Overdue' : h.submissionStatus}</span>
    </div>
  );
}

function TestRow({ t }) {
  return (
    <div className="dash-row">
      <div className="ev-date"><b>{new Date(`${t.testDate}T00:00:00`).getDate()}</b><span>{new Date(`${t.testDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span></div>
      <div className="tw:flex-1 tw:min-w-0">
        <div className="tw:font-semibold tw:text-slate-900 tw:truncate">{t.subjectName}</div>
        <div className="tw:text-xs tw:text-slate-500 tw:truncate">{t.testName} · {hhmm(t.startTime)}{t.roomNo ? ` · Room ${t.roomNo}` : ''} · {t.maxMarks} marks</div>
      </div>
    </div>
  );
}
