import { useCallback, useEffect, useState } from 'react';
import { toast, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, isoDate } from '../format.js';
import { api, err, rs, downloadCsv, PAYMENT_COLOR, PAYMENT_TEXT, STATUS } from './shared.js';

const fyStart = () => { const t = new Date(); const y = t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1; return `${y}-04-01`; };
const sum = (rows, k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);

const REPORTS = [
  ['pending', 'Pending payments'], ['overdue', 'Overdue'], ['renewals', 'Renewals due (90 days)'],
  ['collections', 'Collections'], ['history', 'Renewal history'],
];

/** AMC reports: pending payments, overdue (invoices past due + blocked schools), renewals due, collections, renewal history. */
export function Reports({ onOpenSchool }) {
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(isoDate());
  const [tab, setTab] = useState('pending');
  const [data, setData] = useState(null);
  const load = useCallback(() => {
    api.get('/reports', { params: { from, to } }).then((r) => setData(r.data)).catch((e) => toast(err(e), 'error'));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const School = ({ r }) => <button type="button" className="link-btn" onClick={() => onOpenSchool(r.schoolCode)}><b>{r.schoolName}</b> <span className="muted small">{r.schoolCode}</span></button>;
  const money = (r) => [['AMC amount', (x) => x.amount], ['CGST', (x) => x.cgst], ['SGST', (x) => x.sgst], ['IGST', (x) => x.igst], ['Total', (x) => x.total]];

  let rows = []; let cols = []; let table = null;
  if (data) {
    if (tab === 'pending') {
      rows = data.pending;
      cols = [['School', (r) => r.schoolName], ['Code', (r) => r.schoolCode], ['Period', (r) => `${fmtDate(r.startDate)} - ${fmtDate(r.expiryDate)}`], ['Invoice', (r) => r.invoiceNo],
        ['Invoice date', (r) => fmtDate(r.invoiceDate)], ['Due', (r) => fmtDate(r.dueDate)], ['Status', (r) => PAYMENT_TEXT[r.paymentStatus]], ['Total', (r) => r.total], ['Days overdue', (r) => r.daysOverdue]];
      table = (
        <table className="grid"><thead><tr><th>School</th><th>Period</th><th>Invoice</th><th>Due</th><th>Status</th><th className="right">Total</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.schoolAmcId}><td><School r={r} /></td><td className="small">{fmtDate(r.startDate)} – {fmtDate(r.expiryDate)}</td>
              <td>{r.invoiceNo ?? <span className="muted">not invoiced</span>}<div className="muted small">{fmtDate(r.invoiceDate)}</div></td>
              <td>{fmtDate(r.dueDate)}{r.daysOverdue > 0 && <div className="tag bad">{r.daysOverdue} days overdue</div>}</td>
              <td><span className="ac-status" style={{ '--sc': PAYMENT_COLOR[r.paymentStatus] }}>{PAYMENT_TEXT[r.paymentStatus]}</span></td>
              <td className="right"><b>{rs(r.total)}</b></td></tr>))}
            {rows.length > 0 && <tr className="ac-total"><td colSpan={5}>Total outstanding</td><td className="right">{rs(sum(rows, 'total'))}</td></tr>}
          </tbody></table>);
    } else if (tab === 'overdue') {
      rows = data.overdueInvoices;
      cols = [['School', (r) => r.schoolName], ['Invoice', (r) => r.invoiceNo], ['Due', (r) => fmtDate(r.dueDate)], ['Days overdue', (r) => r.daysOverdue], ['Total', (r) => r.total]];
      table = (<>
        <div className="lp-sec">Invoices past their due date</div>
        <table className="grid"><thead><tr><th>School</th><th>Invoice</th><th>Due</th><th>Overdue</th><th className="right">Total</th></tr></thead>
          <tbody>{rows.map((r) => (<tr key={r.schoolAmcId}><td><School r={r} /></td><td>{r.invoiceNo}</td><td>{fmtDate(r.dueDate)}</td><td><span className="tag bad">{r.daysOverdue} days</span></td><td className="right"><b>{rs(r.total)}</b></td></tr>))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted center">No overdue invoices.</td></tr>}</tbody></table>
        <div className="lp-sec" style={{ marginTop: 16 }}>Schools blocked now (AMC expired / not active)</div>
        <table className="grid"><thead><tr><th>School</th><th>Status</th><th>AMC expired on</th></tr></thead>
          <tbody>{data.blocked.map((b) => (<tr key={b.schoolCode}><td><School r={b} /></td><td><span className="ac-status" style={{ '--sc': STATUS[b.status]?.[1] }}>{STATUS[b.status]?.[0] ?? b.status}</span></td><td>{fmtDate(b.expiryDate) || '—'}{b.daysLeft < 0 && <span className="muted small"> ({-b.daysLeft} days ago)</span>}</td></tr>))}
            {data.blocked.length === 0 && <tr><td colSpan={3} className="muted center">No school is blocked.</td></tr>}</tbody></table>
      </>);
    } else if (tab === 'renewals') {
      rows = data.renewalsDue;
      cols = [['School', (r) => r.schoolName], ['Code', (r) => r.schoolCode], ['AMC expiry', (r) => fmtDate(r.expiryDate)], ['Days left', (r) => r.daysLeft],
        ['Renewal', (r) => (r.openRenewal ? `${r.openInvoiceNo ? `Invoiced ${r.openInvoiceNo}` : 'Draft'} - ${PAYMENT_TEXT[r.openPaymentStatus] ?? ''}` : 'Not started')], ['Last AMC total', (r) => r.lastTotal]];
      table = (
        <table className="grid"><thead><tr><th>School</th><th>AMC expiry</th><th>Days left</th><th>Renewal</th><th className="right">Last AMC</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.schoolCode}><td><School r={r} /></td><td>{fmtDate(r.expiryDate)}</td>
              <td><span className="ac-status" style={{ '--sc': STATUS[r.status]?.[1] }}>{r.daysLeft} days</span></td>
              <td>{r.openRenewal ? <>{r.openInvoiceNo ? `Invoiced ${r.openInvoiceNo}` : 'Draft'} · <span style={{ color: PAYMENT_COLOR[r.openPaymentStatus] }}>{PAYMENT_TEXT[r.openPaymentStatus]}</span></> : <span className="tag warn">Not started</span>}</td>
              <td className="right">{rs(r.lastTotal)}</td></tr>))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted center">No AMC ends in the next 90 days without a paid renewal.</td></tr>}</tbody></table>);
    } else {
      rows = tab === 'collections' ? data.collections : data.history;
      cols = [['School', (r) => r.schoolName], ['Code', (r) => r.schoolCode], ['Type', (r) => r.amcType], ['Period', (r) => `${fmtDate(r.startDate)} - ${fmtDate(r.expiryDate)}`],
        ['Invoice', (r) => r.invoiceNo], ...money(), ['Paid on', (r) => fmtDate(r.paidOn)], ['Mode', (r) => r.paymentMode], ['Reference', (r) => r.paymentReference],
        ['Received', (r) => r.amountReceived], ['Renewal status', (r) => r.renewalStatus]];
      table = (
        <table className="grid"><thead><tr><th>School</th><th>Period</th><th>Invoice</th><th className="right">AMC</th><th className="right">CGST</th><th className="right">SGST</th><th className="right">IGST</th><th className="right">Total</th><th>{tab === 'collections' ? 'Paid' : 'Status'}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.schoolAmcId} className={r.renewalStatus === 'Cancelled' ? 'row-muted' : ''}><td><School r={r} /><div className="muted small">{r.amcType}</div></td>
              <td className="small">{fmtDate(r.startDate)} – {fmtDate(r.expiryDate)}</td><td className="small">{r.invoiceNo ?? '—'}</td>
              <td className="right">{rs(r.amount)}</td><td className="right">{rs(r.cgst)}</td><td className="right">{rs(r.sgst)}</td><td className="right">{rs(r.igst)}</td><td className="right"><b>{rs(r.total)}</b></td>
              <td className="small">{tab === 'collections' ? <>{fmtDate(r.paidOn)}<div className="muted">{r.paymentMode} {r.paymentReference ?? ''}</div></> : r.renewalStatus}</td></tr>))}
            {rows.length > 0 && <tr className="ac-total"><td colSpan={3}>Total ({rows.length})</td><td className="right">{rs(sum(rows, 'amount'))}</td><td className="right">{rs(sum(rows, 'cgst'))}</td>
              <td className="right">{rs(sum(rows, 'sgst'))}</td><td className="right">{rs(sum(rows, 'igst'))}</td><td className="right">{rs(sum(rows, 'total'))}</td><td>{tab === 'collections' ? `Received ${rs(sum(rows, 'amountReceived'))}` : ''}</td></tr>}
            {rows.length === 0 && <tr><td colSpan={9} className="muted center">Nothing in this date range.</td></tr>}</tbody></table>);
    }
  }

  return (
    <div className="ac-reports">
      <div className="hw-toolbar">
        <div className="hw-chips">{REPORTS.map(([k, l]) => <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="spacer" />
        {['collections', 'history'].includes(tab) && <>
          <label className="inline">From <DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="inline">To <DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </>}
        <button type="button" className="btn small" disabled={!rows.length} onClick={() => downloadCsv(`amc-${tab}-${isoDate()}.csv`, cols, rows)}>Export CSV</button>
      </div>
      <div className="card ac-table-card"><div className="table-wrap">{data ? table : <div className="muted" style={{ padding: 16 }}>Loading…</div>}</div></div>
    </div>
  );
}

const FIELDS = [
  ['Company', [['companyName', 'Company name *', 'wide'], ['address', 'Address', 'wide', 'textarea'], ['gstin', 'GSTIN'], ['pan', 'PAN'], ['stateName', 'State'], ['stateCode', 'State code (2 digits)'], ['phone', 'Phone'], ['email', 'Email']]],
  ['Bank / payment', [['bankAccountName', 'Account name'], ['bankName', 'Bank'], ['bankAccountNo', 'Account number'], ['bankIfsc', 'IFSC'], ['upiId', 'UPI ID']]],
  ['Invoice', [['invoicePrefix', 'Invoice prefix *'], ['defaultGstRate', 'Default GST rate % *', '', 'number'], ['sacCode', 'SAC code'], ['defaultAmcAmount', 'Default AMC amount (₹)', '', 'number'],
    ['paymentTermsDays', 'Payment due in (days)', '', 'number'], ['invoiceNotes', 'Notes printed on the invoice', 'wide', 'textarea']]],
];

/** The seller printed on every invoice (Central.VendorProfile). */
export function Settings() {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/settings').then((r) => setF(Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, v ?? ''])))).catch((e) => toast(err(e), 'error')); }, []);
  if (!f) return <div className="muted">Loading…</div>;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    const g = String(f.gstin).trim().toUpperCase();
    const errs = [];
    if (!String(f.companyName).trim() || f.companyName === 'Your Company Name') errs.push('Enter your company name.');
    if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) errs.push('GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5.');
    if (f.stateCode && !/^\d{2}$/.test(f.stateCode)) errs.push('State code is two digits.');
    if (g && f.stateCode && g.slice(0, 2) !== f.stateCode) errs.push('The GSTIN must start with the state code.');
    if (!(Number(f.defaultGstRate) >= 0 && Number(f.defaultGstRate) <= 28)) errs.push('GST rate: 0 to 28 %.');
    if (!/^[A-Za-z0-9-]{1,10}$/.test(String(f.invoicePrefix))) errs.push('Invoice prefix: up to 10 letters, digits or -.');
    if (f.bankIfsc && !/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(f.bankIfsc)) errs.push('IFSC is 11 characters, e.g. SBIN0001234.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try {
      const body = { ...f, gstin: g, defaultGstRate: Number(f.defaultGstRate), paymentTermsDays: Number(f.paymentTermsDays || 0),
        defaultAmcAmount: f.defaultAmcAmount === '' ? null : Number(f.defaultAmcAmount) };
      const { data } = await api.put('/settings', body); toast(data.message);
    } catch (e) { warn(err(e), 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <div className="card ac-settings">
      <p className="muted small" style={{ marginTop: 0 }}>These details are printed on every new invoice. Issued invoices keep the details they were issued with.
        The state code decides the tax: a school with the same state code gets CGST + SGST, another state IGST.</p>
      {FIELDS.map(([title, fields]) => (
        <div key={title}>
          <div className="lp-sec">{title}</div>
          <div className="form-grid">
            {fields.map(([k, label, wide, type]) => (
              <label key={k} className={wide}>{label}
                {type === 'textarea' ? <textarea rows={2} value={f[k]} onChange={(e) => set(k, e.target.value)} />
                  : <input type={type === 'number' ? 'number' : 'text'} value={f[k]} onChange={(e) => set(k, k === 'gstin' || k === 'bankIfsc' || k === 'pan' ? e.target.value.toUpperCase() : e.target.value)} />}
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="actions"><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save invoice settings'}</button></div>
    </div>
  );
}
