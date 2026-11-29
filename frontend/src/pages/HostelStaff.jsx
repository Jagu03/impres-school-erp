import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, fmtDateTime, fmtTime, isoDate } from '../format.js';
import { GenderBadge, HostelBanner, PersonChip, ShiftArt } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart, StackedBarChart, StackedRows, TrendLine } from '../components/HostelCharts.jsx';
import { CalendarIcon } from '../components/HostelIcons.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';

/*
 * Hostel Management, phase 2 (backend: Controllers/HostelStaffControllers.cs, database/School/13_HostelStaff.sql).
 *   HostelStaffAttendance - daily register of wardens / hostel staff, month summary
 *   WardenLeave           - a warden applies for leave and follows it
 *   WardenLeaveApproval   - Hostel Admin approves / rejects and sets the substitute warden
 *   DutyRoster            - who is on duty in which hostel and shift, day by day
 * Wardens & Hostel Staff and Warden Shifts are master screens (screens.jsx).
 */

const STATUSES = ['Present', 'Half Day', 'Absent', 'Leave', 'On Duty'];
const TONE = { Pending: 's-warn', Approved: 's-ok', Rejected: 's-bad', Cancelled: 's-done', Present: 's-ok', 'Half Day': 's-info', Absent: 's-bad', Leave: 's-warn', 'On Duty': 's-info' };
const Status = ({ value }) => (value ? <span className={`status ${TONE[value] ?? ''}`}>{value}</span> : <span className="muted small">Not marked</span>);
const days = (r) => `${fmtDate(r.fromDate)}${r.toDate !== r.fromDate ? ` – ${fmtDate(r.toDate)}` : ''} (${r.days} day${r.days === 1 ? '' : 's'})`;

/* --------------------------------------------------------------------------------------------- attendance */
const ATT_SERIES = [
  { key: 'present', label: 'Present', color: '--hc-present' }, { key: 'halfDay', label: 'Half day', color: '--hc-half' },
  { key: 'leave', label: 'Leave', color: '--hc-leave' }, { key: 'onDuty', label: 'On duty', color: '--hc-duty' }, { key: 'absent', label: 'Absent', color: '--hc-absent' },
];
const shortDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const weekDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
const rate = (d) => (Number(d.marked) ? Math.round(((Number(d.present) + Number(d.onDuty) + Number(d.halfDay) * 0.5) / Number(d.marked)) * 100) : null);

function StaffCharts() {
  const [period, setPeriod] = useState('week');
  const [days, setDays] = useState(null);
  const [month, setMonth] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const to = isoDate(); const f = new Date();
    if (period === 'week') f.setDate(f.getDate() - 6); else if (period === 'month') f.setDate(1); else f.setDate(f.getDate() - 29);
    setDays(null); setError('');
    api.get('/hostel-staff/attendance/daily', { params: { from: isoDate(f), to } }).then((r) => setDays(r.data)).catch((e) => { setError(errorText(e)); setDays([]); });
  }, [period]);
  useEffect(() => {
    const d = new Date();
    api.get('/hostel-staff/attendance/summary', { params: { year: d.getFullYear(), month: d.getMonth() + 1 } }).then((r) => setMonth(r.data)).catch(() => setMonth([]));
  }, []);
  const list = days ?? [];
  const today = list.find((d) => d.attendanceDate === isoDate()) ?? {};
  const marked = list.filter((d) => Number(d.marked) > 0);
  const avg = marked.length ? Math.round(marked.reduce((a, d) => a + rate(d), 0) / marked.length) : null;
  const tiles = [
    ['Present today', Number(today.present ?? 0) + Number(today.onDuty ?? 0), '--hc-present'], ['On leave today', today.leave ?? 0, '--hc-leave'],
    ['Absent today', today.absent ?? 0, '--hc-absent'], [`Average attendance (${period === 'week' ? '7 days' : period === 'month' ? 'this month' : '30 days'})`, avg == null ? '—' : `${avg}%`, '--hc-1'],
  ];
  return (
    <>
      <div className="page-head">
        <div className="bed-legend">
          {[['week', 'This week'], ['month', 'This month'], ['30', 'Last 30 days']].map(([v, l]) => <button key={v} type="button" className={`chip ${period === v ? 'on' : ''}`} onClick={() => setPeriod(v)}>{l}</button>)}
        </div>
      </div>
      <Flash error={error} />
      <div className="hc-tiles">
        {tiles.map(([l, v, c]) => <div key={l} className="hc-tile" style={{ '--t': `var(${c})` }}><b>{days ? v : '…'}</b><span>{l}</span></div>)}
      </div>
      <div className="hc-grid2">
        <ChartCard wide title="Daily attendance" note="Hover a bar for the numbers. Days with no bar were not marked.">
          <StackedBarChart series={ATT_SERIES} data={list.map((d) => ({ label: period === 'week' ? weekDay(d.attendanceDate) : shortDay(d.attendanceDate), sub: period === 'week' ? shortDay(d.attendanceDate) : null, title: fmtDate(d.attendanceDate), values: d }))} />
        </ChartCard>
        <ChartCard title="Attendance rate" note="Present + on duty + half of half-days, out of those marked.">
          <TrendLine label="Attendance" points={list.map((d) => ({ label: shortDay(d.attendanceDate), title: fmtDate(d.attendanceDate), value: rate(d) }))} />
        </ChartCard>
        <ChartCard title="This month by person" note="Days marked in each status.">
          <StackedRows series={ATT_SERIES} rows={(month ?? []).map((m) => ({ label: m.wardenName, sub: `${m.staffRole} · ${m.hostelName}`, values: m }))} emptyText="No attendance this month yet." />
        </ChartCard>
      </div>
    </>
  );
}

