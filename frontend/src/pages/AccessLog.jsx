import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast } from '../components/alerts.jsx';
import { fmtDateTime, isoDate } from '../format.js';

const STATUS = {
  Success: ['Signed in', '#1f8a4c'], WrongPassword: ['Wrong password', '#b7791f'], UnknownUser: ['Unknown user', '#c2410c'], Locked: ['Locked', '#c4372f'],
  Blocked: ['Blocked IP', '#7e22ce'], Inactive: ['Inactive login', '#64748b'], AmcExpired: ['Not active', '#64748b'], ClassAsked: ['Asked for class', '#2457c5'], OtpAsked: ['Password right, code asked', '#2457c5'],
};
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');
const nextDay = (iso) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + 1); return isoDate(d); };
const device = (ua = '') => {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(Boolean).join(' · ');
};
const statusText = (r) => (r.status === 'WrongPassword' && r.signInBy === 'DOB' ? 'Wrong details' : r.status === 'WrongPassword' && r.signInBy === 'OTP' ? 'Wrong code' : r.status === 'WrongPassword' && r.signInBy === 'StepUp' ? 'Wrong confirmation' : r.status === 'Success' && r.signInBy === 'StepUp' ? 'Confirmed identity' : STATUS[r.status]?.[0] ?? r.status);

/** Every sign-in attempt: who, when, from where and the result; accounts locked by wrong attempts. */
export default function AccessLog({ rights }) {
  const [f, setF] = useState({ from: isoDate(), to: isoDate(), status: '', search: '', ip: '' });
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(1);
  const [locked, setLocked] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const params = (x) => ({ from: x.from, to: nextDay(x.to), ...(x.status && { status: x.status }), ...(x.search && { search: x.search }), ...(x.ip && { ip: x.ip }) });

  const load = useCallback(async (p, x) => {
    setBusy(true); setError('');
    try {
      const [a, b] = await Promise.all([api.get('/access-log', { params: { ...params(x), page: p } }), api.get('/access-log/locked')]);
      setRows(a.data); setPage(p); setLocked(b.data);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }, []);
  useEffect(() => { load(1, f); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function unlock(u) {
    if (!(await confirm({ title: `Unlock ${u.displayName}?`, text: 'Check with the person first: someone else may be guessing the password.', confirmText: 'Unlock' }))) return;
    try { const r = await api.post(`/access-log/unlock/${u.userId}`); toast(r.data.message); load(page, f); } catch (e) { toast(errorText(e), 'error'); }
  }
  async function exportCsv() {
    setBusy(true);
    try {
      const { data } = await api.get('/access-log/export', { params: params(f) });
      const esc = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const cols = [['Time', (r) => r.attemptAt], ['User', (r) => r.userName ?? 'Unknown user'], ['Name', (r) => r.displayName], ['Role', (r) => r.roleName], ['IP address', (r) => r.ipAddress], ['Result', statusText], ['Reason', (r) => r.reason], ['Device', (r) => device(r.userAgent ?? '')]];
      const text = [cols.map(([h]) => h).join(','), ...data.map((r) => cols.map(([, g]) => esc(g(r))).join(','))].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
      a.download = `access-log-${f.from}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast(data.length >= 20000 ? 'First 20,000 rows exported. Narrow the dates for the rest.' : `${n(data.length)} rows exported.`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  const total = Number(rows?.[0]?.totalRows ?? 0);
  const pages = Math.max(1, Math.ceil(total / 50));
  return (
    <div className="apm">
      <div className="page-head"><h2>Access Log</h2></div>
      <Flash error={error} />
      {locked.length > 0 && (
        <section className="card apm-sec"><b>Too many wrong attempts in the last 15 minutes</b>
          {locked.map((u) => (
            <div key={u.userId} className="hw-toolbar"><span><b>{u.displayName}</b> <span className="muted small">{u.userName} · {u.roleName} · {u.wrong} wrong · opens by {fmtDateTime(u.opensBy)}</span></span>
              <div className="spacer" />{rights?.canEdit && <button type="button" className="btn small" onClick={() => unlock(u)}>Unlock</button>}</div>))}
        </section>)}
      <form className="card apm-filter" onSubmit={(e) => { e.preventDefault(); load(1, f); }}>
        <label>From<input type="date" value={f.from} max={isoDate()} onChange={set('from')} required /></label>
        <label>To<input type="date" value={f.to} max={isoDate()} onChange={set('to')} required /></label>
        <label>Result<select value={f.status} onChange={set('status')}><option value="">All</option><option value="Failed">All failed</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>User<input value={f.search} onChange={set('search')} maxLength={100} placeholder="Username or name" /></label>
        <label>IP address<input value={f.ip} onChange={set('ip')} maxLength={45} /></label>
        <div className="apm-filter-act"><button className="btn primary small" disabled={busy}>Search</button><button type="button" className="btn small" disabled={busy || !total} onClick={exportCsv}>Export CSV</button></div>
      </form>
      <div className="hw-toolbar"><span className="muted small">{rows ? `${n(total)} attempts · page ${page} of ${pages}` : 'Loading…'}</span><div className="spacer" />
        <button type="button" className="btn small" disabled={busy || page <= 1} onClick={() => load(page - 1, f)}>‹ Newer</button>
        <button type="button" className="btn small" disabled={busy || page >= pages} onClick={() => load(page + 1, f)}>Older ›</button></div>
      <div className="card"><div className="table-wrap"><table className="grid">
        <thead><tr><th>Date and time</th><th>User</th><th>Role</th><th>IP address</th><th>Result</th><th>Reason</th><th>Device</th></tr></thead>
        <tbody>
          {(rows ?? []).map((r) => (
            <tr key={r.accessLogId}><td className="nowrap small">{fmtDateTime(r.attemptAt)}</td>
              <td>{r.userName ? <>{r.displayName}<div className="muted small">{r.userName}</div></> : <span className="muted">{r.signInBy === 'DOB' ? 'Student sign-in' : 'Unknown user'}</span>}</td>
              <td className="small">{r.roleName}</td><td className="small nowrap">{r.ipAddress}</td>
              <td><span className="apm-out" style={{ '--c': STATUS[r.status]?.[1] ?? '#64748b' }}>{statusText(r)}</span></td><td className="small">{r.reason}</td><td className="small">{device(r.userAgent ?? '')}</td></tr>))}
          {rows?.length === 0 && <tr><td colSpan={7} className="muted center">No attempts.</td></tr>}
        </tbody></table></div></div>
      <p className="muted small">Kept for one year. Passwords and mistyped usernames are never stored.</p>
    </div>
  );
}
