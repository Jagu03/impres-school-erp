import { useCallback, useEffect, useMemo, useState } from 'react';
import { EditBtn, DeleteBtn } from '../components/ui.jsx';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { AuthImg, photoUrl, preparePhoto } from '../components/photo.jsx';
import OsmMap from '../components/OsmMap.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart } from '../components/HostelCharts.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { BusArt } from './Transport.jsx';

/*
 * Transport accident / incident register (backend: Controllers/TransportIncidentControllers.cs, database/School/22_TransportIncident.sql).
 *   IncidentRegister - tiles (open, under review, serious, injuries, from drivers), filters, charts by type / vehicle,
 *                      incident cards; a card opens the details (map, students, photos & documents, log) with the actions
 *   IncidentDrawer   - record / edit: type, when and where ("Fill from trip / GPS"), what happened, students involved, follow-up
 *   ReportProblem    - used by My Trip: a driver reports a problem now (the vehicle and route come from the trip) with a photo
 * Closing needs the action taken and every involved student's parent informed. Repair costs stay in Vehicle Expenses.
 */

export const INCIDENT_TYPES = [
  ['Accident', '💥', '#dc2626', 'Collision, hit a vehicle, wall or person'], ['Breakdown', '🔧', '#b45309', 'Vehicle stopped, flat tyre, overheating'],
  ['Student injury', '🩹', '#db2777', 'A student got hurt on or near the bus'], ['Misbehaviour', '⚠️', '#7c3aed', 'Fight, bullying, rude behaviour, unsafe act'],
  ['Missed stop / Late', '⏰', '#0891b2', 'Stop skipped, very late, student left behind'], ['Traffic fine', '🚓', '#1d4ed8', 'Challan, police stop, rule broken'],
  ['Other', '📋', '#64748b', 'Anything else to record'],
];
const TYPE = Object.fromEntries(INCIDENT_TYPES.map(([k, i, c]) => [k, { icon: i, color: c }]));
export const SEVERITIES = [['Minor', '#16a34a', 'No harm, small delay'], ['Moderate', '#d97706', 'Small damage or a minor injury'], ['Serious', '#ea580c', 'Injury needing a doctor, or big damage'], ['Critical', '#dc2626', 'Hospital, police case or the bus off the road']];
const SEV = Object.fromEntries(SEVERITIES.map(([k, c]) => [k, c]));
const STATUS_TONE = { Open: 's-bad', 'Under review': 's-warn', Closed: 's-ok' };
const rupee = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const monthsAgo = (m) => { const d = new Date(); d.setMonth(d.getMonth() - m); d.setDate(d.getDate() + 1); return isoDate(d); };
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const localOf = (v) => (v ? String(v).slice(0, 16) : '');

export const TypeTag = ({ type }) => <span className="inc-type" style={{ '--ic': TYPE[type]?.color ?? '#64748b' }}><span aria-hidden="true">{TYPE[type]?.icon ?? '📋'}</span>{type}</span>;
export const SevTag = ({ s }) => <span className="inc-sev" style={{ '--sc': SEV[s] ?? '#64748b' }}>{s}</span>;

