import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { EditBtn, GridTable, useGrid } from '../components/ui.jsx';
import { fmtDate, isoDate } from '../format.js';
import { Empty, YearSelect, currentYearId, num, rs, useFeeLookups } from './Fees.jsx';

/*
 * Hostel & transport fees (backend: Controllers/FeesServiceControllers.cs, database/School/36_FeesHostelTransport.sql).
 *   Hostel & Transport Fees       : the rate of each term per hostel / room type or route / stop, then "Raise fees", which
 *                                   charges every student with a bed or a bus seat (pro-rata by month when they join late).
 *   Hostel & Transport Fee Status : Paid / Partially Paid / Not Paid / Not Billed per student, and totals by hostel, room
 *                                   type, route, stop, class or due month. Parents pay at the normal Fee Collection counter.
 */

const SERVICES = [['Hostel', '🏨 Hostel'], ['Transport', '🚌 Transport']];
const STATUS_CLASS = { Paid: 's-ok', 'Partially Paid': 's-warn', 'Not Paid': 's-bad', 'Not Billed': 's-info' };
const chips = (list, value, set, small) => (
  <div className={`fee-tabs ${small ? 'small' : ''}`} role="tablist">
    {list.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={value === k} className={`chip ${value === k ? 'on' : ''}`} onClick={() => set(k)}>{l}</button>)}
  </div>
);
const tiles = (list) => <div className="hw-tiles">{list.map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>;

function useServiceSetup() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/fees/service/setup').then((r) => setD(r.data)).catch((e) => { setError(errorText(e)); setD({ heads: [], hostels: [], roomTypes: [], routes: [], stops: [] }); }); }, []);
  return [d, error];
}

/* ================================================================================================ rates */
function RateDrawer({ row, svc, year, setup, onClose, onDone }) {
  const subs = (setup?.heads ?? []).filter((h) => h.serviceType === svc && h.feeSubHeadId);
  const [f, setF] = useState(() => row ?? {
    rateId: 0, feeSubHeadId: subs[0]?.feeSubHeadId ?? '', hostelId: '', hostelRoomTypeId: '', routeId: '', stopId: '', amount: '',
    periodFrom: day0(year?.fromDate), periodTo: day0(year?.toDate), dueDate: day0(year?.fromDate), proRata: true, isActive: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const stops = (setup?.stops ?? []).filter((s) => !f.routeId || String(s.routeId) === String(f.routeId));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    const n = (v) => (v === '' || v == null ? null : Number(v));
    try {
      const { data } = await api.post('/fees/service/rates', {
        editId: f.rateId ?? 0, finYearId: year.finYearId, serviceType: svc, feeSubHeadId: Number(f.feeSubHeadId), amount: num(f.amount),
        hostelId: n(f.hostelId), hostelRoomTypeId: n(f.hostelRoomTypeId), routeId: n(f.routeId), stopId: n(f.stopId),
        periodFrom: day0(f.periodFrom), periodTo: day0(f.periodTo), dueDate: day0(f.dueDate), proRata: !!f.proRata, isActive: !!f.isActive,
      });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker={`${svc} fees · ${year?.yearName ?? ''}`} title={row ? 'Change the rate' : `Add a ${svc.toLowerCase()} fee rate`} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save rate'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Fee *<select value={f.feeSubHeadId} onChange={(e) => put({ feeSubHeadId: e.target.value })} required>
          {subs.map((h) => <option key={h.feeSubHeadId} value={h.feeSubHeadId}>{h.headName} · {h.subHeadName}{h.isRefundable ? ' (refundable)' : ''}</option>)}
        </select></label>
        {svc === 'Hostel' ? (
          <>
            <label>Hostel<select value={f.hostelId ?? ''} onChange={(e) => put({ hostelId: e.target.value })}><option value="">Every hostel</option>{(setup?.hostels ?? []).map((h) => <option key={h.hostelId} value={h.hostelId}>{h.hostelName}</option>)}</select></label>
            <label>Room type<select value={f.hostelRoomTypeId ?? ''} onChange={(e) => put({ hostelRoomTypeId: e.target.value })}><option value="">Every room type</option>{(setup?.roomTypes ?? []).map((t) => <option key={t.hostelRoomTypeId} value={t.hostelRoomTypeId}>{t.roomTypeName}</option>)}</select></label>
          </>
        ) : (
          <>
            <label>Route<select value={f.routeId ?? ''} onChange={(e) => put({ routeId: e.target.value, stopId: '' })}><option value="">Every route</option>{(setup?.routes ?? []).map((r) => <option key={r.routeId} value={r.routeId}>{r.routeName}</option>)}</select></label>
            <label>Stop<select value={f.stopId ?? ''} onChange={(e) => put({ stopId: e.target.value })}><option value="">Every stop (flat rate)</option>{stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopName}</option>)}</select></label>
          </>
        )}
        <label>Amount (₹) *<input type="number" min={1} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value })} required /></label>
        <label>Due date *<DateInput value={day0(f.dueDate)} onChange={(e) => put({ dueDate: e.target.value })} /></label>
        <label>Period from *<DateInput value={day0(f.periodFrom)} onChange={(e) => put({ periodFrom: e.target.value })} /></label>
        <label>Period to *<DateInput value={day0(f.periodTo)} onChange={(e) => put({ periodTo: e.target.value })} /></label>
        <label className="ab-check"><input type="checkbox" checked={!!f.proRata} onChange={(e) => put({ proRata: e.target.checked })} /> Pro-rata by month (a student who joins late pays only the months used)</label>
        <label className="ab-check"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> Rate is in use</label>
      </div>
      <p className="muted small">💡 Leave hostel / room type (or route / stop) empty for a rate that applies to all; a more specific rate wins.
        A one-time fee such as the caution deposit: untick pro-rata and set the period to the whole year.</p>
    </Drawer>
  );
}
const day0 = (d) => (d ? String(d).slice(0, 10) : '');

