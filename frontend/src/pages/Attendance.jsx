import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, isoDate } from '../format.js';
import { useTip } from '../components/dash.jsx';
import AttendanceMonthly from './AttendanceMonthly.jsx';

const today = () => isoDate();
const monthStart = () => today().slice(0, 8) + '01';
const weekday = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });

/** Statuses a teacher picks, in this order. O = On Duty: away for the school (competition, another school's function); counts as present. */
const MARKS = [['P', 'Present', '✓'], ['A', 'Absent', '✕'], ['O', 'On Duty', 'OD'], ['L', 'Leave', 'L']];
const SESSION_NAME = { fn: 'Forenoon (FN)', an: 'Afternoon (AN)' };
const initialsOf = (n = '') => String(n).split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * Mark one session (FN or AN) of one day for one class-section: everyone starts Present, "Mark everyone" sets the
 * whole class at once, then the teacher changes the few who differ and presses Save. Both sessions are always sent
 * (MergeStudentAttendance needs both): the other session keeps what it already had (Present if not marked yet).
 * Days marked Holiday / Exam Holiday in the calendar take no attendance.
 */
function MarkAttendance({ csId, session, date, canEdit, title }) {
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});   // studentId -> { fn, an, remarks }
  const [saved, setSaved] = useState({});   // the marks as loaded, to show what changed
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(() => {
    if (!csId || !date) return;
    setError(''); setData(null);
    api.get(`/attendance/${csId}`, { params: { date } }).then((r) => {
      setData(r.data);
      const m = Object.fromEntries(r.data.students.map((s) => [s.studentId, {
        fn: s.forenoonStatus ?? (['Full', 'FN'].includes(s.leaveSession) ? 'L' : 'P'),
        an: s.afternoonStatus ?? (['Full', 'AN'].includes(s.leaveSession) ? 'L' : 'P'),
        remarks: s.remarks ?? (s.leaveSession && !s.attendanceStatus ? 'Approved leave' : ''),
      }]));
      setMarks(m); setSaved(m);
    }).catch((e) => setError(errorText(e)));
  }, [csId, date]);
  useEffect(() => { setNotice(''); load(); }, [load]);

  const students = data?.students ?? [];
  const counts = useMemo(() => {
    const c = { P: 0, A: 0, O: 0, L: 0 };
    Object.values(marks).forEach((m) => { c[m[session]] = (c[m[session]] ?? 0) + 1; });
    return c;
  }, [marks, session]);
  const changed = students.filter((s) => marks[s.studentId] && saved[s.studentId]
    && (marks[s.studentId][session] !== saved[s.studentId][session] || (marks[s.studentId].remarks ?? '') !== (saved[s.studentId].remarks ?? ''))).length;
  const other = session === 'fn' ? 'an' : 'fn';
  const changedOther = students.filter((s) => marks[s.studentId] && saved[s.studentId] && marks[s.studentId][other] !== saved[s.studentId][other]).length;
  const markedBefore = students.some((s) => (session === 'fn' ? s.forenoonStatus : s.afternoonStatus) != null);

  const setAll = (k) => setMarks(Object.fromEntries(Object.entries(marks).map(([id, m]) => [id, { ...m, [session]: k }])));
  const setOne = (id, patch) => setMarks((x) => ({ ...x, [id]: { ...x[id], ...patch } }));

  async function save() {
    setError(''); setNotice(''); setBusy(true);
    try {
      // SchoolAcad.MergeStudentAttendance reads this with OPENJSON, whose paths are case-sensitive
      const body = Object.entries(marks).map(([studentId, m]) => ({
        StudentId: Number(studentId), ForenoonStatus: m.fn, AfternoonStatus: m.an, Remarks: m.remarks?.trim() || null,
      }));
      await api.put(`/attendance/${csId}`, body, { params: { date } });
      setNotice(`${SESSION_NAME[session]} attendance saved for ${title}: ${counts.P} present, ${counts.A} absent${counts.O ? `, ${counts.O} on duty` : ''}${counts.L ? `, ${counts.L} on leave` : ''}.`);
      load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  const closed = !!data?.holiday;
  const future = date > today();
  const editable = canEdit && !closed && !future;
  const total = students.length;
  const presentPct = total ? Math.round(((counts.P + counts.O) * 100) / total) : 0;
  const shown = q.trim() ? students.filter((s) => `${s.studentName} ${s.rollNo ?? ''} ${s.admissionNo ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())) : students;

  return (
    <>
      <Flash error={error} notice={notice} />
      {closed && (
        <div className="holiday-banner" style={{ '--hc': data.holidayColor || '#be123c' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4" /></svg>
          <div><b>{data.holidayCategory ?? 'Holiday'}: {data.holiday}</b>
            <div className="small">No attendance is taken on {fmtDate(date)} for this class.</div></div>
        </div>
      )}
      {!closed && data?.isSunday && <div className="alert info">{fmtDate(date)} is a Sunday.</div>}
      {!data && !error && <div className="card muted">Loading students…</div>}

      {data && !closed && total > 0 && (
        <>
          <section className="smk-sum">
            <div className="smk-sum-title">
              <b>{title}</b>
              <span className="muted small">{SESSION_NAME[session]} · {fmtDate(date)} · {weekday(date)}</span>
              <span className={`tag ${markedBefore ? 'ok' : 'warn'}`}>{markedBefore ? 'Already saved' : 'Not saved yet'}</span>
            </div>
            <div className="smk-counts">
              {MARKS.map(([k, label]) => <span key={k} className={`smk-count s-${k}`}><b>{counts[k] ?? 0}</b>{label}</span>)}
              <span className="smk-count total"><b>{presentPct}%</b>Present of {total}</span>
            </div>
          </section>

          {editable && (
            <section className="smk-bulk">
              <span className="smk-bulk-label">⚡ Mark everyone as</span>
              {MARKS.map(([k, label]) => <button key={k} type="button" className={`smk-bulk-btn s-${k}`} onClick={() => setAll(k)}>{label}</button>)}
              <div className="spacer" />
              <input className="search smk-search" placeholder="Find a student" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a student" />
            </section>
          )}

          <ul className="smk-list">
            {shown.map((s) => {
              const m = marks[s.studentId];
              if (!m) return null;
              const v = m[session];
              const diff = saved[s.studentId] && v !== saved[s.studentId][session];
              return (
                <li key={s.studentId} className={`smk-row s-${v} ${diff ? 'diff' : ''}`}>
                  <span className="smk-roll" title="Roll number">{s.rollNo ?? '–'}</span>
                  <span className="smk-av" aria-hidden="true">{initialsOf(s.studentName)}</span>
                  <span className="smk-name"><b>{s.studentName}</b><small>{s.admissionNo}{s.leaveSession ? ' · approved leave' : ''}</small></span>
                  <div className="smk-pick" role="radiogroup" aria-label={`${SESSION_NAME[session]} attendance of ${s.studentName}`}>
                    {MARKS.map(([k, label, short]) => (
                      <button key={k} type="button" role="radio" aria-checked={v === k} disabled={!editable} title={label}
                        className={v === k ? `on s-${k}` : ''} onClick={() => setOne(s.studentId, { [session]: k })}>
                        <i aria-hidden="true">{short}</i><span>{label}</span>
                      </button>
                    ))}
                  </div>
                  {(v === 'L' || v === 'O') && (
                    <input className="smk-reason" maxLength={500} value={m.remarks ?? ''} disabled={!editable} aria-label={`Reason for ${s.studentName}`}
                      placeholder={v === 'O' ? 'Where? e.g. Zonal sports meet' : 'Reason, e.g. Fever'} onChange={(e) => setOne(s.studentId, { remarks: e.target.value })} />
                  )}
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted smk-none">No student matches “{q}”.</li>}
          </ul>

          {editable && (
            <div className="smk-save">
              <span><b>{counts.P + counts.O}</b> present · <b>{counts.A}</b> absent{counts.L ? <> · <b>{counts.L}</b> leave</> : null}{changed ? <span className="muted"> · {changed} change{changed > 1 ? 's' : ''}</span> : null}{changedOther ? <span className="muted"> · also {changedOther} {other === 'fn' ? 'FN' : 'AN'} change{changedOther > 1 ? 's' : ''}, saved too</span> : null}</span>
              <div className="spacer" />
              {(changed > 0 || changedOther > 0) && <button type="button" className="btn" onClick={() => setMarks(saved)}>Undo</button>}
              <button type="button" className="btn primary smk-save-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : `Save ${session === 'fn' ? 'FN' : 'AN'} attendance`}</button>
            </div>
          )}
        </>
      )}
      {data && !closed && total === 0 && <div className="card mp-empty"><b>No students in this class-section.</b></div>}
      <div className="att-legend muted small">
        <span><b className="leg s-P">P</b> Present</span><span><b className="leg s-A">A</b> Absent</span><span><b className="leg s-O">OD</b> On Duty, away for the school; counts as present</span><span><b className="leg s-L">L</b> Leave</span>
        <span>Present in one session = ½ day, both sessions = 1 day.</span>
      </div>
    </>
  );
}
function AttendanceReport({ csId }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!csId || !from || !to) return;
    setError('');
    api.get(`/attendance/${csId}/report`, { params: { from, to } })
      .then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [csId, from, to]);

  return (
    <>
      <div className="page-head">
        <label className="inline">From <DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="inline">To <DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <div className="spacer" />
        {data && <span className="muted">Days marked: <b>{data[0]?.workingDays ?? 0}</b></span>}
      </div>
      <Flash error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Roll</th><th>Admission no</th><th>Student</th><th className="center">Full days</th><th className="center">Half days</th><th className="center">Absent</th><th className="center">Leave</th><th className="center">On duty</th><th className="center">Sessions P / A / L / OD</th><th className="center">Days present</th><th className="right">Attendance %</th></tr></thead>
          <tbody>
            {(data ?? []).map((r) => (
              <tr key={r.studentId}>
                <td>{r.rollNo}</td><td>{r.admissionNo}</td>
                <td>{r.studentName}
                  {r.admissionDate > from && <div className="muted small">joined {fmtDate(r.admissionDate)}
                    {r.previousSchoolName && <> · {r.previousDaysPresent ?? 0} / {r.previousWorkingDays ?? 0} days at {r.previousSchoolName}</>}</div>}
                </td>
                <td className="center">{r.present}</td><td className="center">{r.halfDay}</td><td className="center">{r.absent}</td><td className="center">{r.leave}</td>
                <td className="center">{r.sessionsOnDuty ? <span className="od-count">{r.sessionsOnDuty / 2} day{r.sessionsOnDuty === 2 ? '' : 's'}</span> : '0'}</td>
                <td className="center nowrap">{r.sessionsPresent} / {r.sessionsAbsent} / {r.sessionsLeave} / {r.sessionsOnDuty ?? 0}</td><td className="center"><b>{r.presentDays}</b> / {r.daysMarked}</td>
                <td className={`right ${r.attendancePercent != null && r.attendancePercent < 75 ? 'low' : ''}`}>
                  {r.attendancePercent == null ? '—' : `${r.attendancePercent}%`}
                </td>
              </tr>
            ))}
            {data && data.length === 0 && <tr><td colSpan={11} className="muted center">No students.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted small">Each day has two sessions (FN and AN); present or on duty in one session = ½ day. Holidays and exam holidays are not counted. Below 75% is highlighted.</p>
      {data && <AttendanceAnalytics csId={csId} from={from} to={to} report={data} />}
    </>
  );
}

const C = { full: '#1f8a4c', half: '#ec835a', leave: '#b7791f', absent: '#c4372f', od: '#7e22ce' };
const SESSION_COLOUR = { P: C.full, A: C.absent, L: C.leave, O: C.od };
const ddmm = (d) => fmtDate(d).slice(0, 5);

/** Charts under the report: day-by-day bars, FN vs AN, student-wise bars and a student x day timeline. */
function AttendanceAnalytics({ csId, from, to, report }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [bind, tip] = useTip();

  useEffect(() => {
    if (!csId || !from || !to) return;
    setError(''); setData(null);
    api.get(`/attendance/${csId}/daily`, { params: { from, to } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [csId, from, to]);

  const stats = useMemo(() => {
    if (!data) return null;
    const days = data.days;
    const avg = days.length ? Math.round((days.reduce((a, d) => a + Number(d.presentPercent ?? 0), 0) / days.length) * 10) / 10 : null;
    const best = days.reduce((a, d) => (!a || Number(d.presentPercent) > Number(a.presentPercent) ? d : a), null);
    const worst = days.reduce((a, d) => (!a || Number(d.presentPercent) < Number(a.presentPercent) ? d : a), null);
    const fn = days.reduce((a, d) => a + d.fnPresent, 0); const an = days.reduce((a, d) => a + d.anPresent, 0);
    const marked = days.reduce((a, d) => a + d.students, 0);
    const od = days.reduce((a, d) => a + d.onDuty, 0);
    const students = report.filter((r) => r.attendancePercent != null).sort((a, b) => a.attendancePercent - b.attendancePercent);
    const low = students.filter((r) => r.attendancePercent < 75).length;
    const byStudent = new Map();
    data.matrix.forEach((m) => { if (!byStudent.has(m.studentId)) byStudent.set(m.studentId, new Map()); byStudent.get(m.studentId).set(m.attendanceDate, m); });
    return { days, avg, best, worst, fnPct: marked ? Math.round((fn * 1000) / marked) / 10 : 0, anPct: marked ? Math.round((an * 1000) / marked) / 10 : 0,
      od, students, low, byStudent, dates: days.map((d) => d.attendanceDate) };
  }, [data, report]);

  if (error) return <Flash error={error} />;
  if (!stats) return <div className="muted small">Loading analytics…</div>;
  if (stats.days.length === 0) return <div className="card muted">No attendance marked between {fmtDate(from)} and {fmtDate(to)}, so there is nothing to chart yet.</div>;

  return (
    <section className="att-an">
      {tip}
      <h3 className="att-an-title">Attendance analytics <span className="muted small">{fmtDate(from)} – {fmtDate(to)}</span></h3>
      <div className="att-an-tiles">
        <div className="att-an-tile"><b style={{ color: stats.avg >= 90 ? C.full : stats.avg >= 75 ? '#a16207' : C.absent }}>{stats.avg}%</b><span>class average</span></div>
        <div className="att-an-tile"><b>{stats.days.length}</b><span>days marked</span></div>
        <div className="att-an-tile"><b>{stats.best.presentPercent}%</b><span>best day · {ddmm(stats.best.attendanceDate)}</span></div>
        <div className="att-an-tile"><b>{stats.worst.presentPercent}%</b><span>lowest day · {ddmm(stats.worst.attendanceDate)}</span></div>
        <div className={`att-an-tile ${stats.low ? 'bad' : ''}`}><b>{stats.low}</b><span>student{stats.low === 1 ? '' : 's'} below 75%</span></div>
        <div className="att-an-tile"><b style={{ color: C.od }}>{stats.od}</b><span>on-duty days</span></div>
      </div>

      <div className="att-an-grid">
        <div className="card att-an-card wide">
          <div className="att-an-head"><b>Day by day</b>
            <span className="att-an-legend">{[['Full day', C.full], ['Half day', C.half], ['Leave', C.leave], ['Absent', C.absent], ['On duty', C.od]].map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</span>
          </div>
          <div className="att-bars" role="img" aria-label="Daily attendance chart">
            {stats.days.map((d) => (
              <div key={d.attendanceDate} className="att-bar-col" {...bind(<><b>{fmtDate(d.attendanceDate)}</b>: {d.presentPercent}% present<br />
                Full {d.fullDay} · Half {d.halfDay} · Leave {d.leave} · Absent {d.absent}{d.onDuty ? ` · On duty ${d.onDuty}` : ''}</>)}>
                <span className="att-bar-pct">{Math.round(d.presentPercent)}%</span>
                <div className="att-bar-stack">
                  {[['absent', d.absent], ['leave', d.leave], ['half', d.halfDay], ['full', d.fullDay]].map(([k, n]) => n > 0 && (
                    <div key={k} style={{ height: `${(n * 100) / d.students}%`, background: C[k] }} />
                  ))}
                </div>
                {d.onDuty > 0 && <span className="att-bar-od" title={`${d.onDuty} on duty`} />}
                <span className="att-bar-x">{ddmm(d.attendanceDate)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card att-an-card">
          <div className="att-an-head"><b>Forenoon vs afternoon</b></div>
          {[['Forenoon (FN)', stats.fnPct], ['Afternoon (AN)', stats.anPct]].map(([l, v]) => (
            <div key={l} className="att-hbar-row">
              <span className="att-hbar-label">{l}</span>
              <div className="att-hbar"><div style={{ width: `${v}%`, background: '#2457c5' }} /></div>
              <b>{v}%</b>
            </div>
          ))}
          <p className="muted small" style={{ margin: '8px 0 0' }}>
            {Math.abs(stats.fnPct - stats.anPct) < 2 ? 'Both sessions are about the same.'
              : stats.fnPct > stats.anPct ? `${Math.round((stats.fnPct - stats.anPct) * 10) / 10} points fewer students stay for the afternoon.`
                : `${Math.round((stats.anPct - stats.fnPct) * 10) / 10} points more students come in the afternoon (late arrivals?).`}
          </p>
        </div>

        <div className="card att-an-card">
          <div className="att-an-head"><b>Student-wise</b><span className="muted small">lowest first · line = 75%</span></div>
          <div className="att-stu-bars">
            {stats.students.map((r) => (
              <div key={r.studentId} className="att-hbar-row" {...bind(<><b>{r.studentName}</b>: {r.presentDays} of {r.daysMarked} days ({r.attendancePercent}%)</>)}>
                <span className="att-hbar-label" title={r.studentName}>{r.studentName}</span>
                <div className="att-hbar target"><div style={{ width: `${r.attendancePercent}%`, background: r.attendancePercent < 75 ? C.absent : r.attendancePercent < 90 ? '#a16207' : C.full }} /></div>
                <b className={r.attendancePercent < 75 ? 'low' : ''}>{r.attendancePercent}%</b>
              </div>
            ))}
          </div>
        </div>

        <div className="card att-an-card wide">
          <div className="att-an-head"><b>Timeline</b>
            <span className="att-an-legend">{[['Present', C.full], ['Absent', C.absent], ['Leave', C.leave], ['On duty', C.od]].map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}
              <span className="muted">top half FN · bottom half AN</span></span>
          </div>
          <div className="att-tl-wrap">
            <table className="att-tl">
              <thead><tr><th>Student</th>{stats.dates.map((d) => <th key={d}>{ddmm(d)}</th>)}</tr></thead>
              <tbody>
                {report.map((r) => {
                  const days = stats.byStudent.get(r.studentId) ?? new Map();
                  return (
                    <tr key={r.studentId}>
                      <td className="att-tl-name">{r.studentName}</td>
                      {stats.dates.map((d) => {
                        const m = days.get(d);
                        return (
                          <td key={d}>
                            {m ? (
                              <span className="att-tl-cell" {...bind(<><b>{r.studentName}</b> · {fmtDate(d)}<br />FN {m.forenoonStatus} · AN {m.afternoonStatus}{m.remarks ? <><br />{m.remarks}</> : null}</>)}>
                                <i style={{ background: SESSION_COLOUR[m.forenoonStatus] ?? '#ddd' }} /><i style={{ background: SESSION_COLOUR[m.afternoonStatus] ?? '#ddd' }} />
                              </span>
                            ) : <span className="att-tl-cell empty" title="not marked (not joined yet / not in class)" />}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/** "Class 4 - B (2026-27)" -> { cls: 'Class 4', sec: 'B', year: '2026-27' } */
function parseCs(row) {
  const m = /^(.*?)\s*-\s*([^\s(]+)\s*(?:\((.+)\))?\s*$/.exec(row.classSectionName ?? '');
  return { id: String(row.classSectionAllotmentId), name: row.classSectionName, cls: m ? m[1] : row.classSectionName, sec: m ? m[2] : '', year: m?.[3] ?? '' };
}
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

export default function Attendance({ rights }) {
  const { session } = useAuth();
  const isTeacher = session.user.role === 'Teacher';
  const [classes, setClasses] = useState(null); // only the classes this user may take attendance for
  const [year, setYear] = useState('');
  const [cls, setCls] = useState('');
  const [sec, setSec] = useState('');
  const [part, setPart] = useState(new Date().getHours() < 12 ? 'fn' : 'an');
  const [date, setDate] = useState(today());
  const [tab, setTab] = useState('mark');

  useEffect(() => {
    api.get('/attendance/classes').then((r) => {
      const rows = r.data.map(parseCs);
      setClasses(rows);
      const years = [...new Set(rows.map((x) => x.year))].sort().reverse();
      const start = String(new Date().getMonth() >= 5 ? new Date().getFullYear() : new Date().getFullYear() - 1);
      const y = years.find((v) => v.startsWith(start)) ?? years[0] ?? '';
      setYear(y);
      const first = rows.filter((x) => x.year === y).sort((a, b) => natural(a.cls, b.cls) || natural(a.sec, b.sec))[0];
      if (first) { setCls(first.cls); setSec(first.sec); }
    }).catch(() => setClasses([]));
  }, []);

  const all = classes ?? [];
  const years = [...new Set(all.map((x) => x.year))].sort().reverse();
  const inYear = all.filter((x) => x.year === year);
  const classNames = [...new Set(inYear.map((x) => x.cls))].sort(natural);
  const sections = inYear.filter((x) => x.cls === cls).map((x) => x.sec).sort(natural);
  const current = inYear.find((x) => x.cls === cls && x.sec === sec);
  const csId = current?.id ?? '';
  const pickClass = (c) => { setCls(c); const s = inYear.filter((x) => x.cls === c).map((x) => x.sec).sort(natural); setSec(s.includes(sec) ? sec : s[0] ?? ''); };
  const pickYear = (y) => { setYear(y); const first = all.filter((x) => x.year === y).sort((a, b) => natural(a.cls, b.cls) || natural(a.sec, b.sec))[0]; setCls(first?.cls ?? ''); setSec(first?.sec ?? ''); };

  return (
    <div className="smk">
      <div className="page-head">
        <h2>Student Attendance</h2>
        <div className="spacer" />
        <div className="segmented">
          <button className={tab === 'mark' ? 'on' : ''} onClick={() => setTab('mark')}>Mark attendance</button>
          <button className={tab === 'report' ? 'on' : ''} onClick={() => setTab('report')}>Report</button>
          <button className={tab === 'month' ? 'on' : ''} onClick={() => setTab('month')}>Monthly register</button>
        </div>
      </div>
      {classes?.length === 0 && (
        <div className="alert info">
          {isTeacher
            ? 'You have no classes yet. Ask the admin to make you a class teacher (Class-Section Allotment) or give you periods in the Timetable.'
            : 'No class-sections yet. Create them in Class-Section Allotment.'}
        </div>
      )}

      {all.length > 0 && (
        <section className="smk-steps">
          <div className="smk-step">
            <span className="smk-step-no">1</span>
            <div className="smk-step-body">
              <div className="smk-step-head"><b>Class</b>
                {years.length > 1 && <select value={year} onChange={(e) => pickYear(e.target.value)} aria-label="Academic year">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>}
              </div>
              <div className="smk-chips">{classNames.map((c) => <button key={c} type="button" className={`chip ${c === cls ? 'on' : ''}`} onClick={() => pickClass(c)}>{c}</button>)}</div>
            </div>
          </div>
          <div className="smk-step">
            <span className="smk-step-no">2</span>
            <div className="smk-step-body">
              <div className="smk-step-head"><b>Section</b></div>
              <div className="smk-chips">{sections.map((s) => <button key={s} type="button" className={`chip smk-sec ${s === sec ? 'on' : ''}`} onClick={() => setSec(s)}>{s}</button>)}</div>
            </div>
          </div>
          {tab === 'mark' && (
            <div className="smk-step">
              <span className="smk-step-no">3</span>
              <div className="smk-step-body">
                <div className="smk-step-head"><b>Session</b>
                  <label className="smk-date">Date <DateInput value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
                </div>
                <div className="smk-sessions" role="radiogroup" aria-label="Session">
                  <button type="button" role="radio" aria-checked={part === 'fn'} className={part === 'fn' ? 'on' : ''} onClick={() => setPart('fn')}><span aria-hidden="true">🌅</span><b>Forenoon</b><small>FN</small></button>
                  <button type="button" role="radio" aria-checked={part === 'an'} className={part === 'an' ? 'on' : ''} onClick={() => setPart('an')}><span aria-hidden="true">🌇</span><b>Afternoon</b><small>AN</small></button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
      {isTeacher && all.length > 0 && <p className="muted small">Showing the classes you are class teacher of, teach in the timetable, or substitute in today.</p>}

      {csId && (tab === 'mark'
        ? <MarkAttendance key={`${csId}-${date}`} csId={csId} session={part} date={date} canEdit={rights.canEdit} title={`${cls} - ${sec}`} />
        : tab === 'month'
          ? <AttendanceMonthly key={csId} csId={csId} className={current?.name} />
          : <AttendanceReport key={csId} csId={csId} />)}
    </div>
  );
}