import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { fmtDate, isoDate } from '../format.js';
import { HostelBanner } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart, StackedBarChart } from '../components/HostelCharts.jsx';
import { BusArt } from './Transport.jsx';

/*
 * Transport Management, phase 2 (backend: Controllers/TransportCostControllers.cs, database/School/17_TransportCost.sql).
 *   FuelLog          - fuel and refuelling entries with km since the last fill, mileage and cost per km
 *   VehicleExpenses  - service history, repairs, tyres, insurance, permits ... with next-due reminders
 *   VehicleCost      - running cost per vehicle (fuel + expenses, km run, cost per km / per student), charts
 * Entries are never deleted: Remove keeps them with a reason (Show removed lists them).
 */

const rupee = (v, dp = 0) => `₹${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const num = (v, dp = 0) => (v == null ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: dp }));
const monthsAgo = (m) => { const d = new Date(); d.setMonth(d.getMonth() - m); d.setDate(d.getDate() + 1); return isoDate(d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const EXPENSE_TYPES = [
  ['Service', '🛠️', '#2563eb'], ['Repair', '🔧', '#dc2626'], ['Tyres', '🛞', '#475569'], ['Battery', '🔋', '#16a34a'], ['Spare Parts', '⚙️', '#7c3aed'],
  ['Insurance', '🛡️', '#0891b2'], ['Road Tax / Permit', '📜', '#b45309'], ['Fitness Certificate', '✅', '#0d9488'], ['Pollution Certificate', '🌫️', '#64748b'],
  ['Cleaning', '🧽', '#db2777'], ['Other', '📦', '#6b7280'],
];
const TYPE = Object.fromEntries(EXPENSE_TYPES.map(([k, i, c]) => [k, { icon: i, color: c }]));
const TypeBadge = ({ type }) => <span className="tc-type" style={{ '--tc': TYPE[type]?.color ?? '#6b7280' }}><span aria-hidden="true">{TYPE[type]?.icon ?? '📦'}</span>{type}</span>;
const DUE_TONE = { Overdue: 's-bad', 'Due soon': 's-warn', Upcoming: 's-ok' };

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => { setError(''); return api.get(url, { params }).then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

function RangeBar({ from, to, setFrom, setTo, children }) {
  const presets = [['This month', () => { const d = new Date(); return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate()]; }], ['3 months', () => [monthsAgo(3), isoDate()]],
    ['12 months', () => [monthsAgo(12), isoDate()]]];
  return (
    <div className="page-head tc-range">
      <div className="bed-legend">{presets.map(([l, f]) => { const [a, b] = f(); return <button key={l} type="button" className={`chip ${from === a && to === b ? 'on' : ''}`} onClick={() => { setFrom(a); setTo(b); }}>{l}</button>; })}</div>
      <label className="hostel-filter">From<DateInput value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="hostel-filter">To<DateInput value={to} onChange={(e) => setTo(e.target.value)} /></label>
      {children}
    </div>
  );
}

const VehicleFilter = ({ vehicles, value, onChange }) => (
  <label className="hostel-filter">Vehicle<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">All vehicles</option>{(vehicles ?? []).map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.vehicleName} ({v.registrationNo})</option>)}</select></label>
);

/* ------------------------------------------------------------------------------------------------- fuel */
function FuelDrawer({ row, options, onClose, onDone }) {
  const [f, setF] = useState(() => row ? { ...row, fillDate: String(row.fillDate).slice(0, 10) } : { fuelLogId: 0, vehicleId: '', driverId: '', fillDate: isoDate(), odometerKm: '', fuelType: 'Diesel', litres: '', costPerLitre: '', fullTank: true, stationName: '', billNo: '', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const veh = (options?.vehicles ?? []).find((v) => String(v.vehicleId) === String(f.vehicleId));
  function pickVehicle(id) {
    const v = (options?.vehicles ?? []).find((x) => String(x.vehicleId) === id);
    setF((x) => ({ ...x, vehicleId: id, ...(x.fuelLogId === 0 && v && { driverId: v.driverId ?? x.driverId, fuelType: v.lastFuelType ?? x.fuelType, costPerLitre: x.costPerLitre || (v.lastCostPerLitre ?? ''), stationName: x.stationName || (v.lastStation ?? '') }) }));
  }
  const total = Number(f.litres) > 0 && Number(f.costPerLitre) > 0 ? Math.round(Number(f.litres) * Number(f.costPerLitre) * 100) / 100 : null;
  const since = veh?.lastOdometerKm != null && f.odometerKm !== '' && f.fuelLogId === 0 ? Number(f.odometerKm) - veh.lastOdometerKm : null;
  async function submit(e) {
    e.preventDefault();
    if (!f.vehicleId) { setError('Choose the vehicle.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/transport/fuel', { ...f, vehicleId: Number(f.vehicleId), driverId: f.driverId ? Number(f.driverId) : null, odometerKm: f.odometerKm === '' ? null : Number(f.odometerKm),
        litres: f.litres === '' ? null : Number(f.litres), costPerLitre: f.costPerLitre === '' ? null : Number(f.costPerLitre) });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  const drivers = (options?.drivers ?? []).filter((d) => d.isActive || String(d.driverId) === String(f.driverId));
  return (
    <Drawer kicker="Fuel & Refuelling" title={f.fuelLogId ? 'Edit fuel entry' : 'Add fuel entry'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{f.fuelLogId ? 'Save changes' : 'Save'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label>Vehicle *<select value={f.vehicleId} onChange={(e) => pickVehicle(e.target.value)} required><option value="">— Choose —</option>{(options?.vehicles ?? []).filter((v) => v.isActive || String(v.vehicleId) === String(f.vehicleId)).map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.vehicleName} ({v.registrationNo})</option>)}</select></label>
        <label>Driver<select value={f.driverId ?? ''} onChange={set('driverId')}><option value="">— Not recorded —</option>{drivers.map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName}</option>)}</select></label>
        <label>Fuel filling date *<DateInput value={f.fillDate} max={isoDate()} onChange={set('fillDate')} required /></label>
        <label>Odometer reading (km) *<input type="number" min="0" max="9999999" step="1" value={f.odometerKm} onChange={set('odometerKm')} required />
          {veh?.lastOdometerKm != null && <small className="muted">Last reading {num(veh.lastOdometerKm)} km{since != null && since > 0 ? ` · ${num(since)} km since then` : ''}</small>}</label>
        <label>Fuel type<select value={f.fuelType} onChange={set('fuelType')}>{['Diesel', 'Petrol', 'CNG'].map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>Quantity (litres) *<input type="number" min="0.01" max="1000" step="0.01" value={f.litres} onChange={set('litres')} required /></label>
        <label>Cost per litre (₹) *<input type="number" min="0.01" max="1000" step="0.01" value={f.costPerLitre} onChange={set('costPerLitre')} required /></label>
        <div className="tc-total"><span>Total fuel cost</span><b>{total != null ? rupee(total, 2) : '—'}</b><small className="muted">litres × cost per litre</small></div>
        <label>Fuel station name *<input maxLength={100} value={f.stationName} onChange={set('stationName')} required /></label>
        <label>Bill no.<input maxLength={30} value={f.billNo ?? ''} onChange={set('billNo')} /></label>
        <label className="check"><input type="checkbox" checked={!!f.fullTank} onChange={set('fullTank')} /> Tank filled full (used to work out the mileage)</label>
        <label className="wide">Remarks<input maxLength={300} value={f.remarks ?? ''} onChange={set('remarks')} /></label>
      </div>
    </Drawer>
  );
}

/** kind: 'fuel' or 'expenses'. The entry is kept with the reason. */
async function removeEntry(kind, id, label, done) {
  const reason = await ask({ title: `Remove this ${label}?`, text: 'It is kept with the reason and listed under "Show removed".', placeholder: 'Reason, e.g. entered twice', confirmText: 'Remove', danger: true });
  if (!reason) return;
  try { const { data } = await api.post(`/transport/${kind}/${id}/remove`, { reason }); saved(data.message); done(); } catch (e) { saved(errorText(e), 'Could not remove'); }
}

export function FuelLog({ rights }) {
  const [from, setFrom] = useState(monthsAgo(3));
  const [to, setTo] = useState(isoDate());
  const [vehicleId, setVehicleId] = useState('');
  const [removed, setRemoved] = useState(false);
  const [rows, reload, error] = useLoad('/transport/fuel', { from, to, removed, ...(vehicleId && { vehicleId }) });
  const [options, reloadOptions] = useLoad('/transport/fuel/options');
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const active = (rows ?? []).filter((r) => r.isActive);
  const litres = active.reduce((a, r) => a + Number(r.litres), 0);
  const cost = active.reduce((a, r) => a + Number(r.totalCost), 0);
  const mil = active.filter((r) => r.mileage != null);
  const avgMileage = mil.length ? mil.reduce((a, r) => a + Number(r.mileage), 0) / mil.length : null;
  const remove = (r) => removeEntry('fuel', r.fuelLogId, 'fuel entry', () => { reload(); reloadOptions(); });
  const columns = useMemo(() => [
    { key: 'date', label: 'Date', text: (r) => String(r.fillDate).slice(0, 10) },
    { key: 'veh', label: 'Vehicle', text: (r) => `${r.vehicleName} ${r.registrationNo}`, cell: (r) => <><b>{r.vehicleName}</b><div><span className="tp-plate">{r.registrationNo}</span></div></>, filter: 'select' },
    { key: 'drv', label: 'Driver', text: (r) => r.driverName ?? '', filter: 'select' },
    { key: 'odo', label: 'Odometer (km)', text: (r) => String(r.odometerKm), cell: (r) => <>{num(r.odometerKm)}{r.kmSinceLast != null && <div className="muted small">+{num(r.kmSinceLast)} km</div>}</> },
    { key: 'type', label: 'Fuel', text: (r) => r.fuelType, filter: 'select' },
    { key: 'lit', label: 'Litres', text: (r) => String(r.litres), cell: (r) => <>{num(r.litres, 2)}{r.fullTank ? <div className="muted small">full tank</div> : null}</> },
    { key: 'rate', label: 'Cost / litre', text: (r) => String(r.costPerLitre), cell: (r) => rupee(r.costPerLitre, 2) },
    { key: 'total', label: 'Total cost', text: (r) => String(r.totalCost), cell: (r) => <b>{rupee(r.totalCost, 2)}</b> },
    { key: 'mil', label: 'Mileage (km/l)', text: (r) => (r.mileage != null ? String(r.mileage) : ''), cell: (r) => (r.mileage != null ? <span className="tc-mil">{num(r.mileage, 2)}</span> : <span className="muted">—</span>) },
    { key: 'cpk', label: 'Cost / km', text: (r) => (r.costPerKm != null ? String(r.costPerKm) : ''), cell: (r) => (r.costPerKm != null ? rupee(r.costPerKm, 2) : '—') },
    { key: 'st', label: 'Fuel station', text: (r) => r.stationName, filter: 'select' },
    { key: 'bill', label: 'Bill no.', text: (r) => r.billNo ?? '' },
    { key: 'rm', label: 'Remarks', text: (r) => (r.isActive ? r.remarks ?? '' : `Removed: ${r.removedReason}`) },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'transport-fuel', title: 'Fuel & Refuelling', pageSize: 25 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Fuel & Refuelling" text="Every fill with the odometer reading. Total cost, km since the last fill, mileage (full tank to full tank) and cost per km are worked out for you."
        art={<span className="tc-pump" aria-hidden="true">⛽</span>}>
        <div className="hb-stats"><span><b>{num(litres, 0)}</b> litres</span><span><b>{rupee(cost)}</b> fuel cost</span><span><b>{avgMileage != null ? num(avgMileage, 1) : '—'}</b> km/l average</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})} disabled={!options}>+ Add fuel entry</button>}
      </HostelBanner>
      <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <VehicleFilter vehicles={options?.vehicles} value={vehicleId} onChange={setVehicleId} />
        <label className="check small"><input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} /> Show removed</label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </RangeBar>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.fuelLogId} loading={!rows} total={rows?.length ?? 0} empty="No fuel entries for these dates." rowClass={(r) => (r.isActive ? '' : 'tc-removed')}
        actions={rights?.canEdit || rights?.canDelete ? (r) => (r.isActive ? <span className="tc-acts">{rights?.canEdit && <button type="button" className="btn small" onClick={() => setEditing(r)}>Edit</button>}{rights?.canDelete && <button type="button" className="btn small danger" onClick={() => remove(r)}>Remove</button>}</span> : <span className="muted small">Removed</span>) : null} />
      {editing && <FuelDrawer row={editing.fuelLogId ? editing : null} options={options} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); reloadOptions(); }} />}
    </div>
  );
}

/* --------------------------------------------------------------------------------------------- expenses */
function ExpenseDrawer({ row, vehicles, onClose, onDone }) {
  const [f, setF] = useState(() => row ? { ...row, expenseDate: String(row.expenseDate).slice(0, 10), nextDueDate: row.nextDueDate ? String(row.nextDueDate).slice(0, 10) : '' }
    : { expenseId: 0, vehicleId: '', expenseDate: isoDate(), category: 'Service', description: '', vendorName: '', billNo: '', odometerKm: '', amount: '', nextDueDate: '', nextDueKm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const nul = (v) => (v === '' || v == null ? null : Number(v));
  async function submit(e) {
    e.preventDefault();
    if (!f.vehicleId) { setError('Choose the vehicle.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/transport/expenses', { ...f, vehicleId: Number(f.vehicleId), odometerKm: nul(f.odometerKm), amount: nul(f.amount), nextDueKm: nul(f.nextDueKm), nextDueDate: f.nextDueDate || null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Vehicle Expenses & Maintenance" title={f.expenseId ? 'Edit expense' : 'Add expense'} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{f.expenseId ? 'Save changes' : 'Save'}</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> Type of expense</h4>
        <div className="tc-types">
          {EXPENSE_TYPES.map(([k, icon, color]) => (
            <button key={k} type="button" className={`tc-type-pick ${f.category === k ? 'on' : ''}`} style={{ '--tc': color }} onClick={() => setF((x) => ({ ...x, category: k }))}>
              <span aria-hidden="true">{icon}</span>{k}
            </button>
          ))}
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> Details</h4>
        <div className="form-grid drawer-grid">
          <label>Vehicle *<select value={f.vehicleId} onChange={set('vehicleId')} required><option value="">— Choose —</option>{(vehicles ?? []).filter((v) => v.isActive || String(v.vehicleId) === String(f.vehicleId)).map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.vehicleName} ({v.registrationNo})</option>)}</select></label>
          <label>Date *<DateInput value={f.expenseDate} max={isoDate()} onChange={set('expenseDate')} required /></label>
          <label className="wide">What was done / bought *<input maxLength={500} value={f.description} onChange={set('description')} required placeholder="e.g. 20,000 km service: engine oil, oil filter, brake check" /></label>
          <label>Garage / vendor<input maxLength={100} value={f.vendorName ?? ''} onChange={set('vendorName')} /></label>
          <label>Bill no.<input maxLength={30} value={f.billNo ?? ''} onChange={set('billNo')} /></label>
          <label>Amount (₹) *<input type="number" min="0.01" max="10000000" step="0.01" value={f.amount} onChange={set('amount')} required /></label>
          <label>Odometer reading (km)<input type="number" min="0" max="9999999" value={f.odometerKm ?? ''} onChange={set('odometerKm')} /></label>
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>3</span> Next due <small className="muted" style={{ fontWeight: 400 }}>(optional: a reminder shows when it is near)</small></h4>
        <div className="form-grid drawer-grid">
          <label>Next due date<DateInput value={f.nextDueDate} min={f.expenseDate} onChange={set('nextDueDate')} /></label>
          <label>Next due at (km)<input type="number" min="0" max="9999999" value={f.nextDueKm ?? ''} onChange={set('nextDueKm')} placeholder={f.odometerKm ? `e.g. ${Number(f.odometerKm) + 10000}` : ''} /></label>
        </div>
      </section>
    </Drawer>
  );
}

function DueList({ due }) {
  const [all, setAll] = useState(false);
  if (!due?.length) return null;
  const urgent = due.filter((d) => d.dueStatus !== 'Upcoming');
  const list = all ? due : urgent;
  return (
    <section className={`card tc-due ${urgent.length ? '' : 'calm'}`}>
      <header><b>🔔 Service and renewal reminders</b>
        <span className="muted small">{urgent.length ? `${urgent.length} need attention` : 'Nothing due in the next 15 days / 500 km'}</span>
        {due.length > urgent.length && <button type="button" className="link-btn" onClick={() => setAll((x) => !x)}>{all ? 'Show only those needing attention' : `Show upcoming too (${due.length - urgent.length})`}</button>}
      </header>
      {list.length > 0 && <div className="tc-due-list">
        {list.map((d) => (
          <div key={d.expenseId} className={`tc-due-item ${d.dueStatus === 'Upcoming' ? 'later' : ''}`}>
            <TypeBadge type={d.category} />
            <div><b>{d.vehicleName}</b> <span className="tp-plate">{d.registrationNo}</span>
              <div className="muted small">
                {d.nextDueDate && <>Due {fmtDate(d.nextDueDate)}{d.daysLeft != null ? (d.daysLeft < 0 ? ` (${-d.daysLeft} days late)` : ` (in ${d.daysLeft} days)`) : ''}</>}
                {d.nextDueDate && d.nextDueKm != null && ' · '}
                {d.nextDueKm != null && <>at {num(d.nextDueKm)} km{d.kmLeft != null ? (d.kmLeft <= 0 ? ` (${num(-d.kmLeft)} km over)` : ` (${num(d.kmLeft)} km left)`) : ''}</>}
              </div>
            </div>
            <span className={`status ${DUE_TONE[d.dueStatus]}`}>{d.dueStatus}</span>
          </div>
        ))}
      </div>}
    </section>
  );
}

export function VehicleExpenses({ rights }) {
  const [from, setFrom] = useState(monthsAgo(12));
  const [to, setTo] = useState(isoDate());
  const [vehicleId, setVehicleId] = useState('');
  const [category, setCategory] = useState('');
  const [removed, setRemoved] = useState(false);
  const [data, reload, error] = useLoad('/transport/expenses', { from, to, removed, ...(vehicleId && { vehicleId }), ...(category && { category }) });
  const [options] = useLoad('/transport/fuel/options');
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const rows = data?.rows;
  const active = (rows ?? []).filter((r) => r.isActive);
  const total = active.reduce((a, r) => a + Number(r.amount), 0);
  const byType = EXPENSE_TYPES.map(([k, icon]) => ({ label: k, icon: <span aria-hidden="true">{icon} </span>, value: Math.round(active.filter((r) => r.category === k).reduce((a, r) => a + Number(r.amount), 0)) }))
    .filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const remove = (r) => removeEntry('expenses', r.expenseId, 'expense', reload);
  const columns = useMemo(() => [
    { key: 'date', label: 'Date', text: (r) => String(r.expenseDate).slice(0, 10) },
    { key: 'veh', label: 'Vehicle', text: (r) => `${r.vehicleName} ${r.registrationNo}`, cell: (r) => <><b>{r.vehicleName}</b><div><span className="tp-plate">{r.registrationNo}</span></div></>, filter: 'select' },
    { key: 'cat', label: 'Type', text: (r) => r.category, cell: (r) => <TypeBadge type={r.category} />, filter: 'select' },
    { key: 'desc', label: 'Details', text: (r) => r.description, cell: (r) => <>{r.description}{!r.isActive && <div className="muted small">Removed: {r.removedReason}</div>}</> },
    { key: 'vendor', label: 'Garage / vendor', text: (r) => r.vendorName ?? '', filter: 'select' },
    { key: 'bill', label: 'Bill no.', text: (r) => r.billNo ?? '' },
    { key: 'odo', label: 'Odometer (km)', text: (r) => (r.odometerKm != null ? String(r.odometerKm) : ''), cell: (r) => num(r.odometerKm) },
    { key: 'amt', label: 'Amount', text: (r) => String(r.amount), cell: (r) => <b>{rupee(r.amount, 2)}</b> },
    { key: 'next', label: 'Next due', text: (r) => [r.nextDueDate ? fmtDate(r.nextDueDate) : '', r.nextDueKm != null ? `${r.nextDueKm} km` : ''].filter(Boolean).join(' / ') },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'transport-expenses', title: 'Vehicle Expenses & Maintenance', pageSize: 25 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Vehicle Expenses & Maintenance" text="Service history, repairs, tyres, battery, insurance, road tax / permit, fitness and pollution certificates. Set the next due date or km to get a reminder."
        art={<span className="tc-pump" aria-hidden="true">🛠️</span>}>
        <div className="hb-stats"><span><b>{active.length}</b> entries</span><span><b>{rupee(total)}</b> spent</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})} disabled={!options}>+ Add expense</button>}
      </HostelBanner>
      <DueList due={data?.due} />
      <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <VehicleFilter vehicles={options?.vehicles} value={vehicleId} onChange={setVehicleId} />
        <label className="hostel-filter">Type<select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All types</option>{EXPENSE_TYPES.map(([k]) => <option key={k}>{k}</option>)}</select></label>
        <label className="check small"><input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} /> Show removed</label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </RangeBar>
      <Flash error={error} />
      {byType.length > 0 && <ChartCard title="Spent by type" note={`${fmtDate(from)} to ${fmtDate(to)}`}><HBarChart rows={byType} /></ChartCard>}
      <GridTable grid={grid} rowKey={(r) => r.expenseId} loading={!rows} total={rows?.length ?? 0} empty="No expenses for these dates." rowClass={(r) => (r.isActive ? '' : 'tc-removed')}
        actions={rights?.canEdit || rights?.canDelete ? (r) => (r.isActive ? <span className="tc-acts">{rights?.canEdit && <button type="button" className="btn small" onClick={() => setEditing(r)}>Edit</button>}{rights?.canDelete && <button type="button" className="btn small danger" onClick={() => remove(r)}>Remove</button>}</span> : <span className="muted small">Removed</span>) : null} />
      {editing && <ExpenseDrawer row={editing.expenseId ? editing : null} vehicles={options?.vehicles} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- running cost */
const SERIES = [{ key: 'fuel', label: 'Fuel', color: '--hc-leave' }, { key: 'exp', label: 'Expenses & maintenance', color: '--hc-half' }];

export function VehicleCost() {
  const [from, setFrom] = useState(monthsAgo(12));
  const [to, setTo] = useState(isoDate());
  const [d, , error] = useLoad('/transport/cost', { from, to });
  const vehicles = d?.vehicles ?? [];
  const fuel = vehicles.reduce((a, v) => a + Number(v.fuelCost), 0);
  const exp = vehicles.reduce((a, v) => a + Number(v.expenseCost), 0);
  const km = vehicles.reduce((a, v) => a + Number(v.kmRun ?? 0), 0);
  const months = (d?.months ?? []).map((m) => { const [y, mo] = m.label.split('-'); return { label: MONTHS[Number(mo) - 1], sub: y.slice(2), title: `${MONTHS[Number(mo) - 1]} ${y}`, values: { fuel: Math.round(m.fuelCost ?? 0), exp: Math.round(m.expenseCost ?? 0) } }; });
  const cats = (d?.categories ?? []).map((c) => ({ label: c.label, icon: <span aria-hidden="true">{TYPE[c.label]?.icon} </span>, value: Math.round(c.expenseCost) })).sort((a, b) => b.value - a.value);
  const columns = useMemo(() => [
    { key: 'veh', label: 'Vehicle', text: (r) => `${r.vehicleName} (${r.registrationNo})` },
    { key: 'route', label: 'Route', text: (r) => r.currentRoute ?? '' },
    { key: 'fills', label: 'Fills', text: (r) => String(r.fills) }, { key: 'lit', label: 'Litres', text: (r) => String(r.litres) },
    { key: 'fuel', label: 'Fuel cost (₹)', text: (r) => String(r.fuelCost) }, { key: 'exp', label: 'Expenses (₹)', text: (r) => String(r.expenseCost) },
    { key: 'total', label: 'Total (₹)', text: (r) => String(r.totalCost) }, { key: 'km', label: 'Km run', text: (r) => (r.kmRun != null ? String(r.kmRun) : '') },
    { key: 'mil', label: 'Km / litre', text: (r) => (r.avgMileage != null ? String(r.avgMileage) : '') }, { key: 'cpk', label: 'Cost / km (₹)', text: (r) => (r.costPerKm != null ? String(r.costPerKm) : '') },
    { key: 'stu', label: 'Students', text: (r) => String(r.students) },
    { key: 'cps', label: 'Cost / student (₹)', text: (r) => (r.students > 0 ? String(Math.round(r.totalCost / r.students)) : '') },
  ], []);
  const grid = useGrid(vehicles, columns, { id: 'transport-cost', title: 'Vehicle Running Cost', pageSize: 25 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Vehicle Running Cost" text="Fuel and expenses per vehicle with km run (from the odometer readings), mileage, cost per km and cost per student on the vehicle now."
        art={<BusArt size={110} color="#16a34a" />}>
        <div className="hb-stats"><span><b>{rupee(fuel + exp)}</b> total</span><span><b>{rupee(fuel)}</b> fuel</span><span><b>{rupee(exp)}</b> expenses</span><span><b>{num(km)}</b> km</span></div>
      </HostelBanner>
      <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <Flash error={error} />
      <div className="tc-cards">
        {vehicles.map((v) => (
          <article key={v.vehicleId} className="card tc-vcard">
            <header><div><b>{v.vehicleName}</b> <span className="tp-plate">{v.registrationNo}</span><div className="muted small">{v.currentRoute ?? 'Not on a route'}</div></div><b className="tc-big">{rupee(v.totalCost)}</b></header>
            <div className="tc-split" title={`Fuel ${rupee(v.fuelCost)} · Expenses ${rupee(v.expenseCost)}`}>
              {Number(v.totalCost) > 0 ? <><i style={{ flex: Number(v.fuelCost), background: 'var(--hc-leave)' }} /><i style={{ flex: Number(v.expenseCost), background: 'var(--hc-half)' }} /></> : <i style={{ flex: 1, background: 'var(--border)' }} />}
            </div>
            <dl className="tp-dl tc-dl">
              <div><dt>Fuel</dt><dd>{rupee(v.fuelCost)} · {num(v.litres, 0)} l</dd></div><div><dt>Expenses</dt><dd>{rupee(v.expenseCost)}</dd></div>
              <div><dt>Km run</dt><dd>{num(v.kmRun)}</dd></div><div><dt>Mileage</dt><dd>{v.avgMileage != null ? `${num(v.avgMileage, 1)} km/l` : '—'}</dd></div>
              <div><dt>Cost per km</dt><dd>{v.costPerKm != null ? rupee(v.costPerKm, 2) : '—'}</dd></div><div><dt>Per student</dt><dd>{v.students > 0 ? `${rupee(v.totalCost / v.students)} (${v.students})` : '—'}</dd></div>
            </dl>
          </article>
        ))}
        {d && !vehicles.length && <div className="card muted center">No vehicles.</div>}
      </div>
      <div className="hc-grid2">
        <ChartCard title="Running cost per month (₹)" note="Fuel and expenses" wide><StackedBarChart data={months} series={SERIES} height={240} /></ChartCard>
        <ChartCard title="Expenses by type (₹)"><HBarChart rows={cats} /></ChartCard>
      </div>
      <DueList due={d?.due} />
      <GridTable grid={grid} rowKey={(r) => r.vehicleId} loading={!d} total={vehicles.length} empty="No vehicles." />
    </div>
  );
}