function Rates({ svc, year, setup, rights, onRaised }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setRows(null); api.get('/fees/service/rates', { params: { finYearId: year.finYearId, serviceType: svc } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, [svc, year]);
  useEffect(() => { load(); }, [load]);
  const columns = useMemo(() => [
    { key: 'fee', label: 'Fee', text: (r) => `${r.headName} · ${r.subHeadName}`, cell: (r) => <><span className="fee-chip" style={{ '--fc': r.color ?? '#2563eb' }}>{r.headName}</span> {r.subHeadName}</>, filter: 'select' },
    { key: 'for', label: 'Applies to', text: (r) => r.appliesTo },
    { key: 'amt', label: 'Amount', text: (r) => String(r.amount), cell: (r) => <b>{rs(r.amount)}</b> },
    { key: 'per', label: 'Period', text: (r) => `${fmtDate(r.periodFrom)} – ${fmtDate(r.periodTo)}` },
    { key: 'due', label: 'Due date', text: (r) => fmtDate(r.dueDate) },
    { key: 'pr', label: 'Pro-rata', text: (r) => (r.proRata ? 'Yes' : 'No') },
    { key: 'rs', label: 'Students charged', text: (r) => String(r.raised) },
    { key: 'on', label: 'Status', text: (r) => (r.isActive ? 'In use' : 'Not used'), cell: (r) => <span className={`status ${r.isActive ? 's-ok' : 's-done'}`}>{r.isActive ? 'In use' : 'Not used'}</span> },
  ], []);
  const grid = useGrid(rows ?? [], columns, { id: `fee-svc-rates-${svc}`, title: `${svc} fee rates ${year.yearName}`, pageSize: 50 });
  return (
    <>
      <div className="page-head">
        <h3 className="fee-sub">{svc} fee rates</h3>
        <div className="spacer" />
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>＋ Add rate</button>}
      </div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.rateId} loading={!rows} total={rows?.length ?? 0}
        empty={svc === 'Hostel' ? 'No hostel fee rates yet. Add one per term, e.g. Term 1 ₹18,000 for a 4-bed room.' : 'No transport fee rates yet. Add one per term, flat or per stop.'}
        rowClass={(r) => (r.isActive ? '' : 'tc-removed')}
        actions={rights?.canEdit ? (r) => <EditBtn onClick={() => setEditing(r)} /> : undefined} />
      {editing && <RateDrawer row={editing.rateId ? editing : null} svc={svc} year={year} setup={setup} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); onRaised?.(); }} />}
    </>
  );
}

