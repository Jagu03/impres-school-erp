import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DeleteBtn } from '../components/ui.jsx';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDateTime, fmtTime, isoDate } from '../format.js';
import { HostelBanner } from '../components/HostelArt.jsx';
import OsmMap, { metres } from '../components/OsmMap.jsx';
import { BusArt, routeColor } from './Transport.jsx';
import { DriverPhones } from './TransportPhone.jsx';
import { BoardingList } from '../components/TripBoarding.jsx';
import { useAuth } from '../auth.jsx';
import { GpsAlertsPanel, useGpsAlerts } from '../components/GpsAlerts.jsx';

/*
 * Transport Management, phase 4 (backend: Controllers/TransportGpsControllers.cs, database/School/19_TransportGps.sql).
 *   LiveTracking - live map of the vehicles (refreshes every 10 seconds), routes and pickup points; trip history with playback,
 *                  distance, speed, over-speed points and the time each pickup point was reached against the planned time
 *   GpsSetup     - device key per vehicle (shown once), pickup point locations on the map, school location and alert limits
 * Maps: components/OsmMap.jsx (OpenStreetMap tiles).
 */

const DEFAULT_CENTER = [11.0168, 76.9558];   // Coimbatore, until the school location is set
const STATUS = { Moving: ['#16a34a', 's-ok'], Stopped: ['#d97706', 's-warn'], Offline: ['#64748b', 's-done'], 'No signal': ['#94a3b8', 's-done'] };
const num = (v, dp = 0) => (v == null ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: dp }));
const ago = (s) => (s == null ? 'never' : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} days ago`);
const pos = (o, a = 'latitude', b = 'longitude') => (o?.[a] != null && o?.[b] != null ? [Number(o[a]), Number(o[b])] : null);
const timeOf = (iso) => String(iso).slice(11, 16);
const toMin = (hhmm) => (hhmm ? Number(String(hhmm).slice(0, 2)) * 60 + Number(String(hhmm).slice(3, 5)) : null);

/* --------------------------------------------------------------------------------------------------- markers */
function VehiclePin({ v, selected }) {
  const color = v.overSpeed ? '#dc2626' : STATUS[v.gpsStatus]?.[0] ?? '#64748b';
  return (
    <span className={`gps-pin ${selected ? 'sel' : ''}`} style={{ '--pc': color }}>
      {v.heading != null && v.gpsStatus === 'Moving' && <i className="gps-arrow" style={{ transform: `rotate(${v.heading}deg)` }} />}
      <span className="gps-pin-dot">🚌</span>
      <span className="gps-pin-label">{v.vehicleName}{v.gpsStatus === 'Moving' ? ` · ${num(v.speedKmh)} km/h` : ''}</span>
    </span>
  );
}
const StopPin = ({ s, color }) => <span className="gps-stop" style={{ '--rc': color }}>{s.stopOrder}</span>;
const SchoolPin = () => <span className="gps-school" title="School">🏫</span>;

function useRouteLayer(stops, setting, onlyRouteIds) {
  return useMemo(() => {
    const school = pos(setting, 'schoolLatitude', 'schoolLongitude');
    const byRoute = new Map();
    for (const s of stops ?? []) if (!onlyRouteIds || onlyRouteIds.includes(s.routeId)) byRoute.set(s.routeId, [...(byRoute.get(s.routeId) ?? []), s]);
    const markers = [], lines = [];
    for (const [routeId, list] of byRoute) {
      const color = routeColor(list[0].routeCode);
      const placed = list.filter((s) => pos(s)).sort((a, b) => a.stopOrder - b.stopOrder);
      placed.forEach((s) => markers.push({ id: `stop-${s.stopId}`, lat: Number(s.latitude), lng: Number(s.longitude), z: 3,
        title: `${s.routeCode} · ${s.stopOrder}. ${s.stopName}${s.morningTime ? ` · pickup ${fmtTime(s.morningTime)}` : ''}${s.eveningTime ? ` · drop ${fmtTime(s.eveningTime)}` : ''} · ${s.students} student(s)`,
        node: <StopPin s={s} color={color} /> }));
      const pts = placed.map((s) => pos(s));
      if (school) pts.push(school);
      lines.push({ id: `route-${routeId}`, points: pts, color, width: 4, opacity: 0.55, dash: '2 8' });
    }
    if (school) markers.push({ id: 'school', lat: school[0], lng: school[1], node: <SchoolPin />, z: 4, title: 'School' });
    return { markers, lines, school };
  }, [stops, setting, onlyRouteIds]);
}

/* ------------------------------------------------------------------------------------------------------ live */
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (deg) => (deg == null ? '—' : `${COMPASS[Math.round(Number(deg) / 45) % 8]} (${Math.round(Number(deg))}°)`);

/** Speedometer: 0 to max km/h, red above the speed limit. */
function Gauge({ speed, limit, max, live }) {
  const a = (v) => Math.PI * (1 - Math.min(Math.max(v, 0), max) / max);   // 0 = left, max = right
  const pt = (v, r) => [60 + r * Math.cos(a(v)), 62 - r * Math.sin(a(v))];
  const arc = (v1, v2, r) => { const [x1, y1] = pt(v1, r), [x2, y2] = pt(v2, r); return `M${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2}`; };
  const [nx, ny] = pt(speed ?? 0, 40);
  const over = speed != null && speed > limit;
  return (
    <svg viewBox="0 0 120 72" className="spd-gauge" role="img" aria-label={`${speed ?? 0} km/h`}>
      <path d={arc(0, limit, 48)} stroke="#16a34a" strokeWidth="9" fill="none" strokeLinecap="round" opacity=".85" />
      <path d={arc(limit, max, 48)} stroke="#dc2626" strokeWidth="9" fill="none" strokeLinecap="round" opacity=".85" />
      {[0, 20, 40, 60, 80, 100, 120].filter((t) => t <= max).map((t) => { const [x, y] = pt(t, 34); return <text key={t} x={x} y={y + 3} textAnchor="middle" className="spd-tick">{t}</text>; })}
      <line x1="60" y1="62" x2={nx} y2={ny} stroke={over ? '#dc2626' : live ? '#0f172a' : '#94a3b8'} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="60" cy="62" r="5" fill={over ? '#dc2626' : '#0f172a'} />
    </svg>
  );
}

/** Speed and position panel of the selected bus (on the map, like a navigation app). */
function SpeedPanel({ v, limit, near, radius, follow, setFollow, onClose, onHistory }) {
  const [trail, setTrail] = useState(null);
  useEffect(() => {
    let off = false;
    const get = () => api.get('/transport/gps/trail', { params: { vehicleId: v.vehicleId, date: isoDate(), session: 'All' } }).then((r) => { if (!off) setTrail(r.data); }).catch(() => { if (!off) setTrail([]); });
    get();
    const t = setInterval(get, 60000);
    return () => { off = true; clearInterval(t); };
  }, [v.vehicleId]);
  const live = v.gpsStatus === 'Moving' || v.gpsStatus === 'Stopped';
  const speed = live ? Math.round(Number(v.speedKmh ?? 0)) : null;
  const pts = (trail ?? []).filter((p) => p.speedKmh != null);
  const top = pts.reduce((m, p) => Math.max(m, Number(p.speedKmh)), 0);
  const overN = pts.filter((p) => Number(p.speedKmh) > limit).length;
  let km = 0; for (let i = 1; i < (trail ?? []).length; i++) km += metres([Number(trail[i - 1].latitude), Number(trail[i - 1].longitude)], [Number(trail[i].latitude), Number(trail[i].longitude)]);
  const recent = pts.slice(-40).map((p) => Number(p.speedKmh));
  const maxG = Math.max(80, Math.ceil((Math.max(limit, top, speed ?? 0) + 10) / 20) * 20);
  const spark = recent.length > 1 ? recent.map((s, i) => `${(i / (recent.length - 1)) * 100},${30 - (Math.min(s, maxG) / maxG) * 28}`).join(' ') : null;
  const p = pos(v);
  return (
    <div className={`osm-ctl spd ${speed != null && speed > limit ? 'over' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
      <header><b>🚌 {v.vehicleName}</b><span className="tp-plate">{v.registrationNo}</span><button type="button" className="spd-x" onClick={onClose} aria-label="Close">×</button></header>
      <div className="spd-main">
        <Gauge speed={speed} limit={limit} max={maxG} live={live} />
        <div className="spd-num"><b>{speed ?? '—'}</b><span>km/h</span></div>
      </div>
      <div className={`spd-state s-${v.gpsStatus.replace(' ', '')}`}>{speed != null && speed > limit ? `⚠ Over the ${limit} km/h limit` : v.gpsStatus === 'Moving' ? `Moving · heading ${compass(v.heading)}` : v.gpsStatus === 'Stopped' ? 'Stopped' : v.gpsStatus === 'Offline' ? `Offline · last position ${ago(v.ageSeconds)}` : 'No position received yet'}</div>
      {spark && <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="spd-spark" aria-label="Speed in the last positions"><line x1="0" x2="100" y1={30 - (limit / maxG) * 28} y2={30 - (limit / maxG) * 28} stroke="#dc2626" strokeDasharray="3 3" strokeWidth=".8" /><polyline points={spark} fill="none" stroke="#2563eb" strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></svg>}
      <dl className="spd-facts">
        <div><dt>Updated</dt><dd>{ago(v.ageSeconds)}</dd></div>
        <div><dt>Top today</dt><dd>{pts.length ? `${Math.round(top)} km/h` : '—'}</dd></div>
        <div><dt>Distance today</dt><dd>{trail ? `${(km / 1000).toFixed(1)} km` : '…'}</dd></div>
        <div><dt>Over limit today</dt><dd className={overN ? 'bad' : ''}>{trail ? `${overN} time${overN === 1 ? '' : 's'}` : '…'}</dd></div>
        <div className="wide"><dt>Where</dt><dd>{near ? (near.d <= radius ? `At ${near.name}` : `${(near.d / 1000).toFixed(1)} km from ${near.name}`) : '—'}</dd></div>
        <div className="wide"><dt>Driver</dt><dd>{v.substituteName ? `${v.substituteName} (for ${v.driverName})` : v.driverName ?? '—'}{(v.substituteContact ?? v.driverContact) ? ` · 📞 ${v.substituteContact ?? v.driverContact}` : ''}</dd></div>
      </dl>
      <div className="spd-acts">
        <button type="button" className={`btn small ${follow ? 'primary' : ''}`} onClick={() => setFollow(!follow)} aria-pressed={follow}>{follow ? '🎯 Following' : '🎯 Follow bus'}</button>
        {p && <a className="btn small" href={`https://www.google.com/maps?q=${p[0]},${p[1]}`} target="_blank" rel="noreferrer">Open in Google Maps</a>}
        <button type="button" className="btn small" onClick={onHistory}>Trip history</button>
      </div>
    </div>
  );
}