export function HostelStaffAttendance({ rights }) {
  const [tab, setTab] = useState('charts');
  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Hostel Staff Attendance" text="Charts of daily, weekly and monthly attendance of wardens and hostel staff, the daily register, and the month summary."
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#dcfce7" />{[[14, 30], [24, 18], [34, 24], [44, 12]].map(([x, h]) => <rect key={x} x={x} y={50 - h - 4} width="7" height={h} rx="2" fill="#16a34a" />)}<rect x="10" y="48" width="44" height="2.5" rx="1" fill="#15803d" /></svg>} />
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'charts' ? 'on' : ''}`} onClick={() => setTab('charts')}>Charts</button>
        <button type="button" className={`chip ${tab === 'day' ? 'on' : ''}`} onClick={() => setTab('day')}>Daily register</button>
        <button type="button" className={`chip ${tab === 'month' ? 'on' : ''}`} onClick={() => setTab('month')}>Month summary</button>
      </div>
      {tab === 'charts' ? <StaffCharts /> : tab === 'day' ? <DayRegister canEdit={!!rights?.canEdit} /> : <MonthSummary />}
    </div>
  );
}

function DayRegister({ canEdit }) {
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const load = useCallback(() => {
    setError(''); setRows(null); setDirty(false);
    api.get('/hostel-staff/attendance', { params: { date } })
      // someone on approved leave and not marked yet starts as Leave
      .then((r) => setRows(r.data.map((x) => ({ ...x, status: x.status ?? (x.onApprovedLeave ? 'Leave' : ''), checkInTime: x.checkInTime ?? '', checkOutTime: x.checkOutTime ?? '', remarks: x.remarks ?? '' }))))
      .catch((e) => { setError(errorText(e)); setRows([]); });
  }, [date]);
  useEffect(() => { load(); }, [load]);
  const set = (id, patch) => { setDirty(true); setRows((rs) => rs.map((r) => (r.wardenId === id ? { ...r, ...patch } : r))); };
  const allPresent = () => { setDirty(true); setRows((rs) => rs.map((r) => (r.status || r.onApprovedLeave ? r : { ...r, status: 'Present', checkInTime: r.checkInTime || r.shiftStart }))); };

  async function save() {
    const marked = rows.filter((r) => r.status);
    if (!marked.length) { setError('Mark at least one person.'); return; }
    setBusy(true); setError('');
    try {
      const body = marked.map((r) => ({ WardenId: r.wardenId, Status: r.status, CheckInTime: r.checkInTime, CheckOutTime: r.checkOutTime, Remarks: r.remarks }));
      const { data } = await api.put('/hostel-staff/attendance', body, { params: { date } });
      saved(data.message); load();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  const count = (s) => (rows ?? []).filter((r) => r.status === s).length;
  return (
    <>
      <div className="page-head">
        <label className="hostel-filter">Date <DateInput value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} /></label>
        <span className="muted small">{STATUSES.map((s) => `${s} ${count(s)}`).join(' · ')} · Not marked {(rows ?? []).filter((r) => !r.status).length}</span>
        <div className="spacer" />
        {canEdit && <button type="button" className="btn" onClick={allPresent} disabled={!rows?.length}>Mark the rest present</button>}
        {canEdit && <button type="button" className="btn primary" onClick={save} disabled={busy || !dirty}>Save attendance</button>}
      </div>
      <Flash error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Hostel / shift</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Remarks</th></tr></thead>
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.wardenId}>
                <td><b>{r.wardenName}</b><div className="muted small">{r.employeeId}{r.onApprovedLeave && <> · <span className="status s-warn">On approved leave</span></>}</div></td>
                <td>{r.staffRole}</td>
                <td>{r.hostelName}<div className="muted small">{r.shiftName} {fmtTime(r.shiftStart)} – {fmtTime(r.shiftEnd)}{r.overnight ? ' (next day)' : ''}</div></td>
                <td>
                  {canEdit ? (
                    <select value={r.status} onChange={(e) => set(r.wardenId, { status: e.target.value })} aria-label={`Status of ${r.wardenName}`}>
                      <option value="">Not marked</option>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  ) : <Status value={r.status} />}
                </td>
                <td><input type="time" value={r.checkInTime} disabled={!canEdit || ['Absent', 'Leave'].includes(r.status)} onChange={(e) => set(r.wardenId, { checkInTime: e.target.value })} aria-label="Check-in time" /></td>
                <td><input type="time" value={r.checkOutTime} disabled={!canEdit || ['Absent', 'Leave'].includes(r.status)} onChange={(e) => set(r.wardenId, { checkOutTime: e.target.value })} aria-label="Check-out time" /></td>
                <td><input value={r.remarks} maxLength={300} disabled={!canEdit} onChange={(e) => set(r.wardenId, { remarks: e.target.value })} aria-label="Remarks" /></td>
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={7} className="muted center">No active wardens or hostel staff. Add them in Wardens &amp; Hostel Staff.</td></tr>}
            {!rows && <tr><td colSpan={7} className="muted center">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function MonthSummary() {
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const [y, m] = month.split('-').map(Number);
    setRows(null); setError('');
    api.get('/hostel-staff/attendance/summary', { params: { year: y, month: m } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [month]);
  return (
    <>
      <div className="page-head"><label className="hostel-filter">Month <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label></div>
      <Flash error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Hostel</th><th className="right">Present</th><th className="right">Half day</th><th className="right">Absent</th><th className="right">Leave</th><th className="right">On duty</th><th className="right">Days marked</th></tr></thead>
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.wardenId}>
                <td><b>{r.wardenName}</b><div className="muted small">{r.employeeId}</div></td><td>{r.staffRole}</td><td>{r.hostelName}</td>
                <td className="right">{r.present}</td><td className="right">{r.halfDay}</td><td className="right">{r.absent}</td><td className="right">{r.leave}</td><td className="right">{r.onDuty}</td><td className="right">{r.markedDays}</td>
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={9} className="muted center">No records.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------------------------ warden: leave */
export function WardenLeave({ rights }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/hostel-staff/leave/my').then((r) => setData(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);

  async function apply(e) {
    e.preventDefault();
    if (!form.fromDate || !form.toDate) { setError('Enter the from and to dates.'); return; }
    if (form.toDate < form.fromDate) { setError('The to date must be on or after the from date.'); return; }
    if (form.reason.trim().length < 3) { setError('Enter the reason.'); return; }
    setBusy(true); setError('');
    try { const r = await api.post('/hostel-staff/leave/my', form); saved(r.data.message); setForm(null); load(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  async function cancel(r) {
    if (!(await confirm({ title: 'Cancel this leave request?', text: days(r), confirmText: 'Cancel request' }))) return;
    try { const x = await api.post(`/hostel-staff/leave/my/${r.wardenLeaveId}/cancel`); saved(x.data.message); load(); } catch (err) { setError(errorText(err)); }
  }

  if (data && !data.linked) {
    return <div className="card"><h3>Not a warden login</h3><p className="muted">Your login is not linked to an active record in Wardens &amp; Hostel Staff. Ask the Hostel Admin to add you (Staff Details → Wardens &amp; Hostel Staff).</p></div>;
  }
  return (
    <div className="hostel-page">
      <div className="page-head">
        {data?.me && <span><b>{data.me.wardenName}</b> <span className="muted small">{data.me.staffRole} · {data.me.hostelName} · {data.me.shiftName} shift</span></span>}
        <div className="spacer" />
        {rights?.canAdd && data?.linked && <button type="button" className="btn primary" onClick={() => setForm({ fromDate: isoDate(), toDate: isoDate(), reason: '' })}>+ Apply for leave</button>}
      </div>
      <Flash error={form ? '' : error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Dates</th><th>Reason</th><th>Status</th><th>Substitute</th><th>Decision</th><th /></tr></thead>
          <tbody>
            {(data?.requests ?? []).map((r) => (
              <tr key={r.wardenLeaveId}>
                <td className="nowrap">{days(r)}</td><td>{r.reason}</td><td><Status value={r.status} /></td>
                <td>{r.substituteName || <span className="muted">—</span>}</td>
                <td>{r.decidedByName ? <>{r.decidedByName}<div className="muted small">{fmtDateTime(r.decidedDateTime)}{r.decisionRemarks ? ` · ${r.decisionRemarks}` : ''}</div></> : <span className="muted">Waiting</span>}</td>
                <td className="right">{r.status === 'Pending' && <button type="button" className="btn small" onClick={() => cancel(r)}>Cancel</button>}</td>
              </tr>
            ))}
            {data?.requests?.length === 0 && <tr><td colSpan={6} className="muted center">No leave requests yet.</td></tr>}
            {!data && <tr><td colSpan={6} className="muted center">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      {form && (
        <Drawer kicker="Hostel" title="Apply for leave" onClose={() => setForm(null)} onSubmit={apply}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Close</button><button className="btn primary" disabled={busy}>Send to Hostel Admin</button></>}>
          <Flash error={error} />
          <div className="form-grid drawer-grid">
            <label>From <span className="req">*</span><DateInput value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value, toDate: form.toDate < e.target.value ? e.target.value : form.toDate })} /></label>
            <label>To <span className="req">*</span><DateInput value={form.toDate} min={form.fromDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></label>
            <label className="wide">Reason <span className="req">*</span><textarea rows={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
          </div>
          <p className="muted small">Only the Hostel Admin approves hostel leave. They also choose who stands in for you.</p>
        </Drawer>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------------- Hostel Admin: approval */
function DecisionDrawer({ row, mode, onClose, onDone }) {
  const [subs, setSubs] = useState(null);
  const [f, setF] = useState({ substituteWardenId: row.substituteWardenId ? String(row.substituteWardenId) : '', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/hostel-staff/leave/${row.wardenLeaveId}/substitutes`).then((r) => setSubs(r.data)).catch(() => setSubs([])); }, [row.wardenLeaveId]);

  async function submit(e) {
    e.preventDefault();
    if (mode === 'Substitute' && !f.substituteWardenId) { setError('Choose the substitute warden.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/hostel-staff/leave/${row.wardenLeaveId}/decision`, { action: mode, remarks: f.remarks, substituteWardenId: f.substituteWardenId ? Number(f.substituteWardenId) : null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker={`${row.wardenName} · ${row.hostelName} · ${row.shiftName} shift`} title={mode === 'Approve' ? 'Approve leave' : 'Substitute warden'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{mode === 'Approve' ? 'Approve' : 'Save substitute'}</button></>}>
      <Flash error={error} />
      <p><b>{days(row)}</b><br /><span className="muted">{row.reason}</span></p>
      <div className="form-grid drawer-grid">
        <label className="wide">Substitute warden {mode === 'Substitute' && <span className="req">*</span>}
          <select value={f.substituteWardenId} onChange={(e) => setF({ ...f, substituteWardenId: e.target.value })} disabled={!subs}>
            <option value="">{!subs ? 'Loading…' : mode === 'Approve' ? 'Choose later' : 'Choose'}</option>
            {(subs ?? []).map((s) => <option key={s.wardenId} value={s.wardenId}>{s.wardenDisplayName}{s.sameHostel ? ' ★ same hostel' : ''}</option>)}
          </select>
        </label>
        <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></label>
      </div>
      <p className="muted small">Only active wardens and assistant wardens who are not on leave on these days are offered.</p>
    </Drawer>
  );
}

const d10 = (v) => String(v ?? '').slice(0, 10);
const dayMon = (iso) => new Date(`${d10(iso)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const weekDayOf = (iso) => new Date(`${d10(iso)}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
const agoDays = (iso) => { const n = Math.round((new Date(`${isoDate()}T00:00:00`) - new Date(`${d10(iso)}T00:00:00`)) / 864e5); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
/** Where an approved leave stands today: Upcoming, On leave now, Completed. */
const phase = (r) => (d10(r.fromDate) > isoDate() ? 'Upcoming' : d10(r.toDate) < isoDate() ? 'Completed' : 'On leave now');
const overlaps = (a, b) => d10(a.fromDate) <= d10(b.toDate) && d10(a.toDate) >= d10(b.fromDate);

function LeaveDates({ r }) {
  return (
    <div className="wl-dates">
      <div className="wl-cal"><span>{weekDayOf(r.fromDate)}</span><b>{dayMon(r.fromDate)}</b></div>
      {d10(r.toDate) !== d10(r.fromDate) && <><span className="wl-arrow" aria-hidden="true">→</span><div className="wl-cal"><span>{weekDayOf(r.toDate)}</span><b>{dayMon(r.toDate)}</b></div></>}
      <span className="wl-days"><b>{r.days}</b> day{r.days === 1 ? '' : 's'}</span>
    </div>
  );
}

/** Applied → decided steps of a request. */
function LeaveSteps({ r }) {
  const decided = r.status !== 'Pending';
  return (
    <ol className="wl-steps">
      <li className="done"><i />Applied <span>{agoDays(r.createdDateTime)}</span></li>
      <li className={decided ? `done ${r.status === 'Rejected' ? 'bad' : r.status === 'Cancelled' ? 'off' : ''}` : 'now'}>
        <i />{decided ? r.status : 'Waiting for the Hostel Admin'}{decided && r.decidedByName && <span>by {r.decidedByName}{r.decidedDateTime ? `, ${fmtDateTime(r.decidedDateTime)}` : ''}</span>}
      </li>
      {r.status === 'Approved' && <li className={r.substituteName ? 'done' : 'warn'}><i />{r.substituteName ? <>Substitute: <b>{r.substituteName}</b></> : 'No substitute yet'}</li>}
    </ol>
  );
}

function WardenLeaveCard({ r, all, canEdit, onDecide, onReject }) {
  const clash = r.status === 'Pending' ? all.filter((x) => x.wardenLeaveId !== r.wardenLeaveId && x.status === 'Approved' && x.hostelId === r.hostelId && overlaps(x, r)) : [];
  const ph = r.status === 'Approved' ? phase(r) : null;
  return (
    <article className={`card wl-card st-${r.status.toLowerCase()}`}>
      <header>
        <PersonChip name={r.wardenName} sub={`${r.employeeId} · ${r.staffRole}`} tone={roleTone(r.staffRole)} />
        <div className="wl-tags"><Status value={r.status} />{ph && <span className={`wl-phase ${ph === 'On leave now' ? 'now' : ph === 'Upcoming' ? 'up' : 'past'}`}>{ph}</span>}</div>
      </header>
      <div className="wl-where">🏨 {r.hostelName} · 🕒 {r.shiftName} shift</div>
      <LeaveDates r={r} />
      <p className="wl-reason">“{r.reason}”</p>
      {clash.length > 0 && <div className="wl-clash">⚠ Also on leave then in {r.hostelName}: {clash.map((c) => c.wardenName).join(', ')}</div>}
      <LeaveSteps r={r} />
      {r.decisionRemarks && <div className="muted small">Remarks: {r.decisionRemarks}</div>}
      {canEdit && (r.status === 'Pending' || (r.status === 'Approved' && d10(r.toDate) >= isoDate())) && (
        <footer>
          {r.status === 'Pending' && <><button type="button" className="btn small danger" onClick={() => onReject(r)}>Reject</button><button type="button" className="btn small primary" onClick={() => onDecide({ row: r, mode: 'Approve' })}>Approve…</button></>}
          {r.status === 'Approved' && <button type="button" className={`btn small ${r.substituteName ? '' : 'primary'}`} onClick={() => onDecide({ row: r, mode: 'Substitute' })}>{r.substituteName ? 'Change substitute' : 'Set substitute'}</button>}
        </footer>
      )}
    </article>
  );
}

export function WardenLeaveApproval({ rights }) {
  const [tab, setTab] = useState('Pending');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null);
  const [hostel, setHostel] = useState('');
  const [search, setSearch] = useState('');
  const load = useCallback(() => {
    api.get('/hostel-staff/leave').then((r) => { setRows(r.data); setError(''); }).catch((e) => { setError(errorText(e)); setRows([]); });
  }, []);
  useEffect(() => { load(); }, [load]);
  const canEdit = !!rights?.canEdit;
  const all = rows ?? [];

  async function reject(r) {
    const remarks = await ask({ title: `Reject ${r.wardenName}'s leave?`, text: days(r), placeholder: 'Reason for rejecting', confirmText: 'Reject', danger: true });
    if (!remarks) return;
    try { const { data } = await api.post(`/hostel-staff/leave/${r.wardenLeaveId}/decision`, { action: 'Reject', remarks }); saved(data.message); load(); } catch (e) { setError(errorText(e)); }
  }

  const hostels = [...new Map(all.map((r) => [r.hostelId, r.hostelName])).entries()];
  const q = search.trim().toLowerCase();
  const shown = all.filter((r) => (!hostel || String(r.hostelId) === hostel) && (!q || `${r.wardenName} ${r.employeeId} ${r.reason}`.toLowerCase().includes(q)));
  const approved = all.filter((r) => r.status === 'Approved');
  const stats = [
    ['Waiting for a decision', all.filter((r) => r.status === 'Pending').length, '#d97706', '⏳'],
    ['On leave today', approved.filter((r) => phase(r) === 'On leave now').length, '#7c3aed', '🏖️'],
    ['Approved, coming up', approved.filter((r) => phase(r) === 'Upcoming').length, '#2563eb', '📅'],
    ['Approved without a substitute', approved.filter((r) => phase(r) !== 'Completed' && !r.substituteName).length, '#dc2626', '🔁'],
  ];
  const tabs = [['Pending', 'Pending'], ['Approved', 'Approved'], ['History', 'All requests & history']];
  const cards = tab === 'Pending' ? shown.filter((r) => r.status === 'Pending')
    : shown.filter((r) => r.status === 'Approved').sort((a, b) => ({ 'On leave now': 0, Upcoming: 1, Completed: 2 }[phase(a)] - { 'On leave now': 0, Upcoming: 1, Completed: 2 }[phase(b)]) || d10(a.fromDate).localeCompare(d10(b.fromDate)));
  // history: days taken this year per person (approved)
  const year = String(new Date().getFullYear());
  const perPerson = [...approved.filter((r) => d10(r.fromDate).startsWith(year)).reduce((m, r) => m.set(r.wardenName, (m.get(r.wardenName) ?? 0) + Number(r.days)), new Map()).entries()]
    .map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const columns = useMemo(() => [
    { key: 'name', label: 'Warden / staff', text: (r) => r.wardenName, cell: (r) => <><b>{r.wardenName}</b><div className="muted small">{r.employeeId} · {r.staffRole}</div></> },
    { key: 'hostel', label: 'Hostel', text: (r) => r.hostelName, filter: 'select' },
    { key: 'shift', label: 'Shift', text: (r) => r.shiftName, filter: 'select' },
    { key: 'from', label: 'From', text: (r) => d10(r.fromDate) }, { key: 'to', label: 'To', text: (r) => d10(r.toDate) },
    { key: 'days', label: 'Days', text: (r) => String(r.days) },
    { key: 'reason', label: 'Reason', text: (r) => r.reason },
    { key: 'status', label: 'Status', text: (r) => r.status, cell: (r) => <Status value={r.status} />, filter: 'select' },
    { key: 'sub', label: 'Substitute', text: (r) => r.substituteName ?? '' },
    { key: 'by', label: 'Decided by', text: (r) => r.decidedByName ?? '' },
    { key: 'on', label: 'Decided on', text: (r) => (r.decidedDateTime ? fmtDateTime(r.decidedDateTime) : '') },
    { key: 'applied', label: 'Applied on', text: (r) => (r.createdDateTime ? fmtDateTime(r.createdDateTime) : '') },
  ], []);
  const grid = useGrid(shown, columns, { id: 'warden-leave-history', title: 'Warden Leave History', pageSize: 25 });

  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Warden Leave Approval" text="Leave requests from wardens and hostel staff. Approve with a substitute who covers the shift, or reject with a reason. Nobody can decide on their own leave."
        art={<CalendarIcon size={70} />} />
      <div className="hdash-tiles">
        {stats.map(([l, v, c, ico]) => <div key={l} className="hdash-tile" style={{ '--tone': c }}><span className="hdash-tile-ico" aria-hidden="true" style={{ fontSize: 20 }}>{ico}</span><div><div className="hdash-tile-v">{rows ? v : '…'}</div><div className="hdash-tile-l">{l}</div></div></div>)}
      </div>
      <div className="page-head">
        <div className="bed-legend">
          {tabs.map(([k, l]) => <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}{k === 'Pending' && stats[0][1] > 0 && <span className="chip-n">{stats[0][1]}</span>}</button>)}
        </div>
        <label className="hostel-filter">Hostel<select value={hostel} onChange={(e) => setHostel(e.target.value)}><option value="">All hostels</option>{hostels.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <input className="search" placeholder="Search name or reason…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <Flash error={error} />
      {tab === 'History' ? (
        <div className="hc-grid2 wl-hist">
          <ChartCard title={`Leave days taken in ${year}`} note="Approved leave, by person."><HBarChart rows={perPerson} unit=" d" emptyText="No approved leave this year." /></ChartCard>
          <div><GridTable grid={grid} rowKey={(r) => r.wardenLeaveId} loading={!rows} total={shown.length} empty="No leave requests." /></div>
        </div>
      ) : (
        <div className="wl-grid">
          {cards.map((r) => <WardenLeaveCard key={r.wardenLeaveId} r={r} all={all} canEdit={canEdit} onDecide={setDeciding} onReject={reject} />)}
          {rows && !cards.length && <div className="card muted center wl-empty">{tab === 'Pending' ? '✅ No leave request is waiting for a decision.' : 'No approved leave.'}</div>}
          {!rows && <div className="card muted center">Loading…</div>}
        </div>
      )}
      {deciding && <DecisionDrawer row={deciding.row} mode={deciding.mode} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); load(); }} />}
    </div>
  );
}

