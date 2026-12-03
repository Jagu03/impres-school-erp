import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { fmtDate, isoDate } from '../format.js';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useSearchParams } from 'react-router-dom';
import { DashLink, useGo } from '../components/DashLink.jsx';
import { BedIcon, FacilityBadge, RoomTypeBadge, facilityList, roomTypeTone } from '../components/HostelIcons.jsx';
import { BedArt, BlockFloorThumb, BuildingArt, ClockIcon, FloorPlanArt, GenderBadge, GenderIcon, HostelBanner, StudentAvatar, groupRooms } from '../components/HostelArt.jsx';

/*
 * Hostel Management, phase 1 (backend: Controllers/HostelControllers.cs, database/School/12_Hostel.sql).
 *   HostelDashboard   - totals and occupancy per hostel
 *   BedAvailability   - every bed, free / occupied / maintenance
 *   HostelStudents    - only students staying in a hostel now
 *   HostelAllocation  - allocate a bed, vacate, transfer; full history
 * Hostel Master, Hostel Room Types and Hostel Rooms are master screens (screens.jsx).
 */

const n = (v) => Number(v ?? 0).toLocaleString('en-IN');
const STATUS_TONE = { Allocated: 's-ok', Vacated: 's-done', Transferred: 's-info', Free: 's-ok', Occupied: 's-info', Maintenance: 's-warn', Available: 's-ok' };
const Status = ({ value }) => <span className={`status ${STATUS_TONE[value] ?? ''}`}>{value}</span>;

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => {
    setError('');
    return api.get(url, { params }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData((d) => d ?? []); });
  }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