const ACTION = { Add: ['s-info', 'Will be added'], Lower: ['s-warn', 'Will be lowered'], Stop: ['s-bad', 'Will be stopped'], Same: ['s-ok', 'Already raised'] };
function Raise({ svc, year, rights, reloadKey }) {
  const [rows, setRows] = useState(null);
  const [only, setOnly] = useState('todo');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => { setRows(null); api.get('/fees/service/preview', { params: { finYearId: year.finYearId, serviceType: svc } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, [svc, year]);
  useEffect(() => { load(); }, [load, reloadKey]);
  const todo = (rows ?? []).filter((r) => r.action !== 'Same');
  const shown = only === 'todo' ? todo : rows ?? [];
  const add = todo.filter((r) => r.action === 'Add').reduce((a, r) => a + num(r.charge), 0);
  const columns = useMemo(() => [
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'ref', label: svc === 'Hostel' ? 'Bed' : 'Bus', text: (r) => r.serviceRef ?? '' },
    { key: 'fee', label: 'Fee', text: (r) => `${r.headName} · ${r.subHeadName}`, filter: 'select' },
    { key: 'm', label: 'Months', text: (r) => (r.months != null ? `${r.months} of ${r.periodMonths}` : '—') },
    { key: 'rate', label: 'Rate', text: (r) => String(r.rateAmount ?? ''), cell: (r) => (r.rateAmount != null ? rs(r.rateAmount) : '—') },
    { key: 'ch', label: 'Charge', text: (r) => String(r.charge ?? 0), cell: (r) => <b>{rs(r.charge ?? 0)}</b> },
    { key: 'had', label: 'Raised already', text: (r) => String(r.raised ?? ''), cell: (r) => (r.raised != null ? rs(r.raised) : '—') },
    { key: 'a', label: 'What happens', text: (r) => ACTION[r.action]?.[1] ?? r.action, filter: 'select', cell: (r) => <span className={`status ${ACTION[r.action]?.[0] ?? ''}`}>{ACTION[r.action]?.[1] ?? r.action}</span> },
  ], [svc]);
  const grid = useGrid(shown, columns, { search, id: `fee-svc-raise-${svc}`, title: `${svc} fees to raise ${year.yearName}`, pageSize: 50 });
  async function raise() {
    if (!await confirm({ title: `Raise ${svc.toLowerCase()} fees?`, text: `${todo.filter((r) => r.action === 'Add').length} new fee lines (${rs(add)}) and ${todo.filter((r) => r.action !== 'Add').length} changes for students who left. Paid lines are never touched. Safe to run again.`, confirmText: 'Raise fees', icon: 'question' })) return;
    setBusy(true); setError('');
    try { const { data } = await api.post('/fees/service/raise', { finYearId: year.finYearId, serviceType: svc }); saved(data.message); load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="page-head tc-range">
        <h3 className="fee-sub">Raise the fees</h3>
        <input className="search" placeholder="Search student, class…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        {rights?.canAdd && <button type="button" className="btn primary" disabled={busy || !todo.length} onClick={raise}>{busy ? 'Raising…' : `⚡ Raise ${todo.length} change${todo.length === 1 ? '' : 's'}`}</button>}
      </div>
      {chips([['todo', `To do (${todo.length})`], ['all', `All lines (${(rows ?? []).length})`]], only, setOnly, true)}
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => `${r.studentId}-${r.feeSubHeadId}`} loading={!rows} total={shown.length}
        empty={only === 'todo' ? `🎉 Every ${svc === 'Hostel' ? 'resident' : 'bus student'} already has the right fees.` : 'Nothing yet: add the rates first.'} />
      <p className="muted small">💡 Run this after new {svc === 'Hostel' ? 'bed allocations or check-outs' : 'bus allocations or stops ending'}. A student who joins late pays only the months used; one who leaves keeps paid lines, and unpaid lines of later terms are stopped.</p>
    </>
  );
}

export function ServiceFees({ rights }) {
  const [look] = useFeeLookups();
  const [setup, setupError] = useServiceSetup();
  const [yearId, setYearId] = useState('');
  const [svc, setSvc] = useState('Hostel');
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  const year = look?.years.find((y) => y.finYearId === yearId);
  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="Hostel & Transport Fees" text="Set the hostel fee per room type and the bus fee per route or stop, for each term. Then raise the fees: every student with a bed or a bus seat is charged, pro-rata when they join late. Parents pay at the Fee Collection counter."
        art={<span className="tc-pump" aria-hidden="true">🏨</span>} />
      <div className="page-head tc-range"><YearSelect years={look?.years} value={yearId} onChange={setYearId} /></div>
      {chips(SERVICES, svc, setSvc)}
      <Flash error={setupError} />
      {!year ? <Empty icon="📅" title="Choose the financial year" /> : (
        <>
          <Rates key={`r-${svc}-${yearId}`} svc={svc} year={year} setup={setup} rights={rights} onRaised={() => setReloadKey((k) => k + 1)} />
          <Raise key={`p-${svc}-${yearId}`} svc={svc} year={year} rights={rights} reloadKey={reloadKey} />
        </>
      )}
    </div>
  );
}

