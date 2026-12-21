import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import BulkAttendance from '../components/BulkAttendance.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { HostelBanner, PersonChip } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart, StackedRows } from '../components/HostelCharts.jsx';
import { DashLink, useGo } from '../components/DashLink.jsx';
import { initials } from '../components/ProUI.jsx';

/*
 * Transport Management, phase 3 (backend: Controllers/TransportDriverControllers.cs, database/School/18_TransportDriver.sql).
 *   DriverAttendance    - daily register of drivers (one tap per status), month summary with a chart
 *   DriverLeave         - the transport office enters leave for a driver, follows it, cancels it; history by driver
 *   DriverLeaveApproval - approve / reject, choose the substitute (alternative) driver; who covers which route today
 * A leave can be Full Day, Morning or Evening: only the runs in that session need a substitute.
 */

const ATT = [['Present', 'P', 's-ok'], ['Half Day', 'H', 's-info'], ['Leave', 'L', 's-warn'], ['Absent', 'A', 's-bad']];
const TONE = { Pending: 's-warn', Approved: 's-ok', Rejected: 's-bad', Cancelled: 's-done' };
const SESSION_ICON = { 'Full Day': '◑', Morning: '☀', Evening: '☾' };
const dayText = (r) => `${fmtDate(r.fromDate)}${String(r.toDate).slice(0, 10) !== String(r.fromDate).slice(0, 10) ? ` – ${fmtDate(r.toDate)}` : ''}`;
const daysText = (n) => `${Number(n)} day${Number(n) === 1 ? '' : 's'}`;
const SessionTag = ({ s }) => <span className={`dl-sess ${s === 'Full Day' ? 'f' : s === 'Morning' ? 'm' : 'e'}`}>{SESSION_ICON[s]} {s}</span>;

/*
 * Drivers and bus attendants share these screens (a Drivers / Attendants switch). The attendant API uses its own names
 * (attendantId, attendantName, attendantLeaveId, substituteAttendantId); norm() turns them into the driver names the
 * screens read, so one set of screens serves both. Request bodies use K.idBody / K.idParam / K.subBody.
 */
export const WHO = {
  drivers: { base: '/transport/drivers', a: 'a', noun: 'driver', Noun: 'Driver', idBody: 'DriverId', idParam: 'driverId', subBody: 'substituteDriverId', icon: '\u{1F9D1}‍✈️', master: 'Drivers' },
  attendants: { base: '/transport/attendants', a: 'an', noun: 'attendant', Noun: 'Attendant', idBody: 'AttendantId', idParam: 'attendantId', subBody: 'substituteAttendantId', icon: '\u{1F9D1}‍\u{1F91D}‍\u{1F9D1}', master: 'Bus Attendants' },
};
const RENAME = { attendantId: 'driverId', attendantName: 'driverName', attendantLeaveId: 'driverLeaveId', substituteAttendantId: 'substituteDriverId', attendants: 'drivers' };
// an attendant row also carries its bus's driverName / driverId: those become busDriverName / busDriverId so they don't clash
const keyOf = (k, isAtt) => (isAtt && (k === 'driverName' || k === 'driverId') ? `bus${k[0].toUpperCase()}${k.slice(1)}` : RENAME[k] ?? k);
export const norm = (d) => {
  if (Array.isArray(d)) return d.map(norm);
  if (!d || typeof d !== 'object') return d;
  const isAtt = 'attendantId' in d || 'attendantName' in d;
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [keyOf(k, isAtt), v && typeof v === 'object' ? norm(v) : v]));
};
const WHO_KEY = 'erp.transport.who';
function useWho() {
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WHO_KEY) === 'attendants' ? 'attendants' : 'drivers'; } catch { return 'drivers'; } });
  return [who, (w) => { setWho(w); try { localStorage.setItem(WHO_KEY, w); } catch { /* ignore */ } }];
}
const WhoSwitch = ({ who, setWho }) => (
  <div className="seg who-switch" role="group" aria-label="Drivers or attendants">
    {Object.entries(WHO).map(([k, w]) => <button key={k} type="button" className={who === k ? 'on' : ''} aria-pressed={who === k} onClick={() => setWho(k)}>{w.icon} {w.Noun}s</button>)}
  </div>
);

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => { setError(''); return api.get(url, { params }).then((r) => setData(norm(r.data))).catch((e) => setError(errorText(e))); }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

const SteeringArt = () => (
  <svg width="78" height="78" viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="#ede9fe" />
    <circle cx="32" cy="32" r="18" fill="none" stroke="#7c3aed" strokeWidth="5" /><circle cx="32" cy="32" r="5" fill="#7c3aed" />
    <path d="M14 32h13M37 32h13M32 37v13" stroke="#7c3aed" strokeWidth="5" strokeLinecap="round" />
  </svg>
);

/* ----------------------------------------------------------------------------------------------- attendance */
const ATT_SERIES = [{ key: 'present', label: 'Present', color: '--hc-present' }, { key: 'halfDay', label: 'Half day', color: '--hc-half' }, { key: 'leave', label: 'Leave', color: '--hc-leave' }, { key: 'absent', label: 'Absent', color: '--hc-absent' }];

const nowTime = () => new Date().toTimeString().slice(0, 5);