/** Opens a protected file (photo / PDF) with the signed-in user's token. */
async function openFile(url) {
  try {
    const r = await api.get(url, { responseType: 'blob' });
    const href = URL.createObjectURL(r.data);
    window.open(href, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  } catch (e) { warn(errorText(e), 'Could not open the file'); }
}

/** Phone photos are made smaller before upload; PDFs and small pictures go as they are. */
async function shrink(file) {
  if (!/^image\//.test(file.type)) return file;
  try { return await preparePhoto(file); } catch { return file; }
}

function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params ?? {});
  const load = useCallback(() => { setError(''); return api.get(url, { params }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData((d) => d ?? []); }); }, [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

/* ----------------------------------------------------------------------------------------- record / edit */
function IncidentDrawer({ row, options, onClose, onDone }) {
  const [f, setF] = useState(() => (row ? {
    ...row, incidentDateTime: localOf(row.incidentDateTime), routeId: row.routeId ?? '', driverId: row.driverId ?? '', session: row.session ?? '',
    location: row.location ?? '', latitude: row.latitude ?? '', longitude: row.longitude ?? '', studentsOnBoard: row.studentsOnBoard ?? '', injuryDetails: row.injuryDetails ?? '',
    policeComplaintNo: row.policeComplaintNo ?? '', insuranceClaimNo: row.insuranceClaimNo ?? '', estimatedCost: row.estimatedCost ?? '', actionTaken: row.actionTaken ?? '',
  } : {
    incidentId: 0, incidentDateTime: nowLocal(), vehicleId: '', routeId: '', driverId: '', session: '', incidentType: '', severity: 'Minor', location: '', latitude: '', longitude: '',
    description: '', studentsOnBoard: '', anyInjury: false, injuryDetails: '', policeComplaintNo: '', insuranceClaimNo: '', estimatedCost: '', actionTaken: '',
  }));
  const [kids, setKids] = useState(row?.students ?? []);   // [{ studentId, name, extra, isInjured, parentInformed }]
  const [pick, setPick] = useState(null);                 // students who use the vehicle
  const [pickQ, setPickQ] = useState('');
  const [ctx, setCtx] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const put = (patch) => setF((x) => ({ ...x, ...patch }));
  const nul = (v) => (v === '' || v == null ? null : Number(v));

  useEffect(() => {
    if (!f.vehicleId) { setPick(null); return; }
    api.get('/transport/incidents/students', { params: { vehicleId: f.vehicleId } }).then((r) => setPick(r.data)).catch(() => setPick([]));
  }, [f.vehicleId]);

  async function fillFromTrip() {
    if (!f.vehicleId || !f.incidentDateTime) { setError('Choose the vehicle and the time first.'); return; }
    setError('');
    try {
      const { data } = await api.get('/transport/incidents/context', { params: { vehicleId: f.vehicleId, at: f.incidentDateTime } });
      setCtx(data ?? {});
      if (!data) return;
      put({
        routeId: data.routeId ?? f.routeId, driverId: data.driverId ?? f.driverId, session: data.session ?? f.session,
        studentsOnBoard: data.studentsOnBoard ?? f.studentsOnBoard,
        ...(data.latitude != null && { latitude: Number(data.latitude), longitude: Number(data.longitude) }),
      });
    } catch (e) { setError(errorText(e)); }
  }

  const toggleKid = (s) => setKids((ks) => (ks.some((k) => k.studentId === s.studentId) ? ks.filter((k) => k.studentId !== s.studentId)
    : [...ks, { studentId: s.studentId, name: s.studentName, extra: s.classSectionName, gender: s.gender, photoPath: s.photoPath, isInjured: false, parentInformed: false }]));
  const setKid = (id, patch) => setKids((ks) => ks.map((k) => (k.studentId === id ? { ...k, ...patch } : k)));

  async function submit(e) {
    e.preventDefault();
    if (!f.incidentType) { setError('Choose the type of incident (step 1).'); return; }
    if (!f.vehicleId) { setError('Choose the vehicle.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/transport/incidents', {
        ...f, vehicleId: Number(f.vehicleId), routeId: nul(f.routeId), driverId: nul(f.driverId), latitude: nul(f.latitude), longitude: nul(f.longitude),
        studentsOnBoard: nul(f.studentsOnBoard), estimatedCost: nul(f.estimatedCost), anyInjury: !!f.anyInjury,
        students: kids.map((k) => ({ studentId: k.studentId, isInjured: !!k.isInjured, parentInformed: !!k.parentInformed })),
      });
      saved(data.message); onDone(data.incidentId);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  const vehicles = (options?.vehicles ?? []).filter((v) => v.isActive || String(v.vehicleId) === String(f.vehicleId));
  const pickList = (pick ?? []).filter((s) => !pickQ || `${s.studentName} ${s.admissionNo} ${s.classSectionName}`.toLowerCase().includes(pickQ.toLowerCase()));
  const pos = f.latitude !== '' && f.longitude !== '' ? [Number(f.latitude), Number(f.longitude)] : null;
  return (
    <Drawer kicker="Accident & Incident Register" title={f.incidentId ? `Edit ${row.incidentNo}` : 'Record an incident'} onClose={onClose} onSubmit={submit} wide
      footer={<><span className="muted small">{kids.length ? `${kids.length} student${kids.length === 1 ? '' : 's'} involved` : ''}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : f.incidentId ? 'Save changes' : 'Save incident'}</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> What kind of incident?</h4>
        <div className="inc-types">
          {INCIDENT_TYPES.map(([k, icon, color, help]) => (
            <button key={k} type="button" className={`inc-type-pick ${f.incidentType === k ? 'on' : ''}`} style={{ '--ic': color }} onClick={() => put({ incidentType: k, ...(k === 'Student injury' && { anyInjury: true }) })} aria-pressed={f.incidentType === k}>
              <span className="inc-type-ico" aria-hidden="true">{icon}</span><b>{k}</b><small>{help}</small>
            </button>
          ))}
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> When and where</h4>
        <div className="form-grid drawer-grid">
          <label>Date and time *<input type="datetime-local" value={f.incidentDateTime} max={nowLocal()} onChange={set('incidentDateTime')} required /></label>
          <label>Vehicle *<select value={f.vehicleId} onChange={set('vehicleId')} required><option value="">— Choose —</option>{vehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.vehicleName} ({v.registrationNo})</option>)}</select></label>
          <div className="wide inc-fill">
            <button type="button" className="btn small" onClick={fillFromTrip} disabled={!f.vehicleId}>🛰️ Fill from trip / GPS</button>
            <span className="muted small">{ctx == null ? 'Fills the route, driver, run, students on board and the place from the vehicle\'s trip and GPS at that time.'
              : ctx.routeId || ctx.latitude != null ? `Filled from ${ctx.fromTrip ? 'the GPS trip' : 'the vehicle\'s assignment'}${ctx.latitude != null ? ` and its GPS position at ${String(ctx.gpsAt).slice(11, 16)}` : ' (no GPS position near that time)'}. Check and change if needed.`
                : 'No run or GPS data for that vehicle and time. Fill it in yourself.'}</span>
          </div>
          <label>Route<select value={f.routeId} onChange={set('routeId')}><option value="">— None —</option>{(options?.routes ?? []).map((r) => <option key={r.routeId} value={r.routeId}>{r.routeCode} · {r.routeName}</option>)}</select></label>
          <label>Driver<select value={f.driverId} onChange={set('driverId')}><option value="">— None —</option>{(options?.drivers ?? []).map((d) => <option key={d.driverId} value={d.driverId}>{d.driverName} ({d.employeeId})</option>)}</select></label>
          <div className="inc-field"><span>Run</span><div className="seg">{['Morning', 'Evening', 'Other'].map((s) => <button key={s} type="button" className={f.session === s ? 'on' : ''} onClick={() => put({ session: f.session === s ? '' : s })}>{s === 'Morning' ? '☀ ' : s === 'Evening' ? '☾ ' : ''}{s}</button>)}</div></div>
          <label>Students on board<input type="number" min="0" max="200" value={f.studentsOnBoard} onChange={set('studentsOnBoard')} /></label>
          <label className="wide">Place (road / landmark)<input maxLength={200} value={f.location} onChange={set('location')} placeholder="e.g. Near Gandhipuram signal, Avinashi Road" /></label>
          <div className="wide inc-fill">
            {pos ? <span className="small">📍 {Number(f.latitude).toFixed(5)}, {Number(f.longitude).toFixed(5)}</span> : <span className="muted small">No map position.</span>}
            <button type="button" className="link-btn" onClick={() => setMapOpen((x) => !x)}>{mapOpen ? 'Hide map' : pos ? 'Change on the map' : 'Mark it on the map'}</button>
            {pos && <button type="button" className="link-btn" onClick={() => put({ latitude: '', longitude: '' })}>Clear</button>}
          </div>
          {mapOpen && (
            <div className="wide inc-map">
              <OsmMap center={pos ?? undefined} zoom={pos ? 16 : 13} height={260} crosshair onMapClick={(lat, lng) => put({ latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) })}
                markers={pos ? [{ id: 'here', lat: pos[0], lng: pos[1], node: <span className="inc-pin" aria-hidden="true">📍</span>, z: 5 }] : []} panTo={pos} panKey={pos ? pos.join(',') : 'none'}>
                <div className="osm-ctl gps-hint">Click the map where it happened.</div>
              </OsmMap>
            </div>
          )}
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>3</span> What happened</h4>
        <div className="inc-sevs" role="radiogroup" aria-label="How serious">
          {SEVERITIES.map(([k, color, help]) => (
            <button key={k} type="button" className={`inc-sev-pick ${f.severity === k ? 'on' : ''}`} style={{ '--sc': color }} onClick={() => put({ severity: k })} aria-pressed={f.severity === k}><b>{k}</b><small>{help}</small></button>
          ))}
        </div>
        <div className="form-grid drawer-grid">
          <label className="wide">Description *<textarea rows={3} maxLength={1000} value={f.description} onChange={set('description')} required placeholder="What happened, in order. Who saw it." /></label>
          <div className="inc-field"><span>Was anyone hurt?</span><div className="seg"><button type="button" className={!f.anyInjury ? 'on' : ''} onClick={() => put({ anyInjury: false })}>No</button><button type="button" className={f.anyInjury ? 'on' : ''} onClick={() => put({ anyInjury: true })}>Yes</button></div></div>
          {f.anyInjury && <label className="wide">Who was hurt and how *<input maxLength={500} value={f.injuryDetails} onChange={set('injuryDetails')} required placeholder="e.g. 2 students: small cuts on the hand, first aid given; taken to ABC Hospital" /></label>}
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>4</span> Students involved <small className="muted" style={{ fontWeight: 400 }}>(tick to add; parents must be informed before closing)</small></h4>
        {kids.length > 0 && (
          <div className="inc-kids">
            {kids.map((k) => (
              <div key={k.studentId} className="inc-kid">
                <AuthImg url={photoUrl('student', k.studentId, k.photoPath)} alt="" className="inc-av" fallback={<span className={`inc-av none ${k.gender === 'Female' ? 'f' : ''}`}>{(k.name ?? '?')[0]}</span>} />
                <div className="inc-kid-who"><b>{k.name}</b><span className="muted small">{k.extra}</span></div>
                <label className="inc-chk"><input type="checkbox" checked={!!k.isInjured} onChange={(e) => { setKid(k.studentId, { isInjured: e.target.checked }); if (e.target.checked) put({ anyInjury: true }); }} /> Injured</label>
                <label className="inc-chk"><input type="checkbox" checked={!!k.parentInformed} onChange={(e) => setKid(k.studentId, { parentInformed: e.target.checked })} /> Parent informed</label>
                <button type="button" className="link-btn" onClick={() => toggleKid(k)} aria-label={`Remove ${k.name}`}>✕</button>
              </div>
            ))}
          </div>
        )}
        {!f.vehicleId ? <div className="muted small">Choose the vehicle to list its students.</div> : pick == null ? <div className="muted small">Loading students…</div> : (
          <>
            <input className="search" placeholder={`Search the ${pick.length} students who use this vehicle…`} value={pickQ} onChange={(e) => setPickQ(e.target.value)} />
            <div className="inc-pick">
              {pickList.slice(0, 60).map((s) => {
                const on = kids.some((k) => k.studentId === s.studentId);
                return <button key={s.studentId} type="button" className={`chip ${on ? 'on' : ''}`} onClick={() => toggleKid(s)} aria-pressed={on}>{on ? '✓ ' : '+ '}{s.studentName} <span className="chip-n">{s.classSectionName}</span></button>;
              })}
              {pick.length === 0 && <span className="muted small">No students use this vehicle.</span>}
            </div>
          </>
        )}
      </section>
      <section className="vis-sec">
        <h4><span>5</span> Follow-up <small className="muted" style={{ fontWeight: 400 }}>(fill in as you learn more)</small></h4>
        <div className="form-grid drawer-grid">
          <label>Police complaint / FIR no.<input maxLength={50} value={f.policeComplaintNo} onChange={set('policeComplaintNo')} /></label>
          <label>Insurance claim no.<input maxLength={50} value={f.insuranceClaimNo} onChange={set('insuranceClaimNo')} /></label>
          <label>Estimated cost (₹)<input type="number" min="0" max="10000000" step="1" value={f.estimatedCost} onChange={set('estimatedCost')} placeholder="Actual bills go in Vehicle Expenses" /></label>
          <label className="wide">Action taken<textarea rows={2} maxLength={1000} value={f.actionTaken} onChange={set('actionTaken')} placeholder="e.g. Bus sent to the workshop, spare bus used, driver warned, parents met the principal" /></label>
        </div>
      </section>
    </Drawer>
  );
}

/* ---------------------------------------------------------------------------------------------- details */
function DetailDrawer({ id, rights, onClose, onEdit, onChanged }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/transport/incidents/${id}`).then((r) => setD(r.data)).catch((e) => setError(errorText(e))), [id]);
  useEffect(() => { load(); }, [load]);
  const i = d?.incident;
  const closed = i?.status === 'Closed';
  const canEdit = !!rights?.canEdit;
  const canFile = (rights?.canAdd || rights?.canEdit) && i?.isActive && !closed;

  async function act(action) {
    let body = { action };
    if (action === 'Close') {
      const pending = d.students.filter((s) => !s.parentInformed).length;
      if (pending) { warn(`Inform the parents of ${pending} student${pending === 1 ? '' : 's'} first: Edit, then tick "Parent informed".`, 'Cannot close yet'); return; }
      const taken = await ask({ title: `Close ${i.incidentNo}?`, text: 'Write the action taken (what was done about it).', value: i.actionTaken ?? '', placeholder: 'e.g. Repaired at ABC Motors; driver counselled', confirmText: 'Close incident' });
      if (!taken) return;
      body = { action, actionTaken: taken };
    }
    if (action === 'Reopen') {
      const why = await ask({ title: `Reopen ${i.incidentNo}?`, placeholder: 'Why, e.g. insurance asked for more details', confirmText: 'Reopen' });
      if (!why) return;
      body = { action, remarks: why };
    }
    if (action === 'Review' && !(await confirm({ title: 'Move to Under review?', text: 'Use this when the office is looking into it.', confirmText: 'Move', icon: 'question' }))) return;
    setBusy(true);
    try { const { data } = await api.post(`/transport/incidents/${id}/status`, body); saved(data.message); await load(); onChanged(); }
    catch (e) { warn(errorText(e), 'Could not change it'); } finally { setBusy(false); }
  }
  async function remove() {
    const reason = await ask({ title: `Remove ${i.incidentNo}?`, text: 'It is kept with the reason and listed under "Show removed".', placeholder: 'Reason, e.g. entered twice', confirmText: 'Remove', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/transport/incidents/${id}/remove`, { reason }); saved(data.message); onChanged(); onClose(); } catch (e) { warn(errorText(e), 'Could not remove'); }
  }
  async function upload(e) {
    const list = [...(e.target.files ?? [])]; e.target.value = '';
    if (!list.length) return;
    setBusy(true); setError('');
    try {
      for (const file of list) {
        const fd = new FormData(); fd.append('file', await shrink(file));
        await api.post(`/transport/incidents/${id}/files`, fd);
      }
      saved(`${list.length} file${list.length === 1 ? '' : 's'} added.`); await load(); onChanged();
    } catch (err) { setError(errorText(err)); await load(); } finally { setBusy(false); }
  }
  async function removeFile(fl) {
    if (!(await confirm({ title: 'Remove this file?', text: fl.name ?? '', confirmText: 'Remove', danger: true }))) return;
    try { await api.post(`/transport/incidents/files/${fl.id}/remove`); await load(); onChanged(); } catch (e) { warn(errorText(e), 'Could not remove'); }
  }

  return (
    <Drawer kicker={i ? `${i.incidentNo} · ${i.reportedBy === 'Driver' ? 'reported by the driver' : 'entered by the office'}` : 'Incident'} title={i ? `${TYPE[i.incidentType]?.icon ?? ''} ${i.incidentType}` : 'Loading…'} onClose={onClose} wide
      footer={i && <>
        {i.isActive && rights?.canDelete && <DeleteBtn big showLabel label="Remove" onClick={remove} disabled={busy} />}
        <div className="spacer" />
        {i.isActive && canEdit && !closed && <EditBtn big onClick={() => onEdit({ ...i, students: d.students.map((s) => ({ studentId: s.id, name: s.name, extra: s.extra, gender: s.gender, photoPath: s.photoPath, isInjured: s.isInjured, parentInformed: s.parentInformed })) })} />}
        {i.isActive && canEdit && i.status === 'Open' && <button type="button" className="btn" onClick={() => act('Review')} disabled={busy}>🔍 Under review</button>}
        {i.isActive && canEdit && !closed && <button type="button" className="btn primary" onClick={() => act('Close')} disabled={busy}>✅ Close incident</button>}
        {i.isActive && canEdit && closed && <button type="button" className="btn" onClick={() => act('Reopen')} disabled={busy}>↩ Reopen</button>}
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </>}>
      <Flash error={error} />
      {!i ? <div className="muted">Loading…</div> : <>
        <div className="inc-d-head">
          <SevTag s={i.severity} /><span className={`status ${STATUS_TONE[i.status]}`}>{i.status}</span>
          {!i.isActive && <span className="status s-done">Removed: {i.removedReason}</span>}
          {i.anyInjury && <span className="status s-bad">🩹 Injury</span>}
          <span className="muted small">{closed ? `Closed ${fmtDate(i.closedDateTime)} · took ${i.daysOpen} day${i.daysOpen === 1 ? '' : 's'}` : `Open for ${i.daysOpen} day${i.daysOpen === 1 ? '' : 's'}`}</span>
        </div>
        <div className="inc-d-veh">
          <BusArt type={i.vehicleType} size={56} />
          <div><b>{i.vehicleName}</b> <span className="tp-plate">{i.registrationNo}</span>
            <div className="muted small">{[i.routeCode && `Route ${i.routeCode} · ${i.routeName}`, i.driverName && `Driver ${i.driverName}`, i.session && `${i.session} run`].filter(Boolean).join(' · ') || 'No route or driver recorded'}</div></div>
        </div>
        <dl className="inc-facts">
          <dt>When</dt><dd>{fmtDateTime(i.incidentDateTime)}</dd>
          <dt>Where</dt><dd>{i.location || (i.latitude != null ? 'On the map below' : '—')}</dd>
          <dt>What happened</dt><dd className="inc-pre">{i.description}</dd>
          {i.anyInjury && <><dt>Injuries</dt><dd className="inc-pre">{i.injuryDetails}</dd></>}
          {i.studentsOnBoard != null && <><dt>Students on board</dt><dd>{i.studentsOnBoard}</dd></>}
          {i.policeComplaintNo && <><dt>Police / FIR no.</dt><dd>{i.policeComplaintNo}</dd></>}
          {i.insuranceClaimNo && <><dt>Insurance claim</dt><dd>{i.insuranceClaimNo}</dd></>}
          {i.estimatedCost != null && <><dt>Estimated cost</dt><dd>{rupee(i.estimatedCost)}</dd></>}
          <dt>Action taken</dt><dd className="inc-pre">{i.actionTaken || <span className="muted">Not written yet</span>}</dd>
          {i.closedRemarks && <><dt>Closing remarks</dt><dd>{i.closedRemarks}</dd></>}
        </dl>
        {i.latitude != null && (
          <div className="inc-map">
            <OsmMap center={[Number(i.latitude), Number(i.longitude)]} zoom={16} height={220} layers={false}
              markers={[{ id: 'here', lat: Number(i.latitude), lng: Number(i.longitude), node: <span className="inc-pin" aria-hidden="true">📍</span>, z: 5 }]} />
          </div>
        )}

        <div className="lp-sec">Students involved · {d.students.length}</div>
        {d.students.length === 0 ? <div className="muted small">No students listed.</div> : (
          <div className="inc-kids">
            {d.students.map((s) => (
              <div key={s.id} className="inc-kid">
                <AuthImg url={photoUrl('student', s.id, s.photoPath)} alt="" className="inc-av" fallback={<span className={`inc-av none ${s.gender === 'Female' ? 'f' : ''}`}>{(s.name ?? '?')[0]}</span>} />
                <div className="inc-kid-who"><b>{s.name}</b><span className="muted small">{s.extra} · {s.info}</span></div>
                {s.isInjured && <span className="status s-bad">Injured</span>}
                <span className={`status ${s.parentInformed ? 's-ok' : 's-warn'}`}>{s.parentInformed ? 'Parent informed' : 'Parent not informed'}</span>
              </div>
            ))}
          </div>
        )}

        <div className="lp-sec">Photos and documents · {d.files.length}/8</div>
        <div className="inc-files">
          {d.files.map((fl) => (
            <div key={fl.id} className="inc-file">
              <button type="button" className="inc-thumb" onClick={() => openFile(`/transport/incidents/files/${fl.id}`)} title={fl.name ?? 'Open'}>
                {fl.contentType === 'application/pdf' ? <span className="inc-pdf">PDF</span>
                  : <AuthImg url={`/transport/incidents/files/${fl.id}`} alt={fl.name ?? ''} fallback={<span className="inc-pdf">🖼️</span>} />}
              </button>
              <span className="small inc-fname" title={fl.name ?? ''}>{fl.name || 'File'}</span>
              {canFile && rights?.canEdit && <DeleteBtn label="Remove file" onClick={() => removeFile(fl)} />}
            </div>
          ))}
          {canFile && d.files.length < 8 && (
            <label className="inc-file inc-add">
              <input type="file" accept="image/jpeg,image/png,application/pdf" multiple onChange={upload} disabled={busy} hidden />
              <span className="inc-thumb add">{busy ? '…' : '+'}</span><span className="small">Add photo / PDF</span>
            </label>
          )}
          {!canFile && d.files.length === 0 && <span className="muted small">No files.</span>}
        </div>

        <div className="lp-sec">History</div>
        <ol className="inc-log">
          {d.log.map((l) => <li key={l.id}><b>{l.name}</b>{l.info ? ` — ${l.info}` : ''}<span className="muted small"> · {fmtDateTime(l.at)}{l.extra ? ` · ${l.extra}` : ''}</span></li>)}
        </ol>
      </>}
    </Drawer>
  );
}

