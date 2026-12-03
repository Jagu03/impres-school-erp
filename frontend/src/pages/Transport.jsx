import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { GridTable, useGrid, EditBtn, DeleteBtn } from '../components/ui.jsx';
import { fmtDate, fmtTime, isoDate } from '../format.js';
import { HostelBanner, PersonChip, StudentAvatar } from '../components/HostelArt.jsx';
import { DriverCoverStrip } from './TransportDriver.jsx';
import { DashLink, useGo } from '../components/DashLink.jsx';

/*
 * Transport Management, phase 1 (backend: Controllers/TransportControllers.cs, database/School/16_Transport.sql).
 *   TransportDashboard - totals, routes, vehicles on the road today
 *   StudentTransport   - assign students to a vehicle on a route with pickup / drop points; history
 *   RouteSchedule      - every route with vehicle, driver, times and its stops in order
 *   RouteCards / StopList / VehicleCards / DriverCards / AssignmentCards - card views of the master screens (screens.jsx)
 * Times are shown in 12-hour format (fmtTime).
 */

const ROUTE_COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#db2777', '#16a34a', '#0891b2', '#ea580c'];
export const routeColor = (code = '') => { let h = 0; for (const c of String(code)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return ROUTE_COLORS[h % ROUTE_COLORS.length]; };
const t12 = (v) => (v ? fmtTime(v) : '—');
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => api.get(url, { params }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData((d) => d ?? null); }), [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

/* ------------------------------------------------------------------------------------------------ pictures */
export function BusArt({ type = 'Bus', color = '#f59e0b', size = 120 }) {
  const small = type === 'Van' || type === 'Car';
  const w = small ? 86 : 110;
  return (
    <svg width={size} height={size * 0.55} viewBox="0 0 120 66" role="img" aria-label={type}>
      <rect x="2" y="58" width="116" height="4" rx="2" fill="#cbd5e1" />
      <rect x={(120 - w) / 2} y={small ? 18 : 10} width={w} height={small ? 34 : 42} rx="9" fill={color} />
      <rect x={(120 - w) / 2 + 4} y={small ? 22 : 15} width={w - 8} height="14" rx="3" fill="#e0f2fe" />
      {Array.from({ length: small ? 3 : 4 }, (_, i) => <line key={i} x1={(120 - w) / 2 + 4 + ((w - 8) / (small ? 3 : 4)) * (i + 1)} x2={(120 - w) / 2 + 4 + ((w - 8) / (small ? 3 : 4)) * (i + 1)} y1={small ? 22 : 15} y2={small ? 36 : 29} stroke={color} strokeWidth="2" />)}
      <rect x={(120 - w) / 2} y={small ? 40 : 38} width={w} height="4" fill="#fff" opacity="0.55" />
      {!small && <text x="60" y="51" textAnchor="middle" fontSize="7" fontWeight="800" fill="#fff">SCHOOL BUS</text>}
      <circle cx={(120 - w) / 2 + 18} cy="54" r="7" fill="#1e293b" /><circle cx={(120 - w) / 2 + 18} cy="54" r="3" fill="#94a3b8" />
      <circle cx={(120 + w) / 2 - 18} cy="54" r="7" fill="#1e293b" /><circle cx={(120 + w) / 2 - 18} cy="54" r="3" fill="#94a3b8" />
      <rect x={(120 + w) / 2 - 4} y={small ? 40 : 42} width="5" height="4" rx="1" fill="#fde68a" />
    </svg>
  );
}
const TYPE_COLOR = { Bus: '#f59e0b', 'Mini Bus': '#0ea5e9', Van: '#8b5cf6', Car: '#10b981' };
const Plate = ({ no }) => <span className="tp-plate">{String(no ?? '').replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/, '$1 $2 $3 $4').replace(/\s+/g, ' ')}</span>;
const RouteBadge = ({ code, name }) => <span className="tp-route" style={{ '--rc': routeColor(code) }}><b>{code}</b>{name && <span>{name}</span>}</span>;
const Sun = () => <span className="tp-sess m" title="Morning">☀</span>;
const Moon = () => <span className="tp-sess e" title="Evening">☾</span>;
function Seats({ used, total }) {
  const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return (
    <div className="tp-seats" title={`${used} of ${total} seats taken`}>
      <div className="tp-seats-bar"><i style={{ width: `${pct}%`, background: pct >= 100 ? '#dc2626' : pct >= 85 ? '#d97706' : '#16a34a' }} /></div>
      <span><b>{used}</b>/{total} seats · {Math.max(0, total - used)} free</span>
    </div>
  );
}

