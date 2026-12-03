import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { fmtDate, isoDate } from '../format.js';

/*
 * Timetable Finalization (backend: Controllers/TimetableFinalizeControllers.cs, database/School/29_TimetableFinalize.sql).
 * Choose a class-section (or a teacher, to finalize every class they teach), a From - To range, the weekdays to skip and
 * whether calendar holidays are skipped; the preview shows the working days and periods. Finalize locks the timetable:
 * it is never changed or deleted, and the Timetable Planner cannot change it until the range ends. A change on a day goes
 * through the Alternative Timetable; a new timetable is finalized for a new range after this one ends.
 */

const WEEK = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const DAY_NAME = Object.fromEntries(WEEK);
const STATUS = {
  Working: { c: '#16a34a', l: 'Working day' },
  Skipped: { c: '#94a3b8', l: 'Skipped weekday' },
  Holiday: { c: '#dc2626', l: 'Holiday' },
  'No periods': { c: '#d97706', l: 'No periods in the timetable' },
};
const STATE = { 'In force': '#16a34a', Upcoming: '#2563eb', Completed: '#64748b' };
const d10 = (v) => String(v ?? '').slice(0, 10);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return isoDate(d); };
const monthEnd = (iso, plusMonths = 0) => { const d = new Date(`${iso}T00:00:00`); return isoDate(new Date(d.getFullYear(), d.getMonth() + 1 + plusMonths, 0)); };
const yearEnd = (iso) => { const d = new Date(`${iso}T00:00:00`); return `${d.getMonth() >= 4 ? d.getFullYear() + 1 : d.getFullYear()}-04-30`; };
const skipText = (s) => (s ? String(s).split(',').map((n) => DAY_NAME[n]).filter(Boolean).join(', ') : 'none');

