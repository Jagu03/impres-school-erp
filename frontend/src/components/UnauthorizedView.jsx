import { useCallback, useEffect, useState } from 'react';
import { Flash } from './alerts.jsx';
import { fmtDateTime, isoDate } from '../format.js';

const daysAgo = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return isoDate(d); };
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return isoDate(d); };

/** Addresses refused by IP control, or that would be refused (test mode). Approve / Block fill the form of the Rules tab. */
export default function UnauthorizedView({ http, base, errText, superAdmin, canAdd, onPick }) {
  const [days, setDays] = useState(6);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    http.get(`${base}/unauthorized`, { params: { from: daysAgo(days), to: tomorrow() } }).then((r) => { setRows(r.data); setError(''); }).catch((e) => setError(errText(e)));
  }, [http, base, errText, days]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div className="hw-toolbar">
        <div className="hw-chips">{[['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29]].map(([l, k]) => <button key={l} type="button" className={`chip ${days === k ? 'on' : ''}`} onClick={() => setDays(k)}>{l}</button>)}</div>
        <div className="spacer" /><button type="button" className="btn small" onClick={load}>Refresh</button>
      </div>
      <Flash error={error} />
      <div className="card"><div className="table-wrap"><table className="grid">
        <thead><tr><th>IP address</th><th className="right">Refused</th><th className="right">Would be refused</th><th>First attempt</th><th>Last attempt</th><th>Last user</th>{superAdmin && <th>School</th>}<th>Last tried</th><th>Now</th><th /></tr></thead>
        <tbody>
          {(rows ?? []).map((r) => {
            const l = r.lists ? r.lists.split(',') : [];
            return (
              <tr key={r.ipAddress}><td className="nowrap"><b>{r.ipAddress}</b></td><td className="right">{r.blocked}</td><td className="right">{r.wouldBlock}</td>
                <td className="small nowrap">{fmtDateTime(r.firstSeen)}</td><td className="small nowrap">{fmtDateTime(r.lastSeen)}</td>
                <td className="small">{r.userName ?? <span className="muted">not signed in</span>}{r.roleName && <div className="muted">{r.roleName}{r.users > 1 ? ` · ${r.users} users` : ''}</div>}</td>
                {superAdmin && <td className="small">{r.schoolCode || '—'}</td>}
                <td className="small apm-path"><b>{r.method}</b> {r.path}<div className="muted">{r.reason}</div></td>
                <td>{l.includes('Block') ? <span className="tag bad">blocked</span> : l.length ? <span className="tag ok">approved for {l.join(', ').toLowerCase()}</span> : <span className="tag">unknown</span>}</td>
                <td className="right nowrap">{canAdd && !l.includes('Block') && <><button type="button" className="btn small" onClick={() => onPick('approve', r.ipAddress)}>Approve</button> <button type="button" className="btn small" onClick={() => onPick('block', r.ipAddress)}>Block</button></>}</td></tr>);
          })}
          {rows?.length === 0 && <tr><td colSpan={superAdmin ? 10 : 9} className="muted center">No unauthorized access.</td></tr>}
          {!rows && !error && <tr><td colSpan={superAdmin ? 10 : 9} className="muted center">Loading…</td></tr>}
        </tbody></table></div></div>
      <p className="muted small">An IP address is a connection, not a person: everyone on the same Wi-Fi shares it.</p>
    </>
  );
}