function Register({ canEdit, who = 'drivers', unsaved }) {
  const K = WHO[who];
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [only, setOnly] = useState('');
  const [q, setQ] = useState('');
  const [shiftIn, setShiftIn] = useState(() => { try { return localStorage.getItem('erp.driverAtt.in') || '06:30'; } catch { return '06:30'; } });
  const [savedAt, setSavedAt] = useState(null);
  const [ticked, setTicked] = useState(() => new Set());
  const [showBulk, setShowBulk] = useState(false);
  const tick = (ids, on) => setTicked((t) => { const n = new Set(t); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const isToday = date === isoDate();
  const fresh = (x) => ({ status: x.status ?? (x.driverLeaveId && x.leaveSession === 'Full Day' ? 'Leave' : ''), checkInTime: x.checkInTime ?? '', checkOutTime: x.checkOutTime ?? '', remarks: x.remarks ?? '' });
  const load = useCallback(() => {
    setError(''); setRows(null); setDirty(false);
    // a driver on approved full-day leave and not marked yet starts as Leave; `orig` keeps what was loaded (for Undo / changed count)
    api.get(`${K.base}/attendance`, { params: { date } })
      .then((r) => setRows(norm(r.data).map((x) => { const f = fresh(x); return { ...x, ...f, orig: f, wasSaved: !!x.status }; })))
      .catch((e) => { setError(errorText(e)); setRows([]); });
  }, [date, K.base]);
  useEffect(() => { load(); setSavedAt(null); setTicked(new Set()); }, [load]);
  // bulk: ticked drivers get one mark now (then Save), or the same mark is saved for several days
  const bulkApply = ({ status, remark, inTime, outTime }) => {
    const works = ['Present', 'Half Day'].includes(status);
    setDirty(true);
    setRows((rs) => rs.map((r) => (ticked.has(r.driverId) ? { ...r, status, remarks: remark || r.remarks, checkInTime: works ? inTime : '', checkOutTime: works ? outTime : '' } : r)));
    return `${ticked.size} ${K.noun}${ticked.size === 1 ? '' : 's'} marked ${status}. Press Save attendance to keep it.`;
  };
  const bulkRange = async ({ status, remark, inTime, outTime, dates }) => {
    const done = [], skipped = [];
    const ids = [...ticked];
    for (const d of dates) {
      try {
        const day = await api.get(`${K.base}/attendance`, { params: { date: d } });
        const cur = new Map(norm(day.data).map((x) => [x.driverId, x]));
        const here = ids.filter((id) => cur.has(id));
        if (!here.length) { skipped.push(`${fmtDate(d)} (no such ${K.noun}s)`); continue; }
        await api.put(`${K.base}/attendance`, here.map((id) => ({ [K.idBody]: id, Status: status, CheckInTime: inTime, CheckOutTime: outTime, Remarks: remark || cur.get(id).remarks || null })), { params: { date: d } });
        done.push(d);
      } catch (e) { skipped.push(`${fmtDate(d)} (${errorText(e)})`); }
    }
    if (dates.includes(date)) load();
    return { done, skipped };
  };
  useEffect(() => {
    if (unsaved) unsaved.current = dirty;
    if (!dirty) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty, unsaved]);
  const pickShift = (v) => { setShiftIn(v); try { localStorage.setItem('erp.driverAtt.in', v); } catch { /* ignore */ } };
  const set = (id, patch) => { setDirty(true); setRows((rs) => rs.map((r) => (r.driverId === id ? { ...r, ...patch } : r))); };
  // tap a status (tap again to clear); working statuses fill the In time, Leave/Absent clear the times
  const mark = (r, status) => {
    if (r.status === status) { set(r.driverId, { status: '' }); return; }
    const works = ['Present', 'Half Day'].includes(status);
    set(r.driverId, { status, ...(works ? { checkInTime: r.checkInTime || shiftIn } : { checkInTime: '', checkOutTime: '' }) });
  };
  const markRest = (list) => { const ids = new Set(list.map((r) => r.driverId)); setDirty(true); setRows((rs) => rs.map((r) => (r.status || !ids.has(r.driverId) ? r : { ...r, status: 'Present', checkInTime: r.checkInTime || shiftIn }))); };
  const allOut = () => { const t = nowTime(); setDirty(true); setRows((rs) => rs.map((r) => (['Present', 'Half Day'].includes(r.status) && !r.checkOutTime ? { ...r, checkOutTime: t } : r))); };
  const undo = () => { setDirty(false); setRows((rs) => rs.map((r) => ({ ...r, ...r.orig }))); };
  async function changeDate(v) {
    if (!v || v > isoDate()) return;
    if (dirty && !(await confirm({ title: 'Leave without saving?', text: 'The attendance you marked for this day is not saved yet.', confirmText: 'Discard and change day', danger: true }))) return;
    setDate(v);
  }
  const step = (n) => { const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() + n); changeDate(isoDate(d)); };
  async function save() {
    const marked = rows.filter((r) => r.status);
    if (!marked.length) { setError(`Mark at least one ${K.noun}.`); return; }
    const bad = marked.find((r) => r.checkInTime && r.checkOutTime && r.checkOutTime <= r.checkInTime);
    if (bad) { setError(`${bad.driverName}: the Out time is before the In time.`); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.put(`${K.base}/attendance`, marked.map((r) => ({ [K.idBody]: r.driverId, Status: r.status, CheckInTime: r.checkInTime, CheckOutTime: r.checkOutTime, Remarks: r.remarks })), { params: { date } });
      saved(data.message); load(); setSavedAt(new Date());
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const all = rows ?? [];
  const count = (s) => all.filter((r) => (s ? r.status === s : !r.status)).length;
  const working = all.filter((r) => ['Present', 'Half Day'].includes(r.status));
  const notOut = working.filter((r) => !r.checkOutTime).length;
  const pct = all.length ? Math.round(((all.length - count('')) / all.length) * 100) : 0;
  const changed = all.filter((r) => ['status', 'checkInTime', 'checkOutTime', 'remarks'].some((k) => r[k] !== r.orig[k])).length;
  const shown = all.filter((r) => (!only || (only === 'none' ? !r.status : only === 'cover' ? r.driverLeaveId || r.standingInFor : only === 'notout' ? ['Present', 'Half Day'].includes(r.status) && !r.checkOutTime : r.status === only))
    && (!q || `${r.driverName} ${r.employeeId} ${r.routes ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const covers = all.filter((r) => r.driverLeaveId || r.standingInFor).length;
  const LABEL = { none: 'Not marked', cover: 'Leave & substitutes', notout: 'Not checked out' };
  const tile = (k) => setOnly(only === k ? '' : k);

  const CARDS = [['Present', 'Present', 'ok'], ['Half Day', 'Half day', 'info'], ['Leave', 'On leave', 'warn'], ['Absent', 'Absent', 'bad'], ['none', 'Not marked', 'none']];
  const MARK_TONE = { 's-ok': 'ok', 's-info': 'info', 's-warn': 'warn', 's-bad': 'bad' };
  const restShown = shown.filter((r) => !r.status).length;

  return (
    <>
      <section className="hsa-summary">
        <div className="dra-line">
          <div className="hsa-date">
            <button type="button" className="btn" onClick={() => step(-1)} aria-label="Previous day">‹</button>
            <DateInput value={date} max={isoDate()} onChange={(e) => changeDate(e.target.value)} />
            <button type="button" className="btn" onClick={() => step(1)} disabled={isToday} aria-label="Next day">›</button>
            {!isToday && <button type="button" className="btn" onClick={() => changeDate(isoDate())}>Today</button>}
          </div>
          <div className="hsa-progress">
            <div><b>{all.length - count('')}</b> of <b>{all.length}</b> {K.noun}s marked</div>
            <div className="hsa-bar"><i style={{ width: `${pct}%` }} /></div>
          </div>
        </div>
        <div className="hsa-cards">
          {CARDS.map(([k, label, tone]) => (
            <button key={k} type="button" className={`hsa-card t-${tone} ${only === k ? 'on' : ''}`} onClick={() => tile(k)} aria-pressed={only === k} title={`Show only: ${label}`}>
              <b>{count(k === 'none' ? '' : k)}</b><span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="hsa-tools">
        <input className="search" placeholder={`Search ${K.noun} or route`} value={q} onChange={(e) => setQ(e.target.value)} />
        {(notOut > 0 || only === 'notout') && <button type="button" className={`chip ${only === 'notout' ? 'on' : ''}`} onClick={() => tile('notout')} aria-pressed={only === 'notout'}>Not checked out ({notOut})</button>}
        {(covers > 0 || only === 'cover') && <button type="button" className={`chip ${only === 'cover' ? 'on' : ''}`} onClick={() => tile('cover')} aria-pressed={only === 'cover'}>Leave &amp; substitutes ({covers})</button>}
        {only && <button type="button" className="btn small" onClick={() => setOnly('')}>Show everyone</button>}
        <div className="spacer" />
        {canEdit && <label className="dra-usual" title="Filled in for you when you tap Present or Half day">Usual check-in <input type="time" value={shiftIn} onChange={(e) => e.target.value && pickShift(e.target.value)} /></label>}
        {canEdit && (only || q) && restShown > 0 && <button type="button" className="btn small" onClick={() => markRest(shown)}>Mark these {restShown} present</button>}
        {canEdit && isToday && notOut > 0 && <button type="button" className="btn small" onClick={allOut}>Check out all now ({notOut})</button>}
        {canEdit && all.length > 0 && <button type="button" className={`btn small ${showBulk ? 'primary' : ''}`} onClick={() => { setShowBulk(!showBulk); if (showBulk) setTicked(new Set()); }} aria-pressed={showBulk}>Select many</button>}
      </div>
      {canEdit && showBulk && all.length > 0 && (
        <BulkAttendance noun={K.noun} ticked={ticked.size} total={all.length} times defaultIn={shiftIn} skipSundaysDefault
          statuses={ATT.map(([s, k, tone]) => [s, s, k, MARK_TONE[tone]])}
          onTickAll={() => tick(shown.map((r) => r.driverId), true)} onClear={() => setTicked(new Set())} onApply={bulkApply} onRange={bulkRange} />
      )}
      <Flash error={error} />
      {!rows && <div className="card muted center">Loading…</div>}
      {rows && !rows.length && !error && <div className="card muted center">No active {K.noun}s. Add them in {K.master}.</div>}
      {all.length > 0 && !shown.length && <div className="card muted center">{only === 'none' && !q ? `Every ${K.noun} is marked.` : `No ${K.noun} matches.`}</div>}
      {shown.length > 0 && (
        <div className="hsa-room dra-list">
          {shown.map((r) => {
            const works = ['Present', 'Half Day'].includes(r.status);
            const cls = { Present: 'is-present', 'Half Day': 'is-out', Leave: 'is-leave', Absent: 'is-absent' }[r.status] ?? '';
            return (
              <div key={r.driverId} className={`hsa-row ${cls} ${ticked.has(r.driverId) ? 'ticked' : ''}`}>
                <div className="dra-who">
                  {canEdit && showBulk && <input type="checkbox" className="hsa-tick" checked={ticked.has(r.driverId)} onChange={(e) => tick([r.driverId], e.target.checked)} aria-label={`Tick ${r.driverName}`} />}
                  <span className="av-initials av-n dra-av" aria-hidden="true">{initials(r.driverName)}</span>
                  <div className="hsa-who">
                    <b>{r.driverName}</b>
                    <span>{r.employeeId} · {r.routes || 'No route'}</span>
                    {r.driverLeaveId && <span className="hsa-flag">Approved leave{r.leaveSession !== 'Full Day' ? ` (${r.leaveSession})` : ''} · {r.substituteName ? `${r.substituteName} covers` : 'no substitute yet'}</span>}
                    {r.standingInFor && <span className="hsa-flag">Covering for {r.standingInFor}</span>}
                  </div>
                </div>
                <div className="hsa-marks" role="group" aria-label={`Attendance of ${r.driverName}`}>
                  {ATT.map(([s, k, tone]) => (
                    <button key={s} type="button" title={r.status === s ? `${s} (tap again to clear)` : s} aria-pressed={r.status === s} disabled={!canEdit}
                      className={`hsa-mark t-${MARK_TONE[tone]} ${r.status === s ? 'on' : ''}`} onClick={() => mark(r, s)}>
                      <span className="hsa-w">{s === 'Half Day' ? 'Half day' : s}</span><span className="hsa-l">{k}</span>
                    </button>
                  ))}
                </div>
                <div className="dra-times">
                  {works && [['In', 'checkInTime'], ['Out', 'checkOutTime']].map(([l, k]) => (
                    <div key={k} className="dra-time">
                      <label>{l} <input type="time" value={r[k]} disabled={!canEdit} onChange={(e) => set(r.driverId, { [k]: e.target.value })} /></label>
                      {canEdit && isToday && <button type="button" className="link-btn" onClick={() => set(r.driverId, { [k]: nowTime() })} title={`Set ${l} to the time now`}>Now</button>}
                    </div>
                  ))}
                </div>
                <input className="dra-note" placeholder={r.status === 'Absent' ? 'Reason for absence' : 'Note (optional)'} value={r.remarks} maxLength={300} disabled={!canEdit} onChange={(e) => set(r.driverId, { remarks: e.target.value })} aria-label={`Note for ${r.driverName}`} />
              </div>
            );
          })}
        </div>
      )}
      {canEdit && all.length > 0 && (
        <div className={`att-savebar hsa-save ${dirty ? 'dirty' : ''}`}>
          <span>{dirty ? <><b>{changed}</b> change{changed === 1 ? '' : 's'} not saved yet</> : savedAt ? <>Saved at {savedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</> : all.some((r) => r.wasSaved) ? `Attendance of ${fmtDate(date)} is saved` : 'Attendance not taken yet'} · <b>{count('')}</b> not marked</span>
          <div className="spacer" />
          {dirty && <button type="button" className="btn" onClick={undo}>Undo</button>}
          {count('') > 0 && <button type="button" className="btn" onClick={() => markRest(all)}>Mark the rest present ({count('')})</button>}
          <button type="button" className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </>
  );
}

function MonthSummary({ who = 'drivers' }) {
  const K = WHO[who];
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const [rows, , error] = useLoad(`${K.base}/attendance/summary`, { year: y, month: m });
  return (
    <>
      <div className="page-head"><label className="hostel-filter">Month <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label></div>
      <Flash error={error} />
      <div className="hc-grid2">
        <ChartCard title={`Days by ${K.noun}`} note="Days marked in each status this month.">
          <StackedRows series={ATT_SERIES} rows={(rows ?? []).map((r) => ({ label: r.driverName, sub: r.employeeId, values: r }))} emptyText="No attendance this month yet." />
        </ChartCard>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{K.Noun}</th><th className="right">Present</th><th className="right">Half day</th><th className="right">Leave</th><th className="right">Absent</th><th className="right">Days marked</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => <tr key={r.driverId}><td><b>{r.driverName}</b><div className="muted small">{r.employeeId}</div></td><td className="right">{r.present}</td><td className="right">{r.halfDay}</td><td className="right">{r.leave}</td><td className="right">{r.absent}</td><td className="right">{r.markedDays}</td></tr>)}
              {rows && !rows.length && <tr><td colSpan={6} className="muted center">No records.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function DriverAttendance({ rights }) {
  const [tab, setTab] = useState('day');
  const [who, setWho] = useWho();
  const unsaved = useRef(false);   // set by the register, so switching list or tab does not lose marks silently
  const leave = async (go) => {
    if (unsaved.current && !(await confirm({ title: 'Leave without saving?', text: 'The attendance you marked is not saved yet.', confirmText: 'Discard and continue', danger: true }))) return;
    unsaved.current = false;
    go();
  };
  return (
    <div className="hostel-page hsa dra">
      <header className="hsa-head">
        <div>
          <h2>Driver &amp; Attendant Attendance</h2>
          <p>{tab === 'day' ? <>Tap a status for each {WHO[who].noun}, then press <b>Save</b>. The check-in time and approved leave are filled in for you.</> : <>Days present, on leave and absent for each {WHO[who].noun}.</>}</p>
        </div>
        <div className="dra-switches">
          <div className="segmented" role="group" aria-label="Drivers or attendants">
            {Object.entries(WHO).map(([k, w]) => <button key={k} type="button" className={who === k ? 'on' : ''} aria-pressed={who === k} onClick={() => who !== k && leave(() => setWho(k))}>{w.Noun}s</button>)}
          </div>
          <div className="segmented" role="group" aria-label="View">
            {[['day', 'Daily'], ['month', 'Month summary']].map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => tab !== k && leave(() => setTab(k))}>{l}</button>)}
          </div>
        </div>
      </header>
      {tab === 'day' ? <Register key={who} who={who} canEdit={!!rights?.canEdit} unsaved={unsaved} /> : <MonthSummary key={who} who={who} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- leave cards */
function LeaveCard({ r, children }) {
  return (
    <article className={`card dl-card ${r.needsSubstitute ? 'need' : ''}`}>
      <header>
        <PersonChip name={r.driverName} sub={`${r.employeeId}${r.contactNumber ? ` · 📞 ${r.contactNumber}` : ''}`} tone="v" />
        <span className={`status ${TONE[r.status]}`}>{r.status}</span>
      </header>
      <div className="dl-when"><b>{dayText(r)}</b><span className="muted small">{daysText(r.days)}</span><SessionTag s={r.session} />{r.leaveTypeName && <span className="dl-type">{r.leaveTypeName}</span>}</div>
      <p className="dl-reason">{r.reason}</p>
      {r.routesAffected ? <div className="small">🚌 Routes: <b>{r.routesAffected}</b></div> : <div className="muted small">No route runs in this session.</div>}
      {r.status === 'Approved' && (r.substituteName
        ? <div className="dl-sub">🔁 Substitute: <b>{r.substituteName}</b>{r.substituteContact ? ` · 📞 ${r.substituteContact}` : ''}</div>
        : r.needsSubstitute ? <div className="dl-sub warn">⚠ No substitute driver yet</div> : null)}
      {(r.decidedByName || r.decisionRemarks) && <div className="muted small">{r.status} by {r.decidedByName ?? '—'}{r.decidedDateTime ? ` on ${fmtDateTime(r.decidedDateTime)}` : ''}{r.decisionRemarks ? ` · “${r.decisionRemarks}”` : ''}</div>}
      {children && <footer>{children}</footer>}
    </article>
  );
}

/* ------------------------------------------------------------------------------------------------- leave */
function LeaveDrawer({ options, onClose, onDone, who = 'drivers' }) {
  const K = WHO[who];
  const [f, setF] = useState({ driverId: '', leaveTypeId: '', session: 'Full Day', fromDate: isoDate(), toDate: isoDate(), reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'fromDate' && x.toDate < e.target.value && { toDate: e.target.value }) }));
  const driver = (options?.drivers ?? []).find((d) => String(d.driverId) === f.driverId);
  const n = f.fromDate && f.toDate && f.toDate >= f.fromDate ? (Math.round((new Date(f.toDate) - new Date(f.fromDate)) / 86400000) + 1) * (f.session === 'Full Day' ? 1 : 0.5) : 0;
  async function submit(e) {
    e.preventDefault();
    if (!f.driverId) { setError(`Choose the ${K.noun}.`); return; }
    setBusy(true); setError('');
    try { const { data } = await api.post(`${K.base}/leave`, { ...f, driverId: undefined, [K.idParam]: Number(f.driverId), leaveTypeId: f.leaveTypeId ? Number(f.leaveTypeId) : null }); saved(data.message); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker={`${K.Noun} Leave`} title={`Leave request for ${K.a} ${K.noun}`} onClose={onClose} onSubmit={submit}
      footer={<><span className="muted small">{n ? daysText(n) : ''}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Send for approval</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">{K.Noun} *<select value={f.driverId} onChange={set('driverId')} required><option value="">— Choose —</option>{(options?.drivers ?? []).map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName} ({d.employeeId}){d.currentRoute ? ` · ${d.currentRoute}` : ''}</option>)}</select></label>
        {driver && <div className="wide muted small">🚌 {driver.currentRoute ?? (who === 'attendants' ? 'Not on a bus run' : 'Not on a route')}{driver.contactNumber ? ` · 📞 ${driver.contactNumber}` : ''}</div>}
        <label>Leave type<select value={f.leaveTypeId} onChange={set('leaveTypeId')}><option value="">— Not given —</option>{(options?.leaveTypes ?? []).map((t) => <option key={t.leaveTypeId} value={t.leaveTypeId}>{t.leaveTypeName}{Number(t.daysPerYear) > 0 ? ` (${Number(t.daysPerYear)} a year)` : ''}</option>)}</select></label>
        <label>Session
          <div className="seg" role="group">{['Full Day', 'Morning', 'Evening'].map((s) => <button key={s} type="button" className={f.session === s ? 'on' : ''} onClick={() => setF((x) => ({ ...x, session: s }))}>{SESSION_ICON[s]} {s}</button>)}</div>
        </label>
        <label>From *<DateInput value={f.fromDate} onChange={set('fromDate')} required /></label>
        <label>To *<DateInput value={f.toDate} min={f.fromDate} onChange={set('toDate')} required /></label>
        <label className="wide">Reason *<textarea rows={3} maxLength={500} value={f.reason} onChange={set('reason')} required /></label>
      </div>
      <p className="muted small">Morning or Evening leave counts as half a day and needs a substitute only for that run.</p>
    </Drawer>
  );
}

function History({ who = 'drivers' }) {
  const K = WHO[who];
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, , error] = useLoad(`${K.base}/leave/history`, { year });
  const byDriver = [...(rows ?? []).reduce((m, r) => m.set(r.driverId, { label: r.driverName, value: (m.get(r.driverId)?.value ?? 0) + Number(r.daysTaken) }), new Map()).values()].sort((a, b) => b.value - a.value);
  return (
    <>
      <div className="page-head"><label className="hostel-filter">Year<select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[0, 1, 2].map((i) => new Date().getFullYear() - i).map((y) => <option key={y}>{y}</option>)}</select></label></div>
      <Flash error={error} />
      <div className="hc-grid2">
        <ChartCard title={`Leave days taken in ${year}`} note="Approved leave; a morning or evening leave is half a day."><HBarChart rows={byDriver} unit=" d" emptyText="No approved leave this year." /></ChartCard>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{K.Noun}</th><th>Leave type</th><th className="right">Days taken</th><th className="right">Pending</th><th className="right">Allowed a year</th><th className="right">Left</th><th className="right">Rejected</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={`${r.driverId}-${r.leaveTypeId}`}>
                  <td><b>{r.driverName}</b><div className="muted small">{r.employeeId}</div></td><td>{r.leaveTypeName}</td>
                  <td className="right">{Number(r.daysTaken)}</td><td className="right">{Number(r.daysPending) || ''}</td>
                  <td className="right">{Number(r.daysPerYear) > 0 ? Number(r.daysPerYear) : '—'}</td>
                  <td className="right">{Number(r.daysPerYear) > 0 ? Math.max(0, Number(r.daysPerYear) - Number(r.daysTaken)) : '—'}</td><td className="right">{r.rejected || ''}</td>
                </tr>
              ))}
              {rows && !rows.length && <tr><td colSpan={7} className="muted center">No leave in {year}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function DriverLeave({ rights }) {
  const [who, setWhoRaw] = useWho();
  const K = WHO[who];
  const [tab, setTab] = useState('requests');
  const [status, setStatus] = useState('');
  const [driverId, setDriverId] = useState('');
  const setWho = (w) => { setDriverId(''); setWhoRaw(w); };
  const [rows, reload, error] = useLoad(`${K.base}/leave`, { ...(status && { status }), ...(driverId && { [K.idParam]: driverId }) });
  const [options] = useLoad(`${K.base}/leave/options`);
  const [adding, setAdding] = useState(false);
  const today = isoDate();
  async function cancel(r) {
    if (!(await confirm({ title: `Cancel ${r.driverName}'s leave?`, text: `${dayText(r)} · ${r.session}. ${r.substituteName ? `${r.substituteName} will no longer be the substitute.` : ''}`, confirmText: 'Cancel leave', danger: true }))) return;
    try { const { data } = await api.post(`${K.base}/leave/${r.driverLeaveId}/cancel`, {}); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not cancel'); }
  }
  const list = rows ?? [];
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Driver & Attendant Leave" text={`Enter a ${K.noun}'s leave (full day, morning or evening). It goes to Leave Approval, where the substitute ${K.noun} is chosen. The history shows days taken by ${K.noun} and leave type.`} art={<SteeringArt />}>
        <WhoSwitch who={who} setWho={setWho} />
        <div className="hb-stats"><span><b>{list.filter((r) => r.status === 'Pending').length}</b> pending</span><span><b>{list.filter((r) => r.status === 'Approved' && String(r.fromDate).slice(0, 10) <= today && String(r.toDate).slice(0, 10) >= today).length}</b> on leave today</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)} disabled={!options}>+ Leave request</button>}
      </HostelBanner>
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'requests' ? 'on' : ''}`} onClick={() => setTab('requests')}>Requests</button>
        <button type="button" className={`chip ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>History by {K.noun}</button>
      </div>
      {tab === 'history' ? <History key={who} who={who} /> : (
        <>
          <div className="page-head">
            <div className="bed-legend">{[['', 'All'], ['Pending', 'Pending'], ['Approved', 'Approved'], ['Rejected', 'Rejected'], ['Cancelled', 'Cancelled']].map(([v, l]) => <button key={l} type="button" className={`chip ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
            <label className="hostel-filter">{K.Noun}<select value={driverId} onChange={(e) => setDriverId(e.target.value)}><option value="">All {K.noun}s</option>{(options?.drivers ?? []).map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName}</option>)}</select></label>
          </div>
          <Flash error={error} />
          <div className="dl-grid">
            {list.map((r) => (
              <LeaveCard key={r.driverLeaveId} r={r}>
                {rights?.canEdit && (r.status === 'Pending' || (r.status === 'Approved' && String(r.fromDate).slice(0, 10) > today)) && <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel leave</button>}
              </LeaveCard>
            ))}
            {rows && !list.length && <div className="card muted center">No leave requests.</div>}
          </div>
        </>
      )}
      {adding && <LeaveDrawer who={who} options={options} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ approval */
function SubstituteDrawer({ leave, mode, onClose, onDone, who = 'drivers' }) {
  const K = WHO[who];
  const [cands, setCands] = useState(null);
  const [pick, setPick] = useState(leave.substituteDriverId ? String(leave.substituteDriverId) : '');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`${K.base}/approval/${leave.driverLeaveId}/substitutes`).then((r) => setCands(norm(r.data))).catch((e) => setError(errorText(e))); }, [leave.driverLeaveId, K.base]);
  async function submit(e) {
    e.preventDefault();
    if (mode === 'Substitute' && !pick) { setError(`Choose the substitute ${K.noun}.`); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`${K.base}/approval/${leave.driverLeaveId}`, { action: mode, remarks, [K.subBody]: pick ? Number(pick) : null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker={`${K.Noun} Leave Approval`} title={mode === 'Approve' ? `Approve ${leave.driverName}'s leave` : `Substitute for ${leave.driverName}`} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{mode === 'Approve' ? (pick ? 'Approve with substitute' : 'Approve without substitute') : 'Save substitute'}</button></>}>
      <Flash error={error} />
      <LeaveCard r={leave} />
      <section className="vis-sec">
        <h4><span>1</span> Substitute {K.noun} <small className="muted" style={{ fontWeight: 400 }}>{leave.routesAffected ? `covers ${leave.routesAffected}` : `(the ${K.noun} has no run in this session)`}</small></h4>
        <div className="dl-cands">
          {mode === 'Approve' && <label className={`dl-cand ${pick === '' ? 'on' : ''}`}><input type="radio" name="sub" checked={pick === ''} onChange={() => setPick('')} /><span><b>No substitute now</b><small>Choose one later from the approved list</small></span></label>}
          {(cands ?? []).map((c) => (
            <label key={c.driverId} className={`dl-cand ${pick === String(c.driverId) ? 'on' : ''} ${c.available ? '' : 'off'}`} title={c.why ?? 'Available'}>
              <input type="radio" name="sub" disabled={!c.available} checked={pick === String(c.driverId)} onChange={() => setPick(String(c.driverId))} />
              <span><b>{c.driverName}</b><small>{c.ownRoutes ? `Own route: ${c.ownRoutes}` : `No route of their own (spare ${K.noun})`}{c.gender ? `  · ${c.gender}` : ''}{c.contactNumber ? ` · 📞 ${c.contactNumber}` : ''}</small></span>
              {c.available ? <span className="status s-ok">Available</span> : <span className="status s-bad">{c.why}</span>}
            </label>
          ))}
          {cands && !cands.length && <div className="muted small">There is no other active {K.noun}.</div>}
          {!cands && <div className="muted small">Loading…</div>}
        </div>
      </section>
      {mode === 'Approve' && <section className="vis-sec"><h4><span>2</span> Remarks <small className="muted" style={{ fontWeight: 400 }}>(optional)</small></h4><textarea rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} style={{ width: '100%' }} /></section>}
    </Drawer>
  );
}

export function DriverLeaveApproval({ rights }) {
  const [who, setWho] = useWho();
  const K = WHO[who];
  const [status, setStatus] = useState('Pending');
  const [d, reload, error] = useLoad(`${K.base}/approval`, { ...(status && { status }) });
  const [drawer, setDrawer] = useState(null);
  const canEdit = !!rights?.canEdit;
  const today = isoDate();
  async function reject(r) {
    const reason = await ask({ title: `Reject ${r.driverName}'s leave?`, text: `${dayText(r)} · ${r.session}`, placeholder: 'Reason for rejecting', confirmText: 'Reject', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`${K.base}/approval/${r.driverLeaveId}`, { action: 'Reject', remarks: reason }); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not reject'); }
  }
  async function clearSub(r) {
    if (!(await confirm({ title: `Remove ${r.substituteName} as the substitute?`, text: `${r.routesAffected ?? ''} will have no ${K.noun} on ${dayText(r)}.`, confirmText: 'Remove', danger: true }))) return;
    try { const { data } = await api.post(`${K.base}/approval/${r.driverLeaveId}`, { action: 'Substitute', clearSubstitute: true }); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not change'); }
  }
  const list = d?.requests ?? [];
  const cover = d?.today ?? [];
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Driver & Attendant Leave Approval" text={who === 'attendants' ? 'Approve or reject bus attendants\' leave and choose the substitute attendant. Only attendants who are free in that session and not on leave can be chosen.' : 'Approve or reject drivers\' leave and choose the substitute (alternative) driver. Only drivers who are free in that session, not on leave and with a valid license can be chosen.'} art={<SteeringArt />}>
        <WhoSwitch who={who} setWho={setWho} />
        <div className="hb-stats"><span><b>{cover.length}</b> run{cover.length === 1 ? '' : 's'} covered today</span><span className={cover.some((c) => !c.substituteDriverId) ? 'hb-bad' : ''}><b>{cover.filter((c) => !c.substituteDriverId).length}</b> without a{who === 'attendants' ? 'n attendant' : ' driver'}</span></div>
      </HostelBanner>
      {cover.length > 0 && (
        <section className="card dl-today">
          <b>🔁 Today ({fmtDate(today)})</b>
          {cover.map((c) => (
            <div key={`${c.assignmentId}-${c.driverLeaveId}`} className={`dl-today-row ${c.substituteDriverId ? '' : 'bad'}`}>
              <span className="tp-route" style={{ '--rc': '#7c3aed' }}><b>{c.routeCode}</b><span>{c.routeName}</span></span>
              <span className="muted small">{c.vehicleName} · {c.coverSession}</span>
              <span>{c.driverName} on leave → {c.substituteName ? <b>{c.substituteName}</b> : <b className="dl-none">no substitute</b>}</span>
            </div>
          ))}
        </section>
      )}
      <div className="page-head">
        <div className="bed-legend">{[['Pending', 'Pending'], ['Approved', 'Approved'], ['Rejected', 'Rejected'], ['', 'All']].map(([v, l]) => <button key={l} type="button" className={`chip ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
      </div>
      <Flash error={error} />
      <div className="dl-grid">
        {list.map((r) => (
          <LeaveCard key={r.driverLeaveId} r={r}>
            {canEdit && r.status === 'Pending' && <><button type="button" className="btn small primary" onClick={() => setDrawer({ leave: r, mode: 'Approve' })}>Approve…</button><button type="button" className="btn small danger" onClick={() => reject(r)}>Reject</button></>}
            {canEdit && r.status === 'Approved' && String(r.toDate).slice(0, 10) >= today && <>
              <button type="button" className={`btn small ${r.needsSubstitute ? 'primary' : ''}`} onClick={() => setDrawer({ leave: r, mode: 'Substitute' })}>{r.substituteName ? 'Change substitute' : 'Set substitute'}</button>
              {r.substituteName && <button type="button" className="btn small" onClick={() => clearSub(r)}>Remove substitute</button>}
            </>}
          </LeaveCard>
        ))}
        {d && !list.length && <div className="card muted center">{status ? `No ${status.toLowerCase()} requests.` : 'No requests.'}</div>}
      </div>
      {drawer && <SubstituteDrawer who={who} leave={drawer.leave} mode={drawer.mode} onClose={() => setDrawer(null)} onDone={() => { setDrawer(null); reload(); }} />}
    </div>
  );
}

/** Today's cover for the transport dashboard: drivers on leave and their substitutes. */
export function DriverCoverStrip() {
  const [d] = useLoad('/transport/drivers/cover');
  const [a] = useLoad('/transport/attendants/cover');
  const go = useGo();
  const att = a && (a.today.length || a.counts?.pending || a.counts?.needSubstitute || a.counts?.runsWithoutAttendant) ? (
    <DashLink to={go('TRANSPORT_LEAVE_APPROVAL')} title="Open Leave Approval (Attendants)" className="card dl-today">
      <b>🧑‍🤝‍🧑 Bus attendants today</b>
      {a.counts?.pending > 0 && <span className="status s-warn">{a.counts.pending} leave request{a.counts.pending === 1 ? '' : 's'} waiting for approval</span>}
      {a.counts?.needSubstitute > 0 && <span className="status s-bad">{a.counts.needSubstitute} approved leave{a.counts.needSubstitute === 1 ? '' : 's'} without a substitute</span>}
      {a.counts?.runsWithoutAttendant > 0 && <span className="status s-info">{a.counts.runsWithoutAttendant} bus run{a.counts.runsWithoutAttendant === 1 ? '' : 's'} without an attendant</span>}
      {a.today.map((c) => (
        <div key={`a${c.assignmentId}-${c.driverLeaveId}`} className={`dl-today-row ${c.substituteDriverId ? '' : 'bad'}`}>
          <span className="tp-route" style={{ '--rc': '#0d9488' }}><b>{c.routeCode}</b><span>{c.routeName}</span></span>
          <span className="muted small">{c.coverSession}</span>
          <span>{c.driverName} on leave → {c.substituteName ? <b>{c.substituteName}{c.substituteContact ? ` (📞 ${c.substituteContact})` : ''}</b> : <b className="dl-none">no substitute</b>}</span>
        </div>
      ))}
    </DashLink>
  ) : null;
  if (!d || (!d.today.length && !d.counts?.pending && !d.counts?.needSubstitute)) return att;
  return (<>
    {att}
    <DashLink to={go('TRANSPORT_LEAVE_APPROVAL')} title="Open Driver Leave Approval" className="card dl-today">
      <b>🧑‍✈️ Drivers today</b>
      {d.counts?.pending > 0 && <span className="status s-warn">{d.counts.pending} leave request{d.counts.pending === 1 ? '' : 's'} waiting for approval</span>}
      {d.counts?.needSubstitute > 0 && <span className="status s-bad">{d.counts.needSubstitute} approved leave{d.counts.needSubstitute === 1 ? '' : 's'} without a substitute</span>}
      {d.today.map((c) => (
        <div key={`${c.assignmentId}-${c.driverLeaveId}`} className={`dl-today-row ${c.substituteDriverId ? '' : 'bad'}`}>
          <span className="tp-route" style={{ '--rc': '#7c3aed' }}><b>{c.routeCode}</b><span>{c.routeName}</span></span>
          <span className="muted small">{c.coverSession}</span>
          <span>{c.driverName} on leave → {c.substituteName ? <b>{c.substituteName}{c.substituteContact ? ` (📞 ${c.substituteContact})` : ''}</b> : <b className="dl-none">no substitute</b>}</span>
        </div>
      ))}
    </DashLink>
  </>);
}
