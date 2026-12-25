import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { GridTable, TypeBadge, useGrid } from '../components/ui.jsx';
import { fmtDuration } from '../components/usage.js';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

const ROLE_COLOR = { Admin: '#c4372f', Teacher: '#2457c5', Student: '#1f8a4c' };
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };
const PRESETS = [['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29]];

const COLUMNS = [
  { key: 'displayName', label: 'User', text: (u) => `${u.displayName} (${u.userName})` },
  { key: 'roleName', label: 'Role', text: (u) => u.roleName, filter: 'select', cell: (u) => <TypeBadge name={u.roleName} /> },
  { key: 'seconds', label: 'Time used', text: (u) => fmtDuration(u.seconds) },
  { key: 'daysUsed', label: 'Days', text: (u) => u.daysUsed },
  { key: 'avg', label: 'Avg per day', text: (u) => fmtDuration(u.seconds / Math.max(1, u.daysUsed)) },
  { key: 'screensUsed', label: 'Screens', text: (u) => u.screensUsed },
  { key: 'lastSeen', label: 'Last active', text: (u) => fmtDateTime(u.lastSeen) },
];

/**
 * Application Usage Time: how long each user worked in the app (active time only: a visible tab with mouse or
 * keyboard use in the last 5 minutes), per day and per screen, for a date range.
 */
export default function UsageReport() {
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDate());
  const [role, setRole] = useState('');
  const [data, setData] = useState(null);
  const [view, setView] = useState('cards');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    if (!from || !to) return;
    setError('');
    api.get('/usage/report', { params: { from, to } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [from, to]);
  useEffect(load, [load]);

  const users = useMemo(() => (data?.users ?? []).filter((u) => !role || u.roleName === role), [data, role]);
  const roles = useMemo(() => [...new Set((data?.users ?? []).map((u) => u.roleName))], [data]);
  const grid = useGrid(users, COLUMNS, { id: 'USAGE_REPORT', title: 'Application Usage Time', meta: [['Period', `${fmtDate(from)} to ${fmtDate(to)}`], ['Role', role || 'All roles']] });
  const total = users.reduce((a, u) => a + u.seconds, 0);
  const allTotal = (data?.users ?? []).reduce((a, u) => a + u.seconds, 0);
  const maxUser = Math.max(1, ...users.map((u) => u.seconds));
  const days = data?.days ?? [];
  const maxDay = Math.max(1, ...days.map((d) => d.seconds));
  const screens = (data?.screens ?? []).slice(0, 10);
  const maxScreen = Math.max(1, ...screens.map((s) => s.seconds));
  const dayCount = days.length || 1;
  const preset = PRESETS.find(([, n]) => from === daysAgo(n) && to === isoDate())?.[0];

  return (
    <div className="ur rpt">
      <div className="page-head"><h2>Application Usage Time</h2></div>
      <p className="muted small">Only active time is counted: the app is open and used in the last 5 minutes. Idle or hidden tabs are left out.</p>
      <div className="page-head">
        <div className="hw-chips">
          {PRESETS.map(([label, n]) => <button key={label} type="button" className={`chip ${preset === label ? 'on' : ''}`} onClick={() => { setFrom(daysAgo(n)); setTo(isoDate()); }}>{label}</button>)}
        </div>
        <label className="hostel-filter">From <DateInput value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To <DateInput value={to} max={isoDate()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      <Flash error={error} />

      {data && (
        <>
          <div className="hw-tiles">
            <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{fmtDuration(allTotal)}</b><span>Total time · {fmtDate(from)} – {fmtDate(to)}</span></div>
            <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{data.users.length}</b><span>Users active</span></div>
            <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{fmtDuration(allTotal / Math.max(1, data.users.length))}</b><span>Average per user</span></div>
            <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{fmtDuration(allTotal / dayCount)}</b><span>Average per day</span></div>
            <div className="hw-tile static" style={{ '--c': '#0f8b8d' }}><b className="ur-top">{data.screens[0]?.screenName ?? '—'}</b><span>Most used screen</span></div>
          </div>

          <div className="ur-grid">
            <section className="card ur-card">
              <h3>Time per day</h3>
              {days.length === 0 ? <div className="muted small">No usage in this range yet.</div> : (
                <div className="ur-days" role="img" aria-label="Time used per day">
                  {days.map((d) => (
                    <div key={d.usageDate} className="ur-day" title={`${fmtDate(d.usageDate)}: ${fmtDuration(d.seconds)} by ${d.users} user${d.users > 1 ? 's' : ''}`}>
                      <span className="ur-day-val">{fmtDuration(d.seconds)}</span>
                      <span className="ur-day-bar" style={{ height: `${Math.max(4, (d.seconds / maxDay) * 100)}%` }} />
                      <span className="ur-day-lbl">{new Date(`${String(d.usageDate).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="card ur-card">
              <h3>Most used screens</h3>
              {screens.length === 0 && <div className="muted small">No screens yet.</div>}
              {screens.map((s) => (
                <div key={s.screenCode} className="ur-bar-row">
                  <span className="ur-bar-name" title={s.screenName}>{s.screenName}</span>
                  <span className="ur-bar"><span style={{ width: `${(s.seconds / maxScreen) * 100}%` }} /></span>
                  <span className="ur-bar-val">{fmtDuration(s.seconds)}</span>
                </div>
              ))}
            </section>
          </div>

          <div className="hw-toolbar">
            <div className="hw-chips">
              <button type="button" className={`chip ${role === '' ? 'on' : ''}`} onClick={() => setRole('')}>All roles <span className="chip-n">{data.users.length}</span></button>
              {roles.map((r) => <button key={r} type="button" className={`chip ${role === r ? 'on' : ''}`} onClick={() => setRole(r)}>{r} <span className="chip-n">{data.users.filter((u) => u.roleName === r).length}</span></button>)}
            </div>
            <div className="spacer" />
            <span className="muted small">{fmtDuration(total)} shown</span>
            <div className="segmented" role="group" aria-label="View">
              <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Ranking</button>
              <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
            </div>
          </div>

          {view === 'table' ? (
            <GridTable grid={grid} rowKey={(u) => u.userId} total={users.length} empty="No usage in this range." />
          ) : (
            <div className="card ur-rank">
              {users.map((u, i) => (
                <div key={u.userId} className="ur-user" style={{ '--rc': ROLE_COLOR[u.roleName] ?? '#7b4fc4' }}>
                  <span className="ur-pos">{i + 1}</span>
                  <span className="ur-av">{initials(u.displayName)}</span>
                  <div className="ur-who"><b>{u.displayName}</b><span className="muted small">@{u.userName} · {u.roleName}</span></div>
                  <div className="ur-meter">
                    <span className="ur-bar"><span style={{ width: `${(u.seconds / maxUser) * 100}%` }} /></span>
                    <span className="muted small">{u.daysUsed} day{u.daysUsed > 1 ? 's' : ''} · avg {fmtDuration(u.seconds / Math.max(1, u.daysUsed))}/day{u.topScreen ? ` · mostly ${u.topScreen.replace(/_/g, ' ').toLowerCase()}` : ''}</span>
                  </div>
                  <div className="ur-time"><b>{fmtDuration(u.seconds)}</b><span className="muted small">last {fmtDateTime(u.lastSeen)}</span></div>
                </div>
              ))}
              {users.length === 0 && <div className="muted se-empty">No usage in this range.</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
