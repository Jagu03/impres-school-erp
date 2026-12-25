import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtTime, isoDate } from '../format.js';
import { iconFor } from '../icons.js';
import { ScreenIco } from '../components/MobileNav.jsx';
import { Card, fmtDate } from '../components/dash.jsx';
import { TypeBadge } from '../components/ui.jsx';
import { NoticeFileChips } from '../components/NoticeFiles.jsx';

/*
 * Phone home screens (mobile app, step 1). Shown only at phone width by StudentDashboard and TeacherDashboard, with the
 * data those dashboards already load. The computer dashboards are unchanged.
 */

/** Grid of big buttons. items: [screen code, label, onClick?]; without onClick the screen opens, if the login may see it. */
function Shortcuts({ items }) {
  const { rights } = useAuth();
  const shown = items.filter(([code, , onClick]) => onClick || rights(code));
  return (
    <div className="mh-grid">
      {shown.map(([code, label, onClick]) => {
        const body = <><ScreenIco code={code} size={30} /><span>{label}</span></>;
        return onClick
          ? <button key={label} type="button" className="mh-tile" onClick={onClick}>{body}</button>
          : <Link key={label} to={`/app/${code.toLowerCase()}`} className="mh-tile">{body}</Link>;
      })}
    </div>
  );
}

/** The holiday that covers today (from the events both dashboards load), or undefined. */
export const holidayToday = (d) => (d?.events ?? []).find((e) => e.isHoliday && e.startDate <= d.today && (e.endDate ?? e.startDate) >= d.today);

/* ------------------------------------------------------------------------------------------- parent / student */

/** Fees that are due now, with a Pay button. Nothing is shown when nothing is due or the login has no My Fees. */
export function FeeDue() {
  const { rights } = useAuth();
  const may = !!rights('MY_FEES');
  const [due, setDue] = useState(null);
  useEffect(() => {
    if (!may) return undefined;
    let live = true;
    api.get('/my-fees').then((r) => {
      const now = isoDate();
      const lines = (r.data?.dues ?? []).filter((x) => String(x.dueDate).slice(0, 10) <= now && Number(x.balance) > 0);
      if (live) setDue({ total: lines.reduce((a, x) => a + Number(x.balance), 0), late: lines.some((x) => x.daysOverdue > 0) });
    }).catch(() => { /* the home still works without the fee line; My Fees shows the error */ });
    return () => { live = false; };
  }, [may]);
  if (!due?.total) return null;
  return (
    <Link to="/app/my_fees" className={`mh-fee ${due.late ? 'late' : ''}`}>
      <ScreenIco code="MY_FEES" size={30} />
      <span className="mh-fee-text"><small>{due.late ? 'Fees are late' : 'Fees due now'}</small><b>₹{due.total.toLocaleString('en-IN')}</b></span>
      <span className="btn primary">Pay</span>
    </Link>
  );
}

export function StudentShortcuts({ go }) {
  return (
    <Shortcuts items={[
      ['ATTENDANCE', 'Attendance', () => go('attendance')],
      ['TIMETABLE', 'Timetable', () => go('timetable')],
      ['GRADE_CARD', 'Marks', () => go('results')],
      ['HOMEWORK_SUBMISSION', 'Homework'],
      ['MY_FEES', 'Fees'],
      ['STUDENT_LEAVE', 'Leave'],
      ['MY_TRANSPORT', 'School bus'],
      ['MY_EXAM_SEAT', 'Exam seat'],
      ['CIRCULAR', 'Circulars'],
      ['CALENDAR', 'Calendar'],
      ['MY_ALERTS', 'Alerts'],
      ['MY_PROFILE', 'Profile'],
    ]} />
  );
}

/* --------------------------------------------------------------------------------------------------- teacher */

