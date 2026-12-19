import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { BusArt, routeColor } from './Transport.jsx';
import { MyBusStatus } from '../components/TripBoarding.jsx';

/*
 * Route / stop change requests (backend: Controllers/TransportRouteChangeControllers.cs, database/School/24_TransportRouteChange.sql).
 *   RouteChangeRequests - the transport office: requests from parents and its own, approve (applied on the date), reject, cancel
 *   MyTransport         - the student login: the child's bus, route, stops and times now, and their requests
 *   RequestForm         - shared: Change route / stop, Start using the bus, Stop using it; pick the bus run and stops, the date, reason
 * Approving applies it on the effective date (the old record is ended the day before; history kept). Not linked to fees.
 */

const TYPES = [
  ['Change', '🔁', 'Change route or stop', 'Another bus, route or pickup / drop point'],
  ['Start', '▶️', 'Start using the school bus', 'The student does not use it now'],
  ['Stop', '⏹️', 'Stop using the school bus', 'From a date; the history is kept'],
];
const TYPE = Object.fromEntries(TYPES.map(([k, i, l]) => [k, { icon: i, label: l }]));
const TONE = { Pending: 's-warn', Approved: 's-ok', Rejected: 's-bad', Cancelled: 's-done' };
const t12 = (v) => { if (!v) return ''; const [h, m] = String(v).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };

/** Options rows (one per stop) -> bus runs with their stops. */
function groupRuns(rows) {
  const m = new Map();
  for (const r of rows ?? []) {
    if (!m.has(r.assignmentId)) m.set(r.assignmentId, { ...r, stops: [] });
    if (r.stopId) m.get(r.assignmentId).stops.push({ stopId: r.stopId, stopName: r.stopName, landmark: r.landmark, morningTime: r.morningTime, eveningTime: r.eveningTime });
  }
  return [...m.values()];
}
const runsMorning = (run) => run && run.routeType !== 'Evening';
const runsEvening = (run) => run && run.routeType !== 'Morning';
const statusText = (r) => (r.status === 'Approved' ? (r.applied ? 'Done' : r.applyError ? 'Could not apply' : `Approved · from ${fmtDate(r.effectiveFrom)}`) : r.status);