function HostelFilter({ value, onChange }) {
  const [hostels, setHostels] = useState([]);
  useEffect(() => { api.get('/lookups/hostels').then((r) => setHostels(r.data)).catch(() => {}); }, []);
  return (
    <label className="hostel-filter">Hostel
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All hostels</option>
        {hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </label>
  );
}

/* ------------------------------------------------------------------------------------------- dashboard */
const ICONS = {
  hostel: 'M3 21V9l9-6 9 6v12M9 21v-6h6v6M3 21h18',
  bed: 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2M7 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2',
  occupied: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  free: 'M5 12l4 4 10-10',
  students: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 0 0 0-6M21 20a6 6 0 0 0-4-5.6',
  visitor: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  gate: 'M4 21V5l8-2 8 2v16M9 21v-8h6v8',
  leave: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  duty: 'M9 5h6M9 3h6v4H9zM5 5h2v16h10V5h2',
  staff: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};
const Ico = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

function OccupancyBar({ occupied, free, maintenance }) {
  const total = occupied + free + maintenance || 1;
  const parts = [['occupied', 'Occupied', occupied], ['free', 'Free', free], ['maintenance', 'Maintenance', maintenance]].filter(([, , v]) => v > 0);
  return (
    <div className="occ">
      <div className="occ-bar" role="img" aria-label={parts.map(([, l, v]) => `${l} ${v}`).join(', ')}>
        {parts.map(([k, l, v]) => <i key={k} className={`occ-${k}`} style={{ flexGrow: v }} title={`${l}: ${v} bed${v === 1 ? '' : 's'} (${Math.round((v / total) * 100)}%)`} />)}
      </div>
      <div className="occ-legend">
        {[['occupied', 'Occupied', occupied], ['free', 'Free', free], ['maintenance', 'Maintenance', maintenance]].map(([k, l, v]) => (
          <span key={k}><i className={`occ-key occ-${k}`} />{l} <b>{v}</b></span>
        ))}
      </div>
    </div>
  );
}

export function HostelDashboard() {
  const [data, , error] = useLoad('/hostel/dashboard');
  const [pick, setPick] = useState(null);
  const t = data?.totals ?? {};
  const today = useMemo(() => Object.fromEntries((data?.today ?? []).map((x) => [x.hostelId, x])), [data]);
  const sum = (k) => (data?.today ?? []).reduce((a, x) => a + Number(x[k] ?? 0), 0);
  const roomsOf = (id) => (data?.rooms ?? []).filter((r) => r.hostelId === id);
  const hostels = data?.hostels ?? [];
  const shown = hostels.find((h) => h.hostelId === pick) ?? hostels[0];

  const go = useGo();
  // label, value, icon, tone, the screen it opens (with its filter)
  const tiles = [
    ['Hostels', t.hostels, ICONS.hostel, 'blue', go('HOSTEL')], ['Total beds', t.beds, ICONS.bed, 'slate', go('HOSTEL_BEDS')],
    ['Occupied beds', t.occupiedBeds, ICONS.occupied, 'blue', go('HOSTEL_BEDS', '?status=Occupied')],
    ['Available beds', t.availableBeds, ICONS.free, 'green', go('HOSTEL_BEDS', '?status=Free')], ['Hostel students', t.hostelStudents, ICONS.students, 'violet', go('HOSTEL_STUDENTS')],
    ['Visitors inside', sum('visitorsInside'), ICONS.visitor, 'teal', go('HOSTEL_VISITOR')], ['Open maintenance', sum('openMaintenance'), ICONS.wrench, 'amber', go('HOSTEL_MAINTENANCE')],
    ['Students out now', sum('studentsOut'), ICONS.gate, 'rose', go('HOSTEL_STUDENTS', '?gate=Out')],
  ];
  const pct = Number(t.beds) ? Math.round((Number(t.occupiedBeds) / Number(t.beds)) * 100) : 0;

  return (
    <div className="hostel-page hdash">
      <Flash error={error} />
      <section className="hdash-hero">
        <div>
          <div className="hdash-kicker">Hostel Management</div>
          <h2>Hostel overview</h2>
          <p>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="hdash-ring" role="img" aria-label={`${pct}% of beds occupied`}>
          <svg viewBox="0 0 120 120" width="112" height="112">
            <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="12" />
            <circle cx="60" cy="60" r="48" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(pct / 100) * 301.6} 301.6`} transform="rotate(-90 60 60)" />
          </svg>
          <div><b>{data ? `${pct}%` : '…'}</b><span>beds occupied</span></div>
        </div>
      </section>

      <div className="hdash-tiles">
        {tiles.map(([label, v, icon, tone, to]) => (
          <DashLink key={label} to={to} title={to ? `Open ${label}` : undefined} className={`hdash-tile tone-${tone}`}>
            <span className="hdash-tile-ico"><Ico d={icon} size={20} /></span>
            <div><div className="hdash-tile-v">{data ? n(v) : '…'}</div><div className="hdash-tile-l">{label}</div></div>
          </DashLink>
        ))}
      </div>

      <h3 className="hdash-h">Hostels</h3>
      {data && !hostels.length && <div className="card muted">No hostels yet. Add one in Hostel Master.</div>}
      <div className="hdash-cards">
        {hostels.map((h) => {
          const rs = roomsOf(h.hostelId);
          const maint = rs.filter((r) => r.roomStatus === 'Maintenance').reduce((a, r) => a + Number(r.capacity), 0);
          const occ = Number(h.occupiedStudents);
          const free = Math.max(0, Number(h.beds) - occ - maint);
          const td = today[h.hostelId] ?? {};
          const staff = (data.staff ?? []).filter((s) => s.hostelId === h.hostelId);
          const onDuty = (data.duties ?? []).filter((d) => d.hostelId === h.hostelId);
          return (
            <article key={h.hostelId} className={`card hdash-card ${h.hostelType === 'Girls' ? 'girls' : 'boys'}`}>
              <header>
                <div><h4>{go('HOSTEL') ? <Link to={go('HOSTEL')} className="hdash-name-link" title="Open Hostel Master">{h.hostelName}</Link> : h.hostelName}</h4><span className="muted small">{h.blockFloorInfo || 'Blocks / floors not set'}</span></div>
                <GenderBadge type={h.hostelType} />
              </header>
              <BuildingArt name={h.hostelName} type={h.hostelType} rooms={rs} idKey={`h${h.hostelId}`} />
              <OccupancyBar occupied={occ} free={free} maintenance={maint} />
              {h.facilities && <div className="fac-list">{facilityList(h.facilities).slice(0, 8).map((x) => <FacilityBadge key={x} name={x} />)}</div>}
              <dl className="hdash-facts">
                {[
                  [ICONS.staff, 'Warden', h.wardenName || '—', go('HOSTEL_WARDEN')],
                  [ICONS.duty, 'On duty today', onDuty.length ? onDuty.map((d) => `${d.wardenName} (${d.shiftName})`).join(', ') : '—', go('HOSTEL_DUTY')],
                  [ICONS.students, 'Students', `${occ} of ${h.capacity} · staff ${staff.length}`, go('HOSTEL_STUDENTS', `?hostel=${h.hostelId}`)],
                  [ICONS.visitor, 'Visitors inside', <>{td.visitorsInside ?? 0} <span className="muted small">({td.visitorsToday ?? 0} today)</span></>, go('HOSTEL_VISITOR')],
                  [ICONS.wrench, 'Open maintenance', td.openMaintenance ?? 0, go('HOSTEL_MAINTENANCE')],
                  [ICONS.gate, 'Out now · leave pending', `${td.studentsOut ?? 0} · ${td.pendingStudentLeave ?? 0}`, go('HOSTEL_GATE')],
                  [ICONS.leave, 'Roll call today', td.markedToday ? `${td.presentToday} present of ${td.markedToday}` : 'Not taken yet', go('HOSTEL_ATTENDANCE')],
                ].map(([icon, label, value, to]) => (
                  <div key={label}><dt>{to ? <Link to={to} className="hdash-fact-link"><Ico d={icon} size={14} /> {label} ›</Link> : <><Ico d={icon} size={14} /> {label}</>}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <footer>
                <Link className="btn small" to={`/app/hostel_beds?hostel=${h.hostelId}`}>Beds</Link>
                <Link className="btn small" to={`/app/hostel_students?hostel=${h.hostelId}`}>Students</Link>
                <button type="button" className="btn small primary" onClick={() => { setPick(h.hostelId); document.getElementById('hdash-floors')?.scrollIntoView({ behavior: 'smooth' }); }}>Floor plans</button>
              </footer>
            </article>
          );
        })}
      </div>

      {shown && (
        <section id="hdash-floors">
          <div className="hdash-floors-head">
            <h3 className="hdash-h">Blocks &amp; floors</h3>
            <div className="bed-legend">
              {hostels.map((h) => <button key={h.hostelId} type="button" className={`chip ${shown.hostelId === h.hostelId ? 'on' : ''}`} onClick={() => setPick(h.hostelId)}>{h.hostelName}</button>)}
            </div>
            <div className="occ-legend">
              <span><i className="occ-key occ-occupied" />Occupied bed</span><span><i className="occ-key occ-free" />Free bed</span><span><i className="occ-key occ-maintenance" />Room under maintenance</span>
            </div>
          </div>
          {groupRooms(roomsOf(shown.hostelId)).map((g) => (
            <div key={g.block} className="hdash-block">
              <h4><Ico d={ICONS.hostel} size={16} /> {g.block}</h4>
              <div className="hdash-floorgrid">
                {g.floors.map((f) => {
                  const beds = f.rooms.reduce((a, r) => a + Number(r.capacity), 0), occ = f.rooms.reduce((a, r) => a + Number(r.occupiedBeds), 0);
                  return (
                    <DashLink key={f.floor} to={go('HOSTEL_BEDS', `?hostel=${shown.hostelId}`)} title="Open Bed Availability" className="card hdash-floor">
                      <FloorPlanArt block={g.block} floor={f.floor} rooms={f.rooms} idKey={`f${shown.hostelId}-${g.block}-${f.floor}`.replace(/\W/g, '')} />
                      <figcaption><b>{f.floor}</b><span className="muted small">{f.rooms.length} room{f.rooms.length === 1 ? '' : 's'} · {occ}/{beds} beds taken</span></figcaption>
                    </DashLink>
                  );
                })}
              </div>
            </div>
          ))}
          {!roomsOf(shown.hostelId).length && <div className="card muted">No rooms in {shown.hostelName} yet.</div>}
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------- bed availability */
const BED_LABEL = { Free: 'Available', Occupied: 'Occupied', Reserved: 'Reserved', Maintenance: 'Maintenance' };
/** "Block A / Floor 1", "Block A - Floor 1" or "Block A, Floor 1" -> ['Block A', 'Floor 1']; anything else is the block with no floor. */
const splitBlockFloor = (v) => { const p = String(v ?? '').split(/\s+[-–]\s+|\s*[/,]\s*/).map((x) => x.trim()).filter(Boolean); return [p[0] ?? 'No block', p.slice(1).join(' / ') || '']; };
const genderFor = (type) => (type === 'Boys' ? 'Male' : type === 'Girls' ? 'Female' : null);

function StudentFinder({ url, hostelType, onPick }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => api.get(url, { params: q.trim() ? { search: q.trim() } : {} }).then((r) => setFound(r.data)).catch((e) => { setError(errorText(e)); setFound([]); }), 250);
    return () => clearTimeout(t);
  }, [q, url]);
  const g = genderFor(hostelType);
  const list = (found ?? []).filter((s) => !g || s.gender === g);
  return (
    <>
      <Flash error={error} />
      <input autoFocus className="search" style={{ width: '100%' }} value={q} maxLength={100} placeholder="Find the student (name or admission no.)" onChange={(e) => setQ(e.target.value)} />
      <p className="muted small">Active students without a hostel bed{g ? ` (${g === 'Male' ? 'boys' : 'girls'} only, ${hostelType}' hostel)` : ''}; waiting hostellers first.</p>
      <div className="hostel-pick">
        {list.map((s) => (
          <button key={s.studentId} type="button" className="hostel-pick-row with-av" onClick={() => onPick(s)}>
            <StudentAvatar id={s.studentId} name={s.studentName} gender={s.gender} photoPath={s.photoPath} size={36} />
            <span><b>{s.studentName}</b><span className="muted small">{s.admissionNo} · {s.classSectionName ?? 'No class'}{s.rollNo != null ? ` · Roll ${s.rollNo}` : ''}</span>{s.studentType === 'Hosteller' && <span className="stype h">Hosteller · waiting for a bed</span>}</span>
          </button>
        ))}
        {found && !list.length && <div className="muted small">No student found.</div>}
        {!found && <div className="muted small">Loading…</div>}
      </div>
    </>
  );
}

function BedDrawer({ bed: b, rights, canAllocate, onClose, onDone }) {
  const [mode, setMode] = useState(null);   // allocate | reserve | release | vacate
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ date: isoDate(), until: isoDate(new Date(Date.now() + 7 * 864e5)), reservedFor: '', reason: '', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [block, floor] = splitBlockFloor(b.blockFloor);
  async function run(fn) { setBusy(true); setError(''); try { const { data } = await fn(); saved(data.message); onDone(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }
  const allocate = (studentId) => run(() => api.post('/hostel/allocations', { studentId, bedId: b.bedId, checkInDate: f.date, remarks: f.remarks }));
  const reserve = () => run(() => api.post(`/hostel/beds/${b.bedId}/reserve`, { studentId: student?.studentId ?? null, reservedFor: student ? null : f.reservedFor, reservedUntil: f.until, reason: f.reason }));
  const release = () => run(() => api.post(`/hostel/reservations/${b.reservationId}/release`, { remarks: f.remarks }));
  const vacate = () => run(() => api.post(`/hostel/allocations/${b.allocationId}/vacate`, { checkOutDate: f.date, remarks: f.remarks }));
  const bs = b.bedStatus;
  return (
    <Drawer kicker={`${b.hostelName} · ${block}${floor ? ` · ${floor}` : ''}`} title={`Room ${b.roomNo} · Bed ${b.bedNo}`} onClose={onClose} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={mode ? () => { setMode(null); setStudent(null); setError(''); } : onClose}>{mode ? 'Back' : 'Close'}</button></>}>
      <Flash error={error} />
      <section className={`bv-bedhead s-${bs.toLowerCase()}`}>
        <BedIcon no={b.bedNo} size={40} tone="currentColor" />
        <div><b>{BED_LABEL[bs]}</b><span className="muted small">{b.roomTypeName} · {b.hostelType}' hostel · room for {b.roomCapacity}</span></div>
      </section>

      {bs === 'Occupied' && (
        <section className="vis-sec">
          <div className="hs-head"><StudentAvatar id={b.studentId} name={b.studentName} gender={b.gender} photoPath={b.photoPath} size={56} />
            <dl className="tp-dl"><div><dt>Student</dt><dd>{b.studentName}</dd></div><div><dt>Admission no.</dt><dd>{b.admissionNo}</dd></div>
              <div><dt>Class</dt><dd>{b.classSectionName ?? '—'}</dd></div><div><dt>Check-in</dt><dd>{fmtDate(b.checkInDate)}</dd></div></dl></div>
          {canAllocate.edit && mode !== 'vacate' && <div className="bv-acts"><button type="button" className="btn danger" onClick={() => setMode('vacate')}>Vacate (deallocate) this bed</button><Link className="btn" to="/app/hostel_allocation">Transfer…</Link></div>}
          {mode === 'vacate' && (
            <div className="form-grid drawer-grid">
              <label>Check-out date<DateInput value={f.date} min={String(b.checkInDate).slice(0, 10)} onChange={set('date')} /></label>
              <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={set('remarks')} /></label>
              <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (await confirm({ title: `Vacate ${b.studentName}?`, text: `Room ${b.roomNo}, bed ${b.bedNo} becomes available. The stay is kept in the history.`, confirmText: 'Vacate', danger: true })) vacate(); }}>Vacate</button>
            </div>
          )}
        </section>
      )}

      {bs === 'Reserved' && (
        <section className="vis-sec">
          <dl className="tp-dl">
            <div><dt>Reserved for</dt><dd>{b.reservedForName}{b.reservedAdmissionNo ? ` (${b.reservedAdmissionNo})` : b.reservedStudentId ? '' : ' · not admitted yet'}</dd></div>
            <div><dt>Until</dt><dd>{fmtDate(b.reservedUntil)}</dd></div>
            {b.reservationReason && <div className="wide"><dt>Reason</dt><dd>{b.reservationReason}</dd></div>}
          </dl>
          {!mode && <div className="bv-acts">
            {b.reservedStudentId && canAllocate.add && <button type="button" className="btn primary" onClick={() => setMode('allocate')}>Allocate to {b.reservedForName}</button>}
            {rights?.canEdit && <button type="button" className="btn danger" onClick={() => setMode('release')}>Release reservation</button>}
          </div>}
          {mode === 'allocate' && (
            <div className="form-grid drawer-grid">
              <label>Check-in date<DateInput value={f.date} onChange={set('date')} /></label>
              <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={set('remarks')} /></label>
              <button type="button" className="btn primary" disabled={busy} onClick={() => allocate(b.reservedStudentId)}>Allocate the bed</button>
            </div>
          )}
          {mode === 'release' && (
            <div className="form-grid drawer-grid">
              <label className="wide">Remarks<input maxLength={300} value={f.remarks} onChange={set('remarks')} placeholder="e.g. admission cancelled" /></label>
              <button type="button" className="btn danger" disabled={busy} onClick={release}>Release: make the bed available</button>
            </div>
          )}
        </section>
      )}

      {bs === 'Free' && (
        <section className="vis-sec">
          {!mode && <div className="bv-acts">
            {canAllocate.add && <button type="button" className="btn primary" onClick={() => setMode('allocate')}>🛏 Allocate a student</button>}
            {rights?.canAdd && <button type="button" className="btn" onClick={() => setMode('reserve')}>🔖 Reserve this bed</button>}
            {!canAllocate.add && !rights?.canAdd && <span className="muted small">You can only view beds.</span>}
          </div>}
          {mode === 'allocate' && (!student ? <StudentFinder url="/hostel/candidates" hostelType={b.hostelType} onPick={setStudent} /> : (
            <div className="form-grid drawer-grid">
              <div className="wide hs-mate"><StudentAvatar id={student.studentId} name={student.studentName} gender={student.gender} photoPath={student.photoPath} size={36} /><span><b>{student.studentName}</b><small>{student.admissionNo} · {student.classSectionName ?? ''}</small></span><button type="button" className="link-btn" onClick={() => setStudent(null)}>Change</button></div>
              <label>Check-in date<DateInput value={f.date} onChange={set('date')} /></label>
              <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={set('remarks')} /></label>
              <button type="button" className="btn primary" disabled={busy} onClick={() => allocate(student.studentId)}>Allocate the bed</button>
            </div>
          ))}
          {mode === 'reserve' && (
            <div className="form-grid drawer-grid">
              <div className="wide">
                {student ? <div className="hs-mate"><StudentAvatar id={student.studentId} name={student.studentName} gender={student.gender} photoPath={student.photoPath} size={36} /><span><b>{student.studentName}</b><small>{student.admissionNo}</small></span><button type="button" className="link-btn" onClick={() => setStudent(null)}>Change</button></div>
                  : <details className="bv-who" open><summary>For an admitted student</summary><StudentFinder url="/hostel/reservations/candidates" hostelType={b.hostelType} onPick={setStudent} /></details>}
              </div>
              {!student && <label className="wide">…or for a new admission (name)<input maxLength={100} value={f.reservedFor} onChange={set('reservedFor')} placeholder="e.g. Kavin R (admission in progress)" /></label>}
              <label>Reserved until<DateInput value={f.until} min={isoDate()} onChange={set('until')} /></label>
              <label className="wide">Reason<input maxLength={300} value={f.reason} onChange={set('reason')} placeholder="e.g. joining after the term break" /></label>
              <button type="button" className="btn primary" disabled={busy} onClick={reserve}>Reserve the bed</button>
            </div>
          )}
        </section>
      )}

      {bs === 'Maintenance' && <section className="vis-sec"><p>🔧 This room is under maintenance. Its beds cannot be given. Change the room status in Hostel Rooms when it is ready.</p></section>}
    </Drawer>
  );
}