/* --------------------------------------------------------------------------------------------- duty roster */
const prevDay = (iso) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() - 1); return isoDate(d); };
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return isoDate(d); };
const roleTone = (role) => (role === 'Warden' ? 'm' : role === 'Assistant Warden' ? 'v' : 'n');

export function DutyRoster({ rights }) {
  const [date, setDate] = useState(isoDate());
  const [data, setData] = useState(null);
  const [duties, setDuties] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canEdit = !!rights?.canEdit;
  const toRow = (d) => ({ key: `${d.dutyId ?? Math.random()}`, hostelId: String(d.hostelId), shiftId: String(d.shiftId), wardenId: String(d.wardenId), blockFloor: d.blockFloor ?? '', dutyNotes: d.dutyNotes ?? '' });

  const load = useCallback(() => {
    setError(''); setData(null); setDirty(false);
    api.get('/hostel-staff/duty', { params: { date } }).then((r) => { setData(r.data); setDuties(r.data.duties.map(toRow)); }).catch((e) => setError(errorText(e)));
  }, [date]);
  useEffect(() => { load(); }, [load]);

  const people = data?.people ?? [];
  const person = useMemo(() => Object.fromEntries(people.map((p) => [String(p.wardenId), p])), [people]);
  const savedBy = useMemo(() => Object.fromEntries((data?.duties ?? []).map((d) => [String(d.wardenId), d])), [data]);
  const change = (key, patch) => { setDirty(true); setDuties((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d))); };
  const add = (hostelId, shiftId, wardenId) => { if (!wardenId) return; setDirty(true); setDuties((ds) => [...ds, { key: `n${Date.now()}${wardenId}`, hostelId: String(hostelId), shiftId: String(shiftId), wardenId: String(wardenId), blockFloor: '', dutyNotes: '' }]); };
  const remove = (key) => { setDirty(true); setDuties((ds) => ds.filter((d) => d.key !== key)); };
  const fromStaffList = () => {
    setDirty(true);
    setDuties(people.filter((p) => !p.onApprovedLeave).map((p) => ({ key: `s${p.wardenId}`, hostelId: String(p.hostelId), shiftId: String(p.shiftId), wardenId: String(p.wardenId), blockFloor: '', dutyNotes: '' })));
  };
  async function copyPrevious() {
    try {
      const { data: prev } = await api.get('/hostel-staff/duty', { params: { date: prevDay(date) } });
      if (!prev.duties.length) { setError(`No roster on ${fmtDate(prevDay(date))} to copy.`); return; }
      setDirty(true); setError('');
      setDuties(prev.duties.map((d) => ({ ...toRow(d), key: `c${d.dutyId}` })));
    } catch (e) { setError(errorText(e)); }
  }
  async function save() {
    setBusy(true); setError('');
    try {
      const body = duties.map((d) => ({ HostelId: Number(d.hostelId), ShiftId: Number(d.shiftId), WardenId: Number(d.wardenId), BlockFloor: d.blockFloor, DutyNotes: d.dutyNotes }));
      const { data: r } = await api.put('/hostel-staff/duty', body, { params: { date } });
      saved(r.message); load();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function go(d) { if (dirty && !(await confirm({ title: 'Leave without saving?', text: 'The changes to this day are not saved.', confirmText: 'Leave', icon: 'question' }))) return; setDate(d); }

  const shifts = data?.shifts ?? [];
  const hostels = data?.hostels ?? [];
  const onDuty = new Set(duties.map((d) => d.wardenId));
  const free = people.filter((p) => !onDuty.has(String(p.wardenId)));
  const weekday = new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Warden Duty Roster" text="Who is on duty in which hostel and shift. People on approved leave cannot be put on duty; their substitute is offered."
        art={<ShiftArt name="Night" size={72} />}>
        <div className="hb-stats"><span><b>{duties.length}</b> duties</span><span><b>{free.length}</b> without duty</span><span><b>{people.filter((p) => p.onApprovedLeave).length}</b> on leave</span></div>
      </HostelBanner>
      <div className="page-head">
        <div className="seg">
          <button type="button" onClick={() => go(addDays(date, -1))} aria-label="Previous day">‹</button>
          <DateInput value={date} onChange={(e) => go(e.target.value)} />
          <button type="button" onClick={() => go(addDays(date, 1))} aria-label="Next day">›</button>
        </div>
        <b className="roster-day">{weekday}</b>
        <div className="spacer" />
        {canEdit && <>
          <button type="button" className="btn" onClick={copyPrevious} disabled={!data}>Copy previous day</button>
          <button type="button" className="btn" onClick={fromStaffList} disabled={!data}>Fill from staff list</button>
          <button type="button" className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save roster'}</button>
        </>}
      </div>
      <Flash error={error} />
      {!data && !error && <div className="card muted center">Loading…</div>}
      {data && (
        <div className="roster-wrap card">
          <div className="roster" style={{ gridTemplateColumns: `minmax(150px, 190px) repeat(${Math.max(1, shifts.length)}, minmax(210px, 1fr))` }}>
            <div className="roster-corner">Hostel</div>
            {shifts.map((s) => (
              <div key={s.shiftId} className="roster-shift">
                <ShiftArt name={s.shiftName} start={s.startTime} size={38} />
                <div><b>{s.shiftName}</b><span className="muted small">{fmtTime(s.startTime)} – {fmtTime(s.endTime)}{s.overnight ? ' (next day)' : ''}</span></div>
              </div>
            ))}
            {hostels.map((h) => (
              <div key={h.hostelId} className="roster-row" style={{ display: 'contents' }}>
                <div className="roster-hostel"><GenderBadge type={h.hostelType} size={30} /><b>{h.hostelName}</b></div>
                {shifts.map((s) => {
                  const here = duties.filter((d) => d.hostelId === String(h.hostelId) && d.shiftId === String(s.shiftId));
                  const busyInShift = new Set(duties.filter((d) => d.shiftId === String(s.shiftId)).map((d) => d.wardenId));
                  return (
                    <div key={s.shiftId} className={`roster-cell ${here.length ? '' : 'empty'}`}>
                      {here.map((d) => {
                        const p = person[d.wardenId];
                        const leave = p?.onApprovedLeave;
                        const sub = savedBy[d.wardenId]?.substituteWardenId;
                        return (
                          <div key={d.key} className={`roster-duty ${leave ? 'leave' : ''}`}>
                            <div className="roster-duty-top">
                              <PersonChip name={p?.wardenName ?? 'Unknown'} sub={p?.staffRole} tone={roleTone(p?.staffRole)} />
                              {canEdit && <button type="button" className="roster-x" aria-label="Remove duty" onClick={() => remove(d.key)}>×</button>}
                            </div>
                            {leave && <div className="small duty-warn">On approved leave. {sub && canEdit
                              ? <button type="button" className="link-btn" onClick={() => change(d.key, { wardenId: String(sub) })}>Put {savedBy[d.wardenId].substituteName} on duty</button>
                              : 'Choose someone else.'}</div>}
                            {canEdit ? (
                              <input className="roster-note" value={d.dutyNotes} maxLength={300} placeholder="Notes (e.g. night round 11 pm)" onChange={(e) => change(d.key, { dutyNotes: e.target.value })} aria-label="Notes" />
                            ) : d.dutyNotes && <div className="muted small">{d.dutyNotes}</div>}
                          </div>
                        );
                      })}
                      {canEdit && (
                        <select className="roster-add" value="" onChange={(e) => add(h.hostelId, s.shiftId, e.target.value)} aria-label={`Add a person to ${h.hostelName}, ${s.shiftName}`}>
                          <option value="">+ Add person</option>
                          {people.filter((x) => !busyInShift.has(String(x.wardenId))).map((x) => (
                            <option key={x.wardenId} value={x.wardenId} disabled={x.onApprovedLeave}>{x.wardenName} – {x.staffRole}{x.hostelId !== h.hostelId ? ` (${x.hostelName})` : ''}{x.onApprovedLeave ? ' · on leave' : ''}</option>
                          ))}
                        </select>
                      )}
                      {!canEdit && !here.length && <span className="muted small">No one</span>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      {data && free.length > 0 && (
        <section className="card roster-free">
          <b>Without a duty on {fmtDate(date)}</b>
          <div className="roster-free-list">
            {free.map((p) => (
              <span key={p.wardenId} className={`roster-free-item ${p.onApprovedLeave ? 'leave' : ''}`}>
                <PersonChip name={p.wardenName} sub={`${p.staffRole} · ${p.hostelName} · ${p.shiftName}${p.onApprovedLeave ? ' · on leave' : ''}`} tone={roleTone(p.staffRole)} />
                {canEdit && !p.onApprovedLeave && <button type="button" className="btn small" onClick={() => add(p.hostelId, p.shiftId, p.wardenId)}>Put on own shift</button>}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
