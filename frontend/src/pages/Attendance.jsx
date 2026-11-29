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
/** Session marks. O = On Duty: away for the school (another school's function, a competition): counts as present. */
const SESSION_STATUSES = [['P', 'Present', 'P'], ['A', 'Absent', 'A'], ['L', 'Leave', 'L'], ['O', 'On duty', 'OD']];
const PRESENT = new Set(['P', 'O']);
const dayValue = (m) => (PRESENT.has(m.fn) ? 0.5 : 0) + (PRESENT.has(m.an) ? 0.5 : 0);
const fmtValue = (v) => (v === 1 ? '1' : v === 0.5 ? '½' : '0');
const weekday = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' });

/**
 * Day-wise attendance in two sessions: FN (forenoon) and AN (afternoon). Present (or on duty) in one session = 0.5 day.
 * Days marked as Holiday / Exam Holiday in the calendar (for every class or this class) take no attendance.
 */
function MarkAttendance({ csId, canEdit }) {
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});   // studentId -> { fn, an, remarks }
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    if (!csId || !date) return;
    setError('');
    setData(null);     // never show the previous day's grid or holiday under the new date
    api.get(`/attendance/${csId}`, { params: { date } }).then((r) => {
      setData(r.data);
      // unmarked students default to Present in both sessions
      setMarks(Object.fromEntries(r.data.students.map((s) => [s.studentId, {
        fn: s.forenoonStatus ?? (['Full', 'FN'].includes(s.leaveSession) ? 'L' : 'P'), an: s.afternoonStatus ?? (['Full', 'AN'].includes(s.leaveSession) ? 'L' : 'P'),
        remarks: s.remarks ?? (s.leaveSession && !s.attendanceStatus ? 'Approved leave' : ''),
      }])));
    }).catch((e) => setError(errorText(e)));
  }, [csId, date]);
  useEffect(() => { setNotice(''); load(); }, [load]);

  const counts = useMemo(() => {
    const c = { fn: { P: 0, A: 0, L: 0, O: 0 }, an: { P: 0, A: 0, L: 0, O: 0 }, full: 0, half: 0, none: 0, days: 0, od: 0 };
    Object.values(marks).forEach((m) => {
      c.fn[m.fn] += 1; c.an[m.an] += 1;
      if (m.fn === 'O' || m.an === 'O') c.od += 1;
      const v = dayValue(m); c.days += v;
      if (v === 1) c.full += 1; else if (v === 0.5) c.half += 1; else c.none += 1;
    });
    return c;
  }, [marks]);

  const setAll = (session, value) => setMarks(Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, session === 'both' ? { ...m, fn: value, an: value } : { ...m, [session]: value }])));
  const copyFnToAn = () => setMarks(Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, { ...m, an: m.fn }])));
  const setOne = (id, patch) => setMarks({ ...marks, [id]: { ...marks[id], ...patch } });

  /* ---------- bulk marking ---------- */
  const [sel, setSel] = useState(new Set());
  const [bulk, setBulk] = useState({ tab: 'selected', status: 'A', session: 'both', remark: '', rolls: '', othersPresent: true, from: today(), to: today() });
  const [bulkMsg, setBulkMsg] = useState(null);       // { kind, text }
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => { setSel(new Set()); setBulkMsg(null); }, [csId, date]);
  const setB = (k, v) => setBulk((b) => ({ ...b, [k]: v }));
  const patchFor = (status, session, remark) => {
    const p = session === 'both' ? { fn: status, an: status } : { [session]: status };
    return remark.trim() ? { ...p, remarks: remark.trim() } : p;
  };
  const statusName = (k) => SESSION_STATUSES.find(([s]) => s === k)?.[1] ?? k;
  const sessionName = (s) => (s === 'both' ? 'the whole day' : s === 'fn' ? 'the forenoon' : 'the afternoon');

  /** "3, 7, 12-15" -> roll numbers; unknown ones are reported. */
  function parseRolls(text) {
    const out = new Set();
    for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
      const m = /^(\d+)\s*-\s*(\d+)$/.exec(part);
      if (m) { const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y); for (let i = a; i <= Math.min(b, a + 200); i += 1) out.add(i); }
      else if (/^\d+$/.test(part)) out.add(Number(part));
      else return { error: `"${part}" is not a roll number. Use numbers like 3, 7, 12-15.` };
    }
    return { rolls: [...out] };
  }

  function applySelected() {
    if (!sel.size) { setBulkMsg({ kind: 'error', text: 'Tick the students first (the boxes at the left of the list).' }); return; }
    const p = patchFor(bulk.status, bulk.session, bulk.remark);
    setMarks(Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, sel.has(Number(k)) ? { ...m, ...p } : m])));
    setBulkMsg({ kind: 'ok', text: `${sel.size} student${sel.size > 1 ? 's' : ''} set to ${statusName(bulk.status)} for ${sessionName(bulk.session)}. Press Save attendance to keep it.` });
  }

  function applyRolls() {
    const r = parseRolls(bulk.rolls);
    if (r.error) { setBulkMsg({ kind: 'error', text: r.error }); return; }
    if (!r.rolls.length) { setBulkMsg({ kind: 'error', text: 'Type the roll numbers, e.g. 3, 7, 12-15.' }); return; }
    const byRoll = new Map(data.students.map((s) => [Number(s.rollNo), s.studentId]));
    const hit = new Set(r.rolls.filter((n) => byRoll.has(n)).map((n) => byRoll.get(n)));
    const missing = r.rolls.filter((n) => !byRoll.has(n));
    const p = patchFor(bulk.status, bulk.session, bulk.remark);
    setMarks(Object.fromEntries(Object.entries(marks).map(([k, m]) => {
      if (hit.has(Number(k))) return [k, { ...m, ...p }];
      return [k, bulk.othersPresent ? { ...m, ...(bulk.session === 'both' ? { fn: 'P', an: 'P' } : { [bulk.session]: 'P' }) } : m];
    })));
    setSel(hit);
    setBulkMsg({ kind: missing.length ? 'warn' : 'ok',
      text: `${hit.size} student${hit.size === 1 ? '' : 's'} marked ${statusName(bulk.status)} for ${sessionName(bulk.session)}${bulk.othersPresent ? ', everyone else Present' : ''}.`
        + `${missing.length ? ` No student with roll ${missing.join(', ')}.` : ''} Press Save attendance to keep it.` });
  }

  /** Saves the same mark for the ticked students on every school day from → to (Sundays and holidays are skipped). */
  async function applyRange() {
    if (!sel.size) { setBulkMsg({ kind: 'error', text: 'Tick the students first (the boxes at the left of the list).' }); return; }
    if (!bulk.from || !bulk.to || bulk.to < bulk.from) { setBulkMsg({ kind: 'error', text: "Pick the dates: 'To' must be on or after 'From'." }); return; }
    if (bulk.to > today()) { setBulkMsg({ kind: 'error', text: 'Attendance cannot be marked for future dates.' }); return; }
    const dates = [];
    for (let d = new Date(`${bulk.from}T00:00:00`); isoDate(d) <= bulk.to; d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) dates.push(isoDate(d));
    if (dates.length > 31) { setBulkMsg({ kind: 'error', text: 'Pick at most one month at a time.' }); return; }
    if ((bulk.status === 'L' || bulk.status === 'O') && !bulk.remark.trim()) { setBulkMsg({ kind: 'error', text: `Write the reason (${bulk.status === 'O' ? 'where the students went' : 'why they are on leave'}).` }); return; }
    setBulkBusy(true); setBulkMsg(null);
    const ids = [...sel];
    const done = []; const skipped = [];
    for (const d of dates) {
      try {
        // only these students are sent: the others' marks on that day are not touched
        const day = await api.get(`/attendance/${csId}`, { params: { date: d } });
        if (day.data.holiday) { skipped.push(`${fmtDate(d)} (${day.data.holiday})`); continue; }
        const body = ids.map((id) => {
          const cur = day.data.students.find((s) => s.studentId === id) ?? {};
          const fn = bulk.session === 'an' ? (cur.forenoonStatus ?? 'P') : bulk.status;
          const an = bulk.session === 'fn' ? (cur.afternoonStatus ?? 'P') : bulk.status;
          return { StudentId: id, ForenoonStatus: fn, AfternoonStatus: an, Remarks: bulk.remark.trim() || cur.remarks || null };
        });
        await api.put(`/attendance/${csId}`, body, { params: { date: d } });
        done.push(d);
      } catch (err) { skipped.push(`${fmtDate(d)} (${errorText(err)})`); }
    }
    setBulkBusy(false);
    setBulkMsg({ kind: skipped.length ? 'warn' : 'ok',
      text: `Saved ${statusName(bulk.status)} for ${sessionName(bulk.session)} for ${ids.length} student${ids.length > 1 ? 's' : ''} on ${done.length} day${done.length === 1 ? '' : 's'}.`
        + `${skipped.length ? ` Skipped: ${skipped.join('; ')}.` : ''}` });
    load();
  }

  async function save() {
    setError(''); setNotice('');
    try {
      // SchoolAcad.MergeStudentAttendance reads this with OPENJSON, whose paths are case-sensitive
      const body = Object.entries(marks).map(([studentId, m]) => ({
        StudentId: Number(studentId), ForenoonStatus: m.fn, AfternoonStatus: m.an, Remarks: m.remarks?.trim() || null,
      }));
      const { data: res } = await api.put(`/attendance/${csId}`, body, { params: { date } });
      setNotice(`${res.message} ${counts.full} full day, ${counts.half} half day, ${counts.none} absent / leave${counts.od ? `, ${counts.od} on duty` : ''} — ${counts.days} of ${body.length} days present.`);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const future = date > today();
  const closed = !!data?.holiday;      // holiday / exam holiday: nothing to mark
  const editable = canEdit && !closed;
  const pick = (s, session) => (
    <div className="status-pick" role="radiogroup" aria-label={`${session === 'fn' ? 'Forenoon' : 'Afternoon'} attendance for ${s.studentName}`}>
      {SESSION_STATUSES.map(([k, label, short]) => (
        <button key={k} type="button" title={`${session === 'fn' ? 'FN' : 'AN'}: ${label}`} disabled={!editable} aria-pressed={marks[s.studentId]?.[session] === k}
          className={`${marks[s.studentId]?.[session] === k ? `on s-${k}` : ''} ${k === 'O' ? 'od' : ''}`}
          onClick={() => setOne(s.studentId, { [session]: k })}>{short}</button>
      ))}
    </div>
  );

  return (
    <>
      <div className="page-head">
        <label className="inline">Date <DateInput value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        {date && <span className="muted small">{weekday(date)}</span>}
        {data?.marked && <span className="tag ok">Marked</span>}
        <div className="spacer" />
        {editable && data?.students.length > 0 && (
          <>
            <button className="btn" onClick={() => setAll('both', 'P')}>All present</button>
            <button className="btn" onClick={copyFnToAn} title="Afternoon = forenoon for every student">AN same as FN</button>
            <button className="btn primary" onClick={save} disabled={future}>{data.marked ? 'Update attendance' : 'Save attendance'}</button>
          </>
        )}
      </div>
      <Flash error={error} notice={notice} />
      {closed && (
        <div className="holiday-banner" style={{ '--hc': data.holidayColor || '#be123c' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4" /></svg>
          <div>
            <b>{data.holidayCategory ?? 'Holiday'}: {data.holiday}</b>
            <div className="small">No attendance is taken on {fmtDate(date)} for this class. The day is left out of every attendance percentage.
              {data.holidayCategory?.toLowerCase().includes('exam') && ' Students are on study leave for the examination.'}</div>
          </div>
        </div>
      )}
      {!closed && data?.isSunday && <div className="alert info">{fmtDate(date)} is a Sunday.</div>}

      {data && !closed && data.students.length > 0 && (
        <div className="att-summary">
          <span className="att-session">FN</span>
          {SESSION_STATUSES.map(([k, label]) => <span key={`fn${k}`} className={`pill s-${k}`}>{label}: {counts.fn[k]}</span>)}
          <span className="att-session">AN</span>
          {SESSION_STATUSES.map(([k, label]) => <span key={`an${k}`} className={`pill s-${k}`}>{label}: {counts.an[k]}</span>)}
          <span className="muted">Day total <b>{counts.days}</b> / {data.students.length} · {counts.full} full · {counts.half} half</span>
        </div>
      )}

      {editable && data?.students.length > 0 && (
        <section className="card ab">
          <div className="ab-head">
            <b>⚡ Bulk attendance</b>
            <div className="ab-tabs" role="tablist">
              {[['selected', `Ticked students (${sel.size})`], ['rolls', 'By roll numbers'], ['range', 'Several days']].map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={bulk.tab === k} className={`chip ${bulk.tab === k ? 'on' : ''}`} onClick={() => { setB('tab', k); setBulkMsg(null); }}>{label}</button>
              ))}
            </div>
            <details className="ab-help">
              <summary>How does it work?</summary>
              <ol>
                <li><b>Ticked students</b>: tick students in the list (or the top box for everyone), choose a mark and the session, press <i>Apply</i>, then <i>Save attendance</i>.</li>
                <li><b>By roll numbers</b>: type only the absentees, e.g. <code>3, 7, 12-15</code>. They get the mark you choose; with “everyone else present” the rest of the class is marked present. Then <i>Save attendance</i>.</li>
                <li><b>Several days</b>: for ticked students away for more than a day (sports meet, medical leave, tour). Pick From and To; it is saved straight away for every school day in between. Sundays and calendar holidays are skipped; the other students' marks are not touched.</li>
                <li>Remarks are copied to every student you apply them to. Leave and On duty need a reason when saved for several days.</li>
              </ol>
            </details>
          </div>

          <div className="ab-body">
            {bulk.tab === 'rolls' && (
              <label className="ab-rolls">Roll numbers
                <input value={bulk.rolls} onChange={(e) => setB('rolls', e.target.value)} placeholder="e.g. 3, 7, 12-15" inputMode="numeric"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyRolls(); } }} />
              </label>
            )}
            {bulk.tab === 'range' && <>
              <label>From<DateInput value={bulk.from} max={today()} onChange={(e) => setB('from', e.target.value)} /></label>
              <label>To<DateInput value={bulk.to} max={today()} onChange={(e) => setB('to', e.target.value)} /></label>
            </>}
            <div className="ab-field">
              <span>Mark as</span>
              <div className="status-pick ab-pick" role="radiogroup" aria-label="Mark as">
                {SESSION_STATUSES.map(([k, label, short]) => (
                  <button key={k} type="button" aria-pressed={bulk.status === k} title={label} className={`${bulk.status === k ? `on s-${k}` : ''} ${k === 'O' ? 'od' : ''}`} onClick={() => setB('status', k)}>{short}</button>
                ))}
              </div>
            </div>
            <label>Session
              <select value={bulk.session} onChange={(e) => setB('session', e.target.value)}>
                <option value="both">Whole day (FN + AN)</option>
                <option value="fn">Forenoon only</option>
                <option value="an">Afternoon only</option>
              </select>
            </label>
            <label className="ab-remark">Remarks (optional)
              <input maxLength={500} value={bulk.remark} onChange={(e) => setB('remark', e.target.value)}
                placeholder={bulk.status === 'O' ? 'e.g. Zonal sports meet' : bulk.status === 'L' ? 'e.g. Fever, leave letter received' : ''} />
            </label>
            {bulk.tab === 'rolls' && (
              <label className="ab-check"><input type="checkbox" checked={bulk.othersPresent} onChange={(e) => setB('othersPresent', e.target.checked)} /> Everyone else present</label>
            )}
            <div className="ab-go">
              {bulk.tab === 'selected' && <button type="button" className="btn primary" onClick={applySelected} disabled={!sel.size}>Apply to {sel.size || 'ticked'} student{sel.size === 1 ? '' : 's'}</button>}
              {bulk.tab === 'rolls' && <button type="button" className="btn primary" onClick={applyRolls}>Apply</button>}
              {bulk.tab === 'range' && <button type="button" className="btn primary" onClick={applyRange} disabled={bulkBusy || !sel.size}>{bulkBusy ? 'Saving…' : `Save for ${sel.size || 'ticked'} student${sel.size === 1 ? '' : 's'}`}</button>}
            </div>
          </div>
          {bulkMsg && <div className={`alert ${bulkMsg.kind === 'error' ? 'error' : bulkMsg.kind === 'warn' ? 'info' : 'success'} small ab-msg`}>{bulkMsg.text}</div>}
        </section>
      )}

      {!closed && (
        <div className="card table-wrap">
          <table className="att-table">
            <thead>
              <tr>
                {editable && (
                  <th className="ab-tick">
                    <input type="checkbox" aria-label="Tick every student" checked={data?.students.length > 0 && sel.size === data.students.length}
                      onChange={(e) => setSel(e.target.checked ? new Set(data.students.map((s) => s.studentId)) : new Set())} />
                  </th>
                )}
                <th>Roll</th><th>Admission no</th><th>Student</th>
                <th className="center">Forenoon (FN)
                  {editable && <div className="att-col-actions"><button type="button" className="link-btn" onClick={() => setAll('fn', 'P')}>all P</button><button type="button" className="link-btn" onClick={() => setAll('fn', 'A')}>all A</button></div>}
                </th>
                <th className="center">Afternoon (AN)
                  {editable && <div className="att-col-actions"><button type="button" className="link-btn" onClick={() => setAll('an', 'P')}>all P</button><button type="button" className="link-btn" onClick={() => setAll('an', 'A')}>all A</button></div>}
                </th>
                <th className="center">Day</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {(data?.students ?? []).map((s) => {
                const m = marks[s.studentId];
                const v = m ? dayValue(m) : 0;
                const needsReason = m && (m.fn === 'O' || m.an === 'O' || m.fn === 'L' || m.an === 'L');
                return (
                  <tr key={s.studentId} className={`${m && (m.fn === 'O' || m.an === 'O') ? 'row-od' : ''} ${sel.has(s.studentId) ? 'row-ticked' : ''}`}>
                    {editable && (
                      <td className="ab-tick">
                        <input type="checkbox" aria-label={`Tick ${s.studentName}`} checked={sel.has(s.studentId)}
                          onChange={() => setSel((x) => { const n = new Set(x); if (n.has(s.studentId)) n.delete(s.studentId); else n.add(s.studentId); return n; })} />
                      </td>
                    )}
                    <td>{s.rollNo}</td><td>{s.admissionNo}</td><td>{s.studentName}</td>
                    <td className="center">{pick(s, 'fn')}</td>
                    <td className="center">{pick(s, 'an')}</td>
                    <td className="center"><span className={`day-val v${String(v).replace('.', '')}`}>{fmtValue(v)}</span></td>
                    <td className="att-remarks">
                      {editable ? (
                        <input value={m?.remarks ?? ''} maxLength={500} disabled={!m}
                          placeholder={needsReason ? (m.fn === 'O' || m.an === 'O' ? 'Where? e.g. Inter-school quiz at PSG' : 'Reason for leave') : ''}
                          onChange={(e) => setOne(s.studentId, { remarks: e.target.value })} aria-label={`Remarks for ${s.studentName}`} />
                      ) : <span className="muted small">{m?.remarks}</span>}
                    </td>
                  </tr>
                );
              })}
              {data && data.students.length === 0 && <tr><td colSpan={8}className="muted center">No students in this class-section.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <div className="att-legend muted small">
        <span><b className="leg s-P">P</b> Present</span><span><b className="leg s-A">A</b> Absent</span><span><b className="leg s-L">L</b> Leave</span>
        <span><b className="leg s-O">OD</b> On duty — away for the school (another school's function, competition, exhibition); counts as present</span>
        <span>Present or on duty in one session = ½ day, both = 1 day. Holidays and exam holidays (Calendar → Event Management) need no attendance.</span>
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

export default function Attendance({ rights }) {
  const { session } = useAuth();
  const isTeacher = session.user.role === 'Teacher';
  const [classes, setClasses] = useState(null); // only the classes this user may take attendance for
  const [csId, setCsId] = useState('');
  const [tab, setTab] = useState('mark');

  useEffect(() => {
    api.get('/attendance/classes').then((r) => {
      setClasses(r.data);
      if (r.data.length) setCsId(String(r.data[0].classSectionAllotmentId));
    }).catch(() => setClasses([]));
  }, []);

  return (
    <div>
      <div className="page-head">
        <h2>Student Attendance</h2>
        <select value={csId} onChange={(e) => setCsId(e.target.value)}>
          {(classes ?? []).map((o) => (
            <option key={o.classSectionAllotmentId} value={o.classSectionAllotmentId}>{o.classSectionName}</option>
          ))}
        </select>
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
      {isTeacher && classes?.length > 0 && (
        <p className="muted small">Showing the classes you are class teacher of, teach in the timetable, or substitute in today.</p>
      )}
      {csId && (tab === 'mark'
        ? <MarkAttendance key={csId} csId={csId} canEdit={rights.canEdit} />
        : tab === 'month'
          ? <AttendanceMonthly key={csId} csId={csId} className={(classes ?? []).find((c) => String(c.classSectionAllotmentId) === csId)?.classSectionName} />
          : <AttendanceReport key={csId} csId={csId} />)}
    </div>
  );
}
