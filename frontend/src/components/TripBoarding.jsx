import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { confirm, saved, warn } from './alerts.jsx';
import { StudentAvatar } from './HostelArt.jsx';
import { fmtTime } from '../format.js';

/*
 * Pickup status on a bus trip (API: Controllers/TransportBoardingControllers.cs).
 *   <BoardingList> – the students of a running trip, stop by stop, with Picked up / Not picked up (morning) or
 *                    Dropped / Not on the bus (evening). The driver marks on My Trip; the office watches on Live
 *                    Tracking and can correct today's marks.
 *   <MyBusStatus>  – the student's own status today and how far the bus has come (counts per stop only).
 */

const hhmm = (v) => (v ? fmtTime(String(v).slice(11, 16) || String(v).slice(0, 5)) : '');
const timeOf = (v) => (v ? fmtTime(String(v).length > 8 ? String(v).slice(11, 16) : String(v).slice(0, 5)) : '');
export const STATUS = {
  Waiting: ['Waiting', '⏳', 'w'],
  PickedUp: ['Picked up', '✓', 'ok'],
  Dropped: ['Dropped', '✓', 'ok'],
  Missed: ['Not picked up', '✕', 'bad'],
};
const label = (s, session) => (s === 'Missed' && session === 'Evening' ? 'Not on the bus' : STATUS[s]?.[0] ?? s);

// run = { assignmentId } before Start trip: the first mark starts the trip (API run/mark), then onStarted() reloads My Trip.
export function BoardingList({ tripId, run = null, session, canMark = false, office = false, hereStopId = null, poll = 0, onStarted }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const url = tripId ? `/transport/boarding/trip/${tripId}` : `/transport/boarding/run?assignmentId=${run?.assignmentId}&session=${session}`;
  const load = useCallback(() => api.get(url).then((r) => { setRows(r.data); setError(''); }).catch((e) => setError(errorText(e))), [url]);
  // before Start trip: start it with this mark; returns the new trip id
  const startWith = async (r, status) => {
    const { data } = await api.post('/transport/boarding/run/mark', { assignmentId: run.assignmentId, session, studentId: r.studentId, status });
    saved(data.message, 'Trip started');
    return data.tripId;
  };
  useEffect(() => { setRows(null); load(); }, [load]);
  useEffect(() => { if (!poll) return undefined; const t = setInterval(load, poll); return () => clearInterval(t); }, [load, poll]);
  const stops = useMemo(() => {
    const m = new Map();
    (rows ?? []).forEach((r) => { if (!m.has(r.stopId)) m.set(r.stopId, { ...r, list: [] }); m.get(r.stopId).list.push(r); });
    return [...m.values()];
  }, [rows]);
  const done = session === 'Evening' ? 'Dropped' : 'PickedUp';
  async function mark(r, status) {
    if (status === 'Missed' && !(await confirm({ title: `${r.studentName}: ${session === 'Evening' ? 'not on the bus' : 'not picked up'}?`,
      text: 'The transport office and the student are told at once.', confirmText: 'Yes, mark it', danger: true }))) return;
    setBusy(r.studentId);
    try {
      if (!tripId) { await startWith(r, status); onStarted?.(); return; }
      const { data } = await api.post(`/transport/boarding/trip/${tripId}/mark`, { studentId: r.studentId, status, note: null }); saved(data.message); await load();
    }
    catch (e) { warn(errorText(e), 'Could not mark'); } finally { setBusy(null); }
  }
  async function markStop(s) {
    const left = s.list.filter((r) => r.boardingStatus === 'Waiting');
    if (!left.length) return;
    setBusy(`stop-${s.stopId}`);
    try {
      let id = tripId;
      for (const r of left) {
        if (!id) { id = await startWith(r, done); continue; }   // the first mark starts the trip
        await api.post(`/transport/boarding/trip/${id}/mark`, { studentId: r.studentId, status: done, note: null });
      }
      if (!tripId) { onStarted?.(); return; }
      saved(`${left.length} student${left.length === 1 ? '' : 's'} ${session === 'Evening' ? 'dropped' : 'picked up'} at ${s.stopName}.`); await load();
    } catch (e) { warn(errorText(e), 'Could not mark'); await load(); } finally { setBusy(null); }
  }
  const total = rows?.length ?? 0;
  const count = (st) => (rows ?? []).filter((r) => r.boardingStatus === st).length;
  return (
    <section className={`brd ${office ? 'office' : ''}`}>
      <header className="brd-head">
        <b>🧒 Students {session === 'Evening' ? 'to drop' : 'to pick up'}</b>
        {rows && <span className="brd-sum"><span className="ok">{count(done)} {session === 'Evening' ? 'dropped' : 'picked up'}</span><span className="w">{count('Waiting')} waiting</span>{count('Missed') > 0 && <span className="bad">{count('Missed')} {session === 'Evening' ? 'not on bus' : 'not picked up'}</span>}<span className="muted">of {total}</span></span>}
        {office && <button type="button" className="btn small" onClick={load}>↻</button>}
      </header>
      {error && <div className="alert error small">{error}</div>}
      {!rows && !error && <div className="muted small">Loading students…</div>}
      {rows && !rows.length && <div className="muted small">No student travels on this run.</div>}
      <ol className="brd-stops">
        {stops.map((s) => {
          const d = s.list.filter((r) => r.boardingStatus === done).length;
          const m = s.list.filter((r) => r.boardingStatus === 'Missed').length;
          const w = s.list.length - d - m;
          return (
            <li key={s.stopId} className={`brd-stop ${w === 0 ? 'cleared' : ''} ${hereStopId === s.stopId ? 'here' : ''}`}>
              <div className="brd-stop-head">
                <span className="brd-no">{s.stopOrder}</span>
                <div className="brd-stop-name"><b>{s.stopName}</b>{s.stopTime && <span className="muted small">{timeOf(s.stopTime)}</span>}{hereStopId === s.stopId && <span className="brd-here">📍 You are here</span>}</div>
                <span className="brd-counts">{d > 0 && <span className="ok">{d} ✓</span>}{w > 0 && <span className="w">{w} waiting</span>}{m > 0 && <span className="bad">{m} ✕</span>}</span>
                {canMark && w > 1 && <button type="button" className="btn small" disabled={busy != null} onClick={() => markStop(s)}>✓ All {w}</button>}
              </div>
              <ul className="brd-kids">
                {s.list.map((r) => {
                  const [, ico, tone] = STATUS[r.boardingStatus] ?? STATUS.Waiting;
                  return (
                    <li key={r.studentId} className={`brd-kid ${tone}`}>
                      <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={38} />
                      <div className="brd-who"><b>{r.studentName}</b><span className="muted small">{r.classSectionName}{r.rollNo ? ` · Roll ${r.rollNo}` : ''}</span></div>
                      <span className={`brd-st ${tone}`}>{ico} {label(r.boardingStatus, session)}{r.markedAt ? ` · ${hhmm(r.markedAt)}` : ''}</span>
                      {canMark && (
                        <div className="brd-acts">
                          <button type="button" className={`brd-b ok ${r.boardingStatus === done ? 'on' : ''}`} disabled={busy != null} aria-pressed={r.boardingStatus === done}
                            onClick={() => mark(r, r.boardingStatus === done ? 'Waiting' : done)} title={r.boardingStatus === done ? 'Undo' : ''}>✓ {session === 'Evening' ? 'Dropped' : 'Picked up'}</button>
                          <button type="button" className={`brd-b bad ${r.boardingStatus === 'Missed' ? 'on' : ''}`} disabled={busy != null} aria-pressed={r.boardingStatus === 'Missed'}
                            onClick={() => (r.boardingStatus === 'Missed' ? mark(r, 'Waiting') : mark(r, 'Missed'))}>✕ {session === 'Evening' ? 'Not on bus' : 'Not picked up'}</button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The student's bus today: their status and the bus's progress up to their stop. */
export function MyBusStatus() {
  const [d, setD] = useState(null);
  const load = useCallback(() => api.get('/transport/boarding/mine').then((r) => setD(r.data)).catch(() => setD({ trips: [], stops: [] })), []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  if (!d || !d.trips?.length) return null;
  return (
    <div className="mb-wrap">
      {d.trips.map((t) => {
        const stops = d.stops.filter((s) => s.tripId === t.tripId);
        const mine = stops.findIndex((s) => s.stopId === t.stopId);
        // the bus has reached the last stop where anyone is marked
        let reached = -1; stops.forEach((s, i) => { if (Number(s.done) + Number(s.missed) > 0) reached = i; });
        const away = mine - reached;
        const [, ico, tone] = STATUS[t.boardingStatus] ?? STATUS.Waiting;
        const running = !t.endedAt;
        return (
          <section key={t.tripId} className={`card mb ${tone}`}>
            <header className="mb-head">
              <span className="mb-bus" aria-hidden="true">🚌</span>
              <div><b>{t.session === 'Morning' ? 'Morning pickup' : 'Evening drop'}</b><div className="muted small">{t.routeCode} · {t.vehicleName} ({t.registrationNo}) · {running ? 'on the way' : 'trip ended'}</div></div>
              <span className={`brd-st big ${tone}`}>{ico} {label(t.boardingStatus, t.session)}{t.markedAt ? ` · ${hhmm(t.markedAt)}` : ''}</span>
            </header>
            {t.boardingStatus === 'Missed' && <div className="alert error small">You were marked {t.session === 'Evening' ? 'not on the bus' : 'not picked up'} at {t.stopName}. If this is wrong, call the transport office.</div>}
            {t.boardingStatus === 'Waiting' && running && (
              <div className="mb-eta">{reached < 0 ? <>The bus has started. Be ready at <b>{t.stopName}</b>{t.stopTime ? ` by ${timeOf(t.stopTime)}` : ''}.</>
                : away > 0 ? <>The bus is at <b>{stops[reached].stopName}</b>: your stop <b>{t.stopName}</b> is {away === 1 ? 'the next stop' : `${away} stops away`}.</>
                  : <>The bus is at <b>your stop</b> now.</>}</div>
            )}
            <ol className="mb-line">
              {stops.map((s, i) => (
                <li key={s.stopId} className={`${i <= reached ? 'past' : ''} ${s.stopId === t.stopId ? 'me' : ''}`}>
                  <span className="mb-dot" aria-hidden="true" />
                  <span className="mb-name">{s.stopName}{s.stopId === t.stopId ? ' (your stop)' : ''}</span>
                  <span className="muted small">{Number(s.done)}/{Number(s.students)} {t.session === 'Evening' ? 'dropped' : 'picked up'}{Number(s.missed) ? ` · ${s.missed} not` : ''}</span>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
