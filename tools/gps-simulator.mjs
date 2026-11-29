#!/usr/bin/env node
/*
 * GPS device simulator for testing Live Vehicle Tracking without a real GPS device.
 * It behaves like a device: it posts positions to POST /api/gps/ping with the vehicle's device key (made in GPS Setup),
 * driving to and fro along the points you give, every few seconds, until you press Ctrl+C.
 *
 *   $env:GPS_DEVICE_KEY = "<the key from GPS Setup>"      (PowerShell; keep the key out of the command line and history files)
 *   node tools/gps-simulator.mjs --api http://localhost:5000 --school SCH00001 --tracking GPS-TN38-01 `
 *        --path "11.0180,76.9665;11.0115,76.9860;11.0222,77.0005;11.0262,77.0128;11.0285,77.0175" [--speed 30] [--every 5]
 *
 * --path  points "lat,lng;lat,lng;..." in driving order (e.g. the pickup points of the route and then the school)
 * --speed average km/h (default 30), --every seconds between positions (default 5)
 * Needs Node 18+ (built-in fetch). Use it only on a test / demo school.
 */
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const key = process.env.GPS_DEVICE_KEY;
if (!args.api || !args.school || !args.tracking || !args.path || !key) {
  console.error('Usage: set GPS_DEVICE_KEY, then: node tools/gps-simulator.mjs --api <url> --school <code> --tracking <GPS tracking ID> --path "lat,lng;lat,lng;..." [--speed 30] [--every 5]');
  process.exit(1);
}
const path = args.path.split(';').map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
if (path.length < 2) { console.error('--path needs at least two points.'); process.exit(1); }
const speed = Number(args.speed ?? 30), every = Math.max(2, Number(args.every ?? 5));

const R = 6371000, rad = Math.PI / 180;
const dist = (a, b) => { const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const bearing = (a, b) => { const y = Math.sin((b[1] - a[1]) * rad) * Math.cos(b[0] * rad); const x = Math.cos(a[0] * rad) * Math.sin(b[0] * rad) - Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos((b[1] - a[1]) * rad); return (Math.atan2(y, x) / rad + 360) % 360; };

let seg = 0, along = 0, dir = 1, wait = 0;
const route = () => (dir === 1 ? path : [...path].reverse());
async function tick() {
  const pts = route();
  let lat, lng, kmh = 0, heading = null;
  if (wait > 0) { wait -= every; [lat, lng] = pts[seg]; }
  else {
    const v = (speed * (0.75 + Math.random() * 0.5)) / 3.6;   // m/s with some traffic
    along += v * every; kmh = v * 3.6;
    while (seg < pts.length - 1 && along >= dist(pts[seg], pts[seg + 1])) {
      along -= dist(pts[seg], pts[seg + 1]); seg++; wait = 30;   // stop 30 s at each point
    }
    if (seg >= pts.length - 1) { [lat, lng] = pts[pts.length - 1]; dir = -dir; seg = 0; along = 0; wait = 60; kmh = 0; }
    else {
      const a = pts[seg], b = pts[seg + 1], f = along / dist(a, b);
      lat = a[0] + (b[0] - a[0]) * f; lng = a[1] + (b[1] - a[1]) * f; heading = Math.round(bearing(a, b));
      if (wait > 0) kmh = 0;
    }
  }
  const body = { schoolCode: args.school, trackingId: args.tracking, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), speedKmh: Number(kmh.toFixed(1)), heading, time: new Date().toISOString() };
  try {
    const r = await fetch(`${args.api.replace(/\/$/, '')}/api/gps/ping`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Device-Key': key }, body: JSON.stringify(body) });
    console.log(`${new Date().toLocaleTimeString()}  ${body.lat}, ${body.lng}  ${body.speedKmh} km/h  -> ${r.status}${r.ok ? '' : ` ${(await r.text()).slice(0, 120)}`}`);
  } catch (e) { console.log(`${new Date().toLocaleTimeString()}  not sent: ${e.message}`); }
}
console.log(`Simulating ${args.tracking} along ${path.length} points at about ${speed} km/h, a position every ${every} s. Ctrl+C to stop.`);
tick();
setInterval(tick, every * 1000);
