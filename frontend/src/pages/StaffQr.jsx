import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { api, errorText } from '../api.js';
import { Flash, toast, warn } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { DateInput } from '../components/inputs.jsx';
import OsmMap from '../components/OsmMap.jsx';
import { SchoolLogo, useSchoolProfile } from '../components/schoolProfile.jsx';
import { fmtDateTime, isoDate } from '../format.js';

/*
 * Staff QR attendance (backend: Controllers/StaffQrAttendanceControllers.cs, database/School/27_StaffQrAttendance.sql).
 *   QrGate     - the screen at the school gate: a QR code that changes every few seconds, the clock, the last scans
 *   QrScan     - opened on a staff member's phone by scanning that QR: sends the code and the phone's position;
 *                the first scan of the day checks in, the next one checks out (server time)
 *   QrSettings - office: on / off, radius around the school, location required, the school point, seconds per code
 *   ScanLog    - office: every scan of a day (accepted or refused) with distance and reason
 */

const timeNow = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/* ------------------------------------------------------------------------------------------------- gate */
export function QrGate() {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const school = { schoolName: session.school?.schoolName, ...(profile ?? {}) };
  const canvas = useRef(null);
  const [d, setD] = useState(null);
  const [left, setLeft] = useState(0);
  const [clock, setClock] = useState(timeNow());
  const [error, setError] = useState('');
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/staff-qr/code');
      setD(data); setError('');
      if (data.enabled) {
        setLeft(data.expiresIn);
        const url = `${window.location.origin}/app/staff_qr_scan?c=${encodeURIComponent(data.code)}`;
        if (canvas.current) await QRCode.toCanvas(canvas.current, url, { width: 340, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
      }
      clearTimeout(timer.current);
      timer.current = setTimeout(load, Math.max(2, (data.expiresIn ?? 15)) * 1000);   // a fresh code as soon as this one ends
    } catch (e) { setError(errorText(e)); clearTimeout(timer.current); timer.current = setTimeout(load, 10000); }
  }, []);
  useEffect(() => { load(); return () => clearTimeout(timer.current); }, [load]);
  useEffect(() => { const t = setInterval(() => { setClock(timeNow()); setLeft((x) => Math.max(0, x - 1)); }, 1000); return () => clearInterval(t); }, []);

  return (
    <div className="qg">
      <header className="qg-head"><SchoolLogo profile={school} name={school.schoolName} size={46} /><div><b>{school.schoolName}</b><span>Staff attendance</span></div><span className="qg-clock">{clock}</span></header>
      <Flash error={error} />
      {d && !d.enabled ? <div className="card qg-off">QR attendance is turned off. Turn it on in Staff Attendance › QR settings.</div> : (
        <div className="qg-body">
          <div className="qg-qr">
            <canvas ref={canvas} aria-label="Attendance QR code" />
            <div className="qg-bar"><i style={{ width: `${d ? (left / d.rotate) * 100 : 0}%` }} /></div>
            <span className="muted small">New code in {left} s</span>
          </div>
          <div className="qg-how">
            <h2>📱 Scan to mark your attendance</h2>
            <ol>
              <li>In the school app open <b>Scan Attendance QR</b> (or use the phone's <b>camera</b> app and tap the link).</li>
              <li>Allow <b>camera</b> and <b>location</b> when the phone asks.</li>
              <li>Point the camera at this code: it marks you at once.</li>
            </ol>
            <p className="muted">First scan of the day = <b>check in</b>. Scan again when you leave = <b>check out</b>.{d?.requireLocation ? ` You must be within ${d.radiusM} m of the school.` : ''}</p>
            {(d?.recent ?? []).length > 0 && (
              <div className="qg-recent"><b>Just now</b>
                {d.recent.map((r, i) => <div key={i} className={`qg-r ${r.action === 'Out' ? 'out' : ''}`}><span>{r.action === 'Out' ? '👋' : '✅'}</span><b>{r.staffName}</b><span className="muted small">{r.action === 'Out' ? 'checked out' : 'checked in'} · {String(r.scanTime).slice(11, 16)}</span></div>)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------- scan */
function position() {
  return new Promise((resolve) => {
    if (!navigator.geolocation || !window.isSecureContext) { resolve({ error: 'insecure' }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      (e) => resolve({ error: e.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

/** The code inside a scanned QR: the gate QR holds ".../app/staff_qr_scan?c=CODE" (any address of the school app). */
function codeFromQr(text) {
  try {
    const u = new URL(String(text).trim());
    return /\/app\/staff_qr_scan\/?$/i.test(u.pathname) ? u.searchParams.get('c') : null;
  } catch { return null; }
}

/** 'granted' / 'denied' / 'prompt' / null (the browser cannot tell). */
async function permissionState(name) {
  try { return (await navigator.permissions.query({ name })).state; } catch { return null; }
}

const PERM_TEXT = { granted: 'Allowed', denied: 'Blocked', prompt: 'Will ask', null: 'Will ask' };

/**
 * Staff phone. Opening the page asks for the camera and location, opens the back camera and reads the gate QR inside the
 * page (the browser's own QR reader); the phone camera app's link to this page still works too. The code and the GPS
 * point go to the server, which checks both and marks check-in or check-out with the server time.
 */
export function QrScan() {
  const [params, setParams] = useSearchParams();
  const linkCode = params.get('c');
  // idle / starting / scanning / sending / ok / out / fail
  const [state, setState] = useState(linkCode ? 'sending' : 'idle');
  const [msg, setMsg] = useState('');
  const [problem, setProblem] = useState('');   // camera / location problem shown on the start card
  const [loc, setLoc] = useState(null);
  const [perm, setPerm] = useState({ camera: null, geolocation: null });
  const video = useRef(null);
  const stream = useRef(null);
  const loop = useRef(null);
  const busy = useRef(false);
  const canRead = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;   // QR reading: built-in reader or jsQR
  const secure = typeof window !== 'undefined' && window.isSecureContext;

  const stopCamera = useCallback(() => {
    clearTimeout(loop.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);
  useEffect(() => stopCamera, [stopCamera]);

  const refreshPerms = useCallback(async () => setPerm({ camera: await permissionState('camera'), geolocation: await permissionState('geolocation') }), []);
  useEffect(() => { refreshPerms(); }, [refreshPerms]);

  /** Sends one code with the phone's position (fresh, or taken in the last minute). */
  const mark = useCallback(async (code, knownPos) => {
    if (busy.current) return;
    busy.current = true;
    stopCamera();
    setState('sending');
    const pos = knownPos && !knownPos.error && Date.now() - knownPos.at < 60000 ? knownPos : await position();
    setLoc(pos);
    try {
      const { data } = await api.post('/staff-qr/scan', { code, lat: pos.lat ?? null, lng: pos.lng ?? null, accuracyM: pos.accuracyM ?? null });
      setMsg(data.message); setState(data.action === 'Out' ? 'out' : 'ok');
      if (navigator.vibrate) navigator.vibrate(120);
    } catch (e) { setMsg(errorText(e)); setState(e?.response?.data?.action === 'Wait' ? 'wait' : 'fail'); }
    finally { busy.current = false; refreshPerms(); }
  }, [stopCamera, refreshPerms]);

  // opened from the phone camera app's link: mark straight away
  const sentLink = useRef(false);
  useEffect(() => {
    if (!linkCode || sentLink.current) return;
    sentLink.current = true;
    setParams({}, { replace: true });   // a refresh must not send the same code again
    mark(linkCode);
  }, [linkCode, mark, setParams]);

  /** Asks for location and the camera, then reads QR codes from the video until the gate code is found. */
  async function start() {
    setProblem(''); setMsg('');
    if (!secure) { setProblem('insecure'); return; }
    setState('starting');
    // location first: the phone shows its "Allow location?" question
    const pos = await position();
    setLoc(pos);
    if (pos.error === 'denied') { setProblem('location-denied'); setState('idle'); refreshPerms(); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      // NotAllowedError also comes when the site's Permissions-Policy header forbids the camera: then the phone never asked
      const asked = await permissionState('camera');
      const policyOff = document.featurePolicy?.allowsFeature ? !document.featurePolicy.allowsFeature('camera') : false;
      setProblem(e?.name !== 'NotAllowedError' ? 'camera-missing' : policyOff || asked === 'prompt' ? 'camera-policy' : 'camera-denied');
      setState('idle'); refreshPerms(); return;
    }
    refreshPerms();
    posRef.current = { ...pos, at: Date.now() };
    setState('scanning');
  }

  // the scanning view is on screen: show the camera and read QR codes from it until the gate code is found
  const posRef = useRef(null);
  useEffect(() => {
    if (state !== 'scanning' || !stream.current || !video.current) return undefined;
    const v = video.current;
    let live = true;
    v.srcObject = stream.current;
    v.play().catch(() => { /* muted video starts by itself */ });
    // the browser's own QR reader (Android Chrome), else jsQR on a small copy of the frame (iPhone Safari, desktop)
    const native = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let jsQR = null;
    const read = async () => {
      if (v.readyState < 2 || !v.videoWidth) return [];
      if (native) return (await native.detect(v)).map((f) => f.rawValue);
      jsQR ??= (await import('jsqr')).default;
      const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * s); canvas.height = Math.round(v.videoHeight * s);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      return hit ? [hit.data] : [];
    };
    const tick = async () => {
      if (!live || !stream.current) return;
      try {
        const found = (await read()).map((rawValue) => ({ rawValue }));
        for (const f of found) {
          const code = codeFromQr(f.rawValue);
          if (code) { mark(code, posRef.current); return; }
        }
        if (found.length) setMsg('That QR is not the attendance code. Point at the QR on the gate screen.');
      } catch { /* the frame was not ready */ }
      loop.current = setTimeout(tick, 250);
    };
    tick();
    return () => { live = false; clearTimeout(loop.current); };
  }, [state, mark]);

  // permissions already allowed earlier on this phone: open the camera at once
  const autoStarted = useRef(false);
  useEffect(() => {
    if (linkCode || autoStarted.current || state !== 'idle') return;
    if (perm.camera === 'granted' && perm.geolocation === 'granted' && canRead && secure) { autoStarted.current = true; start(); }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const again = () => { setState('idle'); setMsg(''); setProblem(''); autoStarted.current = true; start(); };
  const Perm = ({ icon, label, value }) => (
    <div className={`qs-perm p-${value ?? 'prompt'}`}><span aria-hidden="true">{icon}</span><b>{label}</b><em>{PERM_TEXT[value] ?? 'Will ask'}</em></div>
  );

  return (
    <div className="qs">
      {state === 'idle' && (
        <div className="card qs-card">
          <span className="qs-big" aria-hidden="true">📷</span><h2>Scan the attendance QR</h2>
          <p>Allow the <b>camera</b> and <b>location</b>, then point the camera at the QR code on the screen at the school gate. Your check-in (or check-out) is marked with the time and your location.</p>
          <div className="qs-perms"><Perm icon="📷" label="Camera" value={perm.camera} /><Perm icon="📍" label="Location" value={perm.geolocation} /></div>
          {problem === 'insecure' && <div className="alert error small">The camera and location work only on the secure (https) address of the school app. Open the app with its https link.</div>}
          {problem === 'location-denied' && <div className="alert error small">Location is blocked for this site. Tap 🔒 next to the address › Permissions (Site settings) › Location › Allow, then press Start again.</div>}
          {problem === 'camera-denied' && <div className="alert error small">The camera is blocked for this site. Tap 🔒 next to the address › Permissions (Site settings) › Camera › Allow, then press Start again.</div>}
          {problem === 'camera-policy' && <div className="alert error small">The school app's server does not allow the camera yet (its security settings). Ask the office to update the app; until then use the phone's camera app (below).</div>}
          {problem === 'camera-missing' && <div className="alert error small">No camera could be opened. Close other apps using the camera and try again, or use the phone's camera app (below).</div>}
          <button type="button" className="btn primary qs-go" onClick={start}>📷 Allow camera &amp; location and scan</button>
          {!canRead && <p className="muted small">This browser cannot open the camera inside the page. Open the phone's <b>camera app</b>, point it at the gate QR and tap the link: this page then marks your attendance by itself.</p>}
        </div>
      )}
      {state === 'starting' && <div className="card qs-card"><span className="qs-big spin" aria-hidden="true">📍</span><h2>Asking for location and camera…</h2><p className="muted">Tap <b>Allow</b> when the phone asks.</p></div>}
      {state === 'scanning' && (
        <div className="card qs-card qs-cam">
          <h2>Point at the gate QR</h2>
          <div className="qs-video">
            <video ref={video} playsInline muted autoPlay />
            <span className="qs-frame" aria-hidden="true"><i /></span>
          </div>
          <p className="muted small">{msg || 'Hold the phone steady; it marks as soon as it reads the code.'}</p>
          {loc && !loc.error && <p className="muted small">📍 Location found (±{Math.round(loc.accuracyM)} m)</p>}
          {loc?.error === 'unavailable' && <p className="muted small">📍 Location not found yet: turn on GPS / Location in the phone settings.</p>}
          <button type="button" className="btn" onClick={() => { stopCamera(); setState('idle'); setMsg(''); }}>Stop</button>
        </div>
      )}
      {state === 'sending' && <div className="card qs-card"><span className="qs-big spin" aria-hidden="true">📍</span><h2>Marking your attendance…</h2><p className="muted">Allow location if the phone asks.</p></div>}
      {(state === 'ok' || state === 'out') && (
        <div className="card qs-card ok"><span className="qs-big" aria-hidden="true">{state === 'out' ? '👋' : '✅'}</span><h2>{state === 'out' ? 'Checked out' : 'Checked in'}</h2><p>{msg}</p>
          {loc && !loc.error && <p className="muted small">📍 Location saved ({loc.lat.toFixed(5)}, {loc.lng.toFixed(5)})</p>}</div>
      )}
      {state === 'wait' && (
        <div className="card qs-card ok"><span className="qs-big" aria-hidden="true">⏳</span><h2>You are checked in</h2><p>{msg}</p>
          <p className="muted small">Scan the gate QR again when you leave to check out.</p>
          <button type="button" className="btn qs-go" onClick={again}>📷 Scan again</button></div>
      )}
      {state === 'fail' && (
        <div className="card qs-card fail"><span className="qs-big" aria-hidden="true">⚠️</span><h2>Not marked</h2><p>{msg}</p>
          {loc?.error === 'denied' && <p className="muted small">Location is blocked for this site: tap 🔒 next to the address › Permissions › Location › Allow, then scan again.</p>}
          {loc?.error === 'insecure' && <p className="muted small">Location works only on the secure (https) address of the school app.</p>}
          <button type="button" className="btn primary qs-go" onClick={again}>📷 Scan again</button></div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------- office: settings */
export function QrSettings() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/staff-qr/settings').then((r) => setS({ ...r.data, ownPoint: !r.data.fromGpsSetup && r.data.schoolLatitude != null })).catch((e) => setError(errorText(e))); }, []);
  async function save(newSecret = false) {
    setBusy(true); setError('');
    try {
      const { data } = await api.put('/staff-qr/settings', {
        enabled: !!s.enabled, radiusM: Number(s.radiusM), requireLocation: !!s.requireLocation, rotateSeconds: Number(s.rotateSeconds), newSecret,
        minGapMinutes: Number(s.minGapMinutes ?? 5),
        schoolLatitude: s.ownPoint ? Number(s.schoolLatitude) : null, schoolLongitude: s.ownPoint ? Number(s.schoolLongitude) : null,
      });
      toast(data.message);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!s) return <Flash error={error} />;
  const pos = s.schoolLatitude != null ? [Number(s.schoolLatitude), Number(s.schoolLongitude)] : null;
  return (
    <div className="qset">
      <section className="card qset-card">
        <b>📱 QR attendance</b>
        <label className="ab-check"><input type="checkbox" checked={!!s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> Staff can mark attendance by scanning the QR at the gate</label>
        <label className="ab-check"><input type="checkbox" checked={!!s.requireLocation} onChange={(e) => setS({ ...s, requireLocation: e.target.checked })} /> Check the phone's location (recommended)</label>
        <div className="form-grid drawer-grid">
          <label>Allowed distance from school (m)<input type="number" min={30} max={5000} value={s.radiusM} onChange={(e) => setS({ ...s, radiusM: e.target.value })} /></label>
          <label>New QR code every (seconds)<input type="number" min={15} max={120} value={s.rotateSeconds} onChange={(e) => setS({ ...s, rotateSeconds: e.target.value })} /></label>
          <label>Check-out allowed after check-in (minutes)<input type="number" min={1} max={240} value={s.minGapMinutes ?? 5} onChange={(e) => setS({ ...s, minGapMinutes: e.target.value })} />
            <small className="muted">A scan sooner than this after check-in only tells the time check-out opens.</small></label>
        </div>
        <div className="qset-acts">
          <button type="button" className="btn primary" disabled={busy} onClick={() => save(false)}>Save</button>
          <button type="button" className="btn" disabled={busy} onClick={() => save(true)} title="Use if a photo of the code is being shared">Save and make a new secret</button>
        </div>
        <p className="muted small">The gate screen is the menu item <b>Attendance QR (Gate Screen)</b>: open it on a tablet or TV at the gate with a login that has View on it. Each code works only for its few seconds, so a photo of it cannot be reused later.</p>
        <Flash error={error} />
      </section>
      <section className="card qset-card">
        <b>📍 School location</b>
        <label className="ab-check"><input type="checkbox" checked={!!s.ownPoint} onChange={(e) => setS({ ...s, ownPoint: e.target.checked })} /> Use a point set here (otherwise the school point from Transport › GPS Setup)</label>
        <span className="muted small">{pos ? `${pos[0].toFixed(5)}, ${pos[1].toFixed(5)}${s.fromGpsSetup && !s.ownPoint ? ' (from GPS Setup)' : ''}` : 'Not set yet: tick the box and click the map.'}</span>
        <div className="qset-map">
          <OsmMap center={pos ?? undefined} zoom={pos ? 16 : 13} height={300} crosshair={!!s.ownPoint}
            onMapClick={s.ownPoint ? (lat, lng) => setS({ ...s, schoolLatitude: Number(lat.toFixed(6)), schoolLongitude: Number(lng.toFixed(6)) }) : undefined}
            markers={pos ? [{ id: 'school', lat: pos[0], lng: pos[1], node: <span className="inc-pin" aria-hidden="true">🏫</span>, z: 5 }] : []}
            panTo={pos} panKey={pos ? pos.join(',') : 'none'}>
            {s.ownPoint && <div className="osm-ctl gps-hint">Click the map at the school gate.</div>}
          </OsmMap>
        </div>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------- office: scan log */
export function ScanLog() {
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [only, setOnly] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setRows(null); api.get('/staff-qr/scans', { params: { date } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, [date]);
  const all = rows ?? [];
  const list = all.filter((r) => !only || (only === 'no' ? !r.accepted : r.accepted));
  return (
    <>
      <div className="page-head">
        <label className="hostel-filter">Day<DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <div className="bed-legend">
          {[['', 'All scans', all.length], ['yes', '✅ Accepted', all.filter((r) => r.accepted).length], ['no', '⚠️ Refused', all.filter((r) => !r.accepted).length]].map(([k, l, n]) => <button key={l} type="button" className={`chip ${only === k ? 'on' : ''}`} onClick={() => setOnly(k)}>{l} <span className="chip-n">{n}</span></button>)}
        </div>
      </div>
      <Flash error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Time</th><th>Staff</th><th>Result</th><th className="right">Distance</th><th className="right">Accuracy</th><th>Reason / position</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.scanId}>
                <td>{fmtDateTime(r.scanTime)}</td><td><b>{r.staffName ?? '—'}</b><div className="muted small">{r.staffCode}</div></td>
                <td>{r.accepted ? <span className="status s-ok">{r.action === 'Out' ? 'Checked out' : 'Checked in'}</span> : <span className="status s-bad">Refused</span>}</td>
                <td className="right">{r.distanceM != null ? `${r.distanceM} m` : '—'}</td><td className="right">{r.accuracyM != null ? `±${r.accuracyM} m` : '—'}</td>
                <td className="small">{r.reason}{r.reason && r.latitude != null ? ' · ' : ''}
                  {r.latitude != null && <a href={`https://www.openstreetmap.org/?mlat=${r.latitude}&mlon=${r.longitude}#map=18/${r.latitude}/${r.longitude}`} target="_blank" rel="noopener noreferrer" title="Open on the map">📍 {Number(r.latitude).toFixed(5)}, {Number(r.longitude).toFixed(5)}</a>}</td>
              </tr>
            ))}
            {rows && !list.length && <tr><td colSpan={6} className="muted center">No scans on this day.</td></tr>}
            {!rows && <tr><td colSpan={6} className="muted center">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
