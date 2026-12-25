import Birthdays from '../components/Birthdays.jsx';
import BirthdayWish from '../components/BirthdayWish.jsx';
import { AreaCards, NewsList, QuickActions, currentNews, useSchoolToday, waitingRows } from '../components/SchoolToday.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { TypeBadge } from '../components/ui.jsx';
import { Avatar, BLUE, Card, GRID, Legend, SERIES, STATUS, StackedBar, StatCard, fmtDate, pct, useTip } from '../components/dash.jsx';
import { isoDate } from '../format.js';
import TeacherDashboard from './TeacherDashboard.jsx';
import StudentDashboard from './StudentDashboard.jsx';

/*
  Dashboard – Tailwind (tw: prefix) cards and hand-drawn charts.
  Colours: categorical slots in fixed order (boys = slot 1 blue, girls = slot 2 orange, other = slot 3 aqua),
  attendance uses the status palette (always with a text label), magnitude uses one blue hue.
*/

const STAGES = [
  { key: 'pre', label: 'Pre-Primary', range: 'KG' },
  { key: 'primary', label: 'Primary', range: 'I – V' },
  { key: 'middle', label: 'Middle', range: 'VI – VIII' },
  { key: 'secondary', label: 'Secondary', range: 'IX – X' },
  { key: 'senior', label: 'Senior Secondary', range: 'XI – XII' },
];
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');
const rs = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
/** Short money for chart axes: ₹4.2L, ₹85K. */
const rsShort = (v) => (v >= 1e5 ? `₹${Math.round(v / 1e4) / 10}L` : v >= 1e3 ? `₹${Math.round(v / 1e3)}K` : `₹${Math.round(v)}`);
/** One colour per school stage (categorical, fixed order). */
const STAGE_COLOR = { pre: '#eb6834', primary: '#2a78d6', middle: '#1baf7a', secondary: '#7c3aed', senior: '#ca8a04' };
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };

