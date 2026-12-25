import { iconFor } from '../icons.js';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash } from '../components/alerts.jsx';
import { TypeBadge, dayColour } from '../components/ui.jsx';
import { BLUE, Card, STATUS, StatCard, fmtDate, useTip } from '../components/dash.jsx';
import { fmtTime } from '../format.js';
import { NoticeFileChips } from '../components/NoticeFiles.jsx';
import { usePhone } from '../components/MobileNav.jsx';
import { TeacherPhoneHome } from './MobileHome.jsx';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const mins = (t) => { const [h, m] = String(t ?? '0:0').split(':').map(Number); return h * 60 + m; };
const hhmm = fmtTime;
const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const hours = (m) => (m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);

/** Teacher dashboard: today's schedule and teaching hours, work to do, quick actions. */
export default function TeacherDashboard() {
  const { session, rights } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(nowMins());
  const [bind, tip] = useTip();
  const phone = usePhone();

  useEffect(() => { api.get('/dashboard/teacher').then((r) => setD(r.data)).catch((e) => setError(errorText(e))); }, []);
  useEffect(() => { const t = setInterval(() => setNow(nowMins()), 60000); return () => clearInterval(t); }, []);

  const calc = useMemo(() => {
    if (!d?.linked) return null;
    const byPeriod = new Map(d.periods.map((p) => [p.periodId, p]));
    const len = (pid) => { const p = byPeriod.get(pid); return p ? mins(p.endTime) - mins(p.startTime) : 0; };
    const weekMins = d.week.reduce((a, c) => a + len(c.periodId), 0);
    const perDay = DAY_NAMES.map((_, i) => d.week.filter((c) => c.dayOfWeek === i + 1).reduce((a, c) => a + len(c.periodId), 0));
    const coveredIds = new Set(d.coveredForMe.map((c) => c.periodId));
    // today's timeline: every period of the day, with my class (or Free), substitutions and breaks
    const timeline = d.periods.map((p) => {
      const mine = d.week.find((c) => c.dayOfWeek === d.dayOfWeek && c.periodId === p.periodId);
      const covering = d.iAmCovering.find((c) => c.periodId === p.periodId);
      const covered = mine && coveredIds.has(p.periodId) ? d.coveredForMe.find((c) => c.periodId === p.periodId) : null;
      const state = mins(p.endTime) <= now ? 'done' : mins(p.startTime) <= now ? 'now' : 'later';
      return { p, mine, covering, covered, state };
    });
    const teachingToday = timeline.filter((t) => (t.mine && !t.covered) || t.covering);
    const todayMins = teachingToday.reduce((a, t) => a + len(t.p.periodId), 0);
    const upcoming = teachingToday.filter((t) => t.state !== 'done').slice(0, 4);
    const toCheck = d.homework.filter((h) => h.isPublished && h.submittedCount > h.checkedCount);
    const marksToEnter = d.papers.filter((p) => p.markStatus === 'Open' && p.teacherStaffId === session.user.staffId && p.testDate <= d.today);
    const upcomingPapers = d.papers.filter((p) => p.testDate >= d.today).sort((a, b) => (a.testDate < b.testDate ? -1 : 1)).slice(0, 5);
    const plans = { draft: 0, submitted: 0, approved: 0, completed: 0, rejected: 0 };
    d.lessonPlans.forEach((l) => { plans[l.planStatus.toLowerCase()] = (plans[l.planStatus.toLowerCase()] ?? 0) + 1; });
    const dueSoon = d.assignments.filter((a) => a.dueDate >= d.today).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
    return { weekMins, perDay, timeline, teachingToday, todayMins, upcoming, toCheck, marksToEnter, upcomingPapers, plans, dueSoon };
  }, [d, now, session.user.staffId]);

  const link = (code) => (rights(code) ? `/app/${code.toLowerCase()}` : undefined);
  const weekdayName = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  if (error) return <Flash error={error} />;
  if (!d) return <div className="tw:text-slate-500">Loading your dashboard…</div>;
  if (!d.linked) {
    return <div className="alert info">Your login is not linked to a staff record, so there is no teaching data to show. Ask the admin to link it in Staff Details.</div>;
  }
  const c = calc;
  if (phone) return <TeacherPhoneHome d={d} c={c} now={now} greeting={greeting()} mins={mins} />;
  const maxDay = Math.max(1, ...c.perDay);

  const actions = [
    ['ATTENDANCE', 'Mark attendance', 'check', STATUS.present],
    ['HOMEWORK', 'Create homework', 'book', BLUE],
    ['ASSIGNMENT', 'Create assignment', 'pen', '#7e22ce'],
    ['LESSON_PLAN', 'Lesson plan', 'cal', '#0f766e'],
    ['MARK_ENTRY', 'Enter marks', 'exam', '#c2410c'],
    ['CALENDAR', 'Calendar', 'cal', '#be123c'],
  ].filter(([code]) => rights(code));

  return (
    <div className="tw:flex tw:flex-col tw:gap-5">
      {tip}
      <div className="dash-hero">
        <div>
          <div className="dash-hero-kicker">{weekdayName}</div>
          <h2 style={{ margin: '2px 0 4px' }}>{greeting()}, {d.profile?.firstName ?? session.user.displayName} 👋</h2>
          <div className="dash-hero-sub">{d.profile?.designation}{d.profile?.department ? ` · ${d.profile.department}` : ''}
            {d.myClasses.length > 0 && <> · Class teacher of <b>{d.myClasses.map((m) => m.classSectionName.replace(/ \(.+\)$/, '')).join(', ')}</b></>}</div>
        </div>
        <div className="quick-actions">
          {actions.map(([code, label, icon, color]) => (
            <Link key={code} to={`/app/${code.toLowerCase()}`} className="quick-action" style={{ '--qa': color }}>
              <span className="qa-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={{ check: 'M5 12l5 5 9-10', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', pen: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', exam: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2' }[icon]} /></svg></span>
              {label}
            </Link>
          ))}
        </div>
      </div>

      <div className="tw:grid tw:grid-cols-2 tw:md:grid-cols-3 tw:xl:grid-cols-6 tw:gap-4">
        <StatCard icon="class" color={BLUE} label="Classes today" value={c.teachingToday.length} sub={c.teachingToday.length ? `${hours(c.todayMins)} of teaching` : 'No periods today'} to={link('TIMETABLE')} />
        <StatCard icon="clock" color="#0f766e" label="Teaching hours / week" value={hours(c.weekMins)} sub={`${d.week.length} periods a week`} to={link('TIMETABLE')} />
        <StatCard icon="book" color="#c2410c" label="Homework to check" value={c.toCheck.reduce((a, h) => a + h.submittedCount - h.checkedCount, 0)} sub={`${c.toCheck.length} homework`} to={link('HOMEWORK_SUBMISSION')} />
        <StatCard icon="exam" color="#be123c" label="Marks to enter" value={c.marksToEnter.length} sub={c.marksToEnter.length ? 'papers waiting' : 'All entered'} to={link('MARK_ENTRY')} />
        <StatCard icon="cal" color="#7e22ce" label="Lesson plans" value={d.lessonPlans.length} sub={`${c.plans.submitted} in review · ${c.plans.approved} approved`} to={link('LESSON_PLAN')} />
        <StatCard icon="pen" color="#a16207" label="Assignments open" value={c.dueSoon.length} sub={c.dueSoon[0] ? `next due ${fmtDate(c.dueSoon[0].dueDate)}` : 'None due'} to={link('ASSIGNMENT')} />
      </div>

      <div className="tw:grid tw:grid-cols-1 tw:xl:grid-cols-3 tw:gap-5">
        <Card className="tw:xl:col-span-2" title="Today's schedule" subtitle={`${DAY_NAMES[d.dayOfWeek - 1] ?? 'Sunday'} · ${c.teachingToday.length} class${c.teachingToday.length === 1 ? '' : 'es'}`}
          action={rights('TIMETABLE') && <Link className="btn small" to="/app/timetable">Full timetable</Link>}>
          {d.dayOfWeek > 6 ? <div className="tw:text-sm tw:text-slate-500">It's Sunday — no classes today.</div> : (
            <ol className="timeline" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {c.timeline.map(({ p, mine, covering, covered, state }) => {
                const kind = p.isBreak ? 'break' : covering ? 'cover' : covered ? 'covered' : mine ? 'class' : 'free';
                return (
                  <li key={p.periodId} className={`tl-item tl-${kind} st-${state}`}>
                    <div className="tl-time">{hhmm(p.startTime)}<span>{hhmm(p.endTime)}</span></div>
                    <div className="tl-dot" />
                    <div className="tl-body">
                      {p.isBreak ? <span className="tl-title">{iconFor(p.periodName) ?? '☕'} {p.periodName}</span>
                        : covering ? <><span className="tl-title">{covering.classSectionName} · {covering.substituteSubjectName ?? covering.subjectName}</span><span className="tl-sub">Covering for {covering.staffName} · {p.periodName}</span></>
                          : covered ? <><span className="tl-title tl-strike">{mine.subtitle} · {mine.title}</span><span className="tl-sub">Covered by {covered.substituteStaffName} · {p.periodName}</span></>
                            : mine ? <><span className="tl-title">{mine.subtitle} · {mine.title}</span><span className="tl-sub">{p.periodName}{mine.note ? ` · Room ${mine.note}` : ''}</span></>
                              : <><span className="tl-title tl-muted">Free period</span><span className="tl-sub">{p.periodName}</span></>}
                    </div>
                    {state === 'now' && !p.isBreak && <span className="tl-now">Now</span>}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>

        <div className="tw:flex tw:flex-col tw:gap-5">
          <Card title="Upcoming classes" subtitle="Still to come today">
            {c.upcoming.length === 0 && <div className="tw:text-sm tw:text-slate-500">No more classes today. 🎉</div>}
            {c.upcoming.map((u, i) => (
              <div key={u.p.periodId} className={`up-class ${i === 0 ? 'next' : ''}`}>
                <div className="up-time">{hhmm(u.p.startTime)}</div>
                <div className="tw:flex-1 tw:min-w-0">
                  <div className="tw:font-semibold tw:text-slate-900 tw:truncate">{(u.covering ? u.covering.classSectionName : u.mine.subtitle)} · {(u.covering ? u.covering.subjectName : u.mine.title)}</div>
                  <div className="tw:text-xs tw:text-slate-500">{u.p.periodName}{u.covering ? ' · substitution' : u.mine?.note ? ` · Room ${u.mine.note}` : ''}</div>
                </div>
                {i === 0 && <span className="type-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>{u.state === 'now' ? 'Now' : `in ${mins(u.p.startTime) - now} min`}</span>}
              </div>
            ))}
          </Card>

          <Card title="Teaching hours" subtitle={`${hours(c.weekMins)} a week · ${hours(c.todayMins)} today`}>
            <div className="hours-bars">
              {c.perDay.map((m, i) => (
                <div key={i} className="hours-col" {...bind(<><b>{DAY_NAMES[i]}</b>: {hours(m)} ({d.week.filter((x) => x.dayOfWeek === i + 1).length} periods)</>)}>
                  <span className="hours-val">{m ? hours(m) : ''}</span>
                  <div className="hours-bar" style={{ height: `${(m * 100) / maxDay}%`, background: dayColour(i + 1), opacity: i + 1 === d.dayOfWeek ? 1 : 0.55 }} />
                  <span className={`hours-day ${i + 1 === d.dayOfWeek ? 'today' : ''}`}>{DAY_NAMES[i]}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="tw:grid tw:grid-cols-1 tw:lg:grid-cols-2 tw:xl:grid-cols-3 tw:gap-5">
        {d.myClasses.length > 0 && (
          <Card title="My class today" subtitle="Attendance for the classes you are class teacher of" action={rights('ATTENDANCE') && <Link className="btn small" to="/app/attendance">Mark</Link>}>
            {d.myClasses.map((m) => (
              <div key={m.classSectionAllotmentId} className="tw:flex tw:flex-col tw:gap-2">
                <div className="tw:flex tw:justify-between tw:text-sm"><b className="tw:text-slate-900">{m.classSectionName.replace(/ \(.+\)$/, '')}</b>
                  <span className={m.marked ? 'tw:text-slate-500' : 'tw:text-amber-700 tw:font-semibold'}>{m.marked ? `${m.marked} / ${m.strength} marked` : 'Not marked yet'}</span></div>
                <div className="tw:grid tw:grid-cols-3 tw:gap-2 tw:text-center">
                  {[['Full day', m.fullDay, STATUS.present], ['Half day', m.halfDay, STATUS.half], ['Absent / leave', m.absent, STATUS.absent]].map(([l, v, col]) => (
                    <div key={l} className="tw:rounded-lg tw:bg-slate-50 tw:py-2"><div className="tw:text-lg tw:font-bold" style={{ color: col }}>{v}</div><div className="tw:text-[11px] tw:text-slate-500">{l}</div></div>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        )}

        <Card title="Homework to check" action={rights('HOMEWORK') && <Link className="btn small" to="/app/homework">+ New</Link>}>
          {c.toCheck.length === 0 && <div className="tw:text-sm tw:text-slate-500">Nothing waiting to be checked.</div>}
          {c.toCheck.slice(0, 5).map((h) => (
            <Link key={h.homeworkId} to={`/app/homework_submission?hw=${h.homeworkId}`} className="dash-row" style={{ color: 'inherit', textDecoration: 'none' }}>
              <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{h.title}</div>
                <div className="tw:text-xs tw:text-slate-500">{h.classSectionName} · {h.subjectName} · due {fmtDate(h.dueDate)}</div></div>
              <span className="type-badge" style={{ background: '#fff0e0', color: '#c2410c' }}>{h.submittedCount - h.checkedCount} to check</span>
            </Link>
          ))}
        </Card>

        <Card title="Assignments" action={rights('ASSIGNMENT') && <Link className="btn small" to="/app/assignment">+ New</Link>}>
          {c.dueSoon.length === 0 && <div className="tw:text-sm tw:text-slate-500">No open assignments.</div>}
          {c.dueSoon.slice(0, 5).map((a) => (
            <div key={a.assignmentId} className="dash-row">
              <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{a.title}</div>
                <div className="tw:text-xs tw:text-slate-500">{a.classSectionName} · {a.subjectName} · due {fmtDate(a.dueDate)}</div></div>
              <TypeBadge name={a.assignmentType} />
            </div>
          ))}
        </Card>

        <Card title="Test papers" subtitle="Your subjects and invigilation" action={rights('MARK_ENTRY') && <Link className="btn small" to="/app/mark_entry">Marks</Link>}>
          {c.marksToEnter.map((p) => (
            <Link key={`m${p.testScheduleId}`} to={`/app/mark_entry?paper=${p.testScheduleId}`} className="dash-row" style={{ color: 'inherit', textDecoration: 'none' }}>
              <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{p.testName} · {p.subjectName}</div>
                <div className="tw:text-xs tw:text-slate-500">{p.classSectionName} · written {fmtDate(p.testDate)}</div></div>
              <span className="type-badge" style={{ background: '#fdecea', color: '#b42318' }}>Enter marks</span>
            </Link>
          ))}
          {c.upcomingPapers.map((p) => (
            <div key={p.testScheduleId} className="dash-row">
              <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{p.testName}{p.isRetest ? ' (Re-Test)' : ''} · {p.subjectName}</div>
                <div className="tw:text-xs tw:text-slate-500">{p.classSectionName} · {fmtDate(p.testDate)} {hhmm(p.startTime)}{p.invigilatorStaffId === session.user.staffId ? ' · you invigilate' : ''}</div></div>
              <span className="tw:text-xs tw:text-slate-500">upcoming</span>
            </div>
          ))}
          {c.marksToEnter.length === 0 && c.upcomingPapers.length === 0 && <div className="tw:text-sm tw:text-slate-500">No papers due.</div>}
        </Card>

        <Card title="Upcoming events" subtitle="Next 30 days" action={rights('CALENDAR') && <Link className="btn small" to="/app/calendar">Calendar</Link>}>
          {d.events.length === 0 && <div className="tw:text-sm tw:text-slate-500">No events coming up.</div>}
          {d.events.map((e) => (
            <div key={e.eventId} className="dash-row" style={{ boxShadow: `inset 3px 0 0 ${e.colorCode || '#888'}` }}>
              <div className="ev-date"><b>{new Date(`${e.startDate}T00:00:00`).getDate()}</b><span>{new Date(`${e.startDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span></div>
              <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900 tw:truncate">{e.isHoliday ? '★ ' : ''}{e.eventTitle}</div>
                <div className="tw:text-xs tw:text-slate-500 tw:truncate">{e.classNames}</div></div>
              <TypeBadge name={e.categoryName} color={e.colorCode} />
            </div>
          ))}
        </Card>

        <Card title="Announcements">
          {d.announcements.length === 0 && <div className="tw:text-sm tw:text-slate-500">No announcements.</div>}
          {d.announcements.map((a) => (
            <div key={a.announcementId} className="dash-row tw:items-start">
              <div className="tw:flex-1"><div className="tw:font-semibold tw:text-slate-900">{a.title}</div><div className="tw:text-xs tw:text-slate-500">{a.message}</div><NoticeFileChips kind="announcement" id={a.announcementId} compact /></div>
              <TypeBadge name={a.priority} />
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