/** What the student has now, as a small card. */
function NowCard({ now, title = 'School bus now' }) {
  if (!now) return <div className="card rc-now none"><b>{title}</b><span className="muted">Not using the school bus.</span></div>;
  return (
    <div className="card rc-now" style={{ '--rc': routeColor(now.routeCode) }}>
      <b>{title}</b>
      <div className="rc-now-bus"><BusArt type={now.vehicleType} size={64} /><div><span className="tp-route" style={{ '--rc': routeColor(now.routeCode) }}><b>{now.routeCode}</b><span>{now.routeName}</span></span>
        <div className="small">{now.vehicleName} <span className="tp-plate">{now.registrationNo}</span>{now.driverName ? ` · Driver ${now.driverName}` : ''}</div></div></div>
      <div className="rc-stops">
        {now.pickupStop && <span>☀ Pickup <b>{now.pickupStop}</b>{now.pickupTime ? ` at ${t12(now.pickupTime)}` : ''}</span>}
        {now.dropStop && <span>☾ Drop <b>{now.dropStop}</b>{now.dropTime ? ` at ${t12(now.dropTime)}` : ''}</span>}
      </div>
      <span className="muted small">Since {fmtDate(now.fromDate)}</span>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- the form */
function RequestForm({ office, options, now, studentPick, onClose, onDone }) {
  const runs = useMemo(() => groupRuns(options), [options]);
  const [student, setStudent] = useState(null);         // office: { studentId, studentName, ... }
  const [cur, setCur] = useState(now ?? null);          // what the chosen student has now
  const [f, setF] = useState({ requestType: now ? 'Change' : 'Start', assignmentId: '', pickupStopId: '', dropStopId: '', sameStop: true, effectiveFrom: plusDays(1), reason: '', newAddress: '', contactNumber: '' });
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const run = runs.find((r) => String(r.assignmentId) === String(f.assignmentId));

  // office: search students, then load what the chosen one has now
  useEffect(() => {
    if (!office) return undefined;
    const t = setTimeout(() => api.get('/transport/route-requests/students', { params: { q } }).then((r) => setFound(r.data)).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [office, q]);
  async function pickStudent(s) {
    setStudent(s); setError('');
    try { const { data } = await api.get(`/transport/route-requests/student/${s.studentId}`); setCur(data || null); put({ requestType: data ? 'Change' : 'Start' }); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (studentPick) pickStudent(studentPick); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // choosing a run: keep stops only when they are on it; one stop for both by default
  const pickRun = (id) => {
    const r = runs.find((x) => String(x.assignmentId) === String(id));
    const has = (sid) => r?.stops.some((s) => String(s.stopId) === String(sid));
    put({ assignmentId: id, pickupStopId: runsMorning(r) && has(f.pickupStopId) ? f.pickupStopId : '', dropStopId: runsEvening(r) && has(f.dropStopId) ? f.dropStopId : '' });
  };
  const setStop = (k, v) => put(f.sameStop && runsMorning(run) && runsEvening(run) ? { pickupStopId: v, dropStopId: v } : { [k]: v });

  async function submit(e) {
    e.preventDefault();
    if (office && !student) { setError('Choose the student.'); return; }
    if (f.requestType !== 'Stop' && !f.assignmentId) { setError('Choose the route and bus.'); return; }
    setBusy(true); setError('');
    const body = {
      studentId: student?.studentId ?? 0, requestType: f.requestType, effectiveFrom: f.effectiveFrom, reason: f.reason, newAddress: f.newAddress, contactNumber: f.contactNumber,
      requestedAssignmentId: f.requestType === 'Stop' ? null : Number(f.assignmentId),
      requestedPickupStopId: f.requestType === 'Stop' || !f.pickupStopId ? null : Number(f.pickupStopId),
      requestedDropStopId: f.requestType === 'Stop' || !f.dropStopId ? null : Number(f.dropStopId),
    };
    try { const { data } = await api.post(office ? '/transport/route-requests' : '/my-transport/request', body); saved(data.message); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  const types = TYPES.filter(([k]) => (cur ? k !== 'Start' : k === 'Start'));
  return (
    <Drawer kicker={office ? 'Route / Stop Change Requests' : 'My Transport'} title={office ? 'New request for a parent' : 'Ask for a change'} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (office && !student)}>{busy ? 'Sending…' : office ? 'Save request' : 'Send to the transport office'}</button></>}>
      <Flash error={error} />
      {office && (
        <section className="vis-sec">
          <h4><span>0</span> Student</h4>
          {student ? (
            <div className="rc-student"><AuthImg url={photoUrl('student', student.studentId, student.photoPath)} alt="" className="rc-av" fallback={<span className={`rc-av none ${student.gender === 'Female' ? 'f' : ''}`}>{student.studentName?.[0]}</span>} />
              <div><b>{student.studentName}</b><span className="muted small">{student.admissionNo} · {student.classSectionName}</span></div>
              {!studentPick && <button type="button" className="link-btn" onClick={() => { setStudent(null); setCur(null); }}>Change</button>}</div>
          ) : (<>
            <input className="search" autoFocus placeholder="Search name or admission number…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="rc-found">
              {(found ?? []).slice(0, 12).map((s) => (
                <button key={s.studentId} type="button" className="rc-found-row" onClick={() => pickStudent(s)}>
                  <b>{s.studentName}</b><span className="muted small">{s.admissionNo} · {s.classSectionName}</span><span className="small">{s.currentTransport ? `🚌 ${s.currentTransport}` : 'No school bus'}</span>
                </button>
              ))}
              {found && !found.length && <span className="muted small">No student matches.</span>}
            </div>
          </>)}
        </section>
      )}
      {(!office || student) && <>
        <NowCard now={cur} />
        <section className="vis-sec">
          <h4><span>1</span> What do you need?</h4>
          <div className="rc-types">
            {types.map(([k, icon, label, help]) => (
              <button key={k} type="button" className={`rc-type ${f.requestType === k ? 'on' : ''}`} onClick={() => put({ requestType: k })} aria-pressed={f.requestType === k}>
                <span aria-hidden="true">{icon}</span><b>{label}</b><small>{help}</small>
              </button>
            ))}
          </div>
        </section>
        {f.requestType !== 'Stop' && (
          <section className="vis-sec">
            <h4><span>2</span> New route and stop</h4>
            <div className="rc-runs">
              {runs.map((r) => {
                const full = r.seatsFree <= 0 && r.assignmentId !== cur?.assignmentId;
                return (
                  <button key={r.assignmentId} type="button" disabled={full} className={`rc-run ${String(f.assignmentId) === String(r.assignmentId) ? 'on' : ''} ${full ? 'full' : ''}`} style={{ '--rc': routeColor(r.routeCode) }} onClick={() => pickRun(r.assignmentId)}>
                    <span className="tp-route" style={{ '--rc': routeColor(r.routeCode) }}><b>{r.routeCode}</b><span>{r.routeName}</span></span>
                    <span className="small">{r.vehicleName} · {r.routeType === 'Both' ? 'Morning & evening' : `${r.routeType} only`}</span>
                    <span className={`small ${full ? 'rc-full' : 'muted'}`}>{full ? 'Full' : `${r.seatsFree} seat${r.seatsFree === 1 ? '' : 's'} free`}{r.assignmentId === cur?.assignmentId ? ' · current bus' : ''}</span>
                  </button>
                );
              })}
              {!runs.length && <span className="muted small">No bus runs are set up.</span>}
            </div>
            {run && (
              <div className="form-grid drawer-grid">
                {runsMorning(run) && runsEvening(run) && <label className="check small wide"><input type="checkbox" checked={f.sameStop} onChange={(e) => put({ sameStop: e.target.checked, ...(e.target.checked && { dropStopId: f.pickupStopId }) })} /> Same stop for pickup and drop</label>}
                {runsMorning(run) && <label>Morning pickup point<select value={f.pickupStopId} onChange={(e) => setStop('pickupStopId', e.target.value)}><option value="">— No pickup —</option>{run.stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopName}{s.morningTime ? ` · ${t12(s.morningTime)}` : ''}</option>)}</select></label>}
                {runsEvening(run) && !(f.sameStop && runsMorning(run)) && <label>Evening drop point<select value={f.dropStopId} onChange={(e) => setStop('dropStopId', e.target.value)}><option value="">— No drop —</option>{run.stops.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopName}{s.eveningTime ? ` · ${t12(s.eveningTime)}` : ''}</option>)}</select></label>}
                {f.sameStop && runsMorning(run) && runsEvening(run) && f.pickupStopId && <div className="muted small wide">Drop in the evening at the same point{(() => { const s = run.stops.find((x) => String(x.stopId) === String(f.pickupStopId)); return s?.eveningTime ? ` (${t12(s.eveningTime)})` : ''; })()}.</div>}
              </div>
            )}
          </section>
        )}
        <section className="vis-sec">
          <h4><span>{f.requestType === 'Stop' ? 2 : 3}</span> From when, and why</h4>
          <div className="form-grid drawer-grid">
            <label>From date *<DateInput value={f.effectiveFrom} min={isoDate()} max={plusDays(60)} onChange={(e) => put({ effectiveFrom: e.target.value })} required /></label>
            <label>Contact number<input maxLength={15} inputMode="tel" value={f.contactNumber} onChange={(e) => put({ contactNumber: e.target.value })} placeholder="If the office should call" /></label>
            <label className="wide">Reason *<textarea rows={2} maxLength={500} value={f.reason} onChange={(e) => put({ reason: e.target.value })} required placeholder={f.requestType === 'Stop' ? 'e.g. We will drop the child ourselves' : 'e.g. We moved to a new house near …'} /></label>
            {f.requestType !== 'Stop' && <label className="wide">New address (if you moved)<input maxLength={300} value={f.newAddress} onChange={(e) => put({ newAddress: e.target.value })} /></label>}
          </div>
          <p className="muted small">The transport office checks the seats and approves it. The change starts on the date you choose (at most 60 days ahead).</p>
        </section>
      </>}
    </Drawer>
  );
}

/** One request: what they have → what they asked for, and its status. */
function RequestCard({ r, children, showStudent = true }) {
  const fromTo = (code, bus, pick, pickT, drop, dropT) => (code ? <><b>{code}</b> · {bus}<div className="small">{pick && <>☀ {pick}{pickT ? ` ${t12(pickT)}` : ''}</>}{pick && drop && ' · '}{drop && <>☾ {drop}{dropT ? ` ${t12(dropT)}` : ''}</>}</div></> : <span className="muted">No school bus</span>);
  return (
    <article className={`card rc-card st-${r.status} ${r.applyError ? 'err' : ''}`}>
      <header>
        <span className="rc-type-tag">{TYPE[r.requestType]?.icon} {TYPE[r.requestType]?.label}</span>
        <span className={`status ${r.applyError ? 's-bad' : TONE[r.status]}`}>{statusText(r)}</span>
      </header>
      {showStudent && <div className="rc-student"><AuthImg url={photoUrl('student', r.studentId, r.photoPath)} alt="" className="rc-av" fallback={<span className={`rc-av none ${r.gender === 'Female' ? 'f' : ''}`}>{r.studentName?.[0]}</span>} />
        <div><b>{r.studentName}</b><span className="muted small">{r.admissionNo} · {r.classSectionName}</span></div>
        <span className={`rc-by ${r.raisedBy === 'Parent' ? 'p' : ''}`}>{r.raisedBy === 'Parent' ? '👪 Parent' : '🏫 Office'}</span></div>}
      <div className="rc-move">
        <div>{fromTo(r.currentRouteCode, r.currentVehicle, r.currentPickup, r.currentPickupTime, r.currentDrop, r.currentDropTime)}</div>
        <span className="rc-arrow" aria-hidden="true">→</span>
        <div>{r.requestType === 'Stop' ? <b>Stop using the bus</b> : fromTo(r.newRouteCode, r.newVehicle, r.newPickup, r.newPickupTime, r.newDrop, r.newDropTime)}
          {r.requestType !== 'Stop' && r.newSeatsFree != null && r.status === 'Pending' && <div className={`small ${r.newSeatsFree <= 0 ? 'rc-full' : 'muted'}`}>{r.newSeatsFree <= 0 ? 'Bus is full' : `${r.newSeatsFree} of ${r.newSeats} seats free`}</div>}</div>
      </div>
      <div className="small">📅 From <b>{fmtDate(r.effectiveFrom)}</b></div>
      <p className="rc-reason">“{r.reason}”</p>
      {r.newAddress && <div className="small">🏠 {r.newAddress}</div>}
      {r.contactNumber && <div className="small">📞 {r.contactNumber}</div>}
      {r.applyError && <div className="alert error small">Could not apply on the date: {r.applyError}</div>}
      <div className="muted small">Asked {fmtDateTime(r.createdDateTime)}{r.raisedByName ? ` by ${r.raisedByName}` : ''}{r.decidedByName ? ` · ${r.status} by ${r.decidedByName}` : ''}{r.decisionRemarks ? ` · “${r.decisionRemarks}”` : ''}</div>
      {children && <footer>{children}</footer>}
    </article>
  );
}

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => { setError(''); return api.get(url, { params }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData((d) => d ?? []); }); }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

/* ---------------------------------------------------------------------------------------------- office */
export function RouteChangeRequests({ rights }) {
  const [rows, reload, error] = useLoad('/transport/route-requests');
  const [options, reloadOptions] = useLoad('/transport/route-requests/options');
  const [only, setOnly] = useState('pending');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const canEdit = !!rights?.canEdit;
  const list = rows ?? [];
  const TILES = [
    ['pending', 'Waiting for a decision', '#c2410c', (r) => r.status === 'Pending'],
    ['parents', 'From parents', '#7c3aed', (r) => r.status === 'Pending' && r.raisedBy === 'Parent'],
    ['scheduled', 'Approved, starts later', '#0891b2', (r) => r.status === 'Approved' && !r.applied && !r.applyError],
    ['failed', 'Could not apply', '#c4372f', (r) => r.status === 'Approved' && !r.applied && !!r.applyError],
    ['done', 'Done', '#1f8a4c', (r) => r.status === 'Approved' && r.applied],
    ['closed', 'Rejected / cancelled', '#64748b', (r) => r.status === 'Rejected' || r.status === 'Cancelled'],
    ['', 'All requests', '#2457c5', () => true],
  ];
  const test = TILES.find(([k]) => k === only)?.[3] ?? (() => true);
  const shown = list.filter(test).filter((r) => !q || `${r.studentName} ${r.admissionNo} ${r.newRouteCode ?? ''} ${r.currentRouteCode ?? ''} ${r.newPickup ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const after = () => { reload(); reloadOptions(); };

  async function act(r, action) {
    let remarks = null;
    if (action === 'Approve') {
      const when = String(r.effectiveFrom).slice(0, 10) <= isoDate() ? 'The student\'s bus changes from today.' : `It will be applied on ${fmtDate(r.effectiveFrom)}.`;
      if (!(await confirm({ title: `Approve ${r.studentName}'s request?`, text: `${TYPE[r.requestType].label}. ${when}`, confirmText: 'Approve', icon: 'question' }))) return;
    }
    if (action === 'Reject') { remarks = await ask({ title: `Reject ${r.studentName}'s request?`, text: 'The parent sees this reason.', placeholder: 'e.g. The bus is full; we will tell you when a seat is free', confirmText: 'Reject', danger: true }); if (!remarks) return; }
    if (action === 'Cancel' && !(await confirm({ title: 'Cancel this request?', confirmText: 'Cancel request', danger: true }))) return;
    try { const { data } = await api.post(`/transport/route-requests/${r.requestId}/status`, { action, remarks }); saved(data.message); after(); } catch (e) { warn(errorText(e), 'Could not do it'); }
  }

  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="Route / Stop Change Requests" text="Parents ask from My Transport in the student login (or the office enters it for them): change the route or stop, start or stop using the bus. Approve to apply it on the date asked; the old route is kept in the history."
        art={<span className="tc-pump" aria-hidden="true">🔁</span>}>
        <div className="hb-stats"><span><b>{list.filter((r) => r.status === 'Pending').length}</b> waiting</span><span><b>{list.filter(TILES[2][3]).length}</b> starting later</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)} disabled={!options}>+ New request</button>}
      </HostelBanner>
      <div className="hw-tiles">
        {TILES.map(([k, label, color, fn]) => <button key={label} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': color }} onClick={() => setOnly(k)} aria-pressed={only === k}><b>{list.filter(fn).length}</b><span>{label}</span></button>)}
      </div>
      <div className="page-head"><input className="search" placeholder="Search student, admission no, route, stop…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : (
        <div className="rc-grid">
          {shown.map((r) => (
            <RequestCard key={r.requestId} r={r}>
              {canEdit && r.status === 'Pending' && <><button type="button" className="btn small primary" onClick={() => act(r, 'Approve')} disabled={r.requestType !== 'Stop' && r.newSeatsFree <= 0}>Approve</button><button type="button" className="btn small danger" onClick={() => act(r, 'Reject')}>Reject</button></>}
              {canEdit && r.status === 'Approved' && !r.applied && r.applyError && <button type="button" className="btn small primary" onClick={() => act(r, 'Retry')}>Try again</button>}
              {canEdit && (r.status === 'Pending' || (r.status === 'Approved' && !r.applied)) && <button type="button" className="btn small" onClick={() => act(r, 'Cancel')}>Cancel</button>}
            </RequestCard>
          ))}
          {!shown.length && <div className="card muted center">{only === 'pending' ? '✅ No requests waiting.' : 'No requests here.'}</div>}
        </div>
      )}
      {adding && <RequestForm office options={options} onClose={() => setAdding(false)} onDone={() => { setAdding(false); after(); }} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- parent */
export function MyTransport() {
  const [d, reload, error] = useLoad('/my-transport');
  const [asking, setAsking] = useState(false);
  if (!d) return <div className="hostel-page"><Flash error={error} />{!error && <div className="card muted center">Loading…</div>}</div>;
  if (d.forStudents) return <div className="hostel-page"><div className="card mt-empty">🚌 <b>My Transport is for parents and students.</b><p className="muted">Staff see the requests in Transport Management › Route / Stop Change Requests.</p></div></div>;
  const open = (d.requests ?? []).find((r) => r.status === 'Pending' || (r.status === 'Approved' && !r.applied));
  async function cancel(r) {
    if (!(await confirm({ title: 'Cancel your request?', confirmText: 'Cancel request', danger: true }))) return;
    try { const { data } = await api.post(`/my-transport/request/${r.requestId}/cancel`); saved(data.message); reload(); } catch (e) { warn(errorText(e), 'Could not cancel'); }
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="My Transport" text="Your child's school bus: route, bus, pickup and drop points with times. Moved house or need another stop? Ask here; the transport office will reply."
        art={<BusArt size={90} />}>
        {!open && <button type="button" className="btn primary" onClick={() => setAsking(true)}>{d.now ? '🔁 Ask for a change' : '▶️ Ask to use the school bus'}</button>}
      </HostelBanner>
      <Flash error={error} />
      <MyBusStatus />
      <NowCard now={d.now} title="Your child's school bus" />
      {open && <div className="alert info">Your request is {open.status === 'Pending' ? 'waiting for the transport office' : `approved and starts on ${fmtDate(open.effectiveFrom)}`}. You can send a new one after it is done.</div>}
      {(d.requests ?? []).length > 0 && <h3 className="hdash-h">My requests</h3>}
      <div className="rc-grid">
        {(d.requests ?? []).map((r) => (
          <RequestCard key={r.requestId} r={r} showStudent={false}>
            {r.status === 'Pending' && <button type="button" className="btn small" onClick={() => cancel(r)}>Cancel request</button>}
          </RequestCard>
        ))}
      </div>
      {asking && <RequestForm options={d.options} now={d.now} onClose={() => setAsking(false)} onDone={() => { setAsking(false); reload(); }} />}
    </div>
  );
}