function Reservations({ hostelId, rights, reloadBeds }) {
  const [rows, reload, error] = useLoad('/hostel/reservations', hostelId ? { hostelId } : undefined);
  async function release(r) {
    if (!(await confirm({ title: `Release the bed reserved for ${r.reservedForName}?`, text: `${r.hostelName}, room ${r.roomNo}, bed ${r.bedNo} becomes available.`, confirmText: 'Release', danger: true }))) return;
    try { const { data } = await api.post(`/hostel/reservations/${r.reservationId}/release`, {}); saved(data.message); reload(); reloadBeds(); } catch (e) { saved(errorText(e), 'Could not release'); }
  }
  const tone = { Active: 's-warn', Allocated: 's-ok', Released: 's-done', Expired: 's-bad' };
  return (
    <>
      <Flash error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Reserved for</th><th>Bed</th><th>Until</th><th>Reason</th><th>Status</th><th>By</th>{rights?.canEdit && <th />}</tr></thead>
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.reservationId}>
                <td><b>{r.reservedForName}</b><div className="muted small">{r.admissionNo ? `${r.admissionNo} · ${r.classSectionName ?? ''}` : 'Not admitted yet'}</div></td>
                <td>{r.hostelName} · Room {r.roomNo} · Bed {r.bedNo}<div className="muted small">{r.blockFloor ?? ''}</div></td>
                <td>{fmtDate(r.reservedUntil)}{r.status === 'Active' && <div className="muted small">{r.daysLeft === 0 ? 'ends today' : `${r.daysLeft} day(s) left`}</div>}</td>
                <td>{r.reason ?? '—'}{r.closedRemarks && <div className="muted small">{r.closedRemarks}</div>}</td>
                <td><span className={`status ${tone[r.status]}`}>{r.status}</span></td>
                <td>{r.createdByName}<div className="muted small">{fmtDate(r.createdDateTime)}</div></td>
                {rights?.canEdit && <td className="right">{r.status === 'Active' && <button type="button" className="btn small danger" onClick={() => release(r)}>Release</button>}</td>}
              </tr>
            ))}
            {rows && !rows.length && <tr><td colSpan={7} className="muted center">No reservations yet. Click an available bed to reserve it.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function BedAvailability({ rights }) {
  const { rights: screenRights } = useAuth();
  const alloc = screenRights('HOSTEL_ALLOCATION');
  const canAllocate = { add: !!alloc?.canAdd, edit: !!alloc?.canEdit };
  const [params] = useSearchParams();   // ?hostel=1&status=Free from the dashboards
  const [hostelId, setHostelId] = useState(params.get('hostel') ?? '');
  const [beds, reload, error] = useLoad('/hostel/beds', hostelId ? { hostelId } : undefined);
  const [only, setOnly] = useState(['Free', 'Occupied', 'Reserved', 'Maintenance'].includes(params.get('status')) ? params.get('status') : '');
  const [block, setBlock] = useState('');
  const [floor, setFloor] = useState('');
  const [room, setRoom] = useState('');
  const [tab, setTab] = useState('beds');
  const [open, setOpen] = useState(null);
  const all = beds ?? [];
  const parts = all.map((b) => splitBlockFloor(b.blockFloor));
  const blocks = [...new Set(parts.map((p) => p[0]))].sort();
  const floors = [...new Set(all.filter((b) => !block || splitBlockFloor(b.blockFloor)[0] === block).map((b) => splitBlockFloor(b.blockFloor)[1]).filter(Boolean))].sort();
  const count = (s) => all.filter((b) => b.bedStatus === s).length;
  const q = room.trim().toLowerCase();
  const visible = all.filter((b) => { const [bk, fl] = splitBlockFloor(b.blockFloor); return (!block || bk === block) && (!floor || fl === floor) && (!q || String(b.roomNo).toLowerCase().includes(q) || String(b.studentName ?? b.reservedForName ?? '').toLowerCase().includes(q)); });
  // hostel -> block / floor -> room -> beds
  const tree = useMemo(() => {
    const h = new Map();
    for (const b of visible) {
      const [bk, fl] = splitBlockFloor(b.blockFloor);
      const hk = b.hostelId;
      if (!h.has(hk)) h.set(hk, { name: b.hostelName, type: b.hostelType, levels: new Map() });
      const lk = `${bk}${fl ? ` · ${fl}` : ''}`;
      const lv = h.get(hk).levels;
      if (!lv.has(lk)) lv.set(lk, new Map());
      const rooms = lv.get(lk);
      if (!rooms.has(b.hostelRoomId)) rooms.set(b.hostelRoomId, { ...b, beds: [] });
      rooms.get(b.hostelRoomId).beds.push(b);
    }
    return [...h.values()].map((x) => ({ ...x, levels: [...x.levels.entries()].map(([k, rooms]) => [k, [...rooms.values()].filter((r) => !only || r.beds.some((b) => b.bedStatus === only))]).filter(([, rs]) => rs.length) })).filter((x) => x.levels.length);
  }, [visible, only]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = all.length, occ = count('Occupied'), usable = total - count('Maintenance');
  // label, value, colour, icon, the status it filters ('' = all beds)
  const tiles = [['Total bed capacity', total, '#2563eb', '🛏️', ''], ['Available', count('Free'), '#16a34a', '✅', 'Free'], ['Occupied', occ, '#0891b2', '🧑‍🎓', 'Occupied'], ['Reserved', count('Reserved'), '#d97706', '🔖', 'Reserved'], ['Maintenance', count('Maintenance'), '#64748b', '🔧', 'Maintenance'], ['Occupancy', usable ? `${Math.round((occ / usable) * 100)}%` : '—', '#7c3aed', '📊', 'Occupied']];
  const pickTile = (s) => { setTab('beds'); setOnly(only === s ? '' : s); };
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Bed Availability" text="Every bed by hostel, block, floor and room: available, occupied, reserved or under maintenance. Click a bed to allocate a student, reserve it, release a reservation or vacate it."
        art={<span className="tc-pump" aria-hidden="true">🛏️</span>} />
      <div className="hdash-tiles">
        {tiles.map(([l, v, c, ico, s]) => (
          <button key={l} type="button" className={`hdash-tile bv-tile ${tab === 'beds' && only === s && (s || l === 'Total bed capacity') ? 'on' : ''}`} style={{ '--tone': c }} onClick={() => pickTile(s)}
            aria-pressed={tab === 'beds' && only === s} title={s ? `Show ${l.toLowerCase()} beds` : 'Show all beds'}>
            <span className="hdash-tile-ico" aria-hidden="true" style={{ fontSize: 20 }}>{ico}</span><div><div className="hdash-tile-v">{beds ? v : '…'}</div><div className="hdash-tile-l">{l}</div></div>
          </button>
        ))}
      </div>
      {only && tab === 'beds' && <div className="tile-filter">Showing: <b>{{ Free: 'Available', Occupied: 'Occupied', Reserved: 'Reserved', Maintenance: 'Maintenance' }[only]} beds</b> ({count(only)}) <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></div>}
      {beds && total > 0 && <div className="card bv-meter"><OccupancyBarFour all={all} /></div>}
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'beds' ? 'on' : ''}`} onClick={() => setTab('beds')}>🛏 Beds</button>
        <button type="button" className={`chip ${tab === 'res' ? 'on' : ''}`} onClick={() => setTab('res')}>🔖 Reservations</button>
      </div>
      <div className="page-head">
        <HostelFilter value={hostelId} onChange={(v) => { setHostelId(v); setBlock(''); setFloor(''); }} />
        {tab === 'beds' && <>
          <label className="hostel-filter">Block<select value={block} onChange={(e) => { setBlock(e.target.value); setFloor(''); }}><option value="">All blocks</option>{blocks.map((x) => <option key={x}>{x}</option>)}</select></label>
          {floors.length > 0 && <label className="hostel-filter">Floor<select value={floor} onChange={(e) => setFloor(e.target.value)}><option value="">All floors</option>{floors.map((x) => <option key={x}>{x}</option>)}</select></label>}
          <input className="search" placeholder="Room no. or student…" value={room} onChange={(e) => setRoom(e.target.value)} />
        </>}
      </div>
      {tab === 'beds' && (
        <div className="bed-legend">
          {[['', 'All', total], ['Free', 'Available', count('Free')], ['Occupied', 'Occupied', occ], ['Reserved', 'Reserved', count('Reserved')], ['Maintenance', 'Maintenance', count('Maintenance')]].map(([v, label, c]) => (
            <button key={label} type="button" className={`chip ${only === v ? 'on' : ''}`} onClick={() => setOnly(v)}>{v && <i className={`bv-dot ${v.toLowerCase()}`} />}{label} <span className="chip-n">{c}</span></button>
          ))}
        </div>
      )}
      <Flash error={error} />
      {tab === 'res' ? <Reservations hostelId={hostelId} rights={rights} reloadBeds={reload} /> : (
        <>
          {beds && !tree.length && <div className="card muted">{total ? 'No beds match.' : 'No rooms to show. Add rooms in Hostel Rooms.'}</div>}
          {tree.map((h) => (
            <section key={h.name} className="bv-hostel">
              <h3 className="bv-h"><span className={`bv-type ${h.type === 'Girls' ? 'f' : 'm'}`}>{h.type === 'Girls' ? '♀' : '♂'}</span>{h.name}</h3>
              {h.levels.map(([level, rooms]) => (
                <div key={level} className="bv-level">
                  <div className="bv-level-head"><BlockFloorThumb blockFloor={level.replace(' · ', ' / ')} type={h.type} size={30} /><b>{level}</b>
                    <span className="muted small">{rooms.reduce((a, r) => a + r.beds.filter((b) => b.bedStatus === 'Free').length, 0)} available of {rooms.reduce((a, r) => a + r.beds.length, 0)}</span></div>
                  <div className="bv-rooms">
                    {rooms.map((r) => {
                      const free = r.beds.filter((b) => b.bedStatus === 'Free').length;
                      return (
                        <article key={r.hostelRoomId} className="card bv-room" style={{ '--rt': roomTypeTone(r.roomTypeName) }}>
                          <header><b>Room {r.roomNo}</b><RoomTypeBadge name={r.roomTypeName} /><span className={`bv-free ${free ? '' : 'none'}`}>{free ? `${free} free` : r.beds.every((b) => b.bedStatus === 'Maintenance') ? 'maintenance' : 'full'}</span></header>
                          <div className="bv-beds">
                            {r.beds.map((b) => (
                              <button key={b.bedId} type="button" className={`bv-bed s-${b.bedStatus.toLowerCase()} ${only && b.bedStatus !== only ? 'dim' : ''}`} onClick={() => setOpen(b)}
                                title={b.bedStatus === 'Occupied' ? `${b.studentName} · ${b.classSectionName ?? ''} · since ${fmtDate(b.checkInDate)}` : b.bedStatus === 'Reserved' ? `Reserved for ${b.reservedForName} until ${fmtDate(b.reservedUntil)}` : BED_LABEL[b.bedStatus]}>
                                <BedIcon no={b.bedNo} size={22} tone="currentColor" />
                                <span className="bv-bed-who">{b.bedStatus === 'Occupied' ? b.studentName.split(' ')[0] : b.bedStatus === 'Reserved' ? `🔖 ${String(b.reservedForName).split(' ')[0]}` : BED_LABEL[b.bedStatus]}</span>
                              </button>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      {open && <BedDrawer bed={open} rights={rights} canAllocate={canAllocate} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function OccupancyBarFour({ all }) {
  const parts = [['occupied', 'Occupied', all.filter((b) => b.bedStatus === 'Occupied').length], ['reserved', 'Reserved', all.filter((b) => b.bedStatus === 'Reserved').length],
    ['free', 'Available', all.filter((b) => b.bedStatus === 'Free').length], ['maintenance', 'Maintenance', all.filter((b) => b.bedStatus === 'Maintenance').length]];
  const total = all.length || 1;
  return (
    <div className="occ">
      <div className="occ-bar" role="img" aria-label={parts.map(([, l, v]) => `${l} ${v}`).join(', ')}>
        {parts.filter(([, , v]) => v > 0).map(([k, l, v]) => <i key={k} className={`bv-seg ${k}`} style={{ flexGrow: v }} title={`${l}: ${v} (${Math.round((v / total) * 100)}%)`} />)}
      </div>
      <div className="occ-legend">{parts.map(([k, l, v]) => <span key={k}><i className={`bv-dot ${k === 'free' ? 'free' : k}`} />{l} <b>{v}</b></span>)}</div>
    </div>
  );
}

/* --------------------------------------------------------------------------------------- shared columns */
const studentColumns = (withStatus) => [
  { key: 'student', label: 'Student', text: (r) => r.studentName, cell: (r) => <b>{r.studentName}</b> },
  { key: 'adm', label: 'Admission No', text: (r) => r.admissionNo },
  { key: 'class', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
  { key: 'roll', label: 'Roll No', text: (r) => (r.rollNo == null ? '' : String(r.rollNo)) },
  { key: 'gender', label: 'Gender', text: (r) => r.gender ?? '', filter: 'select' },
  { key: 'hostel', label: 'Hostel', text: (r) => r.hostelName, filter: 'select' },
  { key: 'block', label: 'Block / Floor', text: (r) => r.blockFloor ?? '', filter: 'select' },
  { key: 'room', label: 'Room', text: (r) => r.roomNo },
  { key: 'bed', label: 'Bed', text: (r) => String(r.bedNo) },
  { key: 'type', label: 'Room Type', text: (r) => r.roomTypeName, filter: 'select' },
  { key: 'in', label: 'Check-in', text: (r) => r.checkInDate },
  ...(withStatus ? [{ key: 'out', label: 'Check-out', text: (r) => r.checkOutDate ?? '' }] : []),
  { key: 'status', label: 'Status', text: (r) => r.status, cell: (r) => <Status value={r.status} />, filter: 'select' },
];

/* ---------------------------------------------------------------------------------------- hostel students */
const dt12 = (v) => (v ? `${fmtDate(v)}, ${new Date(String(v).replace(' ', 'T')).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}` : '');
const GATE = { In: ['s-ok', 'In hostel'], Out: ['s-info', 'Out now'], Overdue: ['s-bad', 'Overdue'] };

function GateLine({ r }) {
  if (r.gateStatus === 'In') return <span className="hs-gate in">🏠 In hostel{r.lastInTime ? <em> · back {dt12(r.lastInTime)}</em> : ''}</span>;
  return (
    <span className={`hs-gate ${r.gateStatus === 'Overdue' ? 'bad' : 'out'}`}>🚶 {r.gateStatus === 'Overdue' ? 'Overdue' : 'Out'} · {r.outPurpose} since {dt12(r.outTime)}
      {r.expectedReturn && <em> · due {dt12(r.expectedReturn)}</em>}</span>
  );
}

function ResidentCard({ r, onOpen }) {
  return (
    <article className={`card hs-card ${r.gender === 'Female' ? 'f' : 'm'} ${r.gateStatus !== 'In' ? 'away' : ''}`} style={{ '--rt': roomTypeTone(r.roomTypeName) }}>
      <button type="button" className="hs-open" onClick={() => onOpen(r)} aria-label={`Open ${r.studentName}`} />
      <header>
        <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={54} />
        <div className="alloc-who">
          <b>{r.studentName}</b>
          <span className="muted small">{r.admissionNo} · {r.classSectionName ?? 'No class'}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</span>
          <span className="alloc-gender"><GenderIcon gender={r.gender} /> {r.gender ?? '—'}</span>
        </div>
        <span className={`status ${GATE[r.gateStatus][0]}`}>{GATE[r.gateStatus][1]}</span>
      </header>
      <div className="alloc-place">
        <BlockFloorThumb blockFloor={r.blockFloor} type={r.hostelType} />
        <div className="alloc-room">
          <span className="muted small">{r.hostelName}{r.blockFloor ? ` · ${r.blockFloor}` : ''}</span>
          <b>Room {r.roomNo}</b>
          <span className="alloc-bedrow"><BedIcon no={r.bedNo} tone={roomTypeTone(r.roomTypeName)} /><RoomTypeBadge name={r.roomTypeName} /></span>
        </div>
      </div>
      <div className="hs-lines">
        <span className="alloc-time"><ClockIcon /> Check-in {fmtDate(r.checkInDate)} <em>· {r.daysStayed <= 0 ? 'from today' : `${r.daysStayed} day${r.daysStayed === 1 ? '' : 's'}`}</em></span>
        <GateLine r={r} />
        {r.studentLeaveId && <span className="hs-leave">🧳 On approved leave: {dt12(r.leaveFrom)} → {dt12(r.leaveTo)}</span>}
        <span className="muted small">👥 {r.roommates > 0 ? `${r.roommates} roommate${r.roommates === 1 ? '' : 's'}` : 'No roommate'} · room for {r.roomCapacity}</span>
      </div>
    </article>
  );
}

function ResidentDrawer({ r, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/hostel/residents/${r.studentId}`).then((x) => setD(x.data)).catch((e) => setError(errorText(e))); }, [r.studentId]);
  return (
    <Drawer kicker="Hostel student" title={r.studentName} onClose={onClose} wide footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Close</button></>}>
      <Flash error={error} />
      <section className="hs-head">
        <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={72} />
        <dl className="tp-dl">
          <div><dt>Admission no.</dt><dd>{r.admissionNo}</dd></div><div><dt>Class</dt><dd>{r.classSectionName ?? '—'}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</dd></div>
          <div><dt>Gender</dt><dd>{r.gender ?? '—'}</dd></div><div><dt>Now</dt><dd><span className={`status ${GATE[r.gateStatus][0]}`}>{GATE[r.gateStatus][1]}</span></dd></div>
        </dl>
      </section>
      <section className="vis-sec">
        <h4><span>🛏</span> Room allocation</h4>
        <div className="alloc-place">
          <BlockFloorThumb blockFloor={r.blockFloor} type={r.hostelType} />
          <dl className="tp-dl">
            <div><dt>Hostel</dt><dd>{r.hostelName} ({r.hostelType})</dd></div><div><dt>Block / floor</dt><dd>{r.blockFloor ?? '—'}</dd></div>
            <div><dt>Room / bed</dt><dd>Room {r.roomNo} · Bed {r.bedNo}</dd></div><div><dt>Room type</dt><dd><RoomTypeBadge name={r.roomTypeName} /></dd></div>
            <div><dt>Check-in</dt><dd>{fmtDate(r.checkInDate)} ({r.daysStayed} days)</dd></div><div><dt>Allocation no.</dt><dd>#{r.allocationId}</dd></div>
          </dl>
        </div>
        {d?.roommates?.length > 0 && <div className="hs-mates">{d.roommates.map((m) => <span key={m.studentId} className="hs-mate"><StudentAvatar id={m.studentId} name={m.studentName} gender={m.gender} photoPath={m.photoPath} size={28} /><span><b>{m.studentName}</b><small>Bed {m.bedNo} · {m.classSectionName ?? ''}</small></span></span>)}</div>}
      </section>
      <section className="vis-sec">
        <h4><span>🚪</span> Gate check-out / check-in</h4>
        {!d ? <div className="muted small">Loading…</div> : d.movements.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Purpose</th><th>Checked out</th><th>Due back</th><th>Checked in</th><th>Status</th></tr></thead>
            <tbody>{d.movements.map((m) => (
              <tr key={m.movementId}><td>{m.purpose}</td><td>{dt12(m.outTime)}<div className="muted small">{m.outByName ?? ''}</div></td><td>{m.expectedReturn ? dt12(m.expectedReturn) : '—'}</td>
                <td>{m.inTime ? <>{dt12(m.inTime)}<div className="muted small">{m.inByName ?? ''}</div></> : '—'}</td>
                <td><span className={`status ${m.gateStatus === 'Returned' ? (m.lateMinutes ? 's-warn' : 's-ok') : m.gateStatus === 'Overdue' ? 's-bad' : 's-info'}`}>{m.gateStatus}{m.lateMinutes ? ` · ${m.lateMinutes} min late` : ''}</span></td></tr>
            ))}</tbody>
          </table></div>
        ) : <div className="muted small">No gate movement yet.</div>}
      </section>
      <section className="vis-sec">
        <h4><span>🧳</span> Hostel leave</h4>
        {!d ? <div className="muted small">Loading…</div> : d.leaves.length ? d.leaves.map((l) => (
          <div key={l.studentLeaveId} className="hs-row"><span className={`status ${STATUS_TONE[l.status] ?? (l.status === 'Approved' ? 's-ok' : l.status === 'Rejected' ? 's-bad' : l.status === 'Pending' ? 's-warn' : 's-done')}`}>{l.status}</span><span>{dt12(l.fromDateTime)} → {dt12(l.toDateTime)}</span><span className="muted small">{l.reason}</span></div>
        )) : <div className="muted small">No hostel leave.</div>}
      </section>
      <section className="vis-sec">
        <h4><span>🕘</span> Stay history</h4>
        {!d ? <div className="muted small">Loading…</div> : d.stays.map((s) => (
          <div key={s.allocationId} className="hs-row"><Status value={s.status} /><span>{s.hostelName} · Room {s.roomNo} · Bed {s.bedNo}</span><span className="muted small">{fmtDate(s.checkInDate)} → {s.checkOutDate ? fmtDate(s.checkOutDate) : 'now'}</span></div>
        ))}
      </section>
    </Drawer>
  );
}