function Live({ data, reload, onHistory }) {
  const { rights: rightsOf } = useAuth();
  const canFix = !!rightsOf?.('TRANSPORT_LIVE_MAP')?.canEdit; // the office may correct today's pickup marks
  const alerts = useGpsAlerts();   // over speed / off route / trip not started (components/GpsAlerts.jsx)
  const offRoute = (id) => alerts.find((a) => a.vehicleId === id && a.alertType === 'OffRoute' && a.isOpen);
  const [selId, setSelId] = useState(null);
  const [fitKey, setFitKey] = useState('all');
  const [follow, setFollow] = useState(true);
  const [only, setOnly] = useState('');   // status filter from the tiles
  const allVehicles = data.vehicles ?? [];
  const vehicles = allVehicles.filter((v) => !only || (only === 'Over' ? v.overSpeed : v.gpsStatus === only));
  const sel = allVehicles.find((v) => v.vehicleId === selId);
  const layer = useRouteLayer(data.stops, data.setting, sel?.routeId ? [sel.routeId] : null);
  const radius = Number(data.setting?.stopRadiusM ?? 150);
  const counts = Object.fromEntries(['Moving', 'Stopped', 'Offline', 'No signal'].map((k) => [k, allVehicles.filter((v) => v.gpsStatus === k).length]));
  const overSpeed = allVehicles.filter((v) => v.overSpeed).length;
  const limit = Number(data.setting?.overSpeedKmh ?? 50);
  const select = (id) => { setSelId(id); setFollow(true); setFitKey(String(Date.now())); };
  const unplaced = (data.stops ?? []).filter((s) => !pos(s)).length;
  const near = (v) => {
    const p = pos(v);
    if (!p) return null;
    const own = (data.stops ?? []).filter((s) => s.routeId === v.routeId && pos(s));
    const all = [...own.map((s) => ({ name: s.stopName, d: metres(p, pos(s)) })), ...(layer.school ? [{ name: 'School', d: metres(p, layer.school) }] : [])].sort((a, b) => a.d - b.d);
    return all[0] ?? null;
  };
  const markers = [...layer.markers, ...vehicles.filter((v) => pos(v)).map((v) => ({
    id: `veh-${v.vehicleId}`, lat: Number(v.latitude), lng: Number(v.longitude), z: v.vehicleId === selId ? 9 : 6,
    title: `${v.vehicleName} (${v.registrationNo}) · ${v.gpsStatus} · ${ago(v.ageSeconds)}`, onClick: () => select(v.vehicleId),
    node: <VehiclePin v={v} selected={v.vehicleId === selId} />,
  }))];
  const fitPts = sel && pos(sel) ? [pos(sel)] : [...vehicles.map((v) => pos(v)), ...(data.stops ?? []).map((s) => pos(s)), layer.school].filter(Boolean);
  const center = layer.school ?? fitPts[0] ?? DEFAULT_CENTER;
  return (
    <>
      <div className="gps-tiles">
        {[['Moving', 'Moving', counts.Moving, '#16a34a'], ['Stopped', 'Stopped', counts.Stopped, '#d97706'], ['Offline', 'Offline', counts.Offline, '#64748b'], ['No signal', 'No signal yet', counts['No signal'], '#94a3b8'], ['Over', 'Over speed now', overSpeed, '#dc2626']].map(([k, l, v, c]) => (
          <button key={k} type="button" className={`gps-tile ${only === k ? 'on' : ''}`} style={{ '--t': c }} onClick={() => { setOnly(only === k ? '' : k); setFitKey(String(Date.now())); }}
            aria-pressed={only === k} title={only === k ? 'Show all vehicles' : `Show only: ${l}`}><b>{v}</b><span>{l}</span></button>
        ))}
        {only && <button type="button" className="link-btn" onClick={() => { setOnly(''); setFitKey(String(Date.now())); }}>Show all</button>}
        <span className="muted small gps-upd">Updated {fmtTime(String(data.now).slice(11, 16))} · every 10 s <button type="button" className="link-btn" onClick={reload}>Refresh</button></span>
      </div>
      <GpsAlertsPanel alerts={alerts} onPick={(a) => { setOnly(''); select(a.vehicleId); }} />
      {unplaced > 0 && <div className="card tp-note">📍 {unplaced} pickup point{unplaced === 1 ? ' has' : 's have'} no map location yet. Place them in GPS Setup → Pickup point locations.</div>}
      <div className="gps-layout">
        <div className="card gps-mapcard">
          <OsmMap center={center} zoom={13} markers={markers} lines={layer.lines} fit={fitPts} fitKey={`${fitKey}-${selId ?? 'all'}`} height={600}
            panTo={follow && sel ? pos(sel) : null} panKey={follow && sel ? `${sel.vehicleId}-${sel.recordedAt}` : 'none'}>
            {sel && <button type="button" className="osm-ctl gps-showall" onClick={() => { setSelId(null); setFitKey(String(Date.now())); }}>← Show all vehicles</button>}
            {sel && <SpeedPanel v={sel} limit={limit} near={near(sel)} radius={radius} follow={follow} setFollow={setFollow} onClose={() => { setSelId(null); setFitKey(String(Date.now())); }} onHistory={() => onHistory(sel.vehicleId)} />}
          </OsmMap>
        </div>
        <aside className="gps-side">
          {vehicles.map((v) => {
            const n = near(v);
            const [color, tone] = STATUS[v.gpsStatus] ?? STATUS.Offline;
            return (
              <article key={v.vehicleId} className={`card gps-veh ${v.vehicleId === selId ? 'on' : ''}`} style={{ '--pc': v.overSpeed || offRoute(v.vehicleId) ? '#dc2626' : color }}
                onClick={() => (v.vehicleId === selId ? (setSelId(null), setFitKey(String(Date.now()))) : select(v.vehicleId))}>
                <header>
                  <b>{v.vehicleName}</b> <span className="tp-plate">{v.registrationNo}</span>
                  {v.gpsSource && <span className="gps-src" title={v.gpsSource === 'Phone' ? "Position from the driver's phone" : 'Position from the GPS device'}>{v.gpsSource === 'Phone' ? '📱' : '📡'}</span>}
                  <span className={`status ${v.overSpeed ? 's-bad' : tone}`}>{v.overSpeed ? `Over speed ${num(v.speedKmh)} km/h` : v.gpsStatus}</span>
                </header>
                {offRoute(v.vehicleId) && <div className="ga-badge">🧭 Off route: {Number(offRoute(v.vehicleId).maxDistanceM)} m from the route line</div>}
                {v.tripId && <div className="gps-trip">📱 Phone trip by <b>{v.tripDriverName}</b> ({v.tripSession}) since {fmtTime(String(v.tripStartedAt).slice(11, 16))}</div>}
                {v.tripId && v.vehicleId === selId && <div className="gps-board" onClick={(e) => e.stopPropagation()}><BoardingList tripId={v.tripId} session={v.tripSession} office canMark={canFix} poll={20000} /></div>}
                {v.routeCode ? <div className="small"><span className="tp-route" style={{ '--rc': routeColor(v.routeCode) }}><b>{v.routeCode}</b><span>{v.routeName}</span></span></div> : <div className="muted small">Not on a route</div>}
                <div className="muted small">
                  {v.gpsStatus === 'No signal' ? (v.gpsTrackingId ? `Tracking ID ${v.gpsTrackingId}: no position received yet` : 'No GPS tracking ID') : <>
                    {v.gpsStatus === 'Moving' && <>{num(v.speedKmh)} km/h · </>}last position {ago(v.ageSeconds)}{n ? ` · ${n.d <= radius ? `at ${n.name}` : `${num(n.d / 1000, 1)} km from ${n.name}`}` : ''}
                  </>}
                </div>
                {v.vehicleId === selId && (
                  <div className="gps-detail">
                    <span>🧑‍✈️ {v.substituteName ? <><b>{v.substituteName}</b> (for {v.driverName}){v.substituteContact ? ` · 📞 ${v.substituteContact}` : ''}</> : <><b>{v.driverName ?? '—'}</b>{v.driverContact ? ` · 📞 ${v.driverContact}` : ''}</>}</span>
                    {v.routeCode && <span>🎒 {v.students} student{v.students === 1 ? '' : 's'} · ☀ {v.morningDeparture ? `${fmtTime(v.morningDeparture)}–${fmtTime(v.morningArrival)}` : '—'} · ☾ {v.eveningDeparture ? `${fmtTime(v.eveningDeparture)}–${fmtTime(v.eveningArrival)}` : '—'}</span>}
                    {v.recordedAt && <span>🕒 {fmtDateTime(v.recordedAt)} · {v.pointsToday} position{v.pointsToday === 1 ? '' : 's'} today</span>}
                    <button type="button" className="btn small" onClick={(e) => { e.stopPropagation(); onHistory(v.vehicleId); }}>Trip history</button>
                  </div>
                )}
              </article>
            );
          })}
          {!vehicles.length && <div className="card muted center">{only ? 'No vehicle in this status now.' : 'No active vehicles.'}</div>}
        </aside>
      </div>
    </>
  );
}

