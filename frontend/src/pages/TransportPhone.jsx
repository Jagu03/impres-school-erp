import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDateTime, fmtTime, isoDate } from '../format.js';
import { metres } from '../components/OsmMap.jsx';
import { BusArt, routeColor } from './Transport.jsx';
import { MyReports, ReportProblem } from './TransportIncident.jsx';
import { BoardingList } from '../components/TripBoarding.jsx';

/*
 * GPS from the driver's phone (backend: Controllers/TransportPhoneControllers.cs, database/School/20_TransportPhone.sql).
 *   MyTrip       - the driver's screen: today's runs, Start trip / End trip; while a trip runs the phone's position is sent
 *                  every 10 seconds (kept and sent later when the network is down), and the screen is kept awake
 *   DriverPhones - GPS Setup tab: Driver logins (create, activate, reset password) and the phone trips of a day
 * The browser shares the location only on https (or localhost) and only while this page is open.
 */

const SEND_EVERY = 10000;
const QUEUE_MAX = 360;   // about an hour of positions while the network is down
const hm = (v) => String(v ?? '').slice(0, 5);
const nowHm = (iso) => String(iso ?? '').slice(11, 16);
const ago = (ms) => (ms == null ? '—' : ms < 60000 ? `${Math.round(ms / 1000)} s ago` : `${Math.round(ms / 60000)} min ago`);