/** Stage of a class from its name: "LKG", "UKG", "Pre-KG" → pre; "Class 7", "VII", "Std 10" → by number. */
function stageOf(className) {
  const n = String(className ?? '').toLowerCase();
  if (/(^|\b)(pre|nursery|play|lkg|ukg|kg|kindergarten)/.test(n)) return 'pre';
  const digit = n.match(/\d+/);
  const roman = n.match(/\b(xii|xi|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/);
  const num = digit ? Number(digit[0]) : roman ? ROMAN[roman[1]] : null;
  if (num == null) return null;
  if (num <= 5) return 'primary';
  if (num <= 8) return 'middle';
  if (num <= 10) return 'secondary';
  return 'senior';
}

/* ---------------------------------------------------------------- page */

/** Picks the dashboard for the signed-in role. */
export default function Dashboard() {
  const { session } = useAuth();
  const Page = { Teacher: TeacherDashboard, Student: StudentDashboard }[session.user.role] ?? AdminDashboard;
  return <><BirthdayWish /><Page /></>;
}

function AdminDashboard() {
  const { session, rights } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [bind, tipNode] = useTip();
  const today = useSchoolToday();
  const news = currentNews(today);

  useEffect(() => { api.get('/dashboard').then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, []);

  const c = data?.counts ?? {};
  const classWise = useMemo(() => data?.classWise ?? [], [data]);
  const stages = useMemo(() => STAGES.map((s) => {
    const rows = classWise.filter((r) => stageOf(r.className) === s.key);
    return { ...s, students: rows.reduce((a, r) => a + r.enrolled, 0), sections: rows.reduce((a, r) => a + r.sections, 0),
      capacity: rows.reduce((a, r) => a + r.capacity, 0), classes: rows.length };
  }), [classWise]);
  const link = (code) => (rights(code) ? `/app/${code.toLowerCase()}` : undefined);
  // the "Open" button of a card, only when the user may open that screen
  const openBtn = (code, label = 'Open') => (rights(code) ? <Link className="btn small" to={`/app/${code.toLowerCase()}`}>{label}</Link> : null);

  const attTotal = (c.presentCount ?? 0) + (c.absentCount ?? 0) + (c.leaveCount ?? 0) + (c.halfDayCount ?? 0);
  const attParts = [
    { label: 'Present', value: c.presentCount ?? 0, color: STATUS.present },
    { label: 'Absent', value: c.absentCount ?? 0, color: STATUS.absent },
    { label: 'On leave', value: c.leaveCount ?? 0, color: STATUS.leave },
    { label: 'Half day', value: c.halfDayCount ?? 0, color: STATUS.half },
  ];
  const genderParts = [
    { label: 'Boys', value: c.maleStudents ?? 0, color: SERIES.boys },
    { label: 'Girls', value: c.femaleStudents ?? 0, color: SERIES.girls },
    { label: 'Other', value: c.otherGenderStudents ?? 0, color: SERIES.other },
  ];
  const utilisation = pct(c.enrolledStudents ?? 0, c.totalCapacity ?? 0);
  const maxCap = Math.max(1, ...classWise.map((r) => Math.max(r.capacity, r.enrolled)));

  // attendance tile: the latest day attendance was taken, against the school day before it
  const trend = data?.attendanceTrend ?? [];
  const last = trend.at(-1); const prev = trend.at(-2);
  const attPct = attTotal ? pct((c.presentCount ?? 0) + 0.5 * (c.halfDayCount ?? 0), attTotal) : null;
  const isToday = c.attendanceDate === isoDate();
  const att = {
    label: attPct == null ? 'Attendance' : isToday ? 'Attendance today' : `Attendance · ${fmtDate(c.attendanceDate).slice(0, 5)}`,
    value: attPct == null ? '—' : `${attPct}%`,
    sub: attPct == null ? 'No attendance taken yet' : `${n(c.sectionsMarked)} of ${n(c.classSections)} sections marked`,
    change: attPct != null && last && prev ? { value: Math.round((Number(last.presentPercent) - Number(prev.presentPercent)) * 10) / 10, text: 'vs previous day' } : null,
  };

  // fee tile: the last 7 days against the 7 days before (from the Fee Dashboard figures, only with that screen)
  const byDay = today.fees?.byDay ?? [];
  const dayNo = (back) => Number(isoDate(new Date(Date.now() - back * 864e5)).replaceAll('-', ''));
  const sumDays = (from, to, k = 'amount') => byDay.filter((x) => Number(x.ord) >= dayNo(from) && Number(x.ord) <= dayNo(to)).reduce((a, x) => a + Number(x[k] ?? 0), 0);
  const fee14 = sumDays(13, 0);
  const fee7 = today.fees ? (() => {
    const now = sumDays(6, 0); const before = sumDays(13, 7);
    return { now, receipts: sumDays(6, 0, 'receipts'), change: before ? { value: Math.round(((now - before) * 1000) / before) / 10, text: 'vs the 7 days before' } : null };
  })() : null;

  return (
    <div className="tw:flex tw:flex-col tw:gap-5">
      {tipNode}
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h2>Welcome, {session.user.displayName}</h2>
          <div className="tw:text-sm tw:text-slate-500 tw:mt-1">{session.school.schoolName} · Academic year <b>{c.currentYearName ?? 'not set'}</b> · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div className="spacer" />
        <QuickActions />
      </div>
      <Flash error={error} />
      {data && !c.currentYearName && session.user.role === 'Admin' && (
        <div className="alert info">
          Start by creating an <Link to="/app/academic_year">Academic Year</Link> and marking it active, then add
          Classes, Sections, Class-Section allotments and Staff.
        </div>
      )}
      {!data && !error && <div className="tw:text-slate-500">Loading dashboard…</div>}

      {data && <>
        {/* ---------- headline numbers: one row of 4 on a wide screen, with the change against the period before ---------- */}
        <div className="tw:grid tw:grid-cols-2 tw:md:grid-cols-4 tw:gap-4">
          <StatCard icon="students" color={BLUE} label="Total students" value={n(c.activeStudents)}
            sub={`${n(c.maleStudents)} boys · ${n(c.femaleStudents)} girls${c.otherGenderStudents ? ` · ${n(c.otherGenderStudents)} other` : ''}`} to={link('STUDENT_RECORD')} />
          <StatCard icon="check" color={STATUS.present} label={att.label} value={att.value} change={att.change} sub={att.sub} to={link('ATTENDANCE')} />
          {fee7 && <StatCard icon="rupee" color="#16a34a" label="Fees collected · last 7 days" value={<><span className="dsh-full">{rs(fee7.now)}</span><span className="dsh-short">{rsShort(fee7.now)}</span></>} change={fee7.change} sub={`${n(fee7.receipts)} receipts`} to={link('FEE_DASHBOARD')} />}
          <StatCard icon="new" color={SERIES.other} label="New admissions" value={n(c.newAdmissions)} sub={`${n(c.pendingApplications)} applications pending`} to={link('STUDENT_ADMISSION')} />
          <StatCard icon="staff" color="#6250d6" label="Staff" value={n(c.totalStaff)} sub={`${n(c.teachingStaff)} teaching · ${n(c.nonTeachingStaff)} non-teaching`} to={link('STAFF')} />
          <StatCard icon="hostel" color="#7c3aed" label="Hostel students" value={n(c.hostelStudents ?? 0)} sub={`${pct(c.hostelStudents, c.activeStudents)}% of students`} to={link('HOSTEL_STUDENTS')} />
          <StatCard icon="dayScholar" color="#0d9488" label="Day scholars" value={n(c.dayScholarStudents ?? 0)} sub={`${pct(c.dayScholarStudents, c.activeStudents)}% · go home daily`} to={link('STUDENT_RECORD')} />
          <StatCard icon="exit" color={STATUS.absent} label="Discontinued" value={n((c.discontinuedStudents ?? 0) + (c.tcStudents ?? 0))}
            sub={`${n(c.discontinuedStudents)} discontinued · ${n(c.tcStudents)} TC`} to={link('STUDENT_DISCONTINUE')} />
        </div>

        {/* ---------- charts first: attendance trend, fee collection, students by stage ---------- */}
        <div className="dsh-charts">
          <Card title="Attendance trend" action={openBtn('ATTENDANCE', 'View report →')} subtitle={`Present % on the last ${data.attendanceTrend.length} school days`}>
            <TrendChart rows={data.attendanceTrend} bind={bind} />
          </Card>
          {today.fees && (
            <Card title="Fee collection" action={openBtn('FEE_DASHBOARD', 'View details →')} subtitle={`Last 14 days · ${rs(fee14)} collected`}>
              <FeeChart rows={today.fees.byDay ?? []} bind={bind} />
            </Card>
          )}
          <Card title="Students by stage" action={openBtn('STUDENT_RECORD', 'View details →')} subtitle={`${n(c.enrolledStudents)} enrolled · ${n(c.classSections)} sections · ${n(c.totalCapacity)} seats`}>
            <StageDonut stages={stages.filter((s) => s.classes)} total={c.enrolledStudents ?? 0} bind={bind} />
          </Card>
        </div>

        {/* ---------- staff, fees, hostel and transport today (components/SchoolToday.jsx) ---------- */}
        <AreaCards d={today} />

        {data.birthdays && <Birthdays rows={data.birthdays} schoolName={session.school.schoolName} />}

        {/* ---------- to-do + events + announcements ---------- */}
        <div className="dsh-lists">
          {session.user.role !== 'Student' && (
            <Card title="Needs attention" subtitle="Work waiting across the school">
              <div className="tw:flex tw:flex-col tw:gap-2">
                {[
                  ['Applications to admit', c.pendingApplications, 'STUDENT_ADMISSION'],
                  ['Lesson plans to review', c.lessonPlansToReview, 'LESSON_PLAN'],
                  ['Marks to verify', c.marksToVerify, 'MARK_VERIFY'],
                  ['Upcoming test papers', c.upcomingPapers, 'TEST_SCHEDULE'],
                  ['Homework open', c.openHomework, 'HOMEWORK'],
                  ['Sections without attendance', Math.max(0, (c.classSections ?? 0) - (c.sectionsMarked ?? 0)), 'ATTENDANCE'],
                  ...waitingRows(today),
                ].map(([label, value, code]) => {
                  const row = (
                    <div className="tw:flex tw:items-center tw:gap-3 tw:rounded-lg tw:border tw:border-slate-100 tw:px-3 tw:py-2.5">
                      <span className="tw:flex-1 tw:text-[13px] tw:text-slate-700">{label}</span>
                      <span className={`tw:min-w-8 tw:text-center tw:rounded-full tw:px-2 tw:py-0.5 tw:text-xs tw:font-bold ${value ? 'tw:bg-amber-100 tw:text-amber-800' : 'tw:bg-emerald-50 tw:text-emerald-700'}`}>{value ?? 0}</span>
                    </div>
                  );
                  return rights(code) ? <Link key={label} to={`/app/${code.toLowerCase()}`} style={{ color: 'inherit', textDecoration: 'none' }} className="tw:hover:opacity-80">{row}</Link> : <div key={label}>{row}</div>;
                })}
              </div>
            </Card>
          )}

          <Card title="Upcoming events" subtitle="Next 60 days" action={rights('CALENDAR') && <Link className="btn small" to="/app/calendar">Calendar</Link>}>
            {data.upcomingEvents.length === 0 && <div className="tw:text-sm tw:text-slate-500">No events in the next 60 days.</div>}
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }} className="tw:flex tw:flex-col tw:gap-2">
              {data.upcomingEvents.map((e) => (
                <li key={e.eventId} className="tw:flex tw:items-center tw:gap-3 tw:rounded-lg tw:px-3 tw:py-2"
                  style={{ background: `${e.colorCode || '#888888'}12`, boxShadow: `inset 3px 0 0 ${e.colorCode || '#888'}` }}>
                  <div className="tw:text-center tw:w-11 tw:shrink-0">
                    <div className="tw:text-lg tw:font-bold tw:leading-none tw:text-slate-900">{new Date(`${e.startDate}T00:00:00`).getDate()}</div>
                    <div className="tw:text-[10px] tw:uppercase tw:text-slate-500">{new Date(`${e.startDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</div>
                  </div>
                  <div className="tw:flex-1 tw:min-w-0">
                    <div className="tw:text-[13px] tw:font-semibold tw:text-slate-900 tw:truncate">{e.isHoliday ? '★ ' : ''}{e.eventTitle}</div>
                    <div className="tw:text-xs tw:text-slate-500 tw:truncate">
                      {e.endDate !== e.startDate ? `to ${fmtDate(e.endDate)} · ` : ''}{e.classNames}
                    </div>
                  </div>
                  <TypeBadge name={e.categoryName} color={e.colorCode} />
                </li>
              ))}
            </ul>
          </Card>

          {news && <Card title="Announcements" action={openBtn('ANNOUNCEMENT')} subtitle="Showing to the school now"><NewsList rows={news} /></Card>}
        </div>

        {/* ---------- capacity + gender + attendance today ---------- */}
        <div className="tw:grid tw:grid-cols-1 tw:lg:grid-cols-3 tw:gap-5">
          <Card title="Capacity" action={openBtn('CLASS_SECTION')} subtitle="Students enrolled against the section strength limits">
            <div className="tw:flex tw:items-end tw:gap-2">
              <span className="tw:text-4xl tw:font-bold tw:text-slate-900">{utilisation}%</span>
              <span className="tw:text-sm tw:text-slate-500 tw:mb-1">filled</span>
            </div>
            <div className="tw:h-3 tw:rounded tw:bg-slate-100 tw:overflow-hidden" {...bind(<>{c.enrolledStudents} of {c.totalCapacity} seats filled</>)}>
              <div className="tw:h-full tw:rounded" style={{ width: `${Math.min(100, utilisation)}%`, background: BLUE }} />
            </div>
            <dl className="tw:grid tw:grid-cols-3 tw:gap-2 tw:m-0 tw:text-center">
              {[['Enrolled', c.enrolledStudents], ['Capacity', c.totalCapacity], ['Seats free', Math.max(0, (c.totalCapacity ?? 0) - (c.enrolledStudents ?? 0))]].map(([k, v]) => (
                <div key={k} className="tw:bg-slate-50 tw:rounded-lg tw:py-2">
                  <dt className="tw:text-[11px] tw:uppercase tw:tracking-wide tw:text-slate-500">{k}</dt>
                  <dd className="tw:m-0 tw:text-lg tw:font-semibold tw:text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="tw:text-xs tw:text-slate-500">{c.classes} classes · {c.classSections} sections this year</div>
          </Card>

          <Card title="Boys and girls" action={openBtn('STUDENT_RECORD')} subtitle={`${c.activeStudents} active students`}>
            <StackedBar parts={genderParts} height={18} bind={bind} />
            <div className="tw:grid tw:grid-cols-3 tw:gap-2">
              {genderParts.map((p) => (
                <div key={p.label} className="tw:rounded-lg tw:border tw:border-slate-100 tw:p-3">
                  <div className="tw:flex tw:items-center tw:gap-1.5 tw:text-xs tw:text-slate-500">
                    <span className="tw:w-2.5 tw:h-2.5 tw:rounded-sm" style={{ background: p.color }} />{p.label}
                  </div>
                  <div className="tw:text-xl tw:font-semibold tw:text-slate-900">{p.value}</div>
                  <div className="tw:text-xs tw:text-slate-500">{pct(p.value, c.activeStudents)}%</div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Attendance breakdown" action={rights('ATTENDANCE') && <Link className="btn small" to="/app/attendance">Open</Link>}
            subtitle={c.attendanceDate ? `${new Date(`${c.attendanceDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}, ${fmtDate(c.attendanceDate)} · ${c.sectionsMarked} of ${c.classSections} sections marked` : 'No attendance taken yet'}>
            {attTotal > 0 ? <>
              <div className="tw:flex tw:items-end tw:gap-2">
                <span className="tw:text-4xl tw:font-bold tw:text-slate-900">{pct((c.presentCount ?? 0) + 0.5 * (c.halfDayCount ?? 0), attTotal)}%</span>
                <span className="tw:text-sm tw:text-slate-500 tw:mb-1">present · year {c.yearAttendancePercent ?? '—'}%</span>
              </div>
              <StackedBar parts={attParts} height={14} bind={bind} />
              <div className="tw:grid tw:grid-cols-2 tw:gap-2">
                {attParts.map((p) => (
                  <div key={p.label} className="tw:flex tw:items-center tw:gap-2 tw:rounded-lg tw:bg-slate-50 tw:px-3 tw:py-2">
                    <span className="tw:w-2.5 tw:h-2.5 tw:rounded-full" style={{ background: p.color }} />
                    <span className="tw:text-[13px] tw:text-slate-600 tw:flex-1">{p.label}</span>
                    <b className="tw:text-slate-900">{p.value}</b>
                  </div>
                ))}
              </div>
              <div className="tw:text-xs tw:text-slate-500">{attTotal} students marked</div>
            </> : <div className="tw:text-sm tw:text-slate-500">Attendance appears here once a class is marked.</div>}
          </Card>
        </div>

        {/* ---------- class-wise + top students ---------- */}
        <div className="tw:grid tw:grid-cols-1 tw:xl:grid-cols-5 tw:gap-5">
          <Card className="tw:xl:col-span-3" title="Class-wise distribution" action={openBtn('CLASS_SECTION')} subtitle="Students in each class; the grey track is the class capacity">
            <Legend items={[['Boys', SERIES.boys], ['Girls', SERIES.girls], ...(classWise.some((r) => r.others) ? [['Other', SERIES.other]] : []), ['Capacity', '#e2e8f0']]} />
            {classWise.length === 0 && <div className="tw:text-sm tw:text-slate-500">No class-sections this year yet.</div>}
            <div className="tw:flex tw:flex-col tw:gap-3">
              {classWise.map((r) => (
                <div key={r.classId} className="tw:grid tw:grid-cols-[88px_1fr_96px] tw:items-center tw:gap-3"
                  {...bind(<><b>{r.className}</b> · {r.sections} section{r.sections === 1 ? '' : 's'}<br />Boys {r.boys} · Girls {r.girls}{r.others ? ` · Other ${r.others}` : ''}<br />{r.enrolled} of {r.capacity} seats ({pct(r.enrolled, r.capacity)}%)</>)}>
                  <div className="tw:text-[13px] tw:font-medium tw:text-slate-700 tw:truncate">{r.className}</div>
                  <div className="tw:relative tw:h-5 tw:rounded tw:bg-slate-100" style={{ width: `${(r.capacity * 100) / maxCap}%`, minWidth: 8 }}>
                    <div className="tw:absolute tw:inset-y-0 tw:left-0 tw:flex tw:gap-[2px]" style={{ width: `${r.capacity ? (r.enrolled * 100) / r.capacity : 0}%` }}>
                      {[['boys', r.boys], ['girls', r.girls], ['other', r.others]].filter(([, v]) => v > 0).map(([k, v], i, arr) => (
                        <div key={k} style={{ flexGrow: v, background: SERIES[k], borderRadius: `${i === 0 ? 4 : 0}px ${i === arr.length - 1 ? 4 : 0}px ${i === arr.length - 1 ? 4 : 0}px ${i === 0 ? 4 : 0}px` }} />
                      ))}
                    </div>
                  </div>
                  <div className="tw:text-[13px] tw:text-slate-600 tw:text-right tw:tabular-nums"><b className="tw:text-slate-900">{r.enrolled}</b> / {r.capacity}</div>
                </div>
              ))}
            </div>
          </Card>

          {session.user.role !== 'Student' && (
            <Card className="tw:xl:col-span-2" title="Top students" action={openBtn('GRADE_CARD')} subtitle="By average marks this year, then attendance">
              {data.topStudents.length === 0 && <div className="tw:text-sm tw:text-slate-500">Marks and attendance will rank students here.</div>}
              <ol style={{ margin: 0, padding: 0, listStyle: 'none' }} className="tw:flex tw:flex-col tw:gap-3">
                {data.topStudents.map((s, i) => (
                  <li key={s.studentId} className="tw:flex tw:items-center tw:gap-3">
                    <span className="tw:w-5 tw:text-center tw:text-sm tw:font-bold tw:text-slate-400">{i + 1}</span>
                    <Avatar student={s} />
                    <div className="tw:flex-1 tw:min-w-0">
                      <div className="tw:text-sm tw:font-semibold tw:text-slate-900 tw:truncate">{s.studentName}</div>
                      <div className="tw:text-xs tw:text-slate-500">{s.classSectionName} · {s.admissionNo}</div>
                      <div className="tw:flex tw:items-center tw:gap-2 tw:mt-1" {...bind(<>Attendance {s.attendancePercent ?? '—'}% over {s.daysMarked ?? 0} days</>)}>
                        <div className="tw:flex-1 tw:h-1.5 tw:rounded tw:bg-slate-100 tw:overflow-hidden">
                          <div className="tw:h-full tw:rounded" style={{ width: `${s.attendancePercent ?? 0}%`, background: STATUS.present }} />
                        </div>
                        <span className="tw:text-[11px] tw:text-slate-600 tw:w-20 tw:text-right">{s.attendancePercent ?? '—'}% attend.</span>
                      </div>
                    </div>
                    <div className="tw:text-right">
                      <div className="tw:text-lg tw:font-bold tw:text-slate-900">{s.markPercent != null ? `${s.markPercent}%` : '—'}</div>
                      {s.gradeName && <TypeBadge name={s.gradeName} />}
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </>}
    </div>
  );
}

/** Vertical bars: present % per day, 0–100 axis with hairline grid, 4px rounded tops, hover for the day's numbers. */
function TrendChart({ rows, bind }) {
  if (!rows.length) return <div className="tw:text-sm tw:text-slate-500">No attendance taken yet.</div>;
  const H = 150;
  return (
    <div>
      <div className="tw:relative tw:pl-8" style={{ height: H + 24 }}>
        {[0, 50, 100].map((t) => (
          <div key={t} className="tw:absolute tw:left-8 tw:right-0" style={{ top: H - (t / 100) * H, borderTop: `1px solid ${GRID}` }}>
            <span className="tw:absolute tw:-left-8 tw:-top-2 tw:text-[10px] tw:text-slate-400 tw:w-7 tw:text-right">{t}%</span>
          </div>
        ))}
        <div className="tw:absolute tw:left-8 tw:right-0 tw:top-0 tw:flex tw:items-end tw:gap-2" style={{ height: H }}>
          {rows.map((r) => (
            <div key={r.attendanceDate} className="tw:flex-1 tw:min-w-0 tw:h-full tw:flex tw:flex-col tw:justify-end tw:items-center tw:group"
              {...bind(<><b>{fmtDate(r.attendanceDate)}</b>: {r.presentPercent}% present<br />Present {r.present} · Absent {r.absent} · Leave {r.onLeave} · Half {r.halfDay}</>)}>
              <span className="tw:text-[10px] tw:text-slate-600 tw:mb-0.5 tw:opacity-0 tw:group-hover:opacity-100">{r.presentPercent}%</span>
              <div className="tw:w-full tw:max-w-7 tw:rounded-t" style={{ height: `${(r.presentPercent / 100) * H}px`, background: BLUE }} />
            </div>
          ))}
        </div>
        <div className="tw:absolute tw:left-8 tw:right-0 tw:flex tw:gap-2" style={{ top: H + 6 }}>
          {rows.map((r) => <div key={r.attendanceDate} className="tw:flex-1 tw:min-w-0 tw:overflow-hidden tw:text-center tw:text-[10px] tw:text-slate-500">{fmtDate(r.attendanceDate).slice(0, 5)}</div>)}
        </div>
      </div>
      <details className="tw:mt-2 tw:text-xs tw:overflow-x-auto">
        <summary className="tw:cursor-pointer tw:text-slate-500">Show as table</summary>
        <table className="tw:mt-2">
          <thead><tr><th>Date</th><th className="right">Present</th><th className="right">Absent</th><th className="right">Leave</th><th className="right">Half</th><th className="right">%</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.attendanceDate}><td>{fmtDate(r.attendanceDate)}</td><td className="right">{r.present}</td><td className="right">{r.absent}</td>
              <td className="right">{r.onLeave}</td><td className="right">{r.halfDay}</td><td className="right">{r.presentPercent}</td></tr>
          ))}</tbody>
        </table>
      </details>
    </div>
  );
}

/** Fee collection per day (only days with receipts), money axis, hover for the day's amount and receipts. */
function FeeChart({ rows, bind }) {
  if (!rows.length) return <div className="tw:text-sm tw:text-slate-500">No fees collected in the last 14 days.</div>;
  const H = 150;
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)));
  return (
    <div className="tw:relative tw:pl-10" style={{ height: H + 24 }}>
      {[0, 0.5, 1].map((t) => (
        <div key={t} className="tw:absolute tw:left-10 tw:right-0" style={{ top: H - t * H, borderTop: `1px solid ${GRID}` }}>
          <span className="tw:absolute tw:-left-10 tw:-top-2 tw:text-[10px] tw:text-slate-400 tw:w-9 tw:text-right">{rsShort(t * max)}</span>
        </div>
      ))}
      <div className="tw:absolute tw:left-10 tw:right-0 tw:top-0 tw:flex tw:items-end tw:gap-2" style={{ height: H }}>
        {rows.map((r) => (
          <div key={r.label} className="tw:flex-1 tw:min-w-0 tw:h-full tw:flex tw:flex-col tw:justify-end tw:items-center"
            {...bind(<><b>{r.label}</b>: {rs(r.amount)}<br />{r.receipts} receipt{Number(r.receipts) === 1 ? '' : 's'}</>)}>
            <div className="tw:w-full tw:max-w-7 tw:rounded-t" style={{ height: `${Math.max(3, (Number(r.amount) / max) * H)}px`, background: '#16a34a' }} />
          </div>
        ))}
      </div>
      <div className="tw:absolute tw:left-10 tw:right-0 tw:flex tw:gap-2" style={{ top: H + 6 }}>
        {rows.map((r) => <div key={r.label} className="tw:flex-1 tw:min-w-0 tw:overflow-hidden tw:text-center tw:text-[10px] tw:text-slate-500">{r.label.slice(0, 5)}</div>)}
      </div>
    </div>
  );
}

/** Donut of enrolled students per stage, total in the middle, legend with count and share. */
function StageDonut({ stages, total, bind }) {
  const sum = stages.reduce((a, s) => a + s.students, 0);
  if (!sum) return <div className="tw:text-sm tw:text-slate-500">No students enrolled this year yet.</div>;
  const R = 52; const C = 2 * Math.PI * R; let at = 0;
  return (
    <div className="dsh-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${total} students by stage`}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="#eef0f3" strokeWidth="20" />
        {stages.filter((s) => s.students).map((s) => {
          const len = (s.students / sum) * C;
          const el = <circle key={s.key} cx="70" cy="70" r={R} fill="none" stroke={STAGE_COLOR[s.key]} strokeWidth="20"
            strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-at} transform="rotate(-90 70 70)"
            {...bind(<><b>{s.label}</b> ({s.range}): {s.students} students<br />{s.sections} section{s.sections === 1 ? '' : 's'} · {s.capacity} seats</>)} />;
          at += len;
          return el;
        })}
        <text x="70" y="68" textAnchor="middle" className="dsh-donut-n">{n(total)}</text>
        <text x="70" y="86" textAnchor="middle" className="dsh-donut-l">students</text>
      </svg>
      <ul>
        {stages.map((s) => (
          <li key={s.key}>
            <i style={{ background: STAGE_COLOR[s.key] }} />
            <span><b>{s.label}</b><small>{s.range} · {s.sections} section{s.sections === 1 ? '' : 's'}</small></span>
            <em>{n(s.students)}<small>{pct(s.students, sum)}%</small></em>
          </li>
        ))}
      </ul>
    </div>
  );
}