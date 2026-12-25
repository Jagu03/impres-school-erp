import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, saved, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { fmtDateTime, isoDate } from '../format.js';

/*
 * Hostel parent alerts (backend: Controllers/HostelParentAlertControllers.cs, database/School/25_HostelParentAlert.sql).
 *   MyAlerts     - student login: notices about the child (absent at roll call, went out, came back, not back on time)
 *   ParentAlerts - hostel office: what parents were told and whether they saw it; which events send a notice
 * Notices are made from the roll call and the gate register; they show in the app only (no email / SMS).
 */

export const ALERT_TYPES = [
  ['Absent', '🚫', '#dc2626', 'Absent at roll call'], ['Out', '🚪', '#2563eb', 'Went out of the gate'],
  ['In', '🏠', '#16a34a', 'Came back in'], ['Late', '⏰', '#d97706', 'Not back on time'],
  ['Class', '⭐', '#7c3aed', 'Special class'], ['Change', '🔁', '#0891b2', 'Timetable change'], ['Cancel', '✖️', '#64748b', 'Class cancelled'],
];
// the school's own notices and leave replies: in My Alerts only, not in the hostel office's list
const SCHOOL_TYPES = [
  ['DayAbsent', '🏫', '#dc2626', 'School attendance'], ['Bus', '🚌', '#d97706', 'School bus'], ['Homework', '📚', '#2563eb', 'Homework'], ['Circular', '📢', '#7c3aed', 'Circulars'],
  ['LeaveReply', '📝', '#16a34a', 'Leave reply'], ['Fees', '💳', '#0891b2', 'Fees'], ['Leave', '🛏️', '#16a34a', 'Hostel leave'],
];
const TYPE = Object.fromEntries([...ALERT_TYPES, ...SCHOOL_TYPES].map(([k, i, c, l]) => [k, { icon: i, color: c, label: l }]));
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };

function AlertRow({ a, onRead, student }) {
  const t = TYPE[a.alertType] ?? {};
  return (
    <article className={`card pa-row ${a.isRead ? '' : 'unread'}`} style={{ '--ac': t.color }} onClick={onRead && !a.isRead ? () => onRead(a) : undefined}>
      <span className="pa-ico" aria-hidden="true">{t.icon}</span>
      <div className="pa-body">
        {student}
        <b>{a.title}</b>
        <p>{a.message}</p>
        <span className="muted small">{fmtDateTime(a.eventTime)}{a.isRead ? ` · seen ${fmtDateTime(a.readDateTime)}` : ''}</span>
      </div>
      {!a.isRead && <span className="pa-dot" title="New" aria-label="New" />}
    </article>
  );
}

/* ---------------------------------------------------------------------------------------------- parent */
export function MyAlerts() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [only, setOnly] = useState('');
  const load = useCallback(() => api.get('/my-alerts').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const tell = () => window.dispatchEvent(new Event('erp-alerts-changed'));   // the bell refreshes its count
  async function read(a) {
    try { await api.post('/my-alerts/read', { alertId: a.alertId }); setRows((rs) => rs.map((x) => (x.alertId === a.alertId ? { ...x, isRead: true, readDateTime: new Date().toISOString() } : x))); tell(); } catch { /* ignore */ }
  }
  async function readAll() {
    try { const { data } = await api.post('/my-alerts/read', { alertId: null }); saved(data.message); await load(); tell(); } catch (e) { warn(errorText(e)); }
  }
  if (rows && !Array.isArray(rows)) return <div className="hostel-page"><div className="card mt-empty">🔔 <b>My Alerts is for parents and students.</b><p className="muted">Staff see the notices in Hostel Management › Parent Alerts.</p></div></div>;
  const list = (rows ?? []).filter((a) => !only || (only === 'new' ? !a.isRead : a.alertType === only));
  const unread = (rows ?? []).filter((a) => !a.isRead).length;
  const kinds = [...SCHOOL_TYPES, ...ALERT_TYPES].filter(([k]) => rows?.some?.((a) => a.alertType === k));   // only what this child has
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="My Alerts" text="Notices from the school about your child. Tap a notice to mark it as seen."
        art={<span className="tc-pump" aria-hidden="true">🔔</span>}>
        <div className="hb-stats"><span><b>{unread}</b> new</span><span><b>{(rows ?? []).length}</b> in 60 days</span></div>
        {unread > 0 && <button type="button" className="btn" onClick={readAll}>✓ Mark all as seen</button>}
      </HostelBanner>
      <div className="bed-legend">
        <button type="button" className={`chip ${!only ? 'on' : ''}`} onClick={() => setOnly('')}>All</button>
        <button type="button" className={`chip ${only === 'new' ? 'on' : ''}`} onClick={() => setOnly('new')}>New <span className="chip-n">{unread}</span></button>
        {kinds.map(([k, i, , l]) => <button key={k} type="button" className={`chip ${only === k ? 'on' : ''}`} onClick={() => setOnly(k)}>{i} {l}</button>)}
      </div>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : (
        <div className="pa-list">
          {list.map((a) => <AlertRow key={a.alertId} a={a} onRead={read} />)}
          {!list.length && <div className="card muted center">{rows.length ? 'No notices here.' : '✅ No notices in the last 60 days.'}</div>}
        </div>
      )}
    </div>
  );
}