/* --------------------------------------------------------------------------------------------- register */
export function IncidentRegister({ rights }) {
  const [from, setFrom] = useState(monthsAgo(12));
  const [to, setTo] = useState(isoDate());
  const [vehicleId, setVehicleId] = useState('');
  const [type, setType] = useState('');
  const [removed, setRemoved] = useState(false);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const [rows, reload, error] = useLoad('/transport/incidents', { from, to, removed, ...(vehicleId && { vehicleId }) });
  const [options] = useLoad('/transport/incidents/options');
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const all = (rows ?? []).filter((r) => (!type || r.incidentType === type) && (!q || `${r.incidentNo} ${r.vehicleName} ${r.registrationNo} ${r.routeCode ?? ''} ${r.driverName ?? ''} ${r.description} ${r.location ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const live = all.filter((r) => r.isActive);
  const TILES = [
    ['', 'All incidents', '#2457c5', () => true],
    ['open', 'Open', '#c4372f', (r) => r.status === 'Open'],
    ['review', 'Under review', '#b7791f', (r) => r.status === 'Under review'],
    ['closed', 'Closed', '#1f8a4c', (r) => r.status === 'Closed'],
    ['serious', 'Serious / critical, not closed', '#ea580c', (r) => r.status !== 'Closed' && ['Serious', 'Critical'].includes(r.severity)],
    ['injury', 'With injuries', '#db2777', (r) => r.anyInjury],
    ['parents', 'Parents not informed', '#7c3aed', (r) => r.status !== 'Closed' && r.parentsNotInformed > 0],
    ['driver', 'Reported by drivers', '#0891b2', (r) => r.reportedBy === 'Driver'],
  ];
  const test = TILES.find(([k]) => k === only)?.[3] ?? (() => true);
  const list = (removed ? all : live).filter(test);
  const tile = (k) => setOnly(only === k ? '' : k);
  const byType = INCIDENT_TYPES.map(([k, icon]) => ({ label: k, icon: <span aria-hidden="true">{icon} </span>, value: live.filter((r) => r.incidentType === k).length })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const byVehicle = useMemo(() => {
    const m = new Map();
    live.forEach((r) => m.set(r.vehicleName, (m.get(r.vehicleName) ?? 0) + 1));
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
  }, [live]);
  const presets = [['This month', () => { const d = new Date(); return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate()]; }], ['3 months', () => [monthsAgo(3), isoDate()]], ['12 months', () => [monthsAgo(12), isoDate()]]];

  return (
    <div className="hostel-page">
      <HostelBanner tone="rose" title="Accident & Incident Register" text="Record accidents, breakdowns, injuries, misbehaviour, missed stops and traffic fines. Follow each one from Open to Closed, with photos, the students involved and whether their parents were told. Drivers can report from My Trip."
        art={<span className="tc-pump" aria-hidden="true">🚨</span>}>
        <div className="hb-stats"><span><b>{live.filter((r) => r.status !== 'Closed').length}</b> not closed</span><span><b>{live.length}</b> in these dates</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})} disabled={!options}>+ Record incident</button>}
      </HostelBanner>

      <div className="hw-tiles">
        {TILES.map(([k, label, color, fn]) => (
          <button key={label} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': color }} onClick={() => (k ? tile(k) : setOnly(''))} aria-pressed={only === k}><b>{live.filter(fn).length}</b><span>{label}</span></button>
        ))}
      </div>
      {only && <div className="tile-filter">Showing: <b>{TILES.find(([k]) => k === only)?.[1]}</b> ({list.length}) <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></div>}

      <div className="page-head tc-range">
        <div className="bed-legend">{presets.map(([l, fn]) => { const [a, b] = fn(); return <button key={l} type="button" className={`chip ${from === a && to === b ? 'on' : ''}`} onClick={() => { setFrom(a); setTo(b); }}>{l}</button>; })}</div>
        <label className="hostel-filter">From<DateInput value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} max={isoDate()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="hostel-filter">Vehicle<select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}><option value="">All vehicles</option>{(options?.vehicles ?? []).map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.vehicleName} ({v.registrationNo})</option>)}</select></label>
        <label className="hostel-filter">Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{INCIDENT_TYPES.map(([k]) => <option key={k}>{k}</option>)}</select></label>
        <label className="check small"><input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} /> Show removed</label>
        <input className="search" placeholder="Search no., vehicle, driver, place…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Flash error={error} />

      {live.length > 0 && (
        <div className="hc-grid2">
          <ChartCard title="Incidents by type" note={`${fmtDate(from)} to ${fmtDate(to)}`}><HBarChart rows={byType} /></ChartCard>
          <ChartCard title="Incidents by vehicle" note="Vehicles with the most incidents"><HBarChart rows={byVehicle} /></ChartCard>
        </div>
      )}

      {!rows ? <div className="card muted center">Loading…</div> : list.length === 0 ? (
        <div className="card muted center inc-empty">{live.length === 0 ? '✅ No incidents in these dates.' : 'No incident matches.'}</div>
      ) : (
        <div className="inc-grid">
          {list.map((r) => (
            <button key={r.incidentId} type="button" className={`card inc-card ${r.isActive ? '' : 'removed'} st-${r.status.replace(' ', '')}`} style={{ '--sc': SEV[r.severity] }} onClick={() => setViewing(r.incidentId)}>
              <header>
                <TypeTag type={r.incidentType} />
                <span className="inc-no">{r.incidentNo}</span>
                <span className={`status ${STATUS_TONE[r.status]}`}>{r.status}</span>
              </header>
              <div className="inc-card-veh"><b>{r.vehicleName}</b> <span className="tp-plate">{r.registrationNo}</span>{r.routeCode && <span className="muted small"> · {r.routeCode}</span>}</div>
              <div className="muted small">{fmtDateTime(r.incidentDateTime)}{r.driverName ? ` · ${r.driverName}` : ''}{r.location ? ` · ${r.location}` : ''}</div>
              <p className="inc-desc">{r.description}</p>
              <div className="inc-flags">
                <SevTag s={r.severity} />
                {r.anyInjury && <span className="status s-bad">🩹 Injury</span>}
                {r.studentsInvolved > 0 && <span className={`status ${r.parentsNotInformed > 0 && r.status !== 'Closed' ? 's-warn' : 's-info'}`}>👧 {r.studentsInvolved}{r.parentsNotInformed > 0 ? ` · ${r.parentsNotInformed} parent${r.parentsNotInformed === 1 ? '' : 's'} not told` : ''}</span>}
                {r.files > 0 && <span className="status s-info">📎 {r.files}</span>}
                {r.policeComplaintNo && <span className="status s-info">🚓 FIR</span>}
                {r.insuranceClaimNo && <span className="status s-info">🛡️ Claim</span>}
                {r.reportedBy === 'Driver' && <span className="status s-info">📱 Driver</span>}
                {!r.isActive && <span className="status s-done">Removed</span>}
              </div>
            </button>
          ))}
        </div>
      )}

      {editing && <IncidentDrawer row={editing.incidentId ? editing : null} options={options} onClose={() => setEditing(null)}
        onDone={(newId) => { const id = editing.incidentId || newId; setEditing(null); reload(); if (id) setViewing(id); }} />}
      {viewing && !editing && <DetailDrawer id={viewing} rights={rights} onClose={() => setViewing(null)} onEdit={(row) => setEditing(row)} onChanged={reload} />}
    </div>
  );
}

/* -------------------------------------------------------------------------------- driver: report a problem */
/** My Trip: a driver reports a problem now. `pos` is the phone's position when known. */
export function ReportProblem({ pos, onClose, onDone }) {
  const [f, setF] = useState({ incidentType: '', severity: 'Minor', description: '', anyInjury: false, injuryDetails: '', location: '' });
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault();
    if (!f.incidentType) { setError('Tap what happened.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/transport/my-trip/incidents', { ...f, lat: pos?.[0] ?? null, lng: pos?.[1] ?? null });
      if (photo && data.incidentId) {
        try { const fd = new FormData(); fd.append('file', await shrink(photo)); await api.post(`/transport/my-trip/incidents/${data.incidentId}/photo`, fd); }
        catch (err) { saved(`${data.message} The photo was not sent: ${errorText(err)}`, 'Report sent'); onDone(); return; }
      }
      saved(data.message, 'Report sent'); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="My Trip" title="⚠ Report a problem" onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send to the office'}</button></>}>
      <Flash error={error} />
      <div className="mt-note">In an emergency, <b>call the school and 108 / 100 first</b>. Then send this report.</div>
      <div className="lp-sec">What happened?</div>
      <div className="inc-types big">
        {INCIDENT_TYPES.map(([k, icon, color]) => (
          <button key={k} type="button" className={`inc-type-pick ${f.incidentType === k ? 'on' : ''}`} style={{ '--ic': color }} onClick={() => put({ incidentType: k, ...(k === 'Student injury' && { anyInjury: true }) })} aria-pressed={f.incidentType === k}>
            <span className="inc-type-ico" aria-hidden="true">{icon}</span><b>{k}</b>
          </button>
        ))}
      </div>
      <div className="lp-sec">How serious?</div>
      <div className="inc-sevs">
        {SEVERITIES.map(([k, color]) => <button key={k} type="button" className={`inc-sev-pick ${f.severity === k ? 'on' : ''}`} style={{ '--sc': color }} onClick={() => put({ severity: k })} aria-pressed={f.severity === k}><b>{k}</b></button>)}
      </div>
      <div className="form-grid">
        <div className="inc-field wide"><span>Was anyone hurt?</span><div className="seg"><button type="button" className={!f.anyInjury ? 'on' : ''} onClick={() => put({ anyInjury: false })}>No</button><button type="button" className={f.anyInjury ? 'on' : ''} onClick={() => put({ anyInjury: true })}>Yes</button></div></div>
        {f.anyInjury && <label className="wide">Who and how *<input maxLength={500} value={f.injuryDetails} onChange={(e) => put({ injuryDetails: e.target.value })} required /></label>}
        <label className="wide">Tell us what happened *<textarea rows={3} maxLength={1000} value={f.description} onChange={(e) => put({ description: e.target.value })} required /></label>
        <label className="wide">Place (optional)<input maxLength={200} value={f.location} onChange={(e) => put({ location: e.target.value })} placeholder="Road / landmark" /></label>
        <label className="wide">Photo (optional)<input type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label>
      </div>
      <p className="muted small">{pos ? '📍 Your location is added to the report.' : '📍 Location not available; write the place above.'} The vehicle and route come from your trip.</p>
    </Drawer>
  );
}

/** My Trip: the driver's reports of the last 60 days. */
export function MyReports({ refreshKey }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/transport/my-trip/incidents').then((r) => setRows(r.data)).catch(() => setRows([])); }, [refreshKey]);
  if (!rows?.length) return null;
  return (
    <section className="card mt-reports">
      <b>My reports</b>
      <ul>
        {rows.slice(0, 8).map((r) => (
          <li key={r.incidentId}><TypeTag type={r.incidentType} /><span className="muted small">{r.incidentNo} · {fmtDateTime(r.incidentDateTime)}</span><span className={`status ${STATUS_TONE[r.status]}`}>{r.status}</span></li>
        ))}
      </ul>
    </section>
  );
}