const shortName = (s) => String(s ?? '').replace(/ \(.+\)$/, '');
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** d: /dashboard/teacher, c: the figures TeacherDashboard works out from it. */
export function TeacherPhoneHome({ d, c, now, greeting, mins }) {
  const { session, rights } = useAuth();
  const holiday = holidayToday(d);   // no classes and no attendance on a school holiday
  const next = holiday ? null : c.upcoming[0];
  const nextTitle = next && (next.covering ? `${shortName(next.covering.classSectionName)} · ${next.covering.substituteSubjectName ?? next.covering.subjectName}` : `${shortName(next.mine.subtitle)} · ${next.mine.title}`);
  const room = next && !next.covering && next.mine?.note;

  const unmarked = d.dayOfWeek > 6 || holiday ? [] : d.myClasses.filter((m) => !m.marked);
  const toCheck = c.toCheck.reduce((a, h) => a + h.submittedCount - h.checkedCount, 0);
  const covers = holiday ? 0 : d.iAmCovering.length;
  const todo = [
    unmarked.length > 0 && ['ATTENDANCE', 'Mark attendance', unmarked.map((m) => shortName(m.classSectionName)).join(', ')],
    covers > 0 && ['ALT_TIMETABLE', many(covers, 'substitute period'), 'You cover another teacher today'],
    toCheck > 0 && ['HOMEWORK_SUBMISSION', `${toCheck} homework to check`, [...new Set(c.toCheck.map((h) => shortName(h.classSectionName)))].join(', ')],
    c.marksToEnter.length > 0 && ['MARK_ENTRY', 'Enter marks', many(c.marksToEnter.length, 'paper') + ' waiting'],
  ].filter((t) => t && rights(t[0]));

  const classes = c.timeline.filter((t) => t.mine || t.covering || t.p.isBreak);
  const hasClass = classes.some((t) => !t.p.isBreak);

  return (
    <div className="mh">
      <div className="mh-hero">
        <small>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</small>
        <h2>{greeting}, {d.profile?.firstName ?? session.user.displayName}</h2>
        {d.myClasses.length > 0 && <p>Class teacher of {d.myClasses.map((m) => shortName(m.classSectionName)).join(', ')}</p>}
        <div className="mh-next">
          {next ? <>
            <span><small>{next.state === 'now' ? 'Class now' : `Next class in ${mins(next.p.startTime) - now} min`}</small><b>{nextTitle}</b>
              <small>{fmtTime(next.p.startTime)} – {fmtTime(next.p.endTime)}{room ? ` · Room ${room}` : ''}{next.covering ? ' · substitute' : ''}</small></span>
          </> : <span>{holiday && <small>Holiday today</small>}<b>{holiday ? holiday.eventTitle : 'No more classes today'}</b></span>}
        </div>
      </div>

      <Card title="To do today">
        {todo.length === 0 && <div className="mh-done"><span aria-hidden="true">✅</span> Nothing is waiting for you.</div>}
        {todo.length > 0 && <div className="mh-todo">
          {todo.map(([code, title, sub]) => (
            <Link key={code} to={`/app/${code.toLowerCase()}`}><ScreenIco code={code} size={26} /><span><b>{title}</b><small>{sub}</small></span><i aria-hidden="true">›</i></Link>
          ))}
        </div>}
      </Card>

      <Shortcuts items={[
        ['ATTENDANCE', 'Attendance'], ['TIMETABLE', 'Timetable'], ['ALT_TIMETABLE', 'Substitute'], ['HOMEWORK', 'Homework'],
        ['HOMEWORK_SUBMISSION', 'Check work'], ['MARK_ENTRY', 'Marks'], ['LESSON_PLAN', 'Lesson plan'], ['LEAVE', 'My leave'],
        ['STAFF_QR_SCAN', 'Scan QR'], ['STUDENT_LEAVE', 'Student leave'], ['CIRCULAR', 'Circulars'], ['CALENDAR', 'Calendar'],
      ]} />

      {!holiday && <Card title="Today's classes" subtitle={d.dayOfWeek > 6 ? 'Sunday' : many(c.teachingToday.length, 'class', 'classes')}>
        {!hasClass && <div className="tw:text-sm tw:text-slate-500">No classes today.</div>}
        {hasClass && <div className="stu-today">
          {classes.map(({ p, mine, covering, covered, state }) => (p.isBreak
            ? <div key={p.periodId} className="stu-period brk"><span className="stu-period-time">{fmtTime(p.startTime)}</span><span className="stu-period-sub">{iconFor(p.periodName) ?? '☕'} {p.periodName}</span></div>
            : (
              <div key={p.periodId} className={`stu-period ${state} ${next?.p === p ? 'next' : ''}`}>
                <span className="stu-period-time">{fmtTime(p.startTime)}</span>
                <span className="stu-period-sub">{covering ? `${shortName(covering.classSectionName)} · ${covering.substituteSubjectName ?? covering.subjectName}` : `${shortName(mine.subtitle)} · ${mine.title}`}</span>
                <span className="stu-period-staff">{covering ? `Covering for ${covering.staffName}` : covered ? `Covered by ${covered.substituteStaffName}` : `${p.periodName}${mine.note ? ` · Room ${mine.note}` : ''}`}</span>
                {state === 'now' && <span className="tl-now">Now</span>}
              </div>
            )))}
        </div>}
      </Card>}

      {d.announcements.length > 0 && <Card title="Announcements">
        {d.announcements.slice(0, 3).map((a) => (
          <div key={a.announcementId} className="dash-row tw:items-start">
            <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900">{a.title}</div><div className="tw:text-xs tw:text-slate-500">{a.message}</div><NoticeFileChips kind="announcement" id={a.announcementId} compact /></div>
            <TypeBadge name={a.priority} />
          </div>
        ))}
      </Card>}

      {d.events.length > 0 && <Card title="Coming up">
        {d.events.slice(0, 3).map((e) => (
          <div key={e.eventId} className="dash-row">
            <div className="tw:flex-1 tw:min-w-0"><div className="tw:font-semibold tw:text-slate-900">{e.eventTitle}</div><div className="tw:text-xs tw:text-slate-500">{fmtDate(e.startDate)} · {e.categoryName}</div></div>
          </div>
        ))}
      </Card>}
    </div>
  );
}