export function HostelStudents() {
  const [params] = useSearchParams();   // ?hostel=1&gate=Out from the dashboards
  const [hostelId, setHostelId] = useState(params.get('hostel') ?? '');
  const [rows, , error] = useLoad('/hostel/residents', hostelId ? { hostelId } : undefined);
  const [search, setSearch] = useState('');
  const [gate, setGate] = useState(['In', 'Out', 'Overdue', 'Leave'].includes(params.get('gate')) ? params.get('gate') : '');
  const [block, setBlock] = useState('');
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState(null);
  const [view, setView] = useState(() => { try { return localStorage.getItem('erp.hostel.studentsView') || 'cards'; } catch { return 'cards'; } });
  const pickView = (v) => { setView(v); try { localStorage.setItem('erp.hostel.studentsView', v); } catch { /* ignore */ } };
  const all = rows ?? [];
  const q = search.trim().toLowerCase();
  const list = all.filter((r) => (!gate || (gate === 'Leave' ? r.studentLeaveId : r.gateStatus === gate)) && (!block || (r.blockFloor ?? '') === block) && (!cls || r.classSectionName === cls)
    && (!q || `${r.studentName} ${r.admissionNo} ${r.roomNo} ${r.classSectionName ?? ''}`.toLowerCase().includes(q)));
  const blocks = [...new Set(all.map((r) => r.blockFloor ?? '').filter(Boolean))].sort();
  const classes = [...new Set(all.map((r) => r.classSectionName).filter(Boolean))].sort();
  const count = (f) => all.filter(f).length;
  const columns = useMemo(() => [
    ...studentColumns(false).filter((c) => c.key !== 'status'),
    { key: 'days', label: 'Days stayed', text: (r) => String(r.daysStayed) },
    { key: 'gate', label: 'Now', text: (r) => GATE[r.gateStatus][1], cell: (r) => <span className={`status ${GATE[r.gateStatus][0]}`}>{GATE[r.gateStatus][1]}</span>, filter: 'select' },
    { key: 'lastout', label: 'Last check-out', text: (r) => (r.outTime ?? r.lastOutTime ? dt12(r.outTime ?? r.lastOutTime) : '') },
    { key: 'lastin', label: 'Last check-in', text: (r) => (r.lastInTime ? dt12(r.lastInTime) : '') },
    { key: 'leave', label: 'Leave today', text: (r) => (r.studentLeaveId ? 'Yes' : ''), filter: 'select' },
  ], []);
  const grid = useGrid(list, columns, { id: 'hostel-students', title: 'Hostel Students', pageSize: 25 });
  return (
    <div className="hostel-page page-residents">
      <HostelBanner tone="emerald" title="Hostel Students" text="Everyone staying in a hostel now: room and bed, check-in date, whether they are in the hostel or out through the gate, and leave. Open a student for the full history."
        art={<span className="tc-pump" aria-hidden="true">🎒</span>}>
        <div className="hb-stats"><span><b>{all.length}</b> students</span><span><b>{count((r) => r.gender === 'Male')}</b> boys</span><span><b>{count((r) => r.gender === 'Female')}</b> girls</span></div>
      </HostelBanner>
      <div className="page-head">
        <div className="bed-legend">
          {[['', 'All', all.length], ['In', 'In hostel', count((r) => r.gateStatus === 'In')], ['Out', 'Out now', count((r) => r.gateStatus === 'Out')], ['Overdue', 'Overdue', count((r) => r.gateStatus === 'Overdue')], ['Leave', 'On leave today', count((r) => r.studentLeaveId)]].map(([v, l, c]) => (
            <button key={l} type="button" className={`chip ${gate === v ? 'on' : ''} ${v === 'Overdue' && c ? 'bad' : ''}`} onClick={() => setGate(v)}>{l} <span className="chip-n">{c}</span></button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="View"><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => pickView('cards')}>Cards</button><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => pickView('table')}>Table</button></div>
      </div>
      <div className="page-head">
        <HostelFilter value={hostelId} onChange={setHostelId} />
        {blocks.length > 0 && <label className="hostel-filter">Block / floor<select value={block} onChange={(e) => setBlock(e.target.value)}><option value="">All</option>{blocks.map((b) => <option key={b}>{b}</option>)}</select></label>}
        <label className="hostel-filter">Class<select value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select></label>
        <input className="search" placeholder="Search name, admission no, room…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <Flash error={error} />
      {view === 'table' ? <GridTable grid={grid} rowKey={(r) => r.allocationId} loading={!rows} total={list.length} empty="No students match." onRowClick={(r) => setOpen(r)} /> : (
        <div className="hs-grid">
          {list.map((r) => <ResidentCard key={r.allocationId} r={r} onOpen={setOpen} />)}
          {rows && !list.length && <div className="card muted center">{all.length ? 'No students match.' : 'No students are allocated to a hostel.'}</div>}
          {!rows && <div className="card muted center">Loading…</div>}
        </div>
      )}
      {open && <ResidentDrawer r={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------------------- room allocation */
function BedPicker({ hostelType, value, onChange, exclude }) {
  const [beds, setBeds] = useState(null);
  useEffect(() => {
    setBeds(null);
    api.get('/hostel/free-beds', { params: hostelType ? { hostelType } : {} }).then((r) => setBeds(r.data)).catch(() => setBeds([]));
  }, [hostelType]);
  const list = (beds ?? []).filter((b) => b.bedId !== exclude);
  const rooms = useMemo(() => {
    const m = new Map();
    for (const b of list) { if (!m.has(b.hostelRoomId)) m.set(b.hostelRoomId, { ...b, beds: [] }); m.get(b.hostelRoomId).beds.push(b); }
    return [...m.values()];
  }, [list]);
  const types = [...new Set(list.map((b) => b.roomTypeName))];
  return (
    <div className="wide">
      <div className="lbl">Free bed <span className="req">*</span> <span className="muted small">{!beds ? 'Loading…' : list.length ? `${list.length} free${hostelType ? ` in ${hostelType}' hostels` : ''}` : `No free beds${hostelType ? ` in a ${hostelType}' hostel` : ''}`}</span></div>
      {types.length > 0 && <div className="rt-legend">{types.map((t) => <RoomTypeBadge key={t} name={t} />)}</div>}
      <div className="bp-rooms">
        {rooms.map((r) => (
          <div key={r.hostelRoomId} className="bp-room" style={{ '--rt': roomTypeTone(r.roomTypeName) }}>
            <div className="bp-room-head"><b>{r.hostelName} · Room {r.roomNo}</b><span className="muted small">{r.blockFloor ?? ''}</span></div>
            <div className="bp-beds">
              {r.beds.map((b) => (
                <button key={b.bedId} type="button" className={`bp-bed ${String(b.bedId) === String(value) ? 'on' : ''}`} onClick={() => onChange(String(b.bedId))} aria-pressed={String(b.bedId) === String(value)} title={b.bedDisplayName}>
                  <BedIcon no={b.bedNo} size={20} />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AllocateDrawer({ onClose, onDone }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ bedId: '', checkInDate: isoDate(), remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      api.get('/hostel/candidates', { params: q.trim() ? { search: q.trim() } : {} }).then((r) => setFound(r.data)).catch((e) => setError(errorText(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function submit(e) {
    e.preventDefault();
    if (!student) { setError('Choose a student.'); return; }
    if (!f.bedId) { setError('Choose a free bed.'); return; }
    if (!f.checkInDate) { setError('Enter the check-in date.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hostel/allocations', { studentId: student.studentId, bedId: Number(f.bedId), checkInDate: f.checkInDate, remarks: f.remarks });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <Drawer kicker="Hostel" title="Allocate a room" onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !student}>Allocate</button></>}>
      <Flash error={error} />
      {!student ? (
        <>
          <label className="wide">Find the student (name or admission number)
            <input autoFocus value={q} maxLength={100} placeholder="e.g. Arun or ADM2026" onChange={(e) => setQ(e.target.value)} />
          </label>
          <p className="muted small">Only active students without a hostel bed are listed.</p>
          <div className="hostel-pick">
            {(found ?? []).map((s) => (
              <button key={s.studentId} type="button" className="hostel-pick-row with-av" onClick={() => { setStudent(s); setF({ ...f, bedId: '' }); }}>
                <StudentAvatar id={s.studentId} name={s.studentName} gender={s.gender} photoPath={s.photoPath} size={38} />
                <span><b>{s.studentName}</b>
                  <span className="muted small">{s.admissionNo} · {s.classSectionName ?? 'No class'}{s.rollNo != null ? ` · Roll ${s.rollNo}` : ''} · {s.gender ?? 'Gender not set'}</span>{s.studentType === 'Hosteller' && <span className="stype h">Hosteller · waiting for a bed</span>}</span>
              </button>
            ))}
            {found && found.length === 0 && <div className="muted small">No student found.</div>}
            {!found && <div className="muted small">Loading…</div>}
          </div>
        </>
      ) : (
        <>
          <div className="hostel-student card">
            <div className="hostel-student-head"><StudentAvatar id={student.studentId} name={student.studentName} gender={student.gender} photoPath={student.photoPath} size={48} /><div><b>{student.studentName}</b> <button type="button" className="link-btn" onClick={() => setStudent(null)}>Change</button></div></div>
            <div className="form-grid hostel-facts">
              <div><span className="muted small">Admission No</span><div>{student.admissionNo}</div></div>
              <div><span className="muted small">Class</span><div>{student.classSectionName ?? '—'}</div></div>
              <div><span className="muted small">Roll No</span><div>{student.rollNo ?? '—'}</div></div>
              <div><span className="muted small">Hostel type</span><div>{student.hostelType ? `${student.hostelType}' hostel` : 'Any (gender not Male / Female)'}</div></div>
            </div>
          </div>
          <div className="form-grid drawer-grid">
            <BedPicker hostelType={student.hostelType} value={f.bedId} onChange={(v) => setF({ ...f, bedId: v })} />
            <label>Check-in date <span className="req">*</span><DateInput value={f.checkInDate} onChange={(e) => setF({ ...f, checkInDate: e.target.value })} /></label>
            <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></label>
          </div>
        </>
      )}
    </Drawer>
  );
}

function MoveDrawer({ row, mode, onClose, onDone }) {
  const transfer = mode === 'transfer';
  const [f, setF] = useState({ bedId: '', date: isoDate(), remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hostelType = row.gender === 'Male' ? 'Boys' : row.gender === 'Female' ? 'Girls' : null;

  async function submit(e) {
    e.preventDefault();
    if (transfer && !f.bedId) { setError('Choose the new bed.'); return; }
    if (!f.date) { setError('Enter the date.'); return; }
    if (!transfer && !(await confirm({ title: `Vacate ${row.studentName}?`, text: `Room ${row.roomNo}, bed ${row.bedNo} becomes free. The stay is kept in the history.`, confirmText: 'Vacate' }))) return;
    setBusy(true); setError('');
    try {
      const { data } = transfer
        ? await api.post(`/hostel/allocations/${row.allocationId}/transfer`, { newBedId: Number(f.bedId), transferDate: f.date, remarks: f.remarks })
        : await api.post(`/hostel/allocations/${row.allocationId}/vacate`, { checkOutDate: f.date, remarks: f.remarks });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <Drawer kicker={`${row.studentName} · ${row.hostelName}, room ${row.roomNo}, bed ${row.bedNo}`} title={transfer ? 'Transfer to another bed' : 'Vacate the hostel'}
      onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={`btn ${transfer ? 'primary' : 'danger'}`} disabled={busy}>{transfer ? 'Transfer' : 'Vacate'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        {transfer && <BedPicker hostelType={hostelType} value={f.bedId} exclude={row.bedId} onChange={(v) => setF({ ...f, bedId: v })} />}
        <label>{transfer ? 'Transfer date' : 'Check-out date'} <span className="req">*</span>
          <DateInput value={f.date} min={row.checkInDate} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label className="wide">Remarks<textarea rows={2} maxLength={500} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></label>
      </div>
      <p className="muted small">Checked in on {fmtDate(row.checkInDate)}.</p>
    </Drawer>
  );
}

const sinceDays = (d) => { if (!d) return ''; const n = Math.round((new Date(`${isoDate()}T00:00:00`) - new Date(`${String(d).slice(0, 10)}T00:00:00`)) / 864e5); return n <= 0 ? 'from today' : n === 1 ? '1 day' : `${n} days`; };

function AllocationCard({ r, canEdit, onMove }) {
  return (
    <article className={`alloc-card ${r.status !== 'Allocated' ? 'past' : ''} ${r.gender === 'Female' ? 'f' : 'm'}`} style={{ '--rt': roomTypeTone(r.roomTypeName) }}>
      <header>
        <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={52} />
        <div className="alloc-who">
          <b>{r.studentName}</b>
          <span className="muted small">{r.admissionNo} · {r.classSectionName ?? 'No class'}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</span>
          <span className="alloc-gender"><GenderIcon gender={r.gender} /> {r.gender ?? 'Gender not set'}</span>
        </div>
        <Status value={r.status} />
      </header>
      <div className="alloc-place">
        <BlockFloorThumb blockFloor={r.blockFloor} type={r.hostelType} />
        <div className="alloc-room">
          <span className="muted small">{r.hostelName}</span>
          <b>Room {r.roomNo}</b>
          <span className="alloc-bedrow"><BedIcon no={r.bedNo} tone={roomTypeTone(r.roomTypeName)} /><RoomTypeBadge name={r.roomTypeName} /></span>
        </div>
      </div>
      <footer>
        <span className="alloc-time"><ClockIcon /> Check-in {fmtDate(r.checkInDate)}{r.status === 'Allocated' && <em> · {sinceDays(r.checkInDate)}</em>}</span>
        {r.checkOutDate && <span className="alloc-time out"><ClockIcon /> Out {fmtDate(r.checkOutDate)}</span>}
        <span className="muted small">#{r.allocationId}</span>
      </footer>
      {canEdit && r.status === 'Allocated' && (
        <div className="alloc-actions">
          <button type="button" className="btn small" onClick={() => onMove({ row: r, mode: 'transfer' })}>Transfer</button>
          <button type="button" className="btn small danger" onClick={() => onMove({ row: r, mode: 'vacate' })}>Vacate</button>
        </div>
      )}
    </article>
  );
}

export function HostelAllocation({ rights }) {
  const [status, setStatus] = useState('Allocated');
  const [hostelId, setHostelId] = useState('');
  const [rows, reload, error] = useLoad('/hostel/allocations', { ...(status && { status }), ...(hostelId && { hostelId }) });
  const [search, setSearch] = useState('');
  const [view, setView] = useState(() => { try { return localStorage.getItem('erp.hostel.allocView') || 'cards'; } catch { return 'cards'; } });
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(null);
  const columns = useMemo(() => [{ key: 'id', label: 'Allocation ID', text: (r) => String(r.allocationId) }, ...studentColumns(true)], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'hostel-allocation', title: 'Student Room Allocation', pageSize: 25 });
  const done = () => { setAdding(false); setMoving(null); reload(); };
  const canEdit = !!rights?.canEdit;
  const pickView = (v) => { setView(v); try { localStorage.setItem('erp.hostel.allocView', v); } catch { /* ignore */ } };
  const all = rows ?? [];
  const boys = all.filter((r) => r.gender === 'Male').length, girls = all.filter((r) => r.gender === 'Female').length;

  return (
    <div className="hostel-page page-allocation">
      <HostelBanner tone="violet" title="Student Room Allocation" text="Give a student a bed, move them to another bed, or vacate. Every stay is kept in the history."
        art={<BedArt />}>
        <div className="hb-stats">
          <span><b>{all.length}</b> {status ? status.toLowerCase() : 'records'}</span>
          <span><GenderIcon gender="Male" /> <b>{boys}</b> boys</span>
          <span><GenderIcon gender="Female" /> <b>{girls}</b> girls</span>
        </div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)}>+ Allocate room</button>}
      </HostelBanner>
      <div className="page-head">
        <div className="bed-legend">
          {['Allocated', 'Vacated', 'Transferred', ''].map((s) => (
            <button key={s || 'all'} type="button" className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s || 'All'}</button>
          ))}
        </div>
        <HostelFilter value={hostelId} onChange={setHostelId} />
        <input className="search" placeholder="Search name, admission no, room…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        <div className="seg" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => pickView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => pickView('table')}>Table</button>
        </div>
      </div>
      <Flash error={error} />
      {all.length > 0 && <div className="rt-legend"><span className="muted small">Room types:</span>{[...new Set(all.map((r) => r.roomTypeName))].map((x) => <RoomTypeBadge key={x} name={x} />)}</div>}
      {view === 'cards' ? (
        <>
          <div className="alloc-grid">
            {grid.filtered.map((r) => <AllocationCard key={r.allocationId} r={r} canEdit={canEdit} onMove={setMoving} />)}
          </div>
          {rows && grid.filtered.length === 0 && <div className="card muted center">{status === 'Allocated' ? 'No student has a hostel bed yet.' : 'No records.'}</div>}
          {!rows && <div className="card muted center">Loading…</div>}
        </>
      ) : (
        <GridTable grid={grid} rowKey={(r) => r.allocationId} loading={!rows} total={rows?.length ?? 0}
          empty={status === 'Allocated' ? 'No student has a hostel bed yet.' : 'No records.'}
          actions={canEdit ? (r) => (r.status === 'Allocated' ? (
            <>
              <button type="button" className="btn small" onClick={() => setMoving({ row: r, mode: 'transfer' })}>Transfer</button>{' '}
              <button type="button" className="btn small danger" onClick={() => setMoving({ row: r, mode: 'vacate' })}>Vacate</button>
            </>
          ) : r.transferredToId ? <span className="muted small">Moved (#{r.transferredToId})</span> : null) : null} />
      )}
      {adding && <AllocateDrawer onClose={() => setAdding(false)} onDone={done} />}
      {moving && <MoveDrawer row={moving.row} mode={moving.mode} onClose={() => setMoving(null)} onDone={done} />}
      {!canEdit && rights && <p className="muted small">You can view allocations. Vacate and transfer need Edit rights on this screen.</p>}
    </div>
  );
}
