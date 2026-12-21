import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtTime } from '../format.js';

/*
 * School bus GPS alerts (API GET /transport/gps/alerts; database/School/43_TransportGpsAlerts.sql):
 *   OverSpeed  – above the speed limit (one alert per episode, with the highest speed)
 *   OffRoute   – 3 positions in a row farther than the limit from the route line; closes when back on the route
 *   NotStarted – a run of a driver with a phone login, past departure + N minutes, with no trip started
 */

export const ALERT_KIND = {
  OverSpeed: { icon: '🚨', label: 'Over speed', color: '#dc2626' },
  OffRoute: { icon: '🧭', label: 'Off route', color: '#7c3aed' },
  NotStarted: { icon: '⏰', label: 'Trip not started', color: '#d97706' },
};
const hhmm = (v) => (v ? fmtTime(String(v).slice(11, 16)) : '');
const mins = (s) => { const m = Math.round(Number(s ?? 0) / 60); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/** One line of text for an alert (the bell and the panel use the same words). */
export function alertText(a) {
  const bus = `${a.vehicleName}${a.routeCode ? ` (${a.routeCode})` : ''}`;
  if (a.alertType === 'OverSpeed') return {
    title: `${bus}: ${Number(a.maxSpeedKmh)} km/h${a.isOpen ? ' now' : ''}`,
    sub: `Speed limit ${a.limitValue} km/h · ${a.isOpen ? 'since' : 'at'} ${hhmm(a.startedAt)}${a.isOpen ? '' : ` for ${mins(a.durationSeconds)}`}${a.driverName ? ` · ${a.driverName}` : ''}`,
  };
  if (a.alertType === 'OffRoute') return {
    title: `${bus} ${a.isOpen ? 'is off its route' : 'went off its route'}`,
    sub: `Up to ${Number(a.maxDistanceM)} m from the route (limit ${a.limitValue} m) · ${a.isOpen ? 'since' : 'from'} ${hhmm(a.startedAt)}${a.isOpen ? '' : ` for ${mins(a.durationSeconds)}`}${a.driverName ? ` · ${a.driverName}` : ''}`,
  };
  return {
    title: `${bus}: ${a.session.toLowerCase()} trip not started`,
    sub: `Departure ${hhmm(a.startedAt)} · ${a.driverName} has not pressed Start trip${a.busMoving ? ' · the GPS device shows the bus moving' : ''}`,
  };
}

/** Today's alerts, refreshed every 15 seconds. */
export function useGpsAlerts(ms = 15000) {
  const [alerts, setAlerts] = useState([]);
  const load = useCallback(() => api.get('/transport/gps/alerts').then((r) => setAlerts(r.data ?? [])).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, ms); return () => clearInterval(t); }, [load, ms]);
  return alerts;
}

/** The "GPS alerts today" panel on Live Tracking. Clicking an alert selects its bus. */
export function GpsAlertsPanel({ alerts, onPick }) {
  const [all, setAll] = useState(false);
  if (!alerts.length) return <div className="card ga-none">✅ No GPS alerts today: no over speed, no bus off its route, every run started on time.</div>;
  const open = alerts.filter((a) => a.isOpen);
  const list = all ? alerts : alerts.slice(0, 4);
  return (
    <section className="card ga">
      <header className="ga-head">
        <b>🔔 GPS alerts today</b>
        {Object.entries(ALERT_KIND).map(([k, v]) => { const n = alerts.filter((a) => a.alertType === k).length; return n ? <span key={k} className="ga-count" style={{ '--ga': v.color }}>{v.icon} {n} {v.label.toLowerCase()}</span> : null; })}
        {open.length > 0 && <span className="ga-live">{open.length} going on now</span>}
      </header>
      <ul className="ga-list">
        {list.map((a) => {
          const k = ALERT_KIND[a.alertType] ?? ALERT_KIND.OverSpeed;
          const t = alertText(a);
          return (
            <li key={a.alertKey}>
              <button type="button" className={`ga-item ${a.isOpen ? 'open' : ''}`} style={{ '--ga': k.color }} onClick={() => onPick?.(a)}>
                <span className="ga-ico" aria-hidden="true">{k.icon}</span>
                <span className="ga-txt"><b>{t.title}</b><span className="muted small">{t.sub}</span></span>
                <span className="ga-tag">{a.isOpen ? 'Now' : 'Ended'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {alerts.length > 4 && <button type="button" className="link-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${alerts.length}`}</button>}
    </section>
  );
}
