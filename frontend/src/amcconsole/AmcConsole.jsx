import { useCallback, useEffect, useMemo, useState } from 'react';
import { Flash } from '../components/alerts.jsx';
import { fmtDate, fmtDateTime } from '../format.js';
import { api, err, rs, TOKEN, STATUS, PAYMENT_COLOR, PAYMENT_TEXT, downloadInvoice, shareInvoice, downloadCsv } from './shared.js';
import SchoolDrawer from './SchoolDrawer.jsx';
import ApiMonitorView from '../components/ApiMonitorView.jsx';
import IpControlView from '../components/IpControlView.jsx';
import { Reports, Settings } from './ReportsAndSettings.jsx';

/*
 * Centralized AMC console for the vendor's Super Admin: every school's AMC, invoices, payments, documents and reports.
 * Separate sign-in (Central.SuperAdmin) and token; nothing here is reachable from a school login.
 */
function Login({ onDone }) {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [e, setE] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev) {
    ev.preventDefault(); setE(''); setBusy(true);
    try {
      const { data } = await api.post('/login', { userName: u, password: p });
      sessionStorage.setItem(TOKEN, data.token);
      onDone(data);
    } catch (x) { setE(err(x)); } finally { setBusy(false); }
  }
  return (
    <div className="ac-login">
      <form className="ac-login-card" onSubmit={submit}>
        <div className="ac-logo" aria-hidden="true">🛡️</div>
        <h2>AMC Console</h2>
        <p className="muted small">Vendor Super Admin only. School users cannot sign in here.</p>
        {e && <div className="alert error small">{e}</div>}
        <label>Username<input value={u} onChange={(x) => setU(x.target.value)} autoComplete="username" autoFocus /></label>
        <label>Password<input type="password" value={p} onChange={(x) => setP(x.target.value)} autoComplete="current-password" /></label>
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

function InvoicesTab({ schools }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => { api.get('/invoices').then((r) => setRows(r.data)).catch(() => setRows([])); }, []);
  const contact = (code) => { const s = schools.find((x) => x.schoolCode === code); return { email: s?.email, mobile: s?.mobileNo }; };
  const list = (rows ?? []).filter((i) => (!status || (status === 'Cancelled' ? i.invoiceStatus === 'Cancelled' : i.invoiceStatus === 'Issued' && i.paymentStatus === status))
    && (!q.trim() || `${i.invoiceNo} ${i.schoolName} ${i.schoolCode}`.toLowerCase().includes(q.trim().toLowerCase())));
  const cols = [['Invoice', (i) => i.invoiceNo], ['Date', (i) => fmtDate(i.invoiceDate)], ['School', (i) => i.schoolName], ['Code', (i) => i.schoolCode],
    ['Period', (i) => `${fmtDate(i.periodStart)} - ${fmtDate(i.periodEnd)}`], ['Taxable', (i) => i.amount], ['CGST', (i) => i.cgstAmount], ['SGST', (i) => i.sgstAmount],
    ['IGST', (i) => i.igstAmount], ['Total', (i) => i.totalAmount], ['Status', (i) => (i.invoiceStatus === 'Cancelled' ? 'Cancelled' : i.paymentStatus)]];
  return (
    <>
      <div className="hw-toolbar">
        <div className="hw-chips">
          {[['', 'All'], ['Pending', 'Payment pending'], ['Received', 'To verify'], ['Paid', 'Paid'], ['Cancelled', 'Cancelled']].map(([k, l]) => (
            <button key={l} type="button" className={`chip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{l}</button>))}
        </div>
        <div className="spacer" />
        <input className="search" placeholder="Invoice no, school…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn small" disabled={!list.length} onClick={() => downloadCsv('amc-invoices.csv', cols, list)}>Export CSV</button>
      </div>
      <div className="card ac-table-card"><div className="table-wrap">
        <table className="grid">
          <thead><tr><th>Invoice</th><th>School</th><th>Period</th><th className="right">Taxable</th><th className="right">GST</th><th className="right">Total</th><th>Status</th><th /></tr></thead>
          <tbody>
            {list.map((i) => (
              <tr key={i.amcInvoiceId} className={i.invoiceStatus === 'Cancelled' ? 'row-muted' : ''}>
                <td><b>{i.invoiceNo}</b><div className="muted small">{fmtDate(i.invoiceDate)}</div></td>
                <td>{i.schoolName}<div className="muted small">{i.schoolCode}</div></td>
                <td className="small">{fmtDate(i.periodStart)} – {fmtDate(i.periodEnd)}</td>
                <td className="right">{rs(i.amount)}</td>
                <td className="right small">{i.taxMode === 'Intra' ? `C ${rs(i.cgstAmount)} + S ${rs(i.sgstAmount)}` : `IGST ${rs(i.igstAmount)}`}</td>
                <td className="right"><b>{rs(i.totalAmount)}</b></td>
                <td>{i.invoiceStatus === 'Cancelled' ? <span className="tag bad" title={i.cancelReason}>Cancelled</span>
                  : <span className="ac-status" style={{ '--sc': PAYMENT_COLOR[i.paymentStatus] }}>{PAYMENT_TEXT[i.paymentStatus]}</span>}</td>
                <td className="right nowrap ac-acts">
                  <button type="button" className="btn small" onClick={() => downloadInvoice(i.amcInvoiceId)}>PDF</button>
                  {i.invoiceStatus === 'Issued' && <>
                    <button type="button" className="btn small" onClick={() => shareInvoice(i.amcInvoiceId, 'email', contact(i.schoolCode))}>Email</button>
                    <button type="button" className="btn small" onClick={() => shareInvoice(i.amcInvoiceId, 'whatsapp', contact(i.schoolCode))}>WhatsApp</button>
                  </>}
                </td>
              </tr>
            ))}
            {rows && list.length === 0 && <tr><td colSpan={8} className="muted center">No invoices.</td></tr>}
            {!rows && <tr><td colSpan={8} className="muted center">Loading…</td></tr>}
          </tbody>
        </table>
      </div></div>
    </>
  );
}

export default function AmcConsole() {
  const [me, setMe] = useState(() => (sessionStorage.getItem(TOKEN) ? { displayName: '' } : null));
  const [data, setData] = useState(null);
  const [audit, setAudit] = useState(null);
  const [tab, setTab] = useState('schools');
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [manage, setManage] = useState(null);       // school code
  const [error, setError] = useState('');

  const signOut = () => { sessionStorage.removeItem(TOKEN); setMe(null); setData(null); };
  const load = useCallback(() => {
    setError('');
    api.get('/schools').then((r) => setData(r.data)).catch((x) => { if (x?.response?.status === 401) signOut(); else setError(err(x)); });
    api.get('/audit').then((r) => setAudit(r.data)).catch(() => {});
  }, []);
  useEffect(() => { if (me) load(); }, [me, load]);

  const schools = useMemo(() => data?.schools ?? [], [data]);
  const match = (s, k) => (k === 'Blocked' ? s.blocked : k === 'Invoiced' ? s.openInvoiceNo && s.openPaymentStatus === 'Pending'
    : k === 'Verify' ? s.openPaymentStatus === 'Received' : s.status === k);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return schools.filter((s) => (!filter || match(s, filter)) && (!t || `${s.schoolName} ${s.schoolCode} ${s.email ?? ''} ${s.mobileNo ?? ''}`.toLowerCase().includes(t)))
      .sort((a, b) => (a.daysLeft ?? -9999) - (b.daysLeft ?? -9999));
  }, [schools, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return <Login onDone={(u) => setMe(u)} />;

  return (
    <div className="ac">
      <header className="ac-bar">
        <span className="ac-logo sm" aria-hidden="true">🛡️</span>
        <b>AMC Console</b>
        <span className="muted small">All schools · Super Admin</span>
        <div className="spacer" />
        {data && <span className={`tag ${data.canSign ? 'ok' : 'bad'}`}>{data.canSign ? 'Licence signing ready' : 'No signing key on this server'}</span>}
        <button type="button" className="btn small" onClick={signOut}>Sign out</button>
      </header>

      <main className="ac-main">
        <Flash error={error} />
        <div className="segmented ac-tabs" role="tablist">
          {[['schools', 'Schools'], ['invoices', 'Invoices'], ['reports', 'Reports'], ['monitor', 'API monitor'], ['ip', 'IP control'], ['audit', 'Activity log'], ['settings', 'Invoice settings']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>))}
        </div>

        {tab === 'schools' && <>
          <div className="hw-tiles">
            {[['', 'All schools', schools.length, '#2457c5'], ['Active', 'Active', schools.filter((s) => s.status === 'Active').length, '#1f8a4c'],
              ['Reminder', 'Renewal due ≤ 30 days', schools.filter((s) => s.status === 'Reminder').length, '#b7791f'],
              ['Warning', 'Expiring ≤ 7 days', schools.filter((s) => s.status === 'Warning').length, '#c2410c'],
              ['Blocked', 'Blocked', schools.filter((s) => s.blocked).length, '#c4372f'],
              ['Invoiced', 'Invoiced · unpaid', schools.filter((s) => match(s, 'Invoiced')).length, '#2457c5'],
              ['Verify', 'Payment to verify', schools.filter((s) => match(s, 'Verify')).length, '#7b4fc4']].map(([k, label, n, c]) => (
              <button key={label} type="button" className={`hw-tile ${filter === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setFilter(k)}><b>{n}</b><span>{label}</span></button>
            ))}
          </div>
          <div className="hw-toolbar">
            <span className="muted small">{list.length} of {schools.length} schools · sorted by days left</span>
            <div className="spacer" />
            <input className="search" placeholder="School name, code, email, mobile…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" className="btn small" onClick={load}>Refresh</button>
          </div>
          <div className="card ac-table-card"><div className="table-wrap">
            <table className="grid ac-table">
              <thead><tr><th>School</th><th>AMC start</th><th>AMC expiry</th><th>Period</th><th>Access</th><th>Renewal / payment</th><th /></tr></thead>
              <tbody>
                {list.map((s) => {
                  const [label, color] = STATUS[s.status] ?? [s.status, '#64748b'];
                  const total = s.startDate && s.expiryDate ? new Date(s.expiryDate) - new Date(String(s.startDate).slice(0, 10)) : 0;
                  const used = total ? Math.min(100, Math.max(0, ((Date.now() - new Date(String(s.startDate).slice(0, 10))) / total) * 100)) : 0;
                  return (
                    <tr key={s.schoolCode} className={s.blocked ? 'ac-blocked' : ''}>
                      <td><button type="button" className="link-btn" onClick={() => setManage(s.schoolCode)}><b>{s.schoolName}</b></button>
                        <div className="muted small">{s.schoolCode} · {s.hostingType}{s.gstin ? ` · GSTIN ${s.gstin}` : ''}</div></td>
                      <td className="nowrap">{s.startDate ? fmtDate(s.startDate) : '—'}</td>
                      <td className="nowrap"><b>{s.expiryDate ? fmtDate(s.expiryDate) : '—'}</b></td>
                      <td>{s.expiryDate ? <>
                        <span className="ac-bar-track"><span style={{ width: `${used}%`, background: color }} /></span>
                        <span className="small" style={{ color }}>{s.daysLeft < 0 ? `expired ${-s.daysLeft} day${s.daysLeft === -1 ? '' : 's'} ago` : `${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left`}</span>
                      </> : <span className="muted small">—</span>}</td>
                      <td><span className="ac-status" style={{ '--sc': color }}>{label}</span></td>
                      <td className="small">
                        {s.openAmcId ? <>
                          <div>{fmtDate(s.openStartDate)} – {fmtDate(s.openExpiryDate)} · <b>{rs(s.openTotal)}</b></div>
                          <div style={{ color: PAYMENT_COLOR[s.openPaymentStatus] }}>{s.openInvoiceNo ? `${s.openInvoiceNo} · ` : 'Draft · '}{PAYMENT_TEXT[s.openPaymentStatus]}</div>
                        </> : s.paidOn ? <span className="muted">Paid {fmtDate(s.paidOn)}{s.totalAmount != null ? ` · ${rs(s.totalAmount)}` : ''}</span> : <span className="muted">—</span>}
                      </td>
                      <td className="right nowrap"><button type="button" className={`btn small ${s.blocked || s.status === 'Warning' || s.openPaymentStatus === 'Received' ? 'primary' : ''}`} onClick={() => setManage(s.schoolCode)}>Manage</button></td>
                    </tr>
                  );
                })}
                {data && list.length === 0 && <tr><td colSpan={7} className="muted center">No schools match.</td></tr>}
                {!data && <tr><td colSpan={7} className="muted center">Loading…</td></tr>}
              </tbody>
            </table>
          </div></div>
          <p className="muted small">Each school is checked on its own: reminder from 30 days before expiry, warning from 7 days, blocked after the expiry date
            until a renewal's payment is verified here. Uploading a receipt never opens access by itself.</p>
        </>}

        {tab === 'invoices' && <InvoicesTab schools={schools} />}
        {tab === 'reports' && <Reports onOpenSchool={(c) => setManage(c)} />}
        {tab === 'monitor' && <ApiMonitorView http={api} base="/monitor" errText={err} superAdmin schools={schools} />}
        {tab === 'ip' && <IpControlView http={api} base="/ip-rules" errText={err} superAdmin schools={schools} />}
        {tab === 'settings' && <Settings />}
        {tab === 'audit' && (
          <div className="card ac-table-card"><div className="table-wrap">
            <table className="grid">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>School</th><th>Details</th><th>IP</th></tr></thead>
              <tbody>
                {(audit ?? []).map((a) => (
                  <tr key={a.amcAuditId}><td className="nowrap">{fmtDateTime(a.createdDateTime)}</td><td>{a.userName}</td>
                    <td><span className={`tag ${a.action === 'SignInFailed' ? 'bad' : a.action === 'PaymentVerified' ? 'ok' : ''}`}>{a.action}</span></td>
                    <td>{a.schoolCode}</td><td className="small">{a.details}</td><td className="muted small">{a.ipAddress}</td></tr>
                ))}
                {audit?.length === 0 && <tr><td colSpan={6} className="muted center">Nothing yet.</td></tr>}
              </tbody>
            </table>
          </div></div>
        )}
      </main>

      {manage && <SchoolDrawer code={manage} canSign={!!data?.canSign} onClose={() => setManage(null)} onChanged={load} />}
    </div>
  );
}
