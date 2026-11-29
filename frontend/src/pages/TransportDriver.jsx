import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { HostelBanner, PersonChip } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart, StackedRows } from '../components/HostelCharts.jsx';
import { DashLink, useGo } from '../components/DashLink.jsx';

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

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => { setError(''); return api.get(url, { params }).then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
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

function Register({ canEdit }) {
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const load = useCallback(() => {
    setError(''); setRows(null); setDirty(false);
    // a driver on approved full-day leave and not marked yet starts as Leave
    api.get('/transport/drivers/attendance', { params: { date } })
      .then((r) => setRows(r.data.map((x) => ({ ...x, status: x.status ?? (x.driverLeaveId && x.leaveSession === 'Full Day' ? 'Leave' : ''), checkInTime: x.checkInTime ?? '', checkOutTime: x.checkOutTime ?? '', remarks: x.remarks ?? '' }))))
      .catch((e) => { setError(errorText(e)); setRows([]); });
  }, [date]);
  useEffect(() => { load(); }, [load]);
  const set = (id, patch) => { setDirty(true); setRows((rs) => rs.map((r) => (r.driverId === id ? { ...r, ...patch } : r))); };
  const mark = (r, status) => set(r.driverId, { status, ...(['Present', 'Half Day'].includes(status) && !r.checkInTime && { checkInTime: '06:30' }) });
  const allPresent = () => { setDirty(true); setRows((rs) => rs.map((r) => (r.status ? r : { ...r, status: 'Present', checkInTime: r.checkInTime || '06:30' }))); };
  async function save() {
    const marked = rows.filter((r) => r.status);
    if (!marked.length) { setError('Mark at least one driver.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.put('/transport/drivers/attendance', marked.map((r) => ({ DriverId: r.driverId, Status: r.status, CheckInTime: r.checkInTime, CheckOutTime: r.checkOutTime, Remarks: r.remarks })), { params: { date } });
      saved(data.message); load();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const count = (s) => (rows ?? []).filter((r) => r.status === s).length;
  return (
    <>
      <div className="page-head">
        <label className="hostel-filter">Date <DateInput value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} /></label>
        <span className="muted small">{ATT.map(([s]) => `${s} ${count(s)}`).join(' · ')} · Not marked {(rows ?? []).filter((r) => !r.status).length}</span>
        <div className="spacer" />
        {canEdit && <button type="button" className="btn" onClick={allPresent} disabled={!rows?.length}>Mark the rest present</button>}
      </div>
      <Flash error={error} />
      <div className="da-list">
        {(rows ?? []).map((r) => (
          <article key={r.driverId} className={`card da-row ${r.status ? `st-${r.status.replace(' ', '')}` : ''}`}>
            <div className="da-who">
              <PersonChip name={r.driverName} sub={`${r.employeeId}${r.routes ? ` · ${r.routes}` : ' · no route'}`} tone="v" />
              {r.driverLeaveId && <span className="status s-warn">On approved leave{r.leaveSession !== 'Full Day' ? ` (${r.leaveSession})` : ''}{r.substituteName ? ` · ${r.substituteName} covers` : ' · no substitute'}</span>}
              {r.standingInFor && <span className="status s-info">Covering for {r.standingInFor}</span>}
            </div>
            <div className="da-btns" role="group" aria-label={`Status of ${r.driverName}`}>
              {ATT.map(([s, k, tone]) => <button key={s} type="button" title={s} className={`da-btn ${tone} ${r.status === s ? 'on' : ''}`} disabled={!canEdit} onClick={() => mark(r, s)}>{k}<span>{s}</span></button>)}
            </div>
            <div className="da-times">
              <label>In<input type="time" value={r.checkInTime} disabled={!canEdit || ['Absent', 'Leave'].includes(r.status)} onChange={(e) => set(r.driverId, { checkInTime: e.target.value })} /></label>
              <label>Out<input type="time" value={r.checkOutTime} disabled={!canEdit || ['Absent', 'Leave'].includes(r.status)} onChange={(e) => set(r.driverId, { checkOutTime: e.target.value })} /></label>
              <input className="da-rem" placeholder="Remarks" value={r.remarks} maxLength={300} disabled={!canEdit} onChange={(e) => set(r.driverId, { remarks: e.target.value })} aria-label="Remarks" />
            </div>
          </article>
        ))}
        {rows && !rows.length && <div className="card muted center">No active drivers. Add them in Drivers.</div>}
        {!rows && <div className="card muted center">Loading…</div>}
      </div>
      {canEdit && rows?.length > 0 && (
        <div className={`da-savebar ${dirty ? 'dirty' : ''}`}>
          <span>{dirty ? 'You have unsaved changes.' : `Attendance of ${fmtDate(date)}.`}</span>
          <button type="button" className="btn primary" onClick={save} disabled={busy || !dirty}>Save attendance</button>
        </div>
      )}
    </>
  );
}

function MonthSummary() {
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const [rows, , error] = useLoad('/transport/drivers/attendance/summary', { year: y, month: m });
  return (
    <>
      <div className="page-head"><label className="hostel-filter">Month <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label></div>
      <Flash error={error} />
      <div className="hc-grid2">
        <ChartCard title="Days by driver" note="Days marked in each status this month.">
          <StackedRows series={ATT_SERIES} rows={(rows ?? []).map((r) => ({ label: r.driverName, sub: r.employeeId, values: r }))} emptyText="No attendance this month yet." />
        </ChartCard>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Driver</th><th className="right">Present</th><th className="right">Half day</th><th className="right">Leave</th><th className="right">Absent</th><th className="right">Days marked</th></tr></thead>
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
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Driver Attendance" text="Mark each driver Present, Half day, Leave or Absent with the check-in and check-out times. Drivers on approved leave start as Leave; substitutes show who they cover." art={<SteeringArt />} />
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'day' ? 'on' : ''}`} onClick={() => setTab('day')}>Daily register</button>
        <button type="button" className={`chip ${tab === 'month' ? 'on' : ''}`} onClick={() => setTab('month')}>Month summary</button>
      </div>
      {tab === 'day' ? <Register canEdit={!!rights?.canEdit} /> : <MonthSummary />}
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
function LeaveDrawer({ options, onClose, onDone }) {
  const [f, setF] = useState({ driverId: '', leaveTypeId: '', session: 'Full Day', fromDate: isoDate(), toDate: isoDate(), reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'fromDate' && x.toDate < e.target.value && { toDate: e.target.value }) }));
  const driver = (options?.drivers ?? []).find((d) => String(d.driverId) === f.driverId);
  const n = f.fromDate && f.toDate && f.toDate >= f.fromDate ? (Math.round((new Date(f.toDate) - new Date(f.fromDate)) / 86400000) + 1) * (f.session === 'Full Day' ? 1 : 0.5) : 0;
  async function submit(e) {
    e.preventDefault();
    if (!f.driverId) { setError('Choose the driver.'); return; }
    setBusy(true); setError('');
    try { const { data } = await api.post('/transport/drivers/leave', { ...f, driverId: Number(f.driverId), leaveTypeId: f.leaveTypeId ? Number(f.leaveTypeId) : null }); saved(data.message); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Driver Leave" title="Leave request for a driver" onClose={onClose} onSubmit={submit}
      footer={<><span className="muted small">{n ? daysText(n) : ''}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Send for approval</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Driver *<select value={f.driverId} onChange={set('driverId')} required><option value="">— Choose —</option>{(options?.drivers ?? []).map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName} ({d.employeeId}){d.currentRoute ? ` · ${d.currentRoute}` : ''}</option>)}</select></label>
        {driver && <div className="wide muted small">🚌 {driver.currentRoute ?? 'Not on a route'}{driver.contactNumber ? ` · 📞 ${driver.contactNumber}` : ''}</div>}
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

function History() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, , error] = useLoad('/transport/drivers/leave/history', { year });
  const byDriver = [...(rows ?? []).reduce((m, r) => m.set(r.driverId, { label: r.driverName, value: (m.get(r.driverId)?.value ?? 0) + Number(r.daysTaken) }), new Map()).values()].sort((a, b) => b.value - a.value);
  return (
    <>
      <div className="page-head"><label className="hostel-filter">Year<select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[0, 1, 2].map((i) => new Date().getFullYear() - i).map((y) => <option key={y}>{y}</option>)}</select></label></div>
      <Flash error={error} />
      <div className="hc-grid2">
        <ChartCard title={`Leave days taken in ${year}`} note="Approved leave; a morning or evening leave is half a day."><HBarChart rows={byDriver} unit=" d" emptyText="No approved leave this year." /></ChartCard>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Driver</th><th>Leave type</th><th className="right">Days taken</th><th className="right">Pending</th><th className="right">Allowed a year</th><th className="right">Left</th><th className="right">Rejected</th></tr></thead>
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
  const [tab, setTab] = useState('requests');
  const [status, setStatus] = useState('');
  const [driverId, setDriverId] = useState('');
  const [rows, reload, error] = useLoad('/transport/drivers/leave', { ...(status && { status }), ...(driverId && { driverId }) });
  const [options] = useLoad('/transport/drivers/leave/options');
  const [adding, setAdding] = useState(false);
  const today = isoDate();
  async function cancel(r) {
    if (!(await confirm({ title: `Cancel ${r.driverName}'s leave?`, text: `${dayText(r)} · ${r.session}. ${r.substituteName ? `${r.substituteName} will no longer be the substitute.` : ''}`, confirmText: 'Cancel leave', danger: true }))) return;
    try { const { data } = await api.post(`/transport/drivers/leave/${r.driverLeaveId}/cancel`, {}); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not cancel'); }
  }
  const list = rows ?? [];
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Driver Leave" text="Enter a driver's leave (full day, morning or evening). It goes to Driver Leave Approval, where the substitute driver is chosen. The history shows days taken by driver and leave type." art={<SteeringArt />}>
        <div className="hb-stats"><span><b>{list.filter((r) => r.status === 'Pending').length}</b> pending</span><span><b>{list.filter((r) => r.status === 'Approved' && String(r.fromDate).slice(0, 10) <= today && String(r.toDate).slice(0, 10) >= today).length}</b> on leave today</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)} disabled={!options}>+ Leave request</button>}
      </HostelBanner>
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'requests' ? 'on' : ''}`} onClick={() => setTab('requests')}>Requests</button>
        <button type="button" className={`chip ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>History by driver</button>
      </div>
      {tab === 'history' ? <History /> : (
        <>
          <div className="page-head">
            <div className="bed-legend">{[['', 'All'], ['Pending', 'Pending'], ['Approved', 'Approved'], ['Rejected', 'Rejected'], ['Cancelled', 'Cancelled']].map(([v, l]) => <button key={l} type="button" className={`chip ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
            <label className="hostel-filter">Driver<select value={driverId} onChange={(e) => setDriverId(e.target.value)}><option value="">All drivers</option>{(options?.drivers ?? []).map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName}</option>)}</select></label>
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
      {adding && <LeaveDrawer options={options} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ approval */
function SubstituteDrawer({ leave, mode, onClose, onDone }) {
  const [cands, setCands] = useState(null);
  const [pick, setPick] = useState(leave.substituteDriverId ? String(leave.substituteDriverId) : '');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/transport/drivers/approval/${leave.driverLeaveId}/substitutes`).then((r) => setCands(r.data)).catch((e) => setError(errorText(e))); }, [leave.driverLeaveId]);
  async function submit(e) {
    e.preventDefault();
    if (mode === 'Substitute' && !pick) { setError('Choose the substitute driver.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/transport/drivers/approval/${leave.driverLeaveId}`, { action: mode, remarks, substituteDriverId: pick ? Number(pick) : null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Driver Leave Approval" title={mode === 'Approve' ? `Approve ${leave.driverName}'s leave` : `Substitute for ${leave.driverName}`} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{mode === 'Approve' ? (pick ? 'Approve with substitute' : 'Approve without substitute') : 'Save substitute'}</button></>}>
      <Flash error={error} />
      <LeaveCard r={leave} />
      <section className="vis-sec">
        <h4><span>1</span> Substitute driver <small className="muted" style={{ fontWeight: 400 }}>{leave.routesAffected ? `covers ${leave.routesAffected}` : '(the driver has no run in this session)'}</small></h4>
        <div className="dl-cands">
          {mode === 'Approve' && <label className={`dl-cand ${pick === '' ? 'on' : ''}`}><input type="radio" name="sub" checked={pick === ''} onChange={() => setPick('')} /><span><b>No substitute now</b><small>Choose one later from the approved list</small></span></label>}
          {(cands ?? []).map((c) => (
            <label key={c.driverId} className={`dl-cand ${pick === String(c.driverId) ? 'on' : ''} ${c.available ? '' : 'off'}`} title={c.why ?? 'Available'}>
              <input type="radio" name="sub" disabled={!c.available} checked={pick === String(c.driverId)} onChange={() => setPick(String(c.driverId))} />
              <span><b>{c.driverName}</b><small>{c.ownRoutes ? `Own route: ${c.ownRoutes}` : 'No route of their own (spare driver)'}{c.contactNumber ? ` · 📞 ${c.contactNumber}` : ''}</small></span>
              {c.available ? <span className="status s-ok">Available</span> : <span className="status s-bad">{c.why}</span>}
            </label>
          ))}
          {cands && !cands.length && <div className="muted small">There is no other active driver.</div>}
          {!cands && <div className="muted small">Loading…</div>}
        </div>
      </section>
      {mode === 'Approve' && <section className="vis-sec"><h4><span>2</span> Remarks <small className="muted" style={{ fontWeight: 400 }}>(optional)</small></h4><textarea rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} style={{ width: '100%' }} /></section>}
    </Drawer>
  );
}

export function DriverLeaveApproval({ rights }) {
  const [status, setStatus] = useState('Pending');
  const [d, reload, error] = useLoad('/transport/drivers/approval', { ...(status && { status }) });
  const [drawer, setDrawer] = useState(null);
  const canEdit = !!rights?.canEdit;
  const today = isoDate();
  async function reject(r) {
    const reason = await ask({ title: `Reject ${r.driverName}'s leave?`, text: `${dayText(r)} · ${r.session}`, placeholder: 'Reason for rejecting', confirmText: 'Reject', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/transport/drivers/approval/${r.driverLeaveId}`, { action: 'Reject', remarks: reason }); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not reject'); }
  }
  async function clearSub(r) {
    if (!(await confirm({ title: `Remove ${r.substituteName} as the substitute?`, text: `${r.routesAffected ?? ''} will have no driver on ${dayText(r)}.`, confirmText: 'Remove', danger: true }))) return;
    try { const { data } = await api.post(`/transport/drivers/approval/${r.driverLeaveId}`, { action: 'Substitute', clearSubstitute: true }); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not change'); }
  }
  const list = d?.requests ?? [];
  const cover = d?.today ?? [];
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Driver Leave Approval" text="Approve or reject drivers' leave and choose the substitute (alternative) driver. Only drivers who are free in that session, not on leave and with a valid license can be chosen." art={<SteeringArt />}>
        <div className="hb-stats"><span><b>{cover.length}</b> run{cover.length === 1 ? '' : 's'} covered today</span><span className={cover.some((c) => !c.substituteDriverId) ? 'hb-bad' : ''}><b>{cover.filter((c) => !c.substituteDriverId).length}</b> without a driver</span></div>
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
      {drawer && <SubstituteDrawer leave={drawer.leave} mode={drawer.mode} onClose={() => setDrawer(null)} onDone={() => { setDrawer(null); reload(); }} />}
    </div>
  );
}

/** Today's cover for the transport dashboard: drivers on leave and their substitutes. */
export function DriverCoverStrip() {
  const [d] = useLoad('/transport/drivers/cover');
  const go = useGo();
  if (!d || (!d.today.length && !d.counts?.pending && !d.counts?.needSubstitute)) return null;
  return (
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
  );
}