/** Top-bar bell for student logins: unread notices, refreshed every 2 minutes and when My Alerts changes them. */
export function AlertBell({ onOpen }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const get = () => api.get('/my-alerts/count').then((r) => { if (live) setN(Number(r.data?.unread ?? 0)); }).catch(() => {});
    get();
    const t = setInterval(get, 120000);
    window.addEventListener('erp-alerts-changed', get);
    return () => { live = false; clearInterval(t); window.removeEventListener('erp-alerts-changed', get); };
  }, []);
  return (
    <button type="button" className="icon-btn pa-bell" title={n ? `${n} new notice${n === 1 ? '' : 's'} from the school` : 'School notices'} aria-label={`School notices${n ? `, ${n} new` : ''}`} onClick={onOpen}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>
      {n > 0 && <span className="pa-badge">{n > 9 ? '9+' : n}</span>}
    </button>
  );
}

/* ---------------------------------------------------------------------------------------------- office */
function SettingsCard({ canEdit }) {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/hostel-ops/parent-alerts/settings').then((r) => setS(r.data)).catch((e) => setError(errorText(e))); }, []);
  async function save() {
    setBusy(true); setError('');
    try { const { data } = await api.put('/hostel-ops/parent-alerts/settings', { absentOn: s.absentOn, outOn: s.outOn, inOn: s.inOn, lateOn: s.lateOn, lateGraceMinutes: Number(s.lateGraceMinutes) }); saved(data.message); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!s) return <Flash error={error} />;
  const key = { Absent: 'absentOn', Out: 'outOn', In: 'inOn', Late: 'lateOn' };
  return (
    <section className="card pa-settings">
      <b>⚙️ Which events send a notice to parents</b>
      <div className="pa-toggles">
        {ALERT_TYPES.map(([k, i, c, l]) => (
          <label key={k} className={`pa-toggle ${s[key[k]] ? 'on' : ''}`} style={{ '--ac': c }}>
            <input type="checkbox" checked={!!s[key[k]]} disabled={!canEdit} onChange={(e) => setS((x) => ({ ...x, [key[k]]: e.target.checked }))} />
            <span aria-hidden="true">{i}</span>{l}
          </label>
        ))}
        <label className="pa-grace small">Not back on time after <input type="number" min={0} max={600} value={s.lateGraceMinutes} disabled={!canEdit || !s.lateOn} onChange={(e) => setS((x) => ({ ...x, lateGraceMinutes: e.target.value }))} /> minutes</label>
        {canEdit && <button type="button" className="btn primary small" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
      </div>
      <span className="muted small">Notices show in the student login (My Alerts and the 🔔 bell); no email or SMS. Events before {fmtDateTime(s.startFrom)} never make notices.{s.modifiedByName ? ` Last changed by ${s.modifiedByName}.` : ''}</span>
      <Flash error={error} />
    </section>
  );
}

export function ParentAlerts({ rights }) {
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDate());
  const [type, setType] = useState('');
  const [seen, setSeen] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    api.get('/hostel-ops/parent-alerts', { params: { from, to } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [from, to]);
  const all = rows ?? [];
  const list = all.filter((a) => (!type || a.alertType === type) && (!seen || (seen === 'no' ? !a.isRead : a.isRead))
    && (!q || `${a.studentName} ${a.admissionNo} ${a.hostelName ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const presets = [['Today', 0], ['7 days', 6], ['30 days', 29]];
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Parent Alerts" text="Notices parents get in the student login when their child is absent at the roll call, goes out of the gate, comes back, or is not back on time. See what was sent and whether the parent has seen it."
        art={<span className="tc-pump" aria-hidden="true">🔔</span>}>
        <div className="hb-stats"><span><b>{all.length}</b> sent</span><span><b>{all.filter((a) => !a.isRead).length}</b> not seen yet</span></div>
      </HostelBanner>
      <SettingsCard canEdit={!!rights?.canEdit} />
      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${!type && !seen ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => { setType(''); setSeen(''); }}><b>{all.length}</b><span>All notices</span></button>
        {ALERT_TYPES.map(([k, i, c, l]) => <button key={k} type="button" className={`hw-tile ${type === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setType(type === k ? '' : k)} aria-pressed={type === k}><b>{all.filter((a) => a.alertType === k).length}</b><span>{i} {l}</span></button>)}
        <button type="button" className={`hw-tile ${seen === 'no' ? 'on' : ''}`} style={{ '--c': '#7c3aed' }} onClick={() => setSeen(seen === 'no' ? '' : 'no')} aria-pressed={seen === 'no'}><b>{all.filter((a) => !a.isRead).length}</b><span>Not seen by the parent</span></button>
      </div>
      <div className="page-head tc-range">
        <div className="bed-legend">{presets.map(([l, n]) => <button key={l} type="button" className={`chip ${from === daysAgo(n) && to === isoDate() ? 'on' : ''}`} onClick={() => { setFrom(daysAgo(n)); setTo(isoDate()); }}>{l}</button>)}</div>
        <label className="hostel-filter">From<DateInput value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} max={isoDate()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <input className="search" placeholder="Search student, admission no, hostel…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : (
        <div className="pa-list">
          {list.map((a) => (
            <AlertRow key={a.alertId} a={a} student={(
              <div className="pa-who"><AuthImg url={photoUrl('student', a.studentId, a.photoPath)} alt="" className="pa-av" fallback={<span className={`pa-av none ${a.gender === 'Female' ? 'f' : ''}`}>{a.studentName?.[0]}</span>} />
                <span><b>{a.studentName}</b> <span className="muted small">{a.admissionNo} · {a.classSectionName}{a.hostelName ? ` · ${a.hostelName}` : ''}</span></span>
                <span className={`status ${a.isRead ? 's-ok' : 's-warn'}`}>{a.isRead ? 'Seen by parent' : 'Not seen yet'}</span></div>
            )} />
          ))}
          {!list.length && <div className="card muted center">{all.length ? 'No notice matches.' : 'No notices in these dates.'}</div>}
        </div>
      )}
    </div>
  );
}