/* =============================================================================================== status */
const VIEWS = {
  Hostel: [['Student', '👤 Student-wise'], ['Hostel', '🏨 By hostel'], ['RoomType', '🛏️ By room type'], ['Class', '🎓 By class'], ['Month', '📅 By due month']],
  Transport: [['Student', '👤 Student-wise'], ['Route', '🛣️ By route'], ['Stop', '🚏 By stop'], ['Class', '🎓 By class'], ['Month', '📅 By due month']],
};
const FILTERS = [['', 'All'], ['Not Paid', 'Not paid'], ['Partially Paid', 'Partially paid'], ['Paid', 'Paid'], ['Not Billed', 'Not billed']];

function Lines({ row, svc, year, onClose }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get(`/fees/service/students/${row.studentId}/lines`, { params: { finYearId: year.finYearId, serviceType: svc } }).then((r) => setRows(r.data)).catch(() => setRows([])); }, [row, svc, year]);
  return (
    <Drawer kicker={`${svc} fees · ${year.yearName}`} title={row.studentName} onClose={onClose}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Close</button></>}>
      <p className="muted small">{row.classSectionName} · Adm {row.admissionNo ?? '—'} · {row.serviceNow ?? '—'}{row.usingNow ? '' : ' (no longer using)'}</p>
      {!rows ? <p className="muted">Loading…</p> : !rows.length ? <p className="muted">No {svc.toLowerCase()} fee raised yet. Raise it in Hostel &amp; Transport Fees.</p> : (
        <table className="fee-table">
          <thead><tr><th>Fee</th><th>Due</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
          <tbody>{rows.map((l) => (
            <tr key={l.demandId}>
              <td><span className="fee-chip" style={{ '--fc': l.color ?? '#2563eb' }}>{l.headName}</span> {l.subHeadName}{l.serviceRef && <div className="muted small">{l.serviceRef}</div>}</td>
              <td>{fmtDate(l.dueDate)}</td>
              <td>{rs(num(l.amount) - num(l.concessionAmount) - num(l.waivedAmount), 2)}</td>
              <td>{rs(l.paid, 2)}</td>
              <td><b>{rs(l.balance, 2)}</b></td>
              <td><span className={`status ${STATUS_CLASS[l.payStatus]}`}>{l.payStatus}</span></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="muted small">💡 Collect at Fees → Fee Collection: the hostel / bus lines show there with the other fees.</p>
    </Drawer>
  );
}

export function ServiceFeeStatus() {
  const [look] = useFeeLookups();
  const [yearId, setYearId] = useState('');
  const [svc, setSvc] = useState('Hostel');
  const [view, setView] = useState('Student');
  const [status, setStatus] = useState('');
  const [asOn, setAsOn] = useState(isoDate());
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [all, setAll] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  useEffect(() => { setView('Student'); }, [svc]);
  useEffect(() => {
    if (!yearId) return;
    setRows(null); setError('');
    api.get('/fees/service/status', { params: { finYearId: yearId, serviceType: svc, view, asOn, status: view === 'Student' ? status || undefined : undefined } })
      .then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [yearId, svc, view, asOn, status]);
  // the tiles always count every student, whatever the filter
  useEffect(() => {
    if (!yearId) return;
    setAll(null);
    api.get('/fees/service/status', { params: { finYearId: yearId, serviceType: svc, view: 'Student', asOn } }).then((r) => setAll(r.data)).catch(() => setAll([]));
  }, [yearId, svc, asOn]);
  const year = look?.years.find((y) => y.finYearId === yearId);
  const count = (s) => (all ?? []).filter((r) => r.payStatus === s).length;
  const sum = (k) => (all ?? []).reduce((a, r) => a + num(r[k]), 0);
  const student = view === 'Student';
  const max = Math.max(1, ...(rows ?? []).map((r) => num(r.balance)));
  const columns = useMemo(() => {
    if (student) return [
      { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
      { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}{r.rollNo ? ` · Roll ${r.rollNo}` : ''}</div></> },
      { key: 'g', label: svc === 'Hostel' ? 'Hostel' : 'Route', text: (r) => r.groupKey ?? '', filter: 'select' },
      { key: 'sv', label: svc === 'Hostel' ? 'Room / bed' : 'Stop', text: (r) => r.serviceNow ?? '', cell: (r) => <>{r.serviceNow ?? '—'}{!r.usingNow && <div className="muted small">Left {fmtDate(r.stayTo)}</div>}</> },
      { key: 'd', label: 'Fees', money: true, sum: true, text: (r) => String(r.demand), cell: (r) => rs(r.demand) },
      { key: 'p', label: 'Paid', money: true, sum: true, text: (r) => String(r.paid), cell: (r) => rs(r.paid) },
      { key: 'b', label: 'Balance', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => (num(r.balance) > 0 ? <b className="fee-bad">{rs(r.balance)}</b> : '—') },
      { key: 'dn', label: 'Due now', money: true, sum: true, text: (r) => String(r.dueNow), cell: (r) => (num(r.dueNow) > 0 ? rs(r.dueNow) : '—') },
      { key: 'nd', label: 'Next due', text: (r) => (r.nextDue ? fmtDate(r.nextDue) : '') },
      { key: 'lp', label: 'Last paid', text: (r) => (r.lastPaidOn ? fmtDate(r.lastPaidOn) : '') },
      { key: 'ph', label: 'Parent mobile', text: (r) => r.parentMobile ?? '' },
      { key: 's', label: 'Status', text: (r) => r.payStatus, filter: 'select', cell: (r) => <span className={`status ${STATUS_CLASS[r.payStatus]}`}>{r.payStatus}</span> },
    ];
    return [
      { key: 'l', label: (VIEWS[svc].find(([k]) => k === view) ?? ['', ''])[1].slice(3), text: (r) => r.label, cell: (r) => <b>{r.label}</b> },
      { key: 'n', label: 'Students', text: (r) => String(r.students) },
      { key: 'pc', label: 'Paid', text: (r) => String(r.paidCount), cell: (r) => <span className="fee-ok">{r.paidCount}</span> },
      { key: 'pp', label: 'Partially paid', text: (r) => String(r.partialCount) },
      { key: 'np', label: 'Not paid', text: (r) => String(r.notPaidCount), cell: (r) => (r.notPaidCount ? <span className="fee-bad">{r.notPaidCount}</span> : '0') },
      { key: 'nb', label: 'Not billed', text: (r) => String(r.notBilledCount) },
      { key: 'd', label: 'Fees', money: true, sum: true, text: (r) => String(r.demand), cell: (r) => rs(r.demand) },
      { key: 'p', label: 'Collected', money: true, sum: true, text: (r) => String(r.paid), cell: (r) => rs(r.paid) },
      { key: 'pct', label: 'Collected %', text: (r) => (num(r.demand) > 0 ? `${Math.round((num(r.paid) / num(r.demand)) * 100)}%` : '—') },
      { key: 'b', label: 'Outstanding', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => <div className="fee-barcell"><div className="fee-bar small warn"><i style={{ width: `${(num(r.balance) / max) * 100}%` }} /></div><b>{rs(r.balance)}</b></div> },
      { key: 'dn', label: 'Due now', money: true, sum: true, text: (r) => String(r.dueNow), cell: (r) => (num(r.dueNow) > 0 ? <span className="fee-bad">{rs(r.dueNow)}</span> : '—') },
    ];
  }, [student, svc, view, max]);
  const grid = useGrid(rows ?? [], columns, { search, id: `fee-svc-status-${svc}-${view}`, title: `${svc} fee status (${view === 'Student' ? 'student-wise' : `by ${view.toLowerCase()}`})`,
    meta: [['Financial year', year?.yearName], ['As on', fmtDate(asOn)], ...(view === 'Student' && status ? [['Status', status]] : [])], pageSize: 50 });
  return (
    <div className="hostel-page rpt">
      <HostelBanner tone="emerald" title="Hostel & Transport Fee Status" text="Who has paid the hostel and bus fees, who has not, and who was never billed."
        art={<span className="tc-pump" aria-hidden="true">📊</span>} />
      <div className="page-head tc-range">
        <YearSelect years={look?.years} value={yearId} onChange={setYearId} />
        <label className="hostel-filter">As on<DateInput value={asOn} onChange={(e) => e.target.value && setAsOn(e.target.value)} /></label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {chips(SERVICES, svc, setSvc)}
      {tiles([
        ['Paid', all ? count('Paid') : '…', '#16a34a'], ['Partially paid', all ? count('Partially Paid') : '…', '#d97706'],
        ['Not paid', all ? count('Not Paid') : '…', '#dc2626'], ['Not billed', all ? count('Not Billed') : '…', '#2563eb'],
        ['Fees', rs(sum('demand')), '#7c3aed'], ['Collected', rs(sum('paid')), '#16a34a'], ['Outstanding', rs(sum('balance')), '#ea580c'], ['Due now', rs(sum('dueNow')), '#dc2626'],
      ])}
      {chips(VIEWS[svc], view, setView)}
      {student && chips(FILTERS, status, setStatus, true)}
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => (student ? r.studentId : r.label)} loading={!rows} total={rows?.length ?? 0}
        empty={student ? `No ${svc === 'Hostel' ? 'hostel residents' : 'bus students'} with this status.` : 'No fees raised yet.'}
        rowClass={(r) => (student && r.payStatus === 'Not Paid' && num(r.dueNow) > 0 ? 'fee-row-late' : '')}
        actions={student ? (r) => <button type="button" className="btn small" title="Fee lines" onClick={() => setOpen(r)}>🔍</button> : undefined} />
      {count('Not Billed') > 0 && <p className="muted small">💡 {count('Not Billed')} student{count('Not Billed') === 1 ? ' uses' : 's use'} the {svc === 'Hostel' ? 'hostel' : 'bus'} with no fee raised: raise it in Fees → Hostel &amp; Transport Fees.</p>}
      {open && year && <Lines row={open} svc={svc} year={year} onClose={() => setOpen(null)} />}
    </div>
  );
}
