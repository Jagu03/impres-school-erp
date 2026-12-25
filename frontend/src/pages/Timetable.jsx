import { iconFor } from '../icons.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { usePhone } from '../components/MobileNav.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { dayColour, typeColours } from '../components/ui.jsx';
import { fmtDate, fmtTimeRange } from '../format.js';

const roomText = (no, name) => (no ? `Room ${no}${name && name !== no ? ` · ${name}` : ''}` : '');

/**
 * Days × periods grid. cellFor(day, period) returns null, { title, subtitle, note } for one subject, or
 * { group, items: [{ title, subtitle, note }] } for an elective split (the class divides into parallel groups).
 */
export function WeekGrid({ days, periods, cellFor, onCellClick, selected }) {
  if (periods.length === 0) return <div className="card muted">No periods yet. Add them in Period Master first.</div>;
  return (
    <div className="card table-wrap">
      <table className="tt-grid">
        <thead>
          <tr>
            <th className="tt-period">Period</th>
            {days.map((d) => (
              <th key={d.day} className="tt-day" style={{ '--day': dayColour(d.day) }}>{d.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => {
            const [breakBg, breakFg] = p.isBreak ? typeColours(p.periodName) : [];
            return (
            <tr key={p.periodId} className={p.isBreak ? 'tt-break' : ''}>
              <td className="tt-period" style={p.isBreak ? { background: breakBg, color: breakFg } : undefined}>
                <b>{p.periodName}</b><div className="small tt-time">{fmtTimeRange(p.startTime, p.endTime)}</div>
              </td>
              {p.isBreak
                ? <td colSpan={days.length} className="center tt-break-cell" style={{ background: breakBg, color: breakFg }}>{iconFor(p.periodName) ?? '☕'} {p.periodName}</td>
                : days.map((d) => {
                  const c = cellFor(d.day, p);
                  const isSel = selected && selected.day === d.day && selected.periodId === p.periodId;
                  return (
                    <td key={d.day} style={{ '--day': dayColour(d.day) }}
                      className={`tt-cell ${onCellClick ? 'clickable' : ''} ${c ? 'filled' : ''} ${c?.items ? 'tt-split' : ''} ${isSel ? 'selected' : ''}`}
                      onClick={onCellClick ? () => onCellClick(d.day, p) : undefined}>
                      {c?.items ? (
                        <>
                          <div className="tt-split-head" title="The class splits: each student goes to the subject they chose">⇄ {c.group}</div>
                          {c.items.map((it) => (
                            <div key={it.title} className="tt-split-item">
                              <div className="tt-title">{it.title}</div>
                              {it.subtitle && <div className="small">{it.subtitle}</div>}
                              {it.note && <div className="muted small">{it.note}</div>}
                            </div>
                          ))}
                        </>
                      ) : c ? (
                        <>
                          <div className="tt-title">{c.title}</div>
                          {c.subtitle && <div className="small">{c.subtitle}</div>}
                          {c.note && <div className="muted small">{c.note}</div>}
                          {c.group && <div className="tt-group-tag">{c.group}</div>}
                        </>
                      ) : onCellClick ? <span className="muted small">+</span> : null}
                    </td>
                  );
                })}
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The same week on a phone: pick a day and see its periods as a list. The week table is kept for printing. */
function DayList({ days, periods, cellFor, ...rest }) {
  const today = new Date().getDay();   // 1 = Monday, as in the timetable
  const [picked, setPicked] = useState(null);
  const day = picked ?? (days.some((d) => d.day === today) ? today : days[0]?.day);
  if (!periods.length || !days.length) return <WeekGrid days={days} periods={periods} cellFor={cellFor} {...rest} />;
  return (
    <>
      <div className="card tt-phone">
        <div className="stu-daypick" role="tablist" aria-label="Day" style={{ gridTemplateColumns: `repeat(${days.length}, 1fr)` }}>
          {days.map((d) => (
            <button key={d.day} type="button" role="tab" aria-selected={day === d.day} aria-label={d.name} className={day === d.day ? 'on' : ''}
              style={{ '--dc': dayColour(d.day) }} onClick={() => setPicked(d.day)}>{d.name.slice(0, 3)}{d.day === today && <i>•</i>}</button>
          ))}
        </div>
        <div className="stu-today">
          {periods.map((p) => {
            const time = <small>{fmtTimeRange(p.startTime, p.endTime)}</small>;
            if (p.isBreak) return <div key={p.periodId} className="stu-period brk"><span className="stu-period-time">{time}</span><span className="stu-period-sub">{iconFor(p.periodName) ?? '☕'} {p.periodName}</span></div>;
            const c = cellFor(day, p);
            const items = c?.items ?? (c ? [c] : []);
            return (
              <div key={p.periodId} className="stu-period" style={{ '--dc': dayColour(day) }}>
                <span className="stu-period-time">{p.periodName}{time}</span>
                <span className="stu-period-sub">{c ? items.map((it) => it.title).join(' / ') : <span className="muted">Free</span>}</span>
                <span className="stu-period-staff">
                  {c?.group && <span className="tt-phone-line">⇄ {c.group}</span>}
                  {items.map((it) => <span key={it.title} className="tt-phone-line">{[c.items && it.title, it.subtitle, it.note].filter(Boolean).join(' · ')}</span>)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="tt-print-only"><WeekGrid days={days} periods={periods} cellFor={cellFor} {...rest} /></div>
    </>
  );
}

function MyTimetable() {
  const Grid = usePhone() ? DayList : WeekGrid;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/timetable/my').then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, []);
  if (error) return <div className="alert error">{error}</div>;
  if (!data) return null;
  return (
    <>
      <h3>{data.title}</h3>
      <Grid days={data.days} periods={data.periods}
        cellFor={(day, p) => {
          const c = data.cells.find((x) => x.dayOfWeek === day && x.periodId === p.periodId);
          return c ? { title: c.title, subtitle: c.subtitle, note: roomText(c.note, c.roomName), group: c.electiveGroupName } : null;
        }} />
      {data.cells.some((c) => c.electiveGroupName) && (
        <p className="muted small">Periods tagged with a group are elective periods: the class splits, and each student goes to the room of the subject they chose.</p>
      )}
    </>
  );
}

const mins = (t) => { const [h, m] = String(t ?? '0:0').split(':').map(Number); return h * 60 + m; };
const hoursText = (m) => (m ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : '0h');

/**
 * Details & hours: every period of the class as a list (day, time, subject, teacher, room, students) and the weekly
 * hours per subject compared with the periods per week declared in Class-Subject Allocation.
 */
function TimetableDetails({ data, className }) {
  const [day, setDay] = useState('');
  const periods = new Map(data.periods.map((p) => [p.periodId, p]));
  const rows = data.entries
    .map((e) => ({ ...e, period: periods.get(e.periodId), dayName: data.days.find((d) => d.day === e.dayOfWeek)?.name }))
    .filter((e) => e.period && (!day || String(e.dayOfWeek) === day))
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.period.periodNo - b.period.periodNo);
  const hours = data.hours ?? [];
  const totalMinutes = hours.reduce((a, h) => a + (h.scheduledMinutes ?? 0), 0);
  const declaredTotal = hours.reduce((a, h) => a + (h.declaredPeriods ?? 0), 0);
  const scheduledTotal = hours.reduce((a, h) => a + (h.scheduledPeriods ?? 0), 0);
  const teachingPeriodsPerWeek = data.periods.filter((p) => !p.isBreak).length * data.days.length;

  return (
    <>
      <div className="tt-sum">
        <div className="tt-sum-tile"><b>{hoursText(totalMinutes)}</b><span>teaching per week</span></div>
        <div className="tt-sum-tile"><b>{scheduledTotal}<small> / {teachingPeriodsPerWeek}</small></b><span>periods filled</span></div>
        <div className="tt-sum-tile"><b>{declaredTotal}</b><span>periods declared (Class-Subject Allocation)</span></div>
        <div className={`tt-sum-tile ${scheduledTotal === declaredTotal ? 'ok' : 'warn'}`}>
          <b>{scheduledTotal === declaredTotal ? 'Matches' : `${scheduledTotal - declaredTotal > 0 ? '+' : ''}${scheduledTotal - declaredTotal}`}</b>
          <span>scheduled vs declared</span>
        </div>
      </div>

      <div className="card table-wrap">
        <div className="grid-toolbar"><span className="title">Weekly hours by subject — {className}</span></div>
        <table>
          <thead>
            <tr><th>Subject</th><th>Teacher(s)</th><th className="center">Declared / week</th><th className="center">Scheduled</th><th className="center">Hours / week</th><th style={{ width: '22%' }}>Progress</th><th>Status</th></tr>
          </thead>
          <tbody>
            {hours.map((h) => {
              const diff = (h.scheduledPeriods ?? 0) - (h.declaredPeriods ?? 0);
              const pctDone = h.declaredPeriods ? Math.min(100, Math.round(((h.scheduledPeriods ?? 0) * 100) / h.declaredPeriods)) : 0;
              return (
                <tr key={h.classSubjectAllotmentId}>
                  <td><b>{h.subjectName}</b>{h.subjectCode && <span className="muted small"> · {h.subjectCode}</span>}</td>
                  <td className="small">{h.teachers || <span className="muted">no teacher allotted</span>}</td>
                  <td className="center">{h.declaredPeriods ?? '—'}</td>
                  <td className="center">{h.scheduledPeriods}</td>
                  <td className="center nowrap">{hoursText(h.scheduledMinutes)}</td>
                  <td><div className="tt-progress"><div style={{ width: `${pctDone}%` }} className={diff > 0 ? 'over' : diff < 0 ? 'short' : 'ok'} /></div></td>
                  <td>{h.declaredPeriods == null ? <span className="status">not declared</span>
                    : diff === 0 ? <span className="status s-ok">Matches</span>
                      : diff < 0 ? <span className="status s-warn">{-diff} short</span>
                        : <span className="status s-bad">{diff} extra</span>}</td>
                </tr>
              );
            })}
            {hours.length === 0 && <tr><td colSpan={7} className="muted center">No subjects are allocated to this class (Class-Subject Allocation).</td></tr>}
          </tbody>
          {hours.length > 0 && (
            <tfoot><tr><th>Total</th><th /><th className="center">{declaredTotal}</th><th className="center">{scheduledTotal}</th><th className="center">{hoursText(totalMinutes)}</th><th colSpan={2} /></tr></tfoot>
          )}
        </table>
      </div>

      <div className="card table-wrap">
        <div className="grid-toolbar">
          <span className="title">All periods</span>
          <span className="muted small">{rows.length} period{rows.length === 1 ? '' : 's'}</span>
          <div className="spacer" />
          <select value={day} onChange={(e) => setDay(e.target.value)} style={{ width: 'auto' }} aria-label="Day">
            <option value="">All days</option>
            {data.days.map((d) => <option key={d.day} value={d.day}>{d.name}</option>)}
          </select>
        </div>
        <table>
          <thead>
            <tr><th>Day</th><th>Period</th><th>From – To</th><th className="center">Hours</th><th>Class</th><th>Subject</th><th>Teacher</th><th>Room</th><th className="center">Students</th></tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const m = mins(e.period.endTime) - mins(e.period.startTime);
              return (
                <tr key={`${e.dayOfWeek}-${e.periodId}-${e.subjectId}`} style={{ '--day': dayColour(e.dayOfWeek) }} className="tt-detail-row">
                  <td><span className="day-pill">{e.dayName?.slice(0, 3)}</span></td>
                  <td>{e.period.periodName}</td>
                  <td className="nowrap">{fmtTimeRange(e.period.startTime, e.period.endTime)}</td>
                  <td className="center nowrap">{hoursText(m)}</td>
                  <td className="nowrap">{className.replace(/ \(.+\)$/, '')}</td>
                  <td><b>{e.subjectName}</b>{e.electiveGroupName && <div className="tt-group-tag">⇄ {e.electiveGroupName}</div>}</td>
                  <td>{e.staffName}</td>
                  <td>{e.roomNo ? <>{e.roomNo}{e.roomName && e.roomName !== e.roomNo && <span className="muted small"> · {e.roomName}</span>}</> : <span className="muted">—</span>}</td>
                  <td className="center"><span className="tt-count">{e.studentCount ?? 0}</span></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={9} className="muted center">No periods{day ? ' on this day' : ''} yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted small">Students: the whole class for a normal period; for an elective split only the students who chose that subject.
        Declared periods come from Class-Subject Allocation (Periods per week).</p>
    </>
  );
}

/** Editor state for the selected cell. mode 'single' | 'split'. */
function emptyPick(data, day, p, entries) {
  const first = entries[0];
  const split = entries.length > 0 && entries.every((e) => e.electiveGroupId);
  const groupId = split ? String(first.electiveGroupId) : '';
  return {
    day, dayName: data.days.find((d) => d.day === day).name, periodId: p.periodId, periodName: p.periodName,
    period: p,
    mode: split ? 'split' : 'single',
    teacherSubjectAllotmentId: !split && first ? first.teacherSubjectAllotmentId : '',
    roomId: !split && first ? first.roomId ?? '' : '',
    groupId,
    // subjectId -> { teacherSubjectAllotmentId, roomId }
    options: Object.fromEntries((split ? entries : []).map((e) => [e.subjectId, { teacherSubjectAllotmentId: e.teacherSubjectAllotmentId, roomId: e.roomId ?? '' }])),
  };
}

function ClassTimetable({ canEdit }) {
  const lookups = useLookups(['class-sections']);
  const [csId, setCsId] = useState('');
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState('grid');

  useEffect(() => {
    if (!csId && lookups['class-sections']?.length) setCsId(String(lookups['class-sections'][0].id));
  }, [lookups, csId]);

  const load = useCallback(() => {
    if (!csId) return;
    api.get(`/timetable/${csId}`).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [csId]);
  useEffect(() => { setSel(null); setData(null); load(); }, [load]);

  const entriesAt = (day, periodId) => data.entries.filter((e) => e.dayOfWeek === day && e.periodId === periodId);

  // elective groups of this class: [{ electiveGroupId, groupName, options: [{ subjectId, subjectName, studentCount }] }]
  const groups = useMemo(() => {
    const m = new Map();
    for (const g of data?.electiveGroups ?? []) {
      if (!m.has(g.electiveGroupId)) m.set(g.electiveGroupId, { electiveGroupId: g.electiveGroupId, groupName: g.groupName, options: [] });
      m.get(g.electiveGroupId).options.push(g);
    }
    return [...m.values()];
  }, [data]);
  const group = groups.find((g) => String(g.electiveGroupId) === String(sel?.groupId));

  function pick(day, p) {
    setError(''); setNotice('');
    setSel(emptyPick(data, day, p, entriesAt(day, p.periodId)));
  }

  const num = (v) => (v === '' || v == null ? null : Number(v));
  const setOption = (subjectId, patch) => setSel({ ...sel, options: { ...sel.options, [subjectId]: { ...(sel.options[subjectId] ?? {}), ...patch } } });

  async function save(clear) {
    setError('');
    let body = { dayOfWeek: sel.day, periodId: sel.periodId, teacherSubjectAllotmentId: null, roomId: null };
    if (!clear && sel.mode === 'single') {
      body = { ...body, teacherSubjectAllotmentId: num(sel.teacherSubjectAllotmentId), roomId: num(sel.roomId) };
    } else if (!clear && sel.mode === 'split') {
      const entries = (group?.options ?? [])
        .map((o) => sel.options[o.subjectId])
        .filter((o) => o?.teacherSubjectAllotmentId)
        .map((o) => ({ teacherSubjectAllotmentId: Number(o.teacherSubjectAllotmentId), roomId: num(o.roomId) }));
      body = { ...body, electiveGroupId: num(sel.groupId), entries };
    }
    try {
      const { data: res } = await api.put(`/timetable/${csId}/cell`, body);
      setNotice(`${sel.dayName}, ${sel.periodName}: ${res.message}`);
      setSel(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const teachersFor = (subjectId) => data.allotments.filter((a) => a.subjectId === subjectId);
  const hasEntry = sel && entriesAt(sel.day, sel.periodId).length > 0;
  // finalized for a range that has not ended (Timetable Finalization): read-only
  const locked = data?.locked;
  const editable = canEdit && !locked;
  const phone = usePhone();
  const Grid = phone && !canEdit ? DayList : WeekGrid;   // the planner keeps the week, where a cell is tapped to change it

  return (
    <>
      <div className="page-head">
        <select value={csId} onChange={(e) => setCsId(e.target.value)}>
          {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {data && editable && view === 'grid' && <span className="muted small">Click a cell to set the subject, teacher and room{groups.length ? ', or split the class for an elective' : ''}.</span>}
        <div className="spacer" />
        {data && (
          <div className="segmented">
            <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>Week grid</button>
            <button className={view === 'details' ? 'on' : ''} onClick={() => { setView('details'); setSel(null); }}>Details &amp; hours</button>
          </div>
        )}
        {data && <button className="btn" onClick={() => window.print()}>Print</button>}
      </div>
      {!lookups['class-sections']?.length && <div className="alert info">No class-sections yet. Create them in Class-Section Allotment.</div>}
      <Flash error={error} notice={notice} />
      {locked && (
        <div className="alert info tt-lock">
          <span>🔒 This timetable is <b>finalized</b> from {fmtDate(locked.fromDate)} to {fmtDate(locked.toDate)} and cannot be changed or deleted.
            For a change on a day use the <Link to="/app/alt_timetable">Alternative Timetable</Link>.</span>
          <Link className="btn small" to="/app/timetable_finalize">Timetable Finalization</Link>
        </div>
      )}
      {data && data.allotments.length === 0 && (
        <div className="alert info">No teacher is allotted a subject in this class yet. Add them in{' '}
          <Link to="/app/teacher_subject">Teacher-Subject Allotment</Link> first.</div>
      )}

      {sel && !locked && (
        <form className="card form tt-editor" onSubmit={(e) => { e.preventDefault(); save(false); }}>
          <div className="tt-editor-head">
            <h3 style={{ margin: 0 }}>{sel.dayName}, {sel.periodName}</h3>
            <span className="muted small">{fmtTimeRange(sel.period.startTime, sel.period.endTime)}</span>
            <div className="spacer" />
            {groups.length > 0 && (
              <div className="segmented" role="tablist">
                <button type="button" className={sel.mode === 'single' ? 'on' : ''} onClick={() => setSel({ ...sel, mode: 'single' })}>One subject</button>
                <button type="button" className={sel.mode === 'split' ? 'on' : ''}
                  onClick={() => setSel({ ...sel, mode: 'split', groupId: sel.groupId || String(groups[0].electiveGroupId) })}>Elective split</button>
              </div>
            )}
          </div>

          {sel.mode === 'single' ? (
            <div className="form-grid">
              <label>Subject and teacher
                <select required value={sel.teacherSubjectAllotmentId} onChange={(e) => setSel({ ...sel, teacherSubjectAllotmentId: e.target.value })}>
                  <option value="">— Select —</option>
                  {data.allotments.map((a) => <option key={a.teacherSubjectAllotmentId} value={a.teacherSubjectAllotmentId}>{a.subjectStaffName}</option>)}
                </select>
              </label>
              <label>Room
                <select value={sel.roomId} onChange={(e) => setSel({ ...sel, roomId: e.target.value })}>
                  <option value="">— None —</option>
                  {data.rooms.map((r) => <option key={r.roomId} value={r.roomId}>{r.roomDisplayName}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <>
              <p className="muted small" style={{ margin: '0 0 10px' }}>
                The class splits for this period: each option runs at the same time in its own room, and every student goes to the
                subject they chose in <Link to="/app/student_elective">Student Elective Subject Mapping</Link>.
              </p>
              <div className="form-grid">
                <label>Elective group
                  <select required value={sel.groupId} onChange={(e) => setSel({ ...sel, groupId: e.target.value, options: {} })}>
                    {groups.map((g) => <option key={g.electiveGroupId} value={g.electiveGroupId}>{g.groupName}</option>)}
                  </select>
                </label>
              </div>
              <div className="split-options">
                {(group?.options ?? []).map((o) => {
                  const teachers = teachersFor(o.subjectId);
                  const v = sel.options[o.subjectId] ?? {};
                  return (
                    <div key={o.subjectId} className={`split-option ${v.teacherSubjectAllotmentId ? 'on' : ''}`}>
                      <div className="split-option-head">
                        <b>{o.subjectName}</b>
                        <span className="muted small">{o.studentCount} student{o.studentCount === 1 ? '' : 's'} chose it</span>
                      </div>
                      {teachers.length === 0 ? (
                        <div className="muted small">No teacher is allotted {o.subjectName} in this class. Add one in{' '}
                          <Link to="/app/teacher_subject">Teacher-Subject Allotment</Link>.</div>
                      ) : (
                        <div className="form-grid">
                          <label>Teacher
                            <select value={v.teacherSubjectAllotmentId ?? ''} onChange={(e) => setOption(o.subjectId, { teacherSubjectAllotmentId: e.target.value })}>
                              <option value="">— Not in this period —</option>
                              {teachers.map((a) => <option key={a.teacherSubjectAllotmentId} value={a.teacherSubjectAllotmentId}>{a.staffName}</option>)}
                            </select>
                          </label>
                          <label>Room / lab
                            <select value={v.roomId ?? ''} disabled={!v.teacherSubjectAllotmentId} onChange={(e) => setOption(o.subjectId, { roomId: e.target.value })}>
                              <option value="">— None —</option>
                              {data.rooms.map((r) => <option key={r.roomId} value={r.roomId}>{r.roomDisplayName}</option>)}
                            </select>
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <div className="actions">
            <button className="btn primary">Save</button>
            {hasEntry && <button type="button" className="btn danger" onClick={() => save(true)}>Clear period</button>}
            <button type="button" className="btn" onClick={() => setSel(null)}>Cancel</button>
          </div>
        </form>
      )}

      {data && view === 'details' && (
        <TimetableDetails data={data} className={(lookups['class-sections'] ?? []).find((o) => String(o.id) === String(csId))?.name ?? ''} />
      )}
      {data && view === 'grid' && (
        <Grid days={data.days} periods={data.periods} selected={sel}
          onCellClick={editable ? pick : undefined}
          cellFor={(day, p) => {
            const es = entriesAt(day, p.periodId);
            if (es.length === 0) return null;
            const who = (e) => `${e.staffName} · ${e.studentCount ?? 0} students`;
            if (es.some((e) => e.electiveGroupId)) {
              return {
                group: es[0].electiveGroupName,
                items: es.map((e) => ({ title: e.subjectCode ?? e.subjectName, subtitle: who(e), note: roomText(e.roomNo, e.roomName) })),
              };
            }
            const e = es[0];
            return { title: e.subjectCode ?? e.subjectName, subtitle: who(e), note: roomText(e.roomNo, e.roomName) };
          }} />
      )}
      {groups.length > 0 && (
        <p className="muted small">⇄ marks an elective split: the class divides for that period and each group goes to its own room or lab.</p>
      )}
    </>
  );
}

export default function Timetable({ rights }) {
  const { session } = useAuth();
  const role = session.user.role;
  const [mode, setMode] = useState(role === 'Admin' ? 'class' : 'my');

  return (
    <div>
      <div className="page-head">
        <h2>Timetable</h2>
        <div className="spacer" />
        {role !== 'Student' && (
          <div className="segmented">
            <button className={mode === 'class' ? 'on' : ''} onClick={() => setMode('class')}>Class timetable</button>
            <button className={mode === 'my' ? 'on' : ''} onClick={() => setMode('my')}>My timetable</button>
          </div>
        )}
      </div>
      {mode === 'my' || role === 'Student' ? <MyTimetable /> : <ClassTimetable canEdit={rights.canEdit} />}
    </div>
  );
}