/** Watches the phone's position while a trip runs and sends it to the server. */
function useTracker(tripId, onNoTrip) {
  const [st, setSt] = useState({ gps: 'waiting', accuracy: null, speed: null, sent: 0, lastSent: null, queued: 0, wake: false, error: '' });
  const latest = useRef(null), queue = useRef([]), lastQueued = useRef(0), wake = useRef(null), busy = useRef(false);
  const patch = (p) => setSt((s) => ({ ...s, ...p }));

  const flush = useCallback(async () => {
    if (busy.current || !queue.current.length) return;
    busy.current = true;
    try {
      while (queue.current.length) {
        const batch = queue.current.slice(0, 20);
        await api.post('/transport/my-trip/ping', { points: batch });
        queue.current.splice(0, batch.length);
        setSt((s) => ({ ...s, sent: s.sent + batch.length, lastSent: Date.now(), queued: queue.current.length, error: '' }));
      }
    } catch (e) {
      if (e?.response?.status === 409) { queue.current = []; onNoTrip?.(); }
      else patch({ queued: queue.current.length, error: e?.response ? errorText(e) : 'No network: positions are kept and sent when the network is back.' });
    } finally { busy.current = false; }
  }, [onNoTrip]);

  useEffect(() => {
    if (!tripId) return undefined;
    if (!window.isSecureContext || !navigator.geolocation) { patch({ gps: 'insecure' }); return undefined; }
    const watch = navigator.geolocation.watchPosition(
      (p) => { latest.current = p; patch({ gps: 'ok', accuracy: Math.round(p.coords.accuracy), speed: p.coords.speed != null ? Math.round(p.coords.speed * 3.6) : null }); },
      (e) => patch({ gps: e.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    const tick = setInterval(() => {
      const p = latest.current;
      if (p && p.timestamp !== lastQueued.current) {
        lastQueued.current = p.timestamp;
        const c = p.coords;
        queue.current.push({ lat: c.latitude, lng: c.longitude, speedKmh: c.speed != null ? c.speed * 3.6 : null, heading: Number.isFinite(c.heading) ? c.heading : null, accuracyM: c.accuracy, time: new Date(p.timestamp).toISOString() });
        if (queue.current.length > QUEUE_MAX) queue.current.splice(0, queue.current.length - QUEUE_MAX);
      }
      flush();
    }, SEND_EVERY);
    // keep the screen on while the trip runs (where the browser allows it)
    const lock = async () => { try { if (navigator.wakeLock && document.visibilityState === 'visible') { wake.current = await navigator.wakeLock.request('screen'); patch({ wake: true }); wake.current.addEventListener('release', () => patch({ wake: false })); } } catch { patch({ wake: false }); } };
    const onVis = () => { if (document.visibilityState === 'visible') { lock(); flush(); } };
    lock();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', flush);
    return () => {
      navigator.geolocation.clearWatch(watch); clearInterval(tick);
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', flush);
      wake.current?.release?.().catch(() => {}); wake.current = null;
    };
  }, [tripId, flush]);

  return { ...st, latest: latest.current, flushNow: flush };
}

/** The attendant riding this run today (their own, or the substitute when they are on leave). */
const CrewLine = ({ c }) => (c ? (
  <div className="mt-crew">🧑‍🤝‍🧑 Attendant: <b>{c.onLeave ? (c.substituteName ?? 'none today') : c.attendantName}</b>
    {c.onLeave && c.substituteName ? <span className="muted small"> (for {c.attendantName})</span> : ''}
    {(c.onLeave ? c.substituteContact : c.attendantContact) && <a href={`tel:${c.onLeave ? c.substituteContact : c.attendantContact}`} className="mt-call">📞 Call</a>}
  </div>
) : null);

function RunCard({ r, now, onStart, busy, crew, onStarted }) {
  const t = nowHm(now);
  const canStart = t >= hm(r.startFrom) && t <= hm(r.startUntil);
  const [kids, setKids] = useState(false);   // pickups marked before Start trip start the trip (components/TripBoarding.jsx)
  return (
    <article className="card mt-run" style={{ '--rc': routeColor(r.routeCode) }}>
      <header>
        <span className="mt-sess">{r.session === 'Morning' ? '☀ Morning' : '☾ Evening'}</span>
        <span className="tp-route" style={{ '--rc': routeColor(r.routeCode) }}><b>{r.routeCode}</b><span>{r.routeName}</span></span>
      </header>
      <div className="mt-veh"><BusArt type={r.vehicleType} size={70} /><div><b>{r.vehicleName}</b><span className="tp-plate">{r.registrationNo}</span></div></div>
      <div className="mt-times"><b>{fmtTime(r.departure)}</b> → <b>{fmtTime(r.arrival)}</b> · {r.students} student{r.students === 1 ? '' : 's'}</div>
      {r.coveringForName && <div className="mt-cover">🔁 You are covering for <b>{r.coveringForName}</b> today</div>}
      <CrewLine c={crew} />
      {r.tripsToday > 0 && <div className="muted small">Trip done today{r.lastEndedAt ? ` (ended ${fmtTime(String(r.lastEndedAt).slice(11, 16))})` : ''}.</div>}
      <button type="button" className="btn primary mt-big" disabled={!canStart || busy} onClick={() => onStart(r)}>
        {canStart ? (r.tripsToday > 0 ? '▶ Start again' : '▶ Start trip') : t < hm(r.startFrom) ? `Starts from ${fmtTime(r.startFrom)}` : 'Run is over'}
      </button>
      {canStart && r.students > 0 && (
        <button type="button" className="btn mt-kids" onClick={() => setKids(!kids)} aria-expanded={kids}>
          🧒 {kids ? 'Hide students' : `Mark pickups (${r.students})`}
        </button>
      )}
      {canStart && kids && <>
        <div className="mt-note">Marking a student starts the trip by itself, so the pickup is recorded and the bus is tracked.</div>
        <BoardingList run={{ assignmentId: r.assignmentId }} session={r.session} canMark onStarted={onStarted} />
      </>}
    </article>
  );
}

/* --------------------------------------------------------------------- location permission: find out why, show the steps */
/** Which phone and browser this is (only to show the right settings steps). */
function phoneInfo() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inApp = /WhatsApp|FBAN|FBAV|Instagram|Line\/|Telegram|GSA\//i.test(ua) || (!ios && /; wv\)/.test(ua));
  const browser = inApp ? 'in-app' : ios ? (/CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : 'Safari')
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : 'browser';
  const samsung = /SM-|Samsung/i.test(ua);
  return { ios, android: /Android/i.test(ua), inApp, browser, samsung, label: `${ios ? 'iPhone' : samsung ? 'Samsung' : /Android/i.test(ua) ? 'Android' : 'Computer'} · ${inApp ? 'app browser (WhatsApp / other app)' : browser}` };
}

/**
 * Asks for one position. Result: { ok, coords } or { ok: false, kind } where kind is
 * insecure | inapp | site (this site is blocked in the browser) | app (the browser app may not use location) | off (no GPS / location off) | slow.
 */
async function askLocation() {
  const info = phoneInfo();
  if (!window.isSecureContext || !navigator.geolocation) return { ok: false, kind: 'insecure', info };
  const before = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state).catch(() => null) ?? null;
  if (before === 'denied') return { ok: false, kind: info.inApp ? 'inapp' : 'site', info };
  const t0 = Date.now();
  return new Promise((done) => navigator.geolocation.getCurrentPosition(
    (p) => done({ ok: true, coords: p.coords, info }),
    (e) => {
      // refused at once without a question on screen = the phone does not let the browser use location
      const fast = Date.now() - t0 < 1500;
      const kind = e.code === 1 ? (info.inApp ? 'inapp' : fast && before !== 'denied' ? 'app' : 'site') : e.code === 2 ? 'off' : 'slow';
      done({ ok: false, kind, info });
    },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
}

/** The settings steps for this phone and browser. */
function locationSteps(kind, info) {
  const b = info.browser;
  if (kind === 'insecure') return ['Location works only on an https:// address. Ask the school office for the https link.'];
  if (kind === 'inapp') return [
    'This link is open inside WhatsApp (or another app), which blocks location.',
    info.ios ? 'Tap the share icon or ⋯ and choose "Open in Safari" (or copy the link and paste it in Safari / Chrome).' : 'Tap ⋮ (top right) and choose "Open in Chrome" (or copy the link and paste it in Chrome).',
    'Sign in there and press Start trip again.',
  ];
  if (kind === 'off') return [
    info.ios ? 'Open Settings → Privacy & Security → Location Services and turn it ON.' : 'Swipe down from the top of the screen and turn ON Location.',
    'Go outside or near a window for a better GPS signal, then press Try again.',
  ];
  if (kind === 'slow') return ['The GPS signal is weak. Go outside or near a window, make sure Location is ON, then press Try again.'];
  const appSteps = info.ios
    ? (b === 'Safari'
      ? ['Open Settings → Privacy & Security → Location Services: turn it ON.', 'In the same list tap "Safari Websites" → choose "While Using the App" and turn ON "Precise Location".']
      : ['Open Settings → Privacy & Security → Location Services: turn it ON.', `In the same list tap "${b}" → choose "While Using the App" and turn ON "Precise Location".`])
    : b === 'Samsung Internet'
      ? ['Open Settings → Apps → Samsung Internet → Permissions → Location → "Allow only while using the app".', 'Also check Settings → Location is ON.']
      : [`Open Settings → Apps → ${b} → Permissions → Location → "Allow only while using the app" and turn ON "Use precise location".`, 'Also check that Location is ON (swipe down from the top).'];
  const siteSteps = info.ios
    ? (b === 'Safari'
      ? ['In Safari tap "aA" (left of the address) → Website Settings → Location → Allow.', 'If you do not see it: Settings → Apps → Safari → Location → "Ask" or "Allow".']
      : [`${b} remembers a "Don't Allow": close ${b} completely (swipe it away), open the link again and tap Allow when asked.`, `If it is still blocked: Settings → ${b} → Location → "While Using the App".`])
    : b === 'Samsung Internet'
      ? ['Tap the menu ≡ → Settings → Sites and downloads → Site permissions → Location.', 'Find this site (trycloudflare) and choose Allow (or remove it from the blocked list).']
      : [`Tap the icon left of the address (tune / lock) → Permissions → Location → Allow.`, `Or: ${b} ⋮ → Settings → Site settings → Location → under "Blocked" tap this site → Allow.`];
  return kind === 'app' ? [...appSteps, ...siteSteps.slice(0, 1)] : [...siteSteps, ...appSteps.slice(0, 1)];
}

function LocationHelp({ result, onRetry, busy }) {
  if (!result) return null;
  if (result.ok) return <div className="card mt-loc ok">✅ <b>Location works</b> · accuracy about ±{Math.round(result.coords.accuracy)} m. You can start the trip.</div>;
  const title = { insecure: 'Location needs a secure address', inapp: 'Open this link in Chrome or Safari', off: 'Location (GPS) is off or has no signal', slow: 'GPS signal is weak', app: `The phone does not let ${result.info.browser} use location`, site: 'Location is blocked for this site' }[result.kind];
  return (
    <section className="card mt-loc">
      <b>📍 {title}</b>
      <span className="muted small">Your phone: {result.info.label}</span>
      <ol>{locationSteps(result.kind, result.info).map((s) => <li key={s}>{s}</li>)}</ol>
      <span className="muted small">After changing a setting, come back here (reload the page if needed) and press Try again.</span>
      <button type="button" className="btn primary" onClick={onRetry} disabled={busy}>Try again</button>
    </section>
  );
}

export function MyTrip() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/transport/my-trip').then((r) => { setD(r.data); setError(''); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const open = (d?.runs ?? []).find((r) => r.openTripId);
  const trk = useTracker(open?.openTripId, useCallback(() => { saved('The trip has ended (it ends by itself 90 minutes after the arrival time).', 'Trip ended'); load(); }, [load]));
  // refresh the run list every minute when no trip runs (start buttons open at their time)
  useEffect(() => { if (open) return undefined; const t = setInterval(load, 60000); return () => clearInterval(t); }, [open, load]);

  const [crew, setCrew] = useState([]);           // today's attendant on each of my runs
  useEffect(() => { api.get('/transport/my-trip/crew').then((r) => setCrew(r.data)).catch(() => setCrew([])); }, []);
  const crewFor = (r) => crew.find((c) => c.assignmentId === r.assignmentId && c.session === r.session);
  const [report, setReport] = useState(false);   // the Report a problem form
  const [reportKey, setReportKey] = useState(0);
  const [loc, setLoc] = useState(null);   // result of the last location check (steps when blocked)
  const [pending, setPending] = useState(null);   // the run to start after Try again
  async function testLocation() { setBusy(true); setLoc(await askLocation()); setBusy(false); }
  async function start(r) {
    setBusy(true); setError(''); setPending(r);
    try {
      // ask for the location first, so the browser shows its permission question now; when it is refused, show the steps for this phone
      const res = await askLocation();
      setLoc(res.ok ? null : res);
      if (!res.ok) return;
      const { data } = await api.post('/transport/my-trip/start', { assignmentId: r.assignmentId, session: r.session });
      setPending(null); saved(data.message, 'Trip started'); await load();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function end() {
    if (!(await confirm({ title: 'End this trip?', text: 'Your location will stop being shared.', confirmText: 'End trip', danger: true }))) return;
    setBusy(true);
    try { await trk.flushNow(); const { data } = await api.post(`/transport/my-trip/${open.openTripId}/end`); saved(data.message, 'Trip ended'); await load(); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  if (!d) return <div className="hostel-page"><Flash error={error} />{!error && <div className="card muted center">Loading…</div>}</div>;
  if (!d.linked) return <div className="hostel-page"><div className="card mt-empty">🚌 <b>My Trip is for drivers.</b><p className="muted">Your login is not linked to an active driver in Transport &gt; Drivers.</p></div></div>;

  const pos = trk.latest?.coords ? [trk.latest.coords.latitude, trk.latest.coords.longitude] : null;
  const radius = Number(d.setting?.stopRadiusM ?? 150);
  const stops = (d.stops ?? []).filter((s) => s.latitude != null).map((s) => ({ ...s, dist: pos ? metres(pos, [Number(s.latitude), Number(s.longitude)]) : null }));
  const nearest = [...stops].filter((s) => s.dist != null).sort((a, b) => a.dist - b.dist)[0];
  const gpsText = { waiting: 'Finding your location…', ok: 'Location found', denied: 'Location is blocked: allow it in the browser settings', unavailable: 'No GPS signal: turn on location', insecure: 'Location needs a secure (https) address' }[trk.gps];
  return (
    <div className="hostel-page mt-page">
      <section className="mt-hello">
        <div><div className="hdash-kicker">My Trip</div><h2>Hello, {d.driver.driverName}</h2><p>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <span aria-hidden="true" style={{ fontSize: 44 }}>🧑‍✈️</span>
      </section>
      <Flash error={error} />
      <button type="button" className="btn mt-report" onClick={() => setReport(true)}>⚠ Report a problem <span className="muted small">accident, breakdown, injury, late…</span></button>
      {d.driver.licenseExpired &&<div className="card tp-warn">🪪 Your driving license has expired. Trips cannot be started. Contact the transport office.</div>}

      {open ? (
        <section className={`card mt-live ${trk.gps === 'ok' ? 'on' : 'warn'}`} style={{ '--rc': routeColor(open.routeCode) }}>
          <div className="mt-live-head">
            <span className={`mt-pulse ${trk.gps === 'ok' ? '' : 'off'}`} aria-hidden="true" />
            <div><b>{trk.gps === 'ok' ? 'Sharing your location' : gpsText}</b><div className="muted small">{open.routeCode} · {open.vehicleName} ({open.registrationNo}) · {open.session} · started {fmtTime(String(open.openTripStartedAt).slice(11, 16))}</div></div>
          </div>
          <CrewLine c={crewFor(open)} />
          <div className="mt-stats">
            <div><b>{trk.speed != null ? `${trk.speed}` : '—'}</b><span>km/h</span></div>
            <div><b>{trk.accuracy != null ? `±${trk.accuracy}` : '—'}</b><span>metres</span></div>
            <div><b>{trk.sent + Number(open.openTripPoints ?? 0)}</b><span>positions sent</span></div>
            <div><b>{ago(trk.lastSent ? Date.now() - trk.lastSent : null)}</b><span>last sent</span></div>
          </div>
          {trk.queued > 0 && <div className="mt-note warn">📶 {trk.queued} position{trk.queued === 1 ? '' : 's'} waiting for the network.</div>}
          {trk.error && <div className="mt-note warn">{trk.error}</div>}
          <div className={`mt-note ${trk.wake ? '' : 'warn'}`}>{trk.wake ? '🔆 The screen stays on during the trip.' : '🔆 Keep this screen open and on; the location stops when the phone locks or you switch apps.'}</div>
          {nearest && <div className="mt-next">📍 {nearest.dist <= radius ? <>At <b>{nearest.stopName}</b></> : <><b>{(nearest.dist / 1000).toFixed(1)} km</b> from {nearest.stopName}</>}</div>}
          {stops.length > 0 && (
            <ol className="mt-stops">
              {(open.session === 'Evening' ? [...(d.stops ?? [])].reverse() : d.stops ?? []).map((s) => <li key={s.stopId}><span className="gps-stop" style={{ '--rc': routeColor(open.routeCode) }}>{s.stopOrder}</span>{s.stopName}<span className="muted small">{fmtTime(open.session === 'Morning' ? s.morningTime : s.eveningTime)}</span></li>)}
            </ol>
          )}
          <BoardingList tripId={open.openTripId} session={open.session} canMark hereStopId={nearest && nearest.dist <= radius ? nearest.stopId : null} />
          <button type="button" className="btn danger mt-big" onClick={end} disabled={busy}>■ End trip</button>
        </section>
      ) : (
        <>
          <LocationHelp result={loc} busy={busy} onRetry={() => (pending ? start(pending) : testLocation())} />
          <div className="mt-head-row">
            <h3 className="hdash-h">Today's runs</h3>
            <button type="button" className="btn small" onClick={testLocation} disabled={busy}>📍 Test location</button>
          </div>
          <div className="mt-runs">
            {(d.runs ?? []).map((r) => <RunCard key={`${r.assignmentId}-${r.session}`} r={r} now={d.now} onStart={start} busy={busy || d.driver.licenseExpired} crew={crewFor(r)} onStarted={load} />)}
            {!d.runs?.length && <div className="card muted center">No run for you today (no route, or you are on leave).</div>}
          </div>
          <section className="card mt-tips">
            <b>Before you start</b>
            <ul>
              <li>Put the phone in the dashboard holder and connect the charger.</li>
              <li>Turn on Location (GPS) and mobile data.</li>
              <li>Press <b>Start trip</b> and allow location when the phone asks.</li>
              <li>Keep this screen open until you reach; press <b>End trip</b> at the end.</li>
            </ul>
          </section>
        </>
      )}
      <MyReports refreshKey={reportKey} />
      {report && <ReportProblem pos={pos} onClose={() => setReport(false)} onDone={() => { setReport(false); setReportKey((k) => k + 1); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------------- GPS Setup: Driver phones */
function LoginDrawer({ driver, onClose, onDone }) {
  const suggestion = String(driver.driverName ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 20) || 'driver';
  const [userName, setUserName] = useState(suggestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [password, setPassword] = useState(null);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/transport/gps/phones/logins', { driverId: driver.driverId, userName, generate: true }); setPassword(data.password); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="GPS Setup" title={`Login for ${driver.driverName}`} onClose={onClose} onSubmit={password ? undefined : submit}
      footer={<><div className="spacer" />{password ? <button type="button" className="btn primary" onClick={onClose}>Done</button> : <><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Create login</button></>}</>}>
      <Flash error={error} />
      {password ? (
        <>
          <div className="gps-key-warn">🔐 Give this password to the driver in person. It is <b>shown only once</b>; the driver must change it at the first sign-in.</div>
          <div className="gps-kv"><span>Username</span><code>{userName}</code></div>
          <div className="gps-key"><code>{password}</code></div>
          <p className="muted small">On the phone: open this application's address in Chrome, sign in with the school code, username and password. After the first sign-in the driver sees only My Trip. Tip: "Add to Home screen" puts it on the phone like an app.</p>
        </>
      ) : (
        <div className="form-grid drawer-grid">
          <label className="wide">Username<input value={userName} maxLength={50} onChange={(e) => setUserName(e.target.value)} required /></label>
          <p className="wide muted small">A password is made for you and shown once. The login gets the Driver role: it can open only My Trip.</p>
        </div>
      )}
    </Drawer>
  );
}

export function DriverPhones({ canEdit }) {
  const [date, setDate] = useState(isoDate());
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [making, setMaking] = useState(null);
  const [shown, setShown] = useState(null);
  const load = useCallback(() => api.get('/transport/gps/phones', { params: { date } }).then((r) => { setD(r.data); setError(''); }).catch((e) => setError(errorText(e))), [date]);
  useEffect(() => { load(); }, [load]);
  async function active(x, on) {
    if (!on && !(await confirm({ title: `Deactivate ${x.driverName}'s login?`, text: 'The driver can no longer sign in or share location.', confirmText: 'Deactivate', danger: true }))) return;
    try { const { data } = await api.post(`/transport/gps/phones/logins/${x.userId}/active`, { active: on }); saved(data.message); load(); } catch (e) { saved(errorText(e), 'Could not change'); }
  }
  async function reset(x) {
    if (!(await confirm({ title: `Reset ${x.driverName}'s password?`, text: 'A new password is made and shown once; the old one stops working.', confirmText: 'Reset password' }))) return;
    try { const { data } = await api.post(`/transport/gps/phones/logins/${x.userId}/password`, { generate: true }); setShown({ name: x.driverName, userName: x.userName, password: data.password }); load(); } catch (e) { saved(errorText(e), 'Could not reset'); }
  }
  async function endTrip(t) {
    if (!(await confirm({ title: `End ${t.driverName}'s trip?`, text: 'Use this when the driver forgot to press End trip.', confirmText: 'End trip', danger: true }))) return;
    try { const { data } = await api.post(`/transport/gps/phones/trips/${t.tripId}/end`); saved(data.message); load(); } catch (e) { saved(errorText(e), 'Could not end'); }
  }
  return (
    <>
      <Flash error={error} />
      <section className="card tp-note">📱 Drivers can share location from their phone (no GPS device needed): give the driver a login here; on the phone the driver opens this application (https address), signs in and presses <b>Start trip</b>. The phone must stay on the dashboard with the screen on. Vehicles with a GPS device keep using it; both show on the live map.</section>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Driver</th><th>Login</th><th>Last sign-in</th><th>Last trip</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {(d?.drivers ?? []).map((x) => (
              <tr key={x.driverId}>
                <td><b>{x.driverName}</b><div className="muted small">{x.employeeId}{x.contactNumber ? ` · 📞 ${x.contactNumber}` : ''}</div></td>
                <td>{x.userId ? <><code>{x.userName}</code> <span className={`status ${x.loginActive ? 's-ok' : 's-bad'}`}>{x.loginActive ? 'Active' : 'Inactive'}</span>
                  <div className="muted small">{x.roleName}{x.mustChangePassword ? ' · must change password' : ''}</div></> : <span className="muted small">No login</span>}</td>
                <td>{x.lastLoginDateTime ? fmtDateTime(x.lastLoginDateTime) : '—'}</td>
                <td>{x.lastTripAt ? fmtDateTime(x.lastTripAt) : '—'}</td>
                {canEdit && <td className="right nowrap">
                  {!x.userId && <button type="button" className="btn small primary" onClick={() => setMaking(x)}>Create login</button>}
                  {x.userId && x.roleName === 'Driver' && <>
                    <button type="button" className="btn small" onClick={() => reset(x)}>Reset password</button>
                    {x.loginActive ? <button type="button" className="btn small danger" onClick={() => active(x, false)}>Deactivate</button> : <button type="button" className="btn small" onClick={() => active(x, true)}>Activate</button>}
                  </>}
                  {x.userId && x.roleName !== 'Driver' && <span className="muted small">Other role: give it My Trip in Screen Rights</span>}
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="page-head"><b>📱 Phone trips</b><label className="hostel-filter">Date<DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label></div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Driver</th><th>Vehicle / route</th><th>Run</th><th>Started</th><th>Ended</th><th className="right">Positions</th><th>Last position</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {(d?.trips ?? []).map((t) => (
              <tr key={t.tripId}>
                <td><b>{t.driverName}</b>{t.coveringForName && <div className="muted small">covering for {t.coveringForName}</div>}</td>
                <td>{t.vehicleName} <span className="tp-plate">{t.registrationNo}</span><div className="muted small">{t.routeCode} · {t.routeName}</div></td>
                <td>{t.session}</td>
                <td>{fmtTime(String(t.startedAt).slice(11, 16))}</td>
                <td>{t.isOpen ? <span className="status s-ok">Running</span> : <>{fmtTime(String(t.endedAt).slice(11, 16))} <span className="muted small">({t.endReason === 'Auto' ? 'automatic' : t.endReason === 'Office' ? 'by the office' : 'by the driver'})</span></>}</td>
                <td className="right">{t.points}</td>
                <td>{t.lastPingAt ? fmtTime(String(t.lastPingAt).slice(11, 16)) : '—'}</td>
                {canEdit && <td className="right">{t.isOpen && <button type="button" className="btn small danger" onClick={() => endTrip(t)}>End trip</button>}</td>}
              </tr>
            ))}
            {d && !d.trips.length && <tr><td colSpan={8} className="muted center">No phone trips on this day.</td></tr>}
          </tbody>
        </table>
      </div>
      {making && <LoginDrawer driver={making} onClose={() => setMaking(null)} onDone={load} />}
      {shown && (
        <Drawer kicker="GPS Setup" title={`New password for ${shown.name}`} onClose={() => setShown(null)} footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={() => setShown(null)}>Done</button></>}>
          <div className="gps-key-warn">🔐 Shown only once. The driver must change it at the next sign-in.</div>
          <div className="gps-kv"><span>Username</span><code>{shown.userName}</code></div>
          <div className="gps-key"><code>{shown.password}</code></div>
        </Drawer>
      )}
    </>
  );
}