/* --------------------------------------------------------------------------------------------- dashboard */
export function TransportDashboard() {
  const [d, , error] = useLoad('/transport/dashboard');
  const [cost] = useLoad('/transport/cost/totals');
  const [inc] = useLoad('/transport/incidents/counts');
  const [att] = useLoad('/transport/attendants/cover');
  const [rcq] = useLoad('/transport/route-requests/counts');
  // who rides each bus run today: { assignmentId: 'Name (Morning), Sub for X (Evening)' }
  const crewOf = (id) => {
    const rows = (att?.crew ?? []).filter((c) => c.assignmentId === id);
    if (!rows.length) return null;
    const one = (c) => (c.onLeave ? (c.substituteName ? `${c.substituteName} (for ${c.attendantName})` : `${c.attendantName} on leave, no substitute`) : c.attendantName);
    const names = [...new Set(rows.map(one))];
    return names.length === 1 ? names[0] : rows.map((c) => `${one(c)} · ${c.session}`).join(' / ');
  };
  const t = d?.totals ?? {};
  const go = useGo();
  // label, value, colour, icon, the screen it opens
  const tiles = [['Routes', t.routes, '#2563eb', '🛣️', go('TRANSPORT_ROUTE')], ['Pickup points', t.stops, '#0d9488', '📍', go('TRANSPORT_STOP')],
    ['Vehicles', t.vehicles, '#f59e0b', '🚌', go('TRANSPORT_VEHICLE')], ['Drivers', t.drivers, '#7c3aed', '🧑‍✈️', go('TRANSPORT_DRIVER')],
    ['Students using transport', t.studentsUsing, '#16a34a', '🎒', go('TRANSPORT_STUDENT')], ['Seats on routes', t.seatsOnRoutes, '#0891b2', '💺', go('TRANSPORT_ASSIGNMENT')],
    ['Total route km', t.totalKm, '#ea580c', '📏', go('TRANSPORT_SCHEDULE')], ['Licenses expiring (30 days)', t.licensesExpiring, '#dc2626', '🪪', go('TRANSPORT_DRIVER')]];
  const sched = d?.schedule ?? [];
  const now = new Date(); const mins = now.getHours() * 60 + now.getMinutes();
  const toMin = (v) => (v ? Number(String(v).slice(0, 2)) * 60 + Number(String(v).slice(3, 5)) : null);
  const onRoad = sched.filter((a) => [[a.morningDeparture, a.morningArrival], [a.eveningDeparture, a.eveningArrival]].some(([s, e]) => s && e && mins >= toMin(s) && mins <= toMin(e)));
  return (
    <div className="hostel-page">
      <Flash error={error} />
      <section className="hdash-hero tp-hero">
        <div><div className="hdash-kicker">Transport Management</div><h2>Transport overview</h2><p>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {onRoad.length ? `${onRoad.length} vehicle${onRoad.length === 1 ? '' : 's'} on the road now` : 'No vehicle on the road right now'}</p></div>
        <BusArt size={150} />
      </section>
      <div className="hdash-tiles">
        {tiles.map(([l, v, c, ico, to]) => <DashLink key={l} to={to} title={to ? `Open ${l}` : undefined} className="hdash-tile" style={{ '--tone': c }}><span className="hdash-tile-ico" aria-hidden="true" style={{ fontSize: 20 }}>{ico}</span><div><div className="hdash-tile-v">{d ? n(v) : '…'}</div><div className="hdash-tile-l">{l}</div></div></DashLink>)}
      </div>
      {cost && (
        <div className="card tp-month">
          <b>This month</b>
          <DashLink to={go('TRANSPORT_FUEL')} className="tp-month-item">⛽ Fuel <b>₹{Number(cost.fuelThisMonth).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</b> <span className="muted small">({Number(cost.litresThisMonth).toLocaleString('en-IN', { maximumFractionDigits: 0 })} litres)</span></DashLink>
          <DashLink to={go('TRANSPORT_EXPENSE')} className="tp-month-item">🛠️ Expenses <b>₹{Number(cost.expensesThisMonth).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</b></DashLink>
          {cost.overdue > 0 && <DashLink to={go('TRANSPORT_EXPENSE')} className="status s-bad">🔔 {cost.overdue} service / renewal overdue</DashLink>}
          {cost.dueSoon > 0 && <DashLink to={go('TRANSPORT_EXPENSE')} className="status s-warn">{cost.dueSoon} due soon</DashLink>}
        </div>
      )}
      {inc && (
        <div className="card tp-month">
          <b>🚨 Incidents</b>
          <DashLink to={go('TRANSPORT_INCIDENT')} className="tp-month-item">Open <b>{n(inc.openCount ?? 0)}</b></DashLink>
          <DashLink to={go('TRANSPORT_INCIDENT')} className="tp-month-item">Under review <b>{n(inc.reviewCount ?? 0)}</b></DashLink>
          <DashLink to={go('TRANSPORT_INCIDENT')} className="tp-month-item">This month <b>{n(inc.thisMonth ?? 0)}</b></DashLink>
          {inc.seriousOpen > 0 && <DashLink to={go('TRANSPORT_INCIDENT')} className="status s-bad">⚠ {inc.seriousOpen} serious, not closed</DashLink>}
          {inc.fromDrivers > 0 && <DashLink to={go('TRANSPORT_INCIDENT')} className="status s-warn">📱 {inc.fromDrivers} from drivers to check</DashLink>}
        </div>
      )}
      {rcq && (rcq.pending > 0 || rcq.scheduled > 0 || rcq.failed > 0) && (
        <DashLink to={go('TRANSPORT_ROUTE_REQUEST')} title="Open Route / Stop Change Requests" className="card tp-month">
          <b>🔁 Route / stop change requests</b>
          {rcq.pending > 0 && <span className="status s-warn">{rcq.pending} waiting for a decision{rcq.fromParents ? ` (${rcq.fromParents} from parents)` : ''}</span>}
          {rcq.scheduled > 0 && <span className="status s-info">{rcq.scheduled} approved, starting later</span>}
          {rcq.failed > 0 && <span className="status s-bad">{rcq.failed} could not be applied</span>}
        </DashLink>
      )}
      <DriverCoverStrip />
      {d && t.dayScholarsWithout > 0 && <DashLink to={go('TRANSPORT_STUDENT')} className="card tp-note">🎒 <b>{t.dayScholarsWithout}</b> day scholar{t.dayScholarsWithout === 1 ? '' : 's'} not using school transport (they may come on their own). Assign them in Student Transport if needed.</DashLink>}
      <h3 className="hdash-h">Routes and vehicles</h3>
      <div className="tp-grid">
        {sched.map((a) => (
          <DashLink key={a.assignmentId} to={go('TRANSPORT_SCHEDULE')} title={`Open the route schedule (${a.routeCode})`} className="card tp-card" style={{ '--rc': routeColor(a.routeCode) }}>
            <header><RouteBadge code={a.routeCode} name={a.routeName} />{onRoad.includes(a) && <span className="tp-live">● On the road</span>}</header>
            <div className="tp-veh"><BusArt type={a.vehicleType} color={TYPE_COLOR[a.vehicleType]} size={96} /><div><b>{a.vehicleName}</b><Plate no={a.registrationNo} /><PersonChip name={a.driverName} sub={a.driverContact} tone="m" />
              {att && <span className={`tp-crew ${crewOf(a.assignmentId) ? '' : 'none'}`}>🧑‍🤝‍🧑 {crewOf(a.assignmentId) ?? 'No attendant'}</span>}</div></div>
            <div className="tp-runs">
              {a.morningDeparture && <span><Sun /> {t12(a.morningDeparture)} → {t12(a.morningArrival)}</span>}
              {a.eveningDeparture && <span><Moon /> {t12(a.eveningDeparture)} → {t12(a.eveningArrival)}</span>}
            </div>
            <Seats used={a.seatsUsed} total={a.seatingCapacity} />
            <span className="muted small">{a.stops} stops · {a.distanceKm ?? '—'} km</span>
          </DashLink>
        ))}
        {d && !sched.length && <div className="card muted center">No vehicle is assigned to a route yet. Use Vehicle Assignment.</div>}
      </div>
      {d && (d.drivers ?? []).some((x) => x.licenseStatus !== 'Valid') && (
        <DashLink to={go('TRANSPORT_DRIVER')} className="card tp-warn">
          <b>🪪 Driver licenses to renew</b>
          {(d.drivers ?? []).filter((x) => x.licenseStatus !== 'Valid').map((x) => <div key={x.driverId}>{x.driverName}: {x.licenseStatus.toLowerCase()} {x.licenseStatus === 'Expired' ? 'on' : '—'} {fmtDate(x.licenseExpiry)}</div>)}
        </DashLink>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------- student transport */
function AssignDrawer({ options, onClose, onDone }) {
  const [assignmentId, setAssignmentId] = useState('');
  const [pickup, setPickup] = useState('');
  const [drop, setDrop] = useState('');
  const [fromDate, setFromDate] = useState(isoDate());
  const [q, setQ] = useState('');
  const [cands, setCands] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const t = setTimeout(() => api.get('/transport/candidates', { params: q.trim() ? { search: q.trim() } : {} }).then((r) => setCands(r.data)).catch((e) => setError(errorText(e))), 250); return () => clearTimeout(t); }, [q]);
  const a = (options?.assignments ?? []).find((x) => String(x.assignmentId) === assignmentId);
  const stops = (options?.stops ?? []).filter((s) => a && s.routeId === a.routeId);
  const left = a ? a.seatingCapacity - a.seatsUsed : 0;
  const toggle = (id) => setPicked((p) => { const nx = new Set(p); if (nx.has(id)) nx.delete(id); else nx.add(id); return nx; });
  async function submit(e) {
    e.preventDefault();
    if (!a) { setError('Choose the route and vehicle.'); return; }
    if (!pickup && !drop) { setError('Choose the pickup point, the drop-off point, or both.'); return; }
    if (!picked.size) { setError('Tick the students.'); return; }
    if (picked.size > left) { setError(`Only ${left} seat(s) left in this vehicle.`); return; }
    setBusy(true); setError('');
    try { const { data } = await api.post('/transport/students', { assignmentId: a.assignmentId, pickupStopId: pickup ? Number(pickup) : null, dropStopId: drop ? Number(drop) : null, fromDate, studentIds: [...picked] }); saved(data.message); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Transport" title="Assign students to a route" onClose={onClose} onSubmit={submit} wide
      footer={<><span className="muted small">{picked.size} selected{a ? ` · ${left} seat(s) left` : ''}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Assign {picked.size || ''}</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> Route and vehicle</h4>
        <div className="tp-pick">
          {(options?.assignments ?? []).map((x) => (
            <button key={x.assignmentId} type="button" className={`tp-pick-card ${String(x.assignmentId) === assignmentId ? 'on' : ''}`} style={{ '--rc': routeColor(x.routeCode) }} onClick={() => { setAssignmentId(String(x.assignmentId)); setPickup(''); setDrop(''); }}>
              <RouteBadge code={x.routeCode} name={x.routeName} />
              <span><b>{x.vehicleName}</b> · {x.routeType}</span>
              <span className="muted small">{x.morningDeparture ? `☀ ${t12(x.morningDeparture)} ` : ''}{x.eveningDeparture ? `☾ ${t12(x.eveningDeparture)}` : ''}</span>
              <Seats used={x.seatsUsed} total={x.seatingCapacity} />
            </button>
          ))}
        </div>
      </section>
      {a && (
        <section className="vis-sec">
          <h4><span>2</span> Pickup and drop-off points</h4>
          <div className="form-grid drawer-grid">
            {a.routeType !== 'Evening' && <label>Pickup point (morning)<select value={pickup} onChange={(e) => setPickup(e.target.value)}><option value="">— None —</option>{stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopOrder}. {s.stopName}{s.morningTime ? ` · ${t12(s.morningTime)}` : ''}</option>)}</select></label>}
            {a.routeType !== 'Morning' && <label>Drop-off point (evening)<select value={drop} onChange={(e) => setDrop(e.target.value)}><option value="">— None —</option>{stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopOrder}. {s.stopName}{s.eveningTime ? ` · ${t12(s.eveningTime)}` : ''}</option>)}</select></label>}
            <label>From date<DateInput value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
          </div>
          {a.routeType === 'Both' && pickup && !drop && <button type="button" className="link-btn" onClick={() => setDrop(pickup)}>Drop at the same point in the evening</button>}
        </section>
      )}
      <section className="vis-sec">
        <h4><span>3</span> Students <small className="muted" style={{ fontWeight: 400 }}>(day scholars first; students who already have transport are not listed)</small></h4>
        <input className="search" placeholder="Search name or admission no…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
        <div className="tp-students">
          {(cands ?? []).map((s) => (
            <label key={s.studentId} className={`tp-stu ${picked.has(s.studentId) ? 'on' : ''}`}>
              <input type="checkbox" checked={picked.has(s.studentId)} onChange={() => toggle(s.studentId)} />
              <StudentAvatar id={s.studentId} name={s.studentName} gender={s.gender} photoPath={s.photoPath} size={34} />
              <span><b>{s.studentName}</b><small>{s.admissionNo} · {s.classSectionName ?? ''}{s.rollNo != null ? ` · Roll ${s.rollNo}` : ''}</small></span>
              <span className={`stype ${s.studentType === 'Hosteller' ? 'h' : 'd'}`}>{s.studentType}</span>
            </label>
          ))}
          {cands && !cands.length && <div className="muted small">No students found.</div>}
          {!cands && <div className="muted small">Loading…</div>}
        </div>
      </section>
    </Drawer>
  );
}

export function StudentTransport({ rights }) {
  const [status, setStatus] = useState('Active');
  const [routeId, setRouteId] = useState('');
  const [rows, reload, error] = useLoad('/transport/students', { ...(status && { status }), ...(routeId && { routeId }) });
  const [options, reloadOptions] = useLoad('/transport/options');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  async function end(r) {
    if (!(await confirm({ title: `End transport for ${r.studentName}?`, text: `${r.routeCode} · ${r.vehicleName}. The seat becomes free; the history is kept.`, confirmText: 'End transport', icon: 'question' }))) return;
    try { const { data } = await api.post(`/transport/students/${r.studentTransportId}/end`, {}); saved(data.message); reload(); reloadOptions(); } catch (e) { saved(errorText(e), 'Could not end'); }
  }
  const columns = useMemo(() => [
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <span className="vis-who"><StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={32} /><span><b>{r.studentName}</b><small>{r.admissionNo} · {r.classSectionName ?? ''}</small></span></span> },
    { key: 'type', label: 'Type', text: (r) => r.studentType, cell: (r) => <span className={`stype ${r.studentType === 'Hosteller' ? 'h' : 'd'}`}>{r.studentType}</span>, filter: 'select' },
    { key: 'route', label: 'Route', text: (r) => `${r.routeCode} ${r.routeName}`, cell: (r) => <RouteBadge code={r.routeCode} name={r.routeName} />, filter: 'select' },
    { key: 'veh', label: 'Vehicle', text: (r) => `${r.vehicleName} ${r.registrationNo}`, cell: (r) => <>{r.vehicleName}<div><Plate no={r.registrationNo} /></div></>, filter: 'select' },
    { key: 'pick', label: 'Pickup', text: (r) => r.pickupStop ?? '', cell: (r) => (r.pickupStop ? <><Sun /> {r.pickupStop}<div className="muted small">{t12(r.pickupTime)}</div></> : <span className="muted">—</span>) },
    { key: 'drop', label: 'Drop-off', text: (r) => r.dropStop ?? '', cell: (r) => (r.dropStop ? <><Moon /> {r.dropStop}<div className="muted small">{t12(r.dropTime)}</div></> : <span className="muted">—</span>) },
    { key: 'from', label: 'From', text: (r) => r.fromDate },
    { key: 'to', label: 'To', text: (r) => r.toDate ?? '' },
    { key: 'status', label: 'Status', text: (r) => r.status, cell: (r) => <span className={`status ${r.status === 'Active' ? 's-ok' : 's-done'}`}>{r.status}</span>, filter: 'select' },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'transport-students', title: 'Student Transport', pageSize: 25 });
  const seats = (options?.assignments ?? []).reduce((acc, a) => ({ used: acc.used + a.seatsUsed, total: acc.total + a.seatingCapacity }), { used: 0, total: 0 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Student Transport" text="Assign students to a vehicle on a route with their pickup and drop-off points. Seats can never be over-filled; every change is kept."
        art={<BusArt size={110} />}>
        <div className="hb-stats"><span><b>{(rows ?? []).filter((r) => r.status === 'Active').length}</b> students</span><span><b>{seats.total - seats.used}</b> seats free</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)} disabled={!options}>+ Assign students</button>}
      </HostelBanner>
      <div className="page-head">
        <div className="bed-legend">{[['Active', 'Using transport'], ['Ended', 'Ended'], ['', 'All']].map(([v, l]) => <button key={l} type="button" className={`chip ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
        <label className="hostel-filter">Route<select value={routeId} onChange={(e) => setRouteId(e.target.value)}><option value="">All routes</option>{[...new Map((options?.assignments ?? []).map((a) => [a.routeId, a])).values()].map((a) => <option key={a.routeId} value={a.routeId}>{a.routeCode} - {a.routeName}</option>)}</select></label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.studentTransportId} loading={!rows} total={rows?.length ?? 0} empty="No students assigned yet."
        actions={rights?.canEdit ? (r) => (r.status === 'Active' ? <button type="button" className="btn small" onClick={() => end(r)}>End</button> : null) : null} />
      {adding && <AssignDrawer options={options} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); reloadOptions(); }} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------- route schedule */
export function RouteSchedule() {
  const [d, , error] = useLoad('/transport/schedule');
  const [view, setView] = useState('cards');
  const rows = d?.schedule ?? [];
  const columns = useMemo(() => [
    { key: 'name', label: 'Route name', text: (r) => r.routeName }, { key: 'code', label: 'Route code', text: (r) => r.routeCode },
    { key: 'type', label: 'Route type', text: (r) => r.routeType, filter: 'select' },
    { key: 'veh', label: 'Vehicle', text: (r) => `${r.vehicleName} (${r.registrationNo}, ${r.seatingCapacity} seats)` },
    { key: 'drv', label: 'Driver', text: (r) => `${r.driverName}${r.driverContact ? ` · ${r.driverContact}` : ''}` },
    { key: 'md', label: 'Morning departure', text: (r) => (r.morningDeparture ? fmtTime(r.morningDeparture) : '') }, { key: 'ma', label: 'Morning arrival', text: (r) => (r.morningArrival ? fmtTime(r.morningArrival) : '') },
    { key: 'ed', label: 'Evening departure', text: (r) => (r.eveningDeparture ? fmtTime(r.eveningDeparture) : '') }, { key: 'ea', label: 'Evening arrival', text: (r) => (r.eveningArrival ? fmtTime(r.eveningArrival) : '') },
    { key: 'stops', label: 'Total stops', text: (r) => String(r.stops) }, { key: 'km', label: 'Total distance (km)', text: (r) => (r.distanceKm != null ? String(r.distanceKm) : '') },
    { key: 'seats', label: 'Students / seats', text: (r) => `${r.seatsUsed} / ${r.seatingCapacity}` }, { key: 'gps', label: 'GPS tracking ID', text: (r) => r.gpsTrackingId ?? '' },
  ], []);
  const grid = useGrid(rows, columns, { id: 'transport-schedule', title: 'Route Schedule', pageSize: 25 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Route Schedule" text="Every route with its vehicle, driver, morning and evening times, stops and distance." art={<BusArt type="Mini Bus" color="#0ea5e9" size={110} />}>
        <div className="seg" role="group" aria-label="View"><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Timeline</button><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button></div>
      </HostelBanner>
      <Flash error={error} />
      {view === 'table' ? <GridTable grid={grid} rowKey={(r) => r.assignmentId} loading={!d} total={rows.length} empty="No routes scheduled." /> : (
        <div className="tp-sched">
          {rows.map((a) => {
            const stops = (d?.stops ?? []).filter((s) => s.routeId === a.routeId);
            return (
              <article key={a.assignmentId} className="card tp-sched-card" style={{ '--rc': routeColor(a.routeCode) }}>
                <header>
                  <RouteBadge code={a.routeCode} name={a.routeName} />
                  <span className="tp-type">{a.routeType === 'Both' ? 'Morning & evening' : `${a.routeType} only`}</span>
                  <span className="muted small">{stops.length} stops · {a.distanceKm ?? '—'} km</span>
                </header>
                <div className="tp-sched-meta">
                  <span>🚌 <b>{a.vehicleName}</b> <Plate no={a.registrationNo} /> · {a.seatingCapacity} seats</span>
                  <span>🧑‍✈️ <b>{a.driverName}</b>{a.driverContact ? ` · 📞 ${a.driverContact}` : ''}</span>
                  {a.gpsTrackingId && <span>📡 GPS {a.gpsTrackingId}</span>}
                  {(d?.cover ?? []).filter((c) => c.assignmentId === a.assignmentId).map((c) => (
                    <span key={c.driverLeaveId} className={`tp-cover ${c.substituteDriverId ? '' : 'bad'}`}>🔁 Today ({c.coverSession}): {c.driverName} on leave → {c.substituteName ? <b>{c.substituteName}{c.substituteContact ? ` · 📞 ${c.substituteContact}` : ''}</b> : <b>no substitute</b>}</span>
                  ))}
                </div>
                <div className="tp-runs big">
                  {a.morningDeparture && <span title="Leaves the first stop → reaches school"><Sun /> Morning <b>{t12(a.morningDeparture)}</b> → <b>{t12(a.morningArrival)}</b> <span className="muted small">at school</span></span>}
                  {a.eveningDeparture && <span title="Leaves school → reaches the last stop"><Moon /> Evening <b>{t12(a.eveningDeparture)}</b> → <b>{t12(a.eveningArrival)}</b> <span className="muted small">last stop</span></span>}
                </div>
                <ol className="tp-stops">
                  {stops.map((s) => (
                    <li key={s.stopId}>
                      <span className="tp-stop-no">{s.stopOrder}</span>
                      <div><b>{s.stopName}</b>{s.landmark && <span className="muted small"> · {s.landmark}</span>}<div className="muted small">{s.morningTime ? `☀ ${t12(s.morningTime)}` : ''}{s.eveningTime ? `  ☾ ${t12(s.eveningTime)}` : ''}{s.distanceKm != null ? ` · ${s.distanceKm} km` : ''} · {s.students} student{s.students === 1 ? '' : 's'}</div></div>
                    </li>
                  ))}
                  <li className="school"><span className="tp-stop-no">🏫</span><div><b>School</b></div></li>
                </ol>
                <Seats used={a.seatsUsed} total={a.seatingCapacity} />
              </article>
            );
          })}
          {d && !rows.length && <div className="card muted center">No routes scheduled. Assign vehicles to routes first.</div>}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------------- master screen cards */
const Foot = ({ r, rights, onEdit, onDelete }) => (
  <footer className="tp-foot">{rights?.canEdit && <EditBtn onClick={() => onEdit(r)} />}{onDelete && <DeleteBtn onClick={() => onDelete(r)} />}</footer>
);

export function RouteCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  return (<>{toolbar}<div className="tp-grid">{rows.map((r) => (
    <article key={r.routeId} className={`card tp-card ${r.isActive ? '' : 'inactive'}`} style={{ '--rc': routeColor(r.routeCode) }}>
      <header><RouteBadge code={r.routeCode} name={r.routeName} />{!r.isActive && <span className="muted small">Inactive</span>}</header>
      {r.description && <p className="muted small">{r.description}</p>}
      <div className="hm-stats tp-stats3">
        {[['Stops', r.stops, '📍'], ['Km', r.distanceKm ?? '—', '📏'], ['Vehicles', r.vehicles, '🚌'], ['Students', r.students, '🎒']].map(([l, v, i]) => <div key={l} className="hm-stat" style={{ '--st': routeColor(r.routeCode) }}><span aria-hidden="true">{i}</span><b>{v}</b><small>{l}</small></div>)}
      </div>
      <Foot r={r} rights={rights} onEdit={onEdit} onDelete={onDelete} />
    </article>))}</div>{loaded && !rows.length && <div className="card muted center">No routes match.</div>}</>);
}

export function StopList({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  const groups = [...rows.reduce((m, s) => m.set(s.routeId, [...(m.get(s.routeId) ?? []), s]), new Map()).values()];
  return (<>{toolbar}<div className="tp-grid">{groups.map((g) => (
    <article key={g[0].routeId} className="card tp-card" style={{ '--rc': routeColor(g[0].routeCode) }}>
      <header><RouteBadge code={g[0].routeCode} name={g[0].routeName} /><span className="muted small">{g.length} points</span></header>
      <ol className="tp-stops">{g.sort((a, b) => a.stopOrder - b.stopOrder).map((s) => (
        <li key={s.stopId} className={s.isActive ? '' : 'inactive'}>
          <span className="tp-stop-no">{s.stopOrder}</span>
          <div className="tp-stop-body"><b>{s.stopName}</b>{s.landmark && <span className="muted small"> · {s.landmark}</span>}
            <div className="muted small">{s.morningTime ? `☀ Pickup ${t12(s.morningTime)}` : ''}{s.eveningTime ? `  ☾ Drop ${t12(s.eveningTime)}` : ''}{s.distanceKm != null ? ` · ${s.distanceKm} km` : ''} · {s.students} students{!s.isActive ? ' · inactive' : ''}</div></div>
          <span className="tp-stop-act">{rights?.canEdit && <EditBtn onClick={() => onEdit(s)} />}{onDelete && <DeleteBtn onClick={() => onDelete(s)} />}</span>
        </li>))}</ol>
    </article>))}</div>{loaded && !rows.length && <div className="card muted center">No pickup points yet.</div>}</>);
}

export function VehicleCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  return (<>{toolbar}<div className="tp-grid">{rows.map((v) => (
    <article key={v.vehicleId} className={`card tp-card ${v.isActive ? '' : 'inactive'}`} style={{ '--rc': TYPE_COLOR[v.vehicleType] }}>
      <div className="tp-veh-art"><BusArt type={v.vehicleType} color={TYPE_COLOR[v.vehicleType]} size={150} /></div>
      <header><div><b className="tp-title">{v.vehicleName}</b><span className="muted small">{v.vehicleType}{v.vehicleModel ? ` · ${v.vehicleModel}` : ''}{v.manufactureYear ? ` · ${v.manufactureYear}` : ''}</span></div><Plate no={v.registrationNo} /></header>
      <dl className="tp-dl">
        <div><dt>Seats</dt><dd>{v.seatingCapacity}</dd></div><div><dt>Chassis no.</dt><dd>{v.chassisNo ?? '—'}</dd></div>
        <div><dt>GPS tracking ID</dt><dd>{v.gpsTrackingId ? <>📡 {v.gpsTrackingId}</> : '—'}</dd></div><div><dt>Route</dt><dd>{v.currentRoute ?? <span className="muted">Not assigned</span>}</dd></div>
      </dl>
      {v.currentRoute && <Seats used={v.students} total={v.seatingCapacity} />}
      <Foot r={v} rights={rights} onEdit={onEdit} onDelete={onDelete} />
    </article>))}</div>{loaded && !rows.length && <div className="card muted center">No vehicles match.</div>}</>);
}

export function DriverCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  const tone = { Valid: 's-ok', 'Expiring soon': 's-warn', Expired: 's-bad' };
  return (<>{toolbar}<div className="tp-grid">{rows.map((d) => (
    <article key={d.driverId} className={`card tp-card ${d.isActive ? '' : 'inactive'}`} style={{ '--rc': '#7c3aed' }}>
      <header><PersonChip name={d.driverName} sub={`${d.employeeId} · ${d.experienceYears ?? '—'} yrs`} tone="v" /><span className={`status ${tone[d.licenseStatus]}`}>{d.licenseStatus}</span></header>
      <div className="tp-license">🪪 <b>{d.licenseNo}</b> · {d.licenseType}{d.badgeNo ? ` · badge ${d.badgeNo}` : ''}<div className="muted small">Valid till {fmtDate(d.licenseExpiry)}{d.licenseDaysLeft >= 0 ? ` (${d.licenseDaysLeft} days)` : ''}</div></div>
      <dl className="tp-dl"><div><dt>Contact</dt><dd>{d.contactNumber ? `📞 ${d.contactNumber}` : '—'}</dd></div><div><dt>Route</dt><dd>{d.currentRoute ?? <span className="muted">Not assigned</span>}</dd></div></dl>
      {d.address && <p className="muted small">🏠 {d.address}</p>}
      <Foot r={d} rights={rights} onEdit={onEdit} onDelete={onDelete} />
    </article>))}</div>{loaded && !rows.length && <div className="card muted center">No drivers match.</div>}</>);
}

/** Bus attendants (TRANSPORT_ATTENDANT): who they are, police verification, first aid, and the bus run they ride. */
export function AttendantCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  const tone = { Verified: 's-ok', 'Over 3 years old': 's-warn', 'Not verified': 's-bad' };
  const aid = { Trained: 's-ok', Expired: 's-warn', 'Not trained': 's-info' };
  const free = rows.filter((a) => a.isActive && !a.assignmentId).length;
  const notVerified = rows.filter((a) => a.isActive && a.policeStatus !== 'Verified').length;
  return (<>{toolbar}
    {(free > 0 || notVerified > 0) && <div className="att-key small">{free > 0 && <span>🟡 <b>{free}</b> not on a bus run (spare, can be a substitute)</span>}{notVerified > 0 && <span>🔴 <b>{notVerified}</b> without a valid police verification</span>}</div>}
    <div className="tp-grid">{rows.map((a) => (
      <article key={a.attendantId} className={`card tp-card ${a.isActive ? '' : 'inactive'}`} style={{ '--rc': a.routeCode ? routeColor(a.routeCode) : '#0d9488' }}>
        <header><PersonChip name={a.attendantName} sub={`${a.employeeId} · ${a.role}${a.gender ? ` · ${a.gender}` : ''}`} tone={a.gender === 'Female' ? 'f' : 'm'} /><span className={`status ${tone[a.policeStatus]}`}>{a.policeStatus === 'Verified' ? 'Police verified' : a.policeStatus}</span></header>
        {a.assignmentId
          ? <div className="tp-license">🚌 <b>{a.vehicleName}</b> <Plate no={a.registrationNo} /><div className="muted small"><RouteBadge code={a.routeCode} name={a.routeName} /> · {a.dutySession === 'Both' ? 'Morning & evening' : `${a.dutySession} only`}{a.driverName ? ` · with ${a.driverName}` : ''}</div></div>
          : <div className="tp-license muted">Not on a bus run (spare)</div>}
        <dl className="tp-dl">
          <div><dt>Contact</dt><dd>{a.contactNumber ? `📞 ${a.contactNumber}` : '—'}</dd></div>
          <div><dt>First aid</dt><dd><span className={`status ${aid[a.firstAidStatus]}`}>{a.firstAidStatus}</span>{a.firstAidValidTill ? <span className="muted small"> till {fmtDate(a.firstAidValidTill)}</span> : ''}</dd></div>
          <div><dt>Police check</dt><dd>{a.policeVerifiedOn ? fmtDate(a.policeVerifiedOn) : '—'}{a.policeVerificationRef ? <span className="muted small"> · {a.policeVerificationRef}</span> : ''}</dd></div>
        </dl>
        {a.remarks && <p className="muted small">{a.remarks}</p>}
        <Foot r={a} rights={rights} onEdit={onEdit} onDelete={onDelete} />
      </article>))}</div>{loaded && !rows.length && <div className="card muted center">No bus attendants yet. Add one: pick the staff member and the bus run.</div>}</>);
}

export function AssignmentCards({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  return (<>{toolbar}<div className="tp-grid">{rows.map((a) => (
    <article key={a.assignmentId} className={`card tp-card ${a.isActive ? '' : 'inactive'}`} style={{ '--rc': routeColor(a.routeCode) }}>
      <header><RouteBadge code={a.routeCode} name={a.routeName} /><span className="tp-type">{a.routeType === 'Both' ? 'Morning & evening' : `${a.routeType} only`}</span></header>
      <div className="tp-veh"><BusArt type={a.vehicleType} color={TYPE_COLOR[a.vehicleType]} size={90} /><div><b>{a.vehicleName}</b><Plate no={a.registrationNo} /><PersonChip name={a.driverName} sub={a.driverContact} tone="v" /></div></div>
      <div className="tp-runs">
        {a.morningDeparture && <span><Sun /> {t12(a.morningDeparture)} → {t12(a.morningArrival)}</span>}
        {a.eveningDeparture && <span><Moon /> {t12(a.eveningDeparture)} → {t12(a.eveningArrival)}</span>}
      </div>
      <Seats used={a.seatsUsed} total={a.seatingCapacity} />
      <span className="muted small">From {fmtDate(a.effectiveFrom)}{!a.isActive ? ' · ended' : ''}</span>
      <Foot r={a} rights={rights} onEdit={onEdit} onDelete={onDelete} />
    </article>))}</div>{loaded && !rows.length && <div className="card muted center">No vehicle assignments yet.</div>}</>);
}