/* --------------------------------------------------------------------------------------------------- history */
function History({ data, vehicleId: initial }) {
  const vehicles = data.vehicles ?? [];
  const [vehicleId, setVehicleId] = useState(String(initial ?? vehicles.find((v) => v.pointsToday > 0)?.vehicleId ?? vehicles[0]?.vehicleId ?? ''));
  const [date, setDate] = useState(isoDate());
  const [session, setSession] = useState('Morning');
  const [pts, setPts] = useState(null);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef(null);
  const v = vehicles.find((x) => String(x.vehicleId) === vehicleId);
  const limit = Number(data.setting?.overSpeedKmh ?? 50), radius = Number(data.setting?.stopRadiusM ?? 150);
  useEffect(() => {
    if (!vehicleId) return;
    setPts(null); setError(''); setI(0); setPlaying(false);
    api.get('/transport/gps/trail', { params: { vehicleId, date, session } }).then((r) => setPts(r.data)).catch((e) => { setError(errorText(e)); setPts([]); });
  }, [vehicleId, date, session]);
  useEffect(() => {
    if (!playing) return undefined;
    timer.current = setInterval(() => setI((x) => { if (x >= (pts?.length ?? 1) - 1) { setPlaying(false); return x; } return x + 1; }), 120);
    return () => clearInterval(timer.current);
  }, [playing, pts]);
  const layer = useRouteLayer(data.stops, data.setting, v?.routeId ? [v.routeId] : []);
  const list = pts ?? [];
  const line = list.map((p) => [Number(p.latitude), Number(p.longitude)]);
  const stats = useMemo(() => {
    let dist = 0, max = 0, over = 0, movingSum = 0, movingN = 0;
    for (let k = 1; k < line.length; k++) dist += metres(line[k - 1], line[k]);
    for (const p of list) { const s = Number(p.speedKmh ?? 0); max = Math.max(max, s); if (s > limit) over++; if (s >= 3) { movingSum += s; movingN++; } }
    const mins = list.length > 1 ? (new Date(list[list.length - 1].recordedAt) - new Date(list[0].recordedAt)) / 60000 : 0;
    return { dist, max, over, avg: movingN ? movingSum / movingN : 0, mins };
  }, [pts]); // eslint-disable-line react-hooks/exhaustive-deps
  // the first time the vehicle came within the arrival distance of each pickup point, against the planned time
  const arrivals = useMemo(() => {
    const stops = (data.stops ?? []).filter((s) => s.routeId === v?.routeId && pos(s)).sort((a, b) => a.stopOrder - b.stopOrder);
    return stops.map((s) => {
      const hit = list.find((p) => metres([Number(p.latitude), Number(p.longitude)], pos(s)) <= radius);
      const planned = session === 'Evening' ? s.eveningTime : s.morningTime;
      const diff = hit && planned ? toMin(timeOf(hit.recordedAt)) - toMin(planned) : null;
      return { s, hit, planned, diff };
    });
  }, [pts, v?.routeId, session]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = list[i];
  const color = routeColor(v?.routeCode ?? '');
  const markers = [...layer.markers,
    ...(line.length ? [{ id: 'start', lat: line[0][0], lng: line[0][1], node: <span className="gps-end s">Start</span>, z: 5 },
      { id: 'end', lat: line[line.length - 1][0], lng: line[line.length - 1][1], node: <span className="gps-end e">End</span>, z: 5 }] : []),
    ...list.filter((p) => Number(p.speedKmh ?? 0) > limit).map((p, k) => ({ id: `ov-${k}`, lat: Number(p.latitude), lng: Number(p.longitude), z: 4, node: <span className="gps-over" />, title: `${num(p.speedKmh)} km/h at ${fmtTime(timeOf(p.recordedAt))}` })),
    ...(cur ? [{ id: 'cur', lat: Number(cur.latitude), lng: Number(cur.longitude), z: 9, node: <VehiclePin v={{ vehicleName: fmtTime(timeOf(cur.recordedAt)), heading: cur.heading, gpsStatus: Number(cur.speedKmh) >= 3 ? 'Moving' : 'Stopped', speedKmh: cur.speedKmh, overSpeed: Number(cur.speedKmh) > limit }} selected /> }] : [])];
  return (
    <>
      <div className="page-head">
        <label className="hostel-filter">Vehicle<select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>{vehicles.map((x) => <option key={x.vehicleId} value={x.vehicleId}>{x.vehicleName} ({x.registrationNo})</option>)}</select></label>
        <label className="hostel-filter">Date<DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <div className="bed-legend">{[['Morning', '☀ Morning'], ['Evening', '☾ Evening'], ['All', 'All day']].map(([k, l]) => <button key={k} type="button" className={`chip ${session === k ? 'on' : ''}`} onClick={() => setSession(k)}>{l}</button>)}</div>
      </div>
      <Flash error={error} />
      <div className="gps-tiles">
        {[['Distance', `${num(stats.dist / 1000, 1)} km`, '#2563eb'], ['Time', stats.mins ? `${Math.floor(stats.mins / 60) ? `${Math.floor(stats.mins / 60)} h ` : ''}${Math.round(stats.mins % 60)} min` : '—', '#7c3aed'],
          ['Top speed', `${num(stats.max)} km/h`, stats.max > limit ? '#dc2626' : '#16a34a'], ['Average moving speed', `${num(stats.avg)} km/h`, '#0891b2'], [`Above ${limit} km/h`, `${stats.over} point${stats.over === 1 ? '' : 's'}`, stats.over ? '#dc2626' : '#16a34a']].map(([l, val, c]) => (
          <div key={l} className="gps-tile" style={{ '--t': c }}><b>{pts ? val : '…'}</b><span>{l}</span></div>
        ))}
      </div>
      <div className="gps-layout">
        <div className="card gps-mapcard">
          <OsmMap center={layer.school ?? line[0] ?? DEFAULT_CENTER} zoom={13} markers={markers} lines={[...layer.lines, { id: 'trail', points: line, color, width: 5, opacity: 0.9 }]}
            fit={line.length ? line : layer.markers.map((m) => [m.lat, m.lng])} fitKey={`${vehicleId}-${date}-${session}-${list.length}`} height={500} />
          {list.length > 0 && (
            <div className="gps-play">
              <button type="button" className="btn small primary" onClick={() => { if (i >= list.length - 1) setI(0); setPlaying((p) => !p); }}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
              <input type="range" min={0} max={list.length - 1} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} aria-label="Trip time" />
              <span className="small"><b>{fmtTime(timeOf(cur?.recordedAt))}</b> · {num(cur?.speedKmh)} km/h</span>
            </div>
          )}
          {pts && !list.length && <div className="muted center" style={{ padding: 12 }}>No positions for this vehicle in this session.</div>}
        </div>
        <aside className="gps-side">
          <section className="card gps-arr">
            <b>📍 Pickup points reached</b>
            {!v?.routeId && <div className="muted small">The vehicle is not on a route.</div>}
            {arrivals.map(({ s, hit, planned, diff }) => (
              <div key={s.stopId} className="gps-arr-row">
                <span className="gps-stop" style={{ '--rc': color }}>{s.stopOrder}</span>
                <span className="gps-arr-name"><b>{s.stopName}</b><small>{planned ? `Planned ${fmtTime(planned)}` : 'No planned time'}</small></span>
                {hit ? <span className={`status ${diff == null ? 's-info' : diff > 5 ? 's-bad' : diff < -5 ? 's-info' : 's-ok'}`}>{fmtTime(timeOf(hit.recordedAt))}{diff != null ? (Math.abs(diff) <= 5 ? ' · on time' : diff > 0 ? ` · ${diff} min late` : ` · ${-diff} min early`) : ''}</span>
                  : <span className="status s-done">Not reached</span>}
              </div>
            ))}
            {v?.routeId && !arrivals.length && <div className="muted small">The pickup points of this route have no map location.</div>}
            <p className="muted small">Reached = within {radius} m of the point (GPS Setup).</p>
          </section>
        </aside>
      </div>
    </>
  );
}

