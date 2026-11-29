import { useCallback, useEffect, useRef, useState } from 'react';
import { Flash, toast } from './alerts.jsx';
import { fmtDateTime, isoDate } from '../format.js';

/*
 * API monitor, used by the school screen (own school) and by the vendor console (every school).
 *   http : axios instance    base : '/monitor'    superAdmin : shows the school column and filter
 */
const OUTCOME = {
  Success: ['Success', '#1f8a4c'], ClientError: ['Failed (4xx)', '#b7791f'], ServerError: ['Server error', '#c4372f'],
  Blocked: ['Blocked', '#7e22ce'], Cancelled: ['Cancelled', '#64748b'],
};
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');
const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v ?? 0} ms`);
const daysAgo = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return isoDate(d); };
const nextDay = (iso) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + 1); return isoDate(d); };
const time = (v) => String(v ?? '').slice(11, 19);

function Tile({ value, label, color, title }) {
  return <div className="hw-tile static" style={{ '--c': color }} title={title}><b>{value}</b><span>{label}</span></div>;
}

function Totals({ t, pending }) {
  return (
    <div className="hw-tiles">
      <Tile value={n(t?.total)} label="Total requests" color="#2457c5" />
      {pending !== undefined && <Tile value={pending ?? '—'} label="Processing now" color="#0f8b8d" title="Requests being answered at this moment" />}
      <Tile value={n(t?.success)} label="Successful" color="#1f8a4c" />
      <Tile value={n(t?.clientError)} label="Failed (4xx)" color="#b7791f" title="Wrong password, not allowed, wrong data, not found" />
      <Tile value={n(t?.serverError)} label="Server errors (5xx)" color="#c4372f" title="Problems in the application or database" />
      <Tile value={n(t?.blocked)} label="Blocked" color="#7e22ce" title="Refused by IP control or the request limit" />
      <Tile value={n(t?.cancelled)} label="Cancelled" color="#64748b" title="The user closed the page before the answer" />
      <Tile value={ms(t?.averageMs)} label="Average time" color="#4f46e5" />
    </div>
  );
}

function Rows({ rows, superAdmin, short, onPick }) {
  return (
    <div className="card"><div className="table-wrap">
      <table className="grid">
        <thead><tr><th>Time</th>{superAdmin && <th>School</th>}<th>User</th><th>IP address</th><th>Request</th><th>Status</th><th className="right">Time taken</th><th>Reason</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const [label, color] = OUTCOME[r.outcome] ?? [r.outcome, '#64748b'];
            return (
              <tr key={r.requestLogId}>
                <td className="nowrap small" title={`Ref ${r.requestId}`}>{short ? time(r.startedAt) : `${fmtDateTime(r.startedAt)}`}<div className="muted apm-ref">{String(r.requestId).slice(0, 8)}</div></td>
                {superAdmin && <td className="small">{r.schoolCode || '—'}</td>}
                <td className="small">{r.userName ?? <span className="muted">not signed in</span>}{r.roleName && <div className="muted">{r.roleName}</div>}</td>
                <td className="small nowrap"><button type="button" className="link-btn" onClick={() => onPick?.(r.ipAddress)}>{r.ipAddress}</button></td>
                <td className="small apm-path"><b>{r.method}</b> {r.path}</td>
                <td className="nowrap"><span className="apm-out" style={{ '--c': color }}>{label} · {r.statusCode}</span></td>
                <td className={`right nowrap small ${r.durationMs >= 3000 ? 'apm-slow' : ''}`}>{ms(r.durationMs)}</td>
                <td className="small">{r.reason}{r.wouldBlock && <div className="apm-would">would be blocked (test mode)</div>}</td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={superAdmin ? 8 : 7} className="muted center">No requests.</td></tr>}
        </tbody>
      </table>
    </div></div>
  );
}

function PerMinute({ rows }) {
  const by = new Map((rows ?? []).map((r) => [Number(r.minutesAgo), r]));
  const list = Array.from({ length: 60 }, (_, i) => ({ ago: 59 - i, ...(by.get(59 - i) ?? { total: 0, serverError: 0, refused: 0 }) }));
  const max = Math.max(1, ...list.map((x) => x.total));
  return (
    <div className="card apm-chart-card">
      <div className="apm-chart-head"><b>Requests per minute, last 60 minutes</b><span className="muted small">highest {n(max)}</span>
        <span className="apm-key" style={{ '--c': '#2457c5' }}>successful</span><span className="apm-key" style={{ '--c': '#b7791f' }}>failed / blocked</span><span className="apm-key" style={{ '--c': '#c4372f' }}>server error</span></div>
      <div className="apm-chart" role="img" aria-label={`Requests per minute in the last hour, highest ${max}`}>
        {list.map((x) => (
          <span key={x.ago} className="apm-col" title={`${x.ago === 0 ? 'this minute' : `${x.ago} min ago`}: ${x.total} requests, ${x.refused} failed or blocked, ${x.serverError} server errors`}>
            <i style={{ height: `${(x.serverError / max) * 100}%`, background: '#c4372f' }} />
            <i style={{ height: `${(x.refused / max) * 100}%`, background: '#b7791f' }} />
            <i style={{ height: `${((x.total - x.refused - x.serverError) / max) * 100}%`, background: '#2457c5' }} />
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ApiMonitorView({ http, base, errText, superAdmin = false, schools = [] }) {
  const [tab, setTab] = useState('live');
  const [school, setSchool] = useState('');
  const [live, setLive] = useState(null);
  const [paused, setPaused] = useState(false);
  const [liveIp, setLiveIp] = useState('');
  const [error, setError] = useState('');
  const [f, setF] = useState({ from: isoDate(), to: isoDate(), outcome: '', ip: '', user: '', path: '', requestId: '', minMs: '' });
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [sum, setSum] = useState(null);
  const [range, setRange] = useState({ from: isoDate(), to: isoDate() });
  const [busy, setBusy] = useState(false);
  const sp = superAdmin && school ? { school } : {};
  const spKey = superAdmin ? school : '';
  const seq = useRef(0);

  // live: every 4 seconds, not while the browser tab is hidden
  useEffect(() => {
    if (tab !== 'live' || paused) return undefined;
    let stop = false; let t;
    const tick = async () => {
      if (!document.hidden) {
        try { const r = await http.get(`${base}/live`, { params: spKey ? { school: spKey } : {} }); if (!stop) { setLive(r.data); setError(''); } }
        catch (e) { if (!stop) setError(errText(e)); }
      }
      if (!stop) t = setTimeout(tick, 4000);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, [tab, paused, spKey, http, base, errText]);

  const params = useCallback((x) => {
    const o = { from: x.from, to: x.to ? nextDay(x.to) : undefined };
    ['outcome', 'ip', 'user', 'path', 'requestId', 'minMs'].forEach((k) => { if (x[k]) o[k] = x[k]; });
    return o;
  }, []);

  const search = async (p = 1, x = f) => {
    const s = ++seq.current;
    setBusy(true); setError('');
    try { const r = await http.get(`${base}/requests`, { params: { ...params(x), page: p, ...sp } }); if (s === seq.current) { setRows(r.data); setPage(p); } }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const summary = async () => {
    setBusy(true); setError('');
    try { setSum((await http.get(`${base}/summary`, { params: { ...params(range), ...sp } })).data); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  useEffect(() => { if (tab === 'history') search(1); if (tab === 'ips' || tab === 'slow') summary(); }, [tab, spKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickIp = (ip) => { const x = { ...f, ip }; setF(x); if (tab === 'history') search(1, x); else setTab('history'); };

  async function exportCsv() {
    setBusy(true);
    try {
      const { data } = await http.get(`${base}/export`, { params: { ...params(f), ...sp } });
      const esc = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const cols = [['Time', 'startedAt'], ...(superAdmin ? [['School', 'schoolCode']] : []), ['User', 'userName'], ['Role', 'roleName'], ['IP address', 'ipAddress'], ['Method', 'method'], ['Path', 'path'],
        ['Status', 'statusCode'], ['Outcome', 'outcome'], ['Milliseconds', 'durationMs'], ['Reason', 'reason'], ['Reference', 'requestId']];
      const text = [cols.map(([h]) => h).join(','), ...data.map((r) => cols.map(([, k]) => esc(r[k])).join(','))].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
      a.download = `api-requests-${f.from}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast(data.length >= 50000 ? 'First 50,000 rows exported. Narrow the dates for the rest.' : `${n(data.length)} rows exported.`);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  const total = Number(rows?.[0]?.totalRows ?? 0);
  const pages = Math.max(1, Math.ceil(total / 50));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const shownLive = (live?.recent ?? []).filter((r) => !liveIp || r.ipAddress === liveIp);

  return (
    <div className="apm">
      <div className="hw-toolbar">
        <div className="segmented" role="tablist">
          {[['live', 'Live'], ['history', 'All requests'], ['ips', 'IP addresses'], ['slow', 'Slow requests']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>))}
        </div>
        <div className="spacer" />
        {superAdmin && (
          <select value={school} onChange={(e) => setSchool(e.target.value)} aria-label="School">
            <option value="">All schools</option>
            {schools.map((s) => <option key={s.schoolCode} value={s.schoolCode}>{s.schoolName} ({s.schoolCode})</option>)}
          </select>)}
        {tab === 'live' && <button type="button" className="btn small" onClick={() => setPaused(!paused)}>{paused ? '▶ Resume' : '⏸ Pause'}</button>}
      </div>
      <Flash error={error} />

      {tab === 'live' && (live ? <>
        {!live.running && <div className="alert error small">The gateway is not running or not recording. Numbers below are from what was recorded earlier.</div>}
        {live.running && live.apiHealthy === false && <div className="alert error small">The School ERP application is not answering the gateway.</div>}
        {live.unlocked && <div className="alert error small">Emergency unlock is on: admin addresses are not checked until the unlock file on the server is deleted.</div>}
        {Number(live.skipped) > 0 && <p className="muted small">{n(live.skipped)} request details were not saved (busy server or database stopped). Totals are still counted.</p>}
        <p className="muted small apm-cap">Today · {paused ? 'paused' : 'refreshes every 4 seconds'}{live.running ? ` · gateway running since ${fmtDateTime(live.gatewayStarted)}` : ''}</p>
        <Totals t={live.totals} pending={live.running ? live.pending : null} />
        <PerMinute rows={live.perMinute} />
        <div className="hw-toolbar"><b>Latest {shownLive.length} requests</b>{liveIp && <button type="button" className="chip on" onClick={() => setLiveIp('')}>{liveIp} ✕</button>}</div>
        <Rows rows={shownLive} superAdmin={superAdmin} short onPick={setLiveIp} />
      </> : !error && <div className="card muted">Loading…</div>)}

      {tab === 'history' && <>
        <form className="card apm-filter" onSubmit={(e) => { e.preventDefault(); search(1); }}>
          <label>From<input type="date" value={f.from} max={isoDate()} onChange={set('from')} required /></label>
          <label>To<input type="date" value={f.to} max={isoDate()} onChange={set('to')} required /></label>
          <label>Result<select value={f.outcome} onChange={set('outcome')}>
            <option value="">All</option><option value="Success">Successful</option><option value="Failed">All failed</option><option value="ClientError">Failed (4xx)</option>
            <option value="ServerError">Server errors (5xx)</option><option value="Blocked">Blocked</option><option value="WouldBlock">Would be blocked (test)</option><option value="Cancelled">Cancelled</option>
          </select></label>
          <label>IP address<input value={f.ip} onChange={set('ip')} maxLength={45} /></label>
          <label>Username<input value={f.user} onChange={set('user')} maxLength={50} /></label>
          <label>Request contains<input value={f.path} onChange={set('path')} maxLength={100} placeholder="/api/marks" /></label>
          <label>Slower than (ms)<input type="number" min="0" max="600000" value={f.minMs} onChange={set('minMs')} /></label>
          <label>Full reference<input value={f.requestId} onChange={set('requestId')} maxLength={32} /></label>
          <div className="apm-filter-act"><button className="btn primary small" disabled={busy}>Search</button><button type="button" className="btn small" disabled={busy || !total} onClick={exportCsv}>Export CSV</button></div>
        </form>
        <div className="hw-toolbar"><span className="muted small">{rows ? `${n(total)} requests · page ${page} of ${pages}` : 'Loading…'}</span><div className="spacer" />
          <button type="button" className="btn small" disabled={busy || page <= 1} onClick={() => search(page - 1)}>‹ Newer</button>
          <button type="button" className="btn small" disabled={busy || page >= pages} onClick={() => search(page + 1)}>Older ›</button></div>
        {rows && <Rows rows={rows} superAdmin={superAdmin} onPick={pickIp} />}
        <p className="muted small">Up to 31 days at a time. Details are kept 30 days. Passwords, form data and page parameters are never recorded.</p>
      </>}

      {(tab === 'ips' || tab === 'slow') && <>
        <div className="hw-toolbar">
          <div className="hw-chips">
            {[['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29]].map(([l, k]) => (
              <button key={l} type="button" className={`chip ${range.from === daysAgo(k) ? 'on' : ''}`} onClick={() => setRange({ from: daysAgo(k), to: isoDate() })}>{l}</button>))}
          </div>
          <button type="button" className="btn small" disabled={busy} onClick={summary}>Show</button>
        </div>
        {sum && <Totals t={sum.totals} />}
        {sum && tab === 'ips' && (
          <div className="card"><div className="table-wrap"><table className="grid">
            <thead><tr><th>IP address</th><th className="right">Requests</th><th className="right">Failed</th><th className="right">Wrong logins</th><th className="right">Blocked</th><th className="right">Would be blocked</th><th className="right">Users</th>{superAdmin && <th className="right">Schools</th>}<th>First seen</th><th>Last seen</th></tr></thead>
            <tbody>
              {sum.ips.map((i) => (
                <tr key={i.ipAddress}><td><button type="button" className="link-btn" onClick={() => pickIp(i.ipAddress)}>{i.ipAddress}</button></td>
                  <td className="right">{n(i.total)}</td><td className="right">{n(i.failed)}</td><td className={`right ${i.failedLogins >= 10 ? 'apm-slow' : ''}`}>{n(i.failedLogins)}</td><td className="right">{n(i.blocked)}</td><td className="right">{n(i.wouldBlock)}</td>
                  <td className="right">{n(i.users)}</td>{superAdmin && <td className="right">{n(i.schools)}</td>}<td className="small nowrap">{fmtDateTime(i.firstSeen)}</td><td className="small nowrap">{fmtDateTime(i.lastSeen)}</td></tr>))}
              {sum.ips.length === 0 && <tr><td colSpan={superAdmin ? 10 : 9} className="muted center">No requests.</td></tr>}
            </tbody></table></div></div>)}
        {sum && tab === 'slow' && (
          <div className="card"><div className="table-wrap"><table className="grid">
            <thead><tr><th>Request</th><th className="right">Times</th><th className="right">Average</th><th className="right">95% finish within</th><th className="right">Slowest</th><th className="right">Server errors</th></tr></thead>
            <tbody>
              {sum.slow.map((s) => (
                <tr key={s.method + s.route}><td className="small apm-path"><b>{s.method}</b> {s.route}</td><td className="right">{n(s.total)}</td><td className="right">{ms(s.averageMs)}</td>
                  <td className={`right ${s.p95Ms >= 3000 ? 'apm-slow' : ''}`}>{ms(s.p95Ms)}</td><td className="right">{ms(s.maxMs)}</td><td className="right">{n(s.serverErrors)}</td></tr>))}
              {sum.slow.length === 0 && <tr><td colSpan={6} className="muted center">No requests.</td></tr>}
            </tbody></table></div></div>)}
        {!sum && <div className="card muted">Loading…</div>}
      </>}
    </div>
  );
}