/** Month blocks of the range, each date coloured by what happens that day. */
function RangeCalendar({ days }) {
  const months = useMemo(() => {
    const m = new Map();
    for (const d of days) {
      const k = d10(d.dateValue).slice(0, 7);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(d);
    }
    return [...m.entries()];
  }, [days]);
  return (
    <div className="tf-months">
      {months.map(([k, list]) => {
        const first = new Date(`${d10(list[0].dateValue)}T00:00:00`);
        const lead = (Number(list[0].dayOfWeek) + 6) % 7;   // Monday first
        return (
          <div key={k} className="tf-month">
            <b>{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b>
            <div className="tf-cal">
              {WEEK.map(([n, l]) => <span key={n} className="tf-wd">{l[0]}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
              {list.map((d) => {
                const s = STATUS[d.dayStatus] ?? STATUS.Working;
                return (
                  <span key={d.dateValue} className={`tf-day s-${d.dayStatus.replace(' ', '')}`} style={{ '--c': s.c }}
                    title={`${fmtDate(d.dateValue)} ${d.dayName}: ${d.dayStatus === 'Holiday' ? d.holiday : s.l}${d.dayStatus === 'Working' ? ` · ${d.periods} periods` : ''}`}>
                    {Number(d10(d.dateValue).slice(8))}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Planner({ canAdd, onDone }) {
  const lookups = useLookups(['class-sections', 'teachers']);
  const today = isoDate();
  const [mode, setMode] = useState('class');
  const [csId, setCsId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => monthEnd(today, 3));
  const [skip, setSkip] = useState([6, 7]);
  const [holidays, setHolidays] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [picked, setPicked] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const who =mode === 'class' ? csId : staffId;

  useEffect(() => {
    setData(null); setError('');
    if (!who || !from || !to) return undefined;
    if (to < from) { setError('The To date must be on or after the From date.'); return undefined; }
    const t = setTimeout(() => {
      api.get('/timetable-finalize/preview', {
        params: { classSectionAllotmentId: mode === 'class' ? csId : undefined, staffId: mode === 'staff' ? staffId : undefined, from, to, skip: skip.join(','), holidays },
      }).then((r) => {
        setData(r.data);
        if (mode === 'staff') setPicked((r.data.sections ?? []).filter((s) => !s.lockedTo).map((s) => s.classSectionAllotmentId));
      }).catch((e) => setError(errorText(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [mode, csId, staffId, who, from, to, skip, holidays, reload]);

  const days = data?.days ?? [];
  const count = (s) => days.filter((d) => d.dayStatus === s).length;
  const working = days.filter((d) => d.dayStatus === 'Working');
  const periods = working.reduce((a, d) => a + Number(d.periods || 0), 0);
  // periods per subject over the range: the weekly timetable times the working days of each weekday
  const perSubject = useMemo(() => {
    const perDow = {};
    working.forEach((d) => { perDow[d.dayOfWeek] = (perDow[d.dayOfWeek] ?? 0) + 1; });
    const m = new Map();
    for (const e of data?.entries ?? []) {
      const name = mode === 'class' ? (e.subjectName ?? e.title) : `${e.title} · ${e.subtitle}`;
      const key = mode === 'class' && e.electiveGroupId ? `${name} (${e.electiveGroupName ?? 'elective'})` : name;
      const r = m.get(key) ?? { name: key, week: 0, total: 0, staff: mode === 'class' ? new Set() : null };
      r.week += 1; r.total += perDow[e.dayOfWeek] ?? 0;
      if (r.staff && e.staffName) r.staff.add(e.staffName);
      m.set(key, r);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [data, working, mode]);
  const lockedNow = mode === 'class' ? (data?.finalized ?? []).find((f) => f.state !== 'Completed') : null;
  const clash = mode === 'class' ? (data?.finalized ?? []).find((f) => d10(f.fromDate) <= to && d10(f.toDate) >= from) : null;
  const sections = mode === 'class' ? (csId ? [Number(csId)] : []) : picked;
  const csName = (lookups['class-sections'] ?? []).find((o) => String(o.id) === String(csId))?.name;
  const teacher = (lookups.teachers ?? []).find((o) => String(o.id) === String(staffId))?.name;
  const ready = canAdd && data && sections.length > 0 && working.length > 0 && !clash && to >= today;

  async function finalize() {
    const target = mode === 'class' ? csName : `${sections.length} class-section${sections.length === 1 ? '' : 's'} of ${teacher}`;
    const ok = await confirm({
      title: 'Finalize this timetable?',
      text: `${target}: ${fmtDate(from)} – ${fmtDate(to)}, ${working.length} working days. After this the timetable cannot be changed or deleted until ${fmtDate(to)}; a change on a day goes through the Alternative Timetable.`,
      confirmText: '🔒 Finalize', icon: 'question',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const { data: r } = await api.post('/timetable-finalize', { sections, fromDate: from, toDate: to, skipDays: skip.join(','), skipHolidays: holidays, remarks });
      saved(r.message); setRemarks(''); onDone();
      setReload((x) => x + 1);   // the preview now shows the lock
    } catch (e) { warn(errorText(e), 'Could not finalize'); } finally { setBusy(false); }
  }

  return (
    <div className="card tf-plan">
      <section className="vis-sec">
        <h4><span>1</span> Whose timetable?</h4>
        <div className="tf-row">
          <div className="segmented">
            <button type="button" className={mode === 'class' ? 'on' : ''} onClick={() => setMode('class')}>🏫 Class-section</button>
            <button type="button" className={mode === 'staff' ? 'on' : ''} onClick={() => setMode('staff')}>👩‍🏫 Teacher</button>
          </div>
          {mode === 'class' ? (
            <select value={csId} onChange={(e) => setCsId(e.target.value)} aria-label="Class-section">
              <option value="">— Choose class-section —</option>
              {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          ) : (
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)} aria-label="Teacher">
              <option value="">— Choose teacher —</option>
              {(lookups.teachers ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
        </div>
        {mode === 'staff' && data?.sections && (
          <>
            <p className="muted small tf-note">The classes this teacher has periods in. Finalizing locks the whole timetable of each ticked class-section.</p>
            {!data.sections.length && <div className="alert info">This teacher has no periods in any timetable yet.</div>}
            <div className="sc-secs">
              {data.sections.map((s) => {
                const on = picked.includes(s.classSectionAllotmentId);
                return (
                  <button key={s.classSectionAllotmentId} type="button" className={`chip ${on ? 'on' : ''}`} disabled={!!s.lockedTo}
                    title={s.lockedTo ? `Finalized till ${fmtDate(s.lockedTo)}` : ''}
                    onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.classSectionAllotmentId) : [...p, s.classSectionAllotmentId]))}>
                    {s.lockedTo ? '🔒 ' : on ? '✓ ' : ''}{s.classSectionName} · {s.myPeriodsPerWeek}/week{s.lockedTo ? ` · till ${fmtDate(s.lockedTo)}` : ''}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {lockedNow && <div className="alert info tf-note">🔒 {csName} is finalized from {fmtDate(lockedNow.fromDate)} to {fmtDate(lockedNow.toDate)}. A new range can start after {fmtDate(lockedNow.toDate)}.</div>}
      </section>

      <section className="vis-sec">
        <h4><span>2</span> Which dates?</h4>
        <div className="tf-row">
          <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          <div className="bed-legend">
            {[['This month', monthEnd(from)], ['3 months', monthEnd(from, 2)], ['Till 30 April', yearEnd(from)]].map(([l, v]) => (
              <button key={l} type="button" className={`chip ${to === v ? 'on' : ''}`} onClick={() => setTo(v)}>{l}</button>
            ))}
            {lockedNow && <button type="button" className="chip" onClick={() => { const f = addDays(d10(lockedNow.toDate), 1); setFrom(f); setTo(yearEnd(f)); }}>After the current range</button>}
          </div>
        </div>
      </section>

      <section className="vis-sec">
        <h4><span>3</span> Days to leave out</h4>
        <div className="tf-row">
          <div className="tf-week">
            {WEEK.map(([n, l]) => {
              const off = skip.includes(n);
              return <button key={n} type="button" className={`tf-wk ${off ? 'off' : ''}`} aria-pressed={off} title={off ? `${l} is skipped` : `${l} is a school day`}
                onClick={() => setSkip((s) => (off ? s.filter((x) => x !== n) : [...s, n].sort()))}>{l}<small>{off ? 'skip' : 'school'}</small></button>;
            })}
          </div>
          <label className="check"><input type="checkbox" checked={holidays} onChange={(e) => setHolidays(e.target.checked)} /> Skip holidays in the <Link to="/app/calendar">school calendar</Link></label>
        </div>
      </section>

      <Flash error={error} />
      {!who && <div className="muted center tf-empty">Choose a {mode === 'class' ? 'class-section' : 'teacher'} to see the working days and periods.</div>}
      {who && !data && !error && <div className="muted center tf-empty">Working out the days…</div>}
      {data && (
        <section className="vis-sec tf-preview">
          <h4><span>4</span> Preview</h4>
          <div className="hw-tiles">
            <div className="hw-tile static" style={{ '--c': STATUS.Working.c }}><b>{working.length}</b><span>Working days</span></div>
            <div className="hw-tile static" style={{ '--c': '#2563eb' }}><b>{periods}</b><span>{mode === 'class' ? 'Periods' : 'Periods to teach'}</span></div>
            <div className="hw-tile static" style={{ '--c': STATUS.Skipped.c }}><b>{count('Skipped')}</b><span>Skipped weekdays</span></div>
            <div className="hw-tile static" style={{ '--c': STATUS.Holiday.c }}><b>{count('Holiday')}</b><span>Holidays</span></div>
            <div className="hw-tile static" style={{ '--c': STATUS['No periods'].c }}><b>{count('No periods')}</b><span>Days without periods</span></div>
          </div>
          <div className="tf-legend">{Object.entries(STATUS).map(([k, s]) => <span key={k}><i style={{ background: s.c }} />{s.l}</span>)}</div>
          <RangeCalendar days={days} />
          {days.some((d) => d.dayStatus === 'Holiday') && (
            <details className="tf-hol"><summary>Holidays left out ({count('Holiday')})</summary>
              <ul>{days.filter((d) => d.dayStatus === 'Holiday').map((d) => <li key={d.dateValue}>{fmtDate(d.dateValue)} {d.dayName} — {d.holiday}</li>)}</ul>
            </details>
          )}
          {perSubject.length > 0 && (
            <div className="table-wrap">
              <table className="tf-subj">
                <thead><tr><th>{mode === 'class' ? 'Subject' : 'Subject · class'}</th>{mode === 'class' && <th>Teacher</th>}<th className="num">Per week</th><th className="num">In this range</th></tr></thead>
                <tbody>{perSubject.map((r) => (
                  <tr key={r.name}><td>{r.name}</td>{mode === 'class' && <td className="muted">{[...r.staff].join(', ')}</td>}<td className="num">{r.week}</td><td className="num"><b>{r.total}</b></td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {mode === 'class' && !(data.entries ?? []).length && <div className="alert info">This class-section has no timetable yet. Plan it in the <Link to="/app/timetable">Timetable Planner</Link> first.</div>}
          {clash && <div className="alert error">Already finalized from {fmtDate(clash.fromDate)} to {fmtDate(clash.toDate)}. Choose dates after {fmtDate(clash.toDate)}.</div>}
          {to < today && <div className="alert error">This range has already ended. Choose dates from today onwards.</div>}
          {canAdd && (
            <div className="tf-go">
              <input className="search" maxLength={300} placeholder="Remarks (optional), e.g. Term 2 timetable" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              <button type="button" className="btn primary" disabled={!ready || busy} onClick={finalize}>{busy ? 'Finalizing…' : `🔒 Finalize${mode === 'staff' && sections.length ? ` ${sections.length} class-section${sections.length === 1 ? '' : 's'}` : ''}`}</button>
            </div>
          )}
          <p className="muted small">Once finalized the timetable cannot be changed or deleted until the To date. Use the <Link to="/app/alt_timetable">Alternative Timetable</Link> for a change on a day.</p>
        </section>
      )}
    </div>
  );
}

export default function TimetableFinalize({ rights }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [only, setOnly] = useState('In force');
  const [q, setQ] = useState('');
  const [tab, setTab] = useState(rights?.canAdd ? 'plan' : 'list');
  const load = useCallback(() => api.get('/timetable-finalize').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const all = rows ?? [];
  const n = (s) => all.filter((r) => r.state === s).length;
  const list = all.filter((r) => !only || r.state === only).filter((r) => !q || `${r.classSectionName} ${r.remarks ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="Timetable Finalization"
        text="Lock a class's timetable for a date range, leaving out weekends and holidays. A finalized timetable cannot be changed or deleted; use the Alternative Timetable for a change on a day."
        art={<span className="tc-pump" aria-hidden="true">🔒</span>}>
        <div className="hb-stats"><span><b>{n('In force')}</b> in force</span><span><b>{n('Upcoming')}</b> upcoming</span></div>
      </HostelBanner>
      <div className="segmented tf-tabs">
        {rights?.canAdd && <button type="button" className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>🗓️ Finalize a range</button>}
        <button type="button" className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>🔒 Finalized ({all.length})</button>
      </div>
      {tab === 'plan' && rights?.canAdd ? <Planner canAdd={rights.canAdd} onDone={load} /> : (
        <>
          <div className="hw-tiles">
            {[['In force', STATE['In force']], ['Upcoming', STATE.Upcoming], ['Completed', STATE.Completed], ['', '#2457c5']].map(([k, c]) => (
              <button key={k || 'all'} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setOnly(k)} aria-pressed={only === k}>
                <b>{k ? n(k) : all.length}</b><span>{k || 'All'}</span>
              </button>
            ))}
          </div>
          <div className="page-head"><input className="search" placeholder="Search class or remarks…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Flash error={error} />
          {!rows ? <div className="card muted center">Loading…</div> : !list.length ? <div className="card muted center">Nothing here yet.</div> : (
            <div className="tf-list">
              {list.map((r) => (
                <article key={r.timetableFinalizeId} className="card tf-card" style={{ '--c': STATE[r.state] }}>
                  <header><b>{r.classSectionName}</b><span className="tf-state">{r.state === 'Completed' ? '✔' : '🔒'} {r.state}</span></header>
                  <div className="tf-dates">{fmtDate(r.fromDate)} → {fmtDate(r.toDate)}{r.state !== 'Completed' ? <small> · {r.daysLeft} days left</small> : null}</div>
                  <div className="tf-nums">
                    <span><b>{r.workingDays}</b> working days</span><span><b>{r.totalPeriods}</b> periods</span><span><b>{r.periodsPerWeek}</b> a week</span>
                  </div>
                  <div className="muted small">Skipped: {skipText(r.skipDays)}{r.skipHolidays ? ' + calendar holidays' : ''}</div>
                  {r.remarks && <div className="small">📝 {r.remarks}</div>}
                  <div className="muted small">By {r.createdByName ?? '—'} on {fmtDate(r.createdDateTime)}</div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