export function LiveTracking() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('live');
  const [histVehicle, setHistVehicle] = useState(null);
  const load = useCallback(() => api.get('/transport/gps/live').then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Live Vehicle Tracking" text="Where every school vehicle is now, with its route, driver and speed. Trip history plays back a run and shows when each pickup point was reached."
        art={<BusArt size={110} color="#16a34a" />} />
      <div className="bed-legend">
        <button type="button" className={`chip ${tab === 'live' ? 'on' : ''}`} onClick={() => setTab('live')}>🛰️ Live map</button>
        <button type="button" className={`chip ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>🕘 Trip history</button>
      </div>
      <Flash error={error} />
      {!data ? <div className="card muted center">Loading…</div>
        : tab === 'live' ? <Live data={data} reload={load} onHistory={(id) => { setHistVehicle(id); setTab('history'); }} /> : <History data={data} vehicleId={histVehicle} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------------- setup */
function KeyDrawer({ issued, onClose }) {
  const endpoint = `${window.location.origin}/api/gps/ping`;
  const sample = JSON.stringify({ schoolCode: issued.schoolCode, trackingId: issued.trackingId, points: [{ lat: 11.0168, lng: 76.9558, speedKmh: 32.5, heading: 90, time: '2026-11-28T07:05:00+05:30' }] }, null, 2);
  const [copied, setCopied] = useState('');
  const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => setCopied(''));
  return (
    <Drawer kicker="GPS Setup" title={`Device key for ${issued.vehicleName}`} onClose={onClose} wide
      footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>I have saved the key</button></>}>
      <div className="gps-key-warn">🔐 Copy this key now and put it in the vehicle's GPS device (or give it to the GPS vendor). It is <b>shown only once</b>; the school keeps only a fingerprint of it. Treat it like a password.</div>
      <div className="gps-key"><code>{issued.key}</code><button type="button" className="btn small" onClick={() => copy(issued.key, 'key')}>{copied === 'key' ? 'Copied ✓' : 'Copy key'}</button></div>
      <section className="vis-sec">
        <h4><span>1</span> Where the device sends positions</h4>
        <div className="gps-kv"><span>Address</span><code>POST {endpoint}</code></div>
        <div className="gps-kv"><span>Header</span><code>X-Device-Key: (the key above)</code></div>
        <div className="gps-kv"><span>School code</span><code>{issued.schoolCode}</code></div>
        <div className="gps-kv"><span>Tracking ID</span><code>{issued.trackingId}</code></div>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> Body (JSON) <button type="button" className="link-btn" onClick={() => copy(sample, 'sample')}>{copied === 'sample' ? 'Copied ✓' : 'Copy'}</button></h4>
        <pre className="gps-pre">{sample}</pre>
        <p className="muted small">Send every 5–15 seconds while the vehicle runs; up to 100 points at a time (for example after the network was down). A single point can also be sent as lat, lng, speedKmh, heading, time at the top level. time is ISO 8601 with the time zone; without it the server time is used.</p>
      </section>
    </Drawer>
  );
}

function Devices({ devices, canEdit, reload }) {
  const [issued, setIssued] = useState(null);
  async function issue(d) {
    if (d.keyStatus === 'Active' && !(await confirm({ title: `Make a new key for ${d.vehicleName}?`, text: 'The current key stops working at once; the device must get the new key.', confirmText: 'Make new key', danger: true }))) return;
    try { const { data } = await api.post(`/transport/gps/setup/devices/${d.vehicleId}/key`); setIssued({ ...data, vehicleName: d.vehicleName, trackingId: d.gpsTrackingId }); reload(); }
    catch (e) { saved(errorText(e), 'Could not make the key'); }
  }
  async function revoke(d) {
    if (!(await confirm({ title: `Revoke the device key of ${d.vehicleName}?`, text: 'The device can no longer send positions until a new key is made.', confirmText: 'Revoke', danger: true }))) return;
    try { const { data } = await api.post(`/transport/gps/setup/devices/${d.vehicleId}/revoke`); saved(data.message); reload(); } catch (e) { saved(errorText(e), 'Could not revoke'); }
  }
  return (
    <>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Vehicle</th><th>GPS tracking ID</th><th>Device key</th><th>Last data received</th><th className="right">Requests</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.vehicleId} className={d.vehicleActive ? '' : 'muted'}>
                <td><b>{d.vehicleName}</b><div><span className="tp-plate">{d.registrationNo}</span></div></td>
                <td>{d.gpsTrackingId ? <code>{d.gpsTrackingId}</code> : <span className="muted small">Not set (Vehicles)</span>}</td>
                <td><span className={`status ${d.keyStatus === 'Active' ? 's-ok' : d.keyStatus === 'Revoked' ? 's-bad' : 's-done'}`}>{d.keyStatus}</span>
                  {d.keyHint && <span className="muted small"> …{d.keyHint}</span>}
                  {d.issuedDateTime && <div className="muted small">{d.keyStatus === 'Revoked' ? `Revoked ${fmtDateTime(d.revokedDateTime)}` : `Made ${fmtDateTime(d.issuedDateTime)}${d.issuedByName ? ` by ${d.issuedByName}` : ''}`}</div>}</td>
                <td>{d.lastPingDateTime ? fmtDateTime(d.lastPingDateTime) : <span className="muted">—</span>}</td>
                <td className="right">{num(d.pings)}</td>
                {canEdit && <td className="right nowrap">
                  {d.vehicleActive && <button type="button" className="btn small" onClick={() => issue(d)} disabled={!d.gpsTrackingId} title={d.gpsTrackingId ? '' : 'Set the GPS tracking ID in Vehicles first'}>{d.keyStatus === 'Active' ? 'New key' : 'Make key'}</button>}
                  {d.keyStatus === 'Active' && <button type="button" className="btn small danger" onClick={() => revoke(d)}>Revoke</button>}
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Each vehicle's device has its own key. If a key is lost or a device is removed, revoke it or make a new one. Positions are kept for 90 days.</p>
      {issued && <KeyDrawer issued={issued} onClose={() => setIssued(null)} />}
    </>
  );
}

function StopPlaces({ data, canEdit, reload }) {
  const routes = [...new Map((data.stops ?? []).map((s) => [s.routeId, s])).values()];
  const [routeId, setRouteId] = useState(routes[0]?.routeId ?? null);
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const layer = useRouteLayer(data.stops, data.setting, routeId ? [routeId] : null);
  const stops = (data.stops ?? []).filter((s) => s.routeId === routeId).sort((a, b) => a.stopOrder - b.stopOrder);
  async function place(stop, lat, lng) {
    setBusy(true);
    try { const { data: r } = await api.post(`/transport/gps/setup/stops/${stop.stopId}`, { latitude: lat == null ? null : Number(lat.toFixed(6)), longitude: lng == null ? null : Number(lng.toFixed(6)) }); saved(r.message); setPick(null); reload(); }
    catch (e) { saved(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }
  const fit = [...stops.map((s) => pos(s)), layer.school].filter(Boolean);
  return (
    <>
      <div className="bed-legend">{routes.map((r) => <button key={r.routeId} type="button" className={`chip ${routeId === r.routeId ? 'on' : ''}`} onClick={() => { setRouteId(r.routeId); setPick(null); }}>{r.routeCode} · {r.routeName}</button>)}</div>
      <div className="gps-layout">
        <div className="card gps-mapcard">
          <OsmMap center={layer.school ?? fit[0] ?? DEFAULT_CENTER} zoom={13} markers={layer.markers} lines={layer.lines} fit={fit} fitKey={`stops-${routeId}`} height={520}
            crosshair={!!pick} onMapClick={pick && canEdit && !busy ? (lat, lng) => place(pick, lat, lng) : undefined}>
            {pick && <div className="osm-ctl gps-hint">Click the map where <b>{pick.stopName}</b> is. <button type="button" className="link-btn" onClick={() => setPick(null)}>Cancel</button></div>}
          </OsmMap>
        </div>
        <aside className="gps-side">
          {stops.map((s) => (
            <article key={s.stopId} className={`card gps-veh ${pick?.stopId === s.stopId ? 'on' : ''}`} style={{ '--pc': routeColor(s.routeCode) }}>
              <header><span className="gps-stop" style={{ '--rc': routeColor(s.routeCode) }}>{s.stopOrder}</span><b>{s.stopName}</b>{pos(s) ? <span className="status s-ok">On map</span> : <span className="status s-warn">Not placed</span>}</header>
              {s.landmark && <div className="muted small">{s.landmark}</div>}
              {pos(s) && <div className="muted small">{Number(s.latitude).toFixed(5)}, {Number(s.longitude).toFixed(5)}</div>}
              {canEdit && <div className="tc-acts">
                <button type="button" className={`btn small ${pick?.stopId === s.stopId ? 'primary' : ''}`} onClick={() => setPick(pick?.stopId === s.stopId ? null : s)}>{pos(s) ? 'Move on map' : 'Place on map'}</button>
                {pos(s) && <DeleteBtn label="Remove from map" onClick={() => place(s, null, null)} disabled={busy} />}
              </div>}
            </article>
          ))}
          {!stops.length && <div className="card muted center">No pickup points. Add them in Pickup / Drop Points.</div>}
        </aside>
      </div>
    </>
  );
}

function SchoolAndAlerts({ data, canEdit, reload }) {
  const s = data.setting ?? {};
  const [f, setF] = useState({ schoolLatitude: s.schoolLatitude ?? null, schoolLongitude: s.schoolLongitude ?? null, overSpeedKmh: s.overSpeedKmh ?? 50, offlineMinutes: s.offlineMinutes ?? 5, stopRadiusM: s.stopRadiusM ?? 150 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const school = f.schoolLatitude != null ? [Number(f.schoolLatitude), Number(f.schoolLongitude)] : null;
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data: r } = await api.post('/transport/gps/setup/settings', { ...f, overSpeedKmh: Number(f.overSpeedKmh), offlineMinutes: Number(f.offlineMinutes), stopRadiusM: Number(f.stopRadiusM) }); saved(r.message); reload(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  const fit = [school, ...(data.stops ?? []).map((x) => pos(x))].filter(Boolean);
  return (
    <form onSubmit={submit} className="gps-layout">
      <div className="card gps-mapcard">
        <OsmMap center={school ?? fit[0] ?? DEFAULT_CENTER} zoom={14} crosshair={canEdit} fit={fit} fitKey="school"
          markers={school ? [{ id: 'school', lat: school[0], lng: school[1], node: <SchoolPin />, z: 5 }] : []}
          onMapClick={canEdit ? (lat, lng) => setF((x) => ({ ...x, schoolLatitude: Number(lat.toFixed(6)), schoolLongitude: Number(lng.toFixed(6)) })) : undefined} height={460}>
          {canEdit && <div className="osm-ctl gps-hint">Click the map at the school gate to set the school location.</div>}
        </OsmMap>
      </div>
      <aside className="gps-side">
        <section className="card gps-form">
          <Flash error={error} />
          <b>🏫 School location</b>
          <div className="muted small">{school ? `${school[0].toFixed(5)}, ${school[1].toFixed(5)}` : 'Not set: click the map.'}</div>
          <label>Speed limit (km/h)<input type="number" min={10} max={150} value={f.overSpeedKmh} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, overSpeedKmh: e.target.value }))} /><small className="muted">Faster positions are shown in red.</small></label>
          <label>Offline after (minutes)<input type="number" min={1} max={120} value={f.offlineMinutes} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, offlineMinutes: e.target.value }))} /><small className="muted">No position for this long = Offline.</small></label>
          <label>Arrival distance (metres)<input type="number" min={20} max={2000} value={f.stopRadiusM} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, stopRadiusM: e.target.value }))} /><small className="muted">Within this distance a pickup point counts as reached.</small></label>
          {canEdit && <button className="btn primary" disabled={busy}>Save settings</button>}
        </section>
        <AlertLimits canEdit={canEdit} />
      </aside>
    </form>
  );
}

/** Off-route distance and "trip not started" time (43_TransportGpsAlerts.sql). Saved on their own. */
function AlertLimits({ canEdit }) {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/transport/gps/alert-settings').then((r) => setF(r.data ?? { routeDeviationM: 500, notStartedMinutes: 10 })).catch((e) => setError(errorText(e))); }, []);
  async function save() {
    setBusy(true); setError('');
    try { const { data: r } = await api.post('/transport/gps/alert-settings', { routeDeviationM: Number(f.routeDeviationM), notStartedMinutes: Number(f.notStartedMinutes) }); saved(r.message); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <section className="card gps-form">
      <Flash error={error} />
      <b>🔔 Alerts to the transport office</b>
      {!f ? <div className="muted small">Loading…</div> : <>
        <label>Off route after (metres)<input type="number" min={100} max={5000} value={f.routeDeviationM} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, routeDeviationM: e.target.value }))} /><small className="muted">3 positions in a row this far from the route line = Off route.</small></label>
        <label>“Trip not started” after (minutes)<input type="number" min={0} max={120} value={f.notStartedMinutes} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, notStartedMinutes: e.target.value }))} /><small className="muted">Minutes after departure time, for drivers who have a phone login.</small></label>
        <div className="muted small">Over speed uses the speed limit above.</div>
        {canEdit && <button type="button" className="btn primary" disabled={busy} onClick={save}>Save alert settings</button>}
      </>}
    </section>
  );
}

export function GpsSetup({ rights }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('devices');
  const load = useCallback(() => api.get('/transport/gps/setup').then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const canEdit = !!rights?.canEdit;
  const keys = (data?.devices ?? []).filter((d) => d.keyStatus === 'Active').length;
  const placed = (data?.stops ?? []).filter((s) => pos(s)).length;
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="GPS Setup" text="Give each vehicle's GPS device its own key, place the pickup points and the school on the map, and set the speed limit and offline time."
        art={<span className="tc-pump" aria-hidden="true">🛰️</span>}>
        {data && <div className="hb-stats"><span><b>{keys}</b>/{data.devices.length} vehicles with a key</span><span><b>{placed}</b>/{data.stops.length} points on the map</span></div>}
      </HostelBanner>
      <div className="bed-legend">
        {[['devices', '🔐 Device keys'], ['phones', '📱 Driver phones'], ['stops', '📍 Pickup point locations'], ['school', '🏫 School & alerts']].map(([k, l]) => <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <Flash error={error} />
      {!data ? <div className="card muted center">Loading…</div>
        : tab === 'devices' ? <Devices devices={data.devices} canEdit={canEdit} reload={load} />
          : tab === 'phones' ? <DriverPhones canEdit={canEdit} />
          : tab === 'stops' ? <StopPlaces data={data} canEdit={canEdit} reload={load} />
            : <SchoolAndAlerts key={data.setting?.modifiedDateTime ?? 'new'} data={data} canEdit={canEdit} reload={load} />}
    </div>
  );
}
