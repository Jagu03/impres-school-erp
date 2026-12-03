import { useEffect, useMemo, useState } from 'react';
import { EditBtn } from '../components/ui.jsx';
import { fmtDate, fmtTimeRange, isoDate } from '../format.js';

/*
 * Test Date Scheduling list (the MasterPage form still adds / edits a paper).
 *   test chips  -> one test at a time (or all)
 *   tiles       -> papers, upcoming, today, marks open / submitted / verified
 *   Date-wise   -> exam timetable: one block per date, papers in time order
 *   Class-wise  -> class-section x date grid, like the timetable printed for notice boards
 * Clashes the server would refuse are blocked on save; here we also point out a class with two papers on one day.
 */
const COLORS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5', '#be185d'];
const colorFor = (name = '') => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const day = (v) => String(v ?? '').slice(0, 10);
const dow = (iso) => DOW[new Date(`${iso}T00:00:00`).getDay()];
const num = (v) => (v == null || v === '' ? '' : String(Number(v)));
const MARK = { Open: 'Marks open', Submitted: 'Marks submitted', Verified: 'Marks verified' };

export function TestScheduleBoard({ rows, allRows, loaded, rights, onEdit, retest = false }) {
  const todayIso = isoDate();
  const tests = useMemo(() => {
    const m = new Map();
    for (const r of allRows) {
      const t = m.get(r.testId) ?? { testId: r.testId, testName: r.testName, testType: r.testType, n: 0, first: day(r.testDate), last: day(r.testDate) };
      t.n += 1;
      if (day(r.testDate) < t.first) t.first = day(r.testDate);
      if (day(r.testDate) > t.last) t.last = day(r.testDate);
      m.set(r.testId, t);
    }
    return [...m.values()].sort((a, b) => a.first.localeCompare(b.first));
  }, [allRows]);

  // start on the test that is running now or comes next; else the latest one
  const [testId, setTestId] = useState(null);
  useEffect(() => {
    if (testId !== null || !tests.length) return;
    const now = tests.find((t) => t.last >= todayIso) ?? tests[tests.length - 1];
    setTestId(now.testId);
  }, [tests, testId, todayIso]);

  const [view, setView] = useState('date');
  const [cls, setCls] = useState('');
  const [mark, setMark] = useState('');
  const [when, setWhen] = useState('');   // tile filter: upcoming | today

  const inTest = useMemo(() => rows.filter((r) => testId === 'all' || testId === null || r.testId === testId), [rows, testId]);
  const classes = useMemo(() => [...new Map(inTest.map((r) => [r.classSectionAllotmentId, r.classSectionName])).entries()]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true })), [inTest]);
  const list = useMemo(() => inTest
    .filter((r) => (!cls || String(r.classSectionAllotmentId) === cls) && (!mark || r.markStatus === mark)
      && (!when || (when === 'today' ? day(r.testDate) === todayIso : day(r.testDate) > todayIso)))
    .sort((a, b) => `${day(a.testDate)} ${a.startTime}`.localeCompare(`${day(b.testDate)} ${b.startTime}`)
      || String(a.classSectionName).localeCompare(String(b.classSectionName), undefined, { numeric: true })), [inTest, cls, mark, when, todayIso]);

  // a class with more than one paper on the same day
  const doubles = useMemo(() => {
    const c = new Map();
    inTest.filter((r) => r.isActive !== false).forEach((r) => { const k = `${r.classSectionAllotmentId}|${day(r.testDate)}`; c.set(k, (c.get(k) ?? 0) + 1); });
    return c;
  }, [inTest]);
  const isDouble = (r) => (doubles.get(`${r.classSectionAllotmentId}|${day(r.testDate)}`) ?? 0) > 1;

  const stats = useMemo(() => ({
    papers: inTest.length,
    upcoming: inTest.filter((r) => day(r.testDate) > todayIso).length,
    today: inTest.filter((r) => day(r.testDate) === todayIso).length,
    Open: inTest.filter((r) => r.markStatus === 'Open').length,
    Submitted: inTest.filter((r) => r.markStatus === 'Submitted').length,
    Verified: inTest.filter((r) => r.markStatus === 'Verified').length,
  }), [inTest, todayIso]);

  const byDate = useMemo(() => {
    const m = new Map();
    list.forEach((r) => { const d = day(r.testDate); if (!m.has(d)) m.set(d, []); m.get(d).push(r); });
    return [...m.entries()];
  }, [list]);
  const dates = byDate.map(([d]) => d);
  const test = tests.find((t) => t.testId === testId);

  const Paper = ({ r, compact = false }) => (
    <div className={`ts-paper ${r.isActive === false ? 'off' : ''} ${compact ? 'compact' : ''}`} style={{ '--tc': colorFor(r.subjectName) }}>
      <div className="ts-paper-top">
        <span className="ts-time">{fmtTimeRange(r.startTime, r.endTime)}</span>
        <span className={`ts-mark m-${String(r.markStatus).toLowerCase()}`}>{MARK[r.markStatus] ?? r.markStatus}</span>
      </div>
      <b className="ts-subject">{r.subjectName}</b>
      <div className="ts-class">{r.classSectionName}{testId === 'all' && <span className="muted"> · {r.testName}</span>}</div>
      {!compact && (
        <div className="ts-facts">
          <span title="Room">🏫 {r.roomNo || 'No room'}</span>
          <span title="Invigilator">👤 {r.invigilatorName || 'No invigilator'}</span>
          <span title="Max / pass marks">📝 {num(r.maxMarks)} / pass {num(r.passMarks)}</span>
          {r.studentCount != null && <span title="Students">👥 {r.studentCount}</span>}
        </div>
      )}
      {retest && !compact && r.parentPaper && <div className="ts-parent" title={r.parentPaper}>Re-test of {r.parentPaper}</div>}
      {!compact && r.syllabus && <div className="ts-syllabus" title={r.syllabus}>Portions: {r.syllabus}</div>}
      {isDouble(r) && <div className="ts-warn">Two papers for this class on the same day</div>}
      {r.isActive === false && <span className="tag">inactive</span>}
      {rights.canEdit && <EditBtn onClick={() => onEdit(r)} />}
    </div>
  );

  if (!loaded) return <div className="card muted">Loading…</div>;
  if (!allRows.length) return <div className="card muted">{retest ? 'No re-tests yet. Press Add and pick a paper whose marks are submitted; only the students who failed or were absent sit the re-test.' : 'No papers scheduled yet. Create a test in Test Creation, then press Add to schedule each subject paper.'}</div>;

  return (
    <div className="ts">
      <div className="ts-tests">
        {tests.map((t) => (
          <button key={t.testId} type="button" className={`ts-test ${testId === t.testId ? 'on' : ''} ${t.last < todayIso ? 'past' : t.first <= todayIso ? 'now' : ''}`}
            onClick={() => setTestId(t.testId)}>
            <b>{t.testName}</b>
            <span>{t.testType} · {t.n} paper{t.n > 1 ? 's' : ''}</span>
            <span>{fmtDate(t.first)}{t.last !== t.first && ` – ${fmtDate(t.last)}`}</span>
          </button>
        ))}
        {tests.length > 1 && <button type="button" className={`ts-test ${testId === 'all' ? 'on' : ''}`} onClick={() => setTestId('all')}><b>All tests</b><span>{allRows.length} papers</span></button>}
      </div>

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${!when && !mark ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => { setWhen(''); setMark(''); }} aria-pressed={!when && !mark}><b>{stats.papers}</b><span>{retest ? 'Re-tests' : 'Papers'}{test ? ` in ${test.testName}` : ''}</span></button>
        <button type="button" className={`hw-tile ${when === 'upcoming' ? 'on' : ''}`} style={{ '--c': '#0f8b8d' }} onClick={() => setWhen(when === 'upcoming' ? '' : 'upcoming')} aria-pressed={when === 'upcoming'}><b>{stats.upcoming}</b><span>Upcoming</span></button>
        <button type="button" className={`hw-tile ${when === 'today' ? 'on' : ''}`} style={{ '--c': '#c2410c' }} onClick={() => setWhen(when === 'today' ? '' : 'today')} aria-pressed={when === 'today'}><b>{stats.today}</b><span>Today</span></button>
        {[['Open', '#64748b'], ['Submitted', '#b7791f'], ['Verified', '#1f8a4c']].map(([k, c]) => (
          <button key={k} type="button" className={`hw-tile ${mark === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setMark(mark === k ? '' : k)} aria-pressed={mark === k}>
            <b>{stats[k]}</b><span>{MARK[k]}</span>
          </button>
        ))}
      </div>

      <div className="hw-toolbar">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class-section">
          <option value="">All classes</option>
          {classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        {mark && <button type="button" className="chip on" onClick={() => setMark('')}>{MARK[mark]} ×</button>}
        {when && <button type="button" className="chip on" onClick={() => setWhen('')}>{when === 'today' ? 'Today' : 'Upcoming'} ×</button>}
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'date' ? 'on' : ''} onClick={() => setView('date')}>Date-wise</button>
          <button type="button" className={view === 'class' ? 'on' : ''} onClick={() => setView('class')}>Class × date</button>
        </div>
      </div>

      {list.length === 0 && <div className="card muted">{when === 'today' ? 'No paper is scheduled for today in this test.' : when === 'upcoming' ? 'No upcoming paper in this test.' : 'No papers match.'}</div>}

      {view === 'date' && byDate.map(([d, papers]) => (
        <section key={d} className={`ts-day ${d === todayIso ? 'today' : d < todayIso ? 'past' : ''}`}>
          <header className="ts-day-head">
            <div className="ts-cal"><b>{d.slice(8, 10)}</b><span>{new Date(`${d}T00:00:00`).toLocaleString('en', { month: 'short' })}</span></div>
            <div>
              <b>{dow(d)}, {fmtDate(d)}</b>
              <div className="muted small">{papers.length} paper{papers.length > 1 ? 's' : ''} · {new Set(papers.map((p) => p.classSectionAllotmentId)).size} class{new Set(papers.map((p) => p.classSectionAllotmentId)).size > 1 ? 'es' : ''}</div>
            </div>
            {d === todayIso && <span className="tag ok">Today</span>}
            {d < todayIso && <span className="tag">Done</span>}
          </header>
          <div className="ts-papers">{papers.map((r) => <Paper key={r.testScheduleId} r={r} />)}</div>
        </section>
      ))}

      {view === 'class' && list.length > 0 && (
        <div className="card table-card">
          <div className="table-wrap">
            <table className="grid ts-matrix">
              <thead>
                <tr>
                  <th>Class</th>
                  {dates.map((d) => <th key={d} className={d === todayIso ? 'today' : ''}>{dow(d).slice(0, 3)}<div>{fmtDate(d)}</div></th>)}
                </tr>
              </thead>
              <tbody>
                {classes.filter(([id]) => !cls || String(id) === cls).map(([id, name]) => (
                  <tr key={id}>
                    <th>{name}</th>
                    {dates.map((d) => {
                      const ps = list.filter((r) => r.classSectionAllotmentId === id && day(r.testDate) === d);
                      return <td key={d} className={d === todayIso ? 'today' : ''}>{ps.map((r) => <Paper key={r.testScheduleId} r={r} compact />)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

const hm = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Form checks before saving (the server checks the same and more). */
export function testScheduleCheck(values, others) {
  const errs = {};
  const s = hm(values.startTime); const e = hm(values.endTime);
  if (s != null && e != null && e <= s) errs.endTime = 'End time must be after the start time.';
  else if (s != null && e != null && e - s > 240) errs.endTime = 'A paper cannot be longer than 4 hours.';
  if (values.maxMarks !== '' && values.maxMarks != null && values.passMarks !== '' && values.passMarks != null && Number(values.passMarks) > Number(values.maxMarks)) {
    errs.passMarks = 'Pass marks cannot be more than the max marks.';
  }
  if (values.isActive === false || s == null || e == null || !values.testDate) return errs;
  const same = others.filter((o) => o.isActive !== false && day(o.testDate) === day(values.testDate)
    && hm(o.startTime) < e && hm(o.endTime) > s);
  const room = values.roomId && same.find((o) => String(o.roomId) === String(values.roomId));
  if (room) errs.roomId = `Room ${room.roomNo} is already used at that time (${room.classSectionName} ${room.subjectName}, ${fmtTimeRange(room.startTime, room.endTime)}).`;
  const inv = values.invigilatorStaffId && same.find((o) => String(o.invigilatorStaffId) === String(values.invigilatorStaffId));
  if (inv) errs.invigilatorStaffId = `${inv.invigilatorName} is already invigilating ${inv.classSectionName} ${inv.subjectName} at that time.`;
  const paper = values.teacherSubjectAllotmentId && same.find((o) => String(o.teacherSubjectAllotmentId) === String(values.teacherSubjectAllotmentId));
  if (paper) errs.teacherSubjectAllotmentId = `This class already has ${paper.subjectName} at that time.`;
  return errs;
}

/** Re-Test Scheduling list: the same board, with the original paper on each card. */
export const RetestBoard = (props) => <TestScheduleBoard {...props} retest />;
