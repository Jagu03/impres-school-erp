import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, confirm, toast, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import {
  api, err, d, rs, addYear, addDays, taxes, autoTaxMode, PAYMENT_MODES, DOC_TYPES, docTypeName, STEPS, RENEWAL_COLOR, PAYMENT_COLOR, PAYMENT_TEXT,
  downloadInvoice, viewInvoice, shareInvoice, openDocument,
} from './shared.js';

/* Manage one school: AMC periods (add / edit / invoice / receipt / verify / cancel), invoices, documents, details. */

function Steps({ status }) {
  if (status === 'Cancelled') return <span className="ac-status" style={{ '--sc': RENEWAL_COLOR.Cancelled }}>Cancelled</span>;
  const at = STEPS.indexOf(status);
  return (
    <ol className="lp-steps ac-steps" aria-label={`Renewal status: ${status}`}>
      {STEPS.map((s, i) => <li key={s} className={`${i < at ? 'done' : ''} ${i === at ? 'now' : ''}`}><span />{s}</li>)}
    </ol>
  );
}

/** Add / edit an AMC period with live GST. */
function AmcForm({ school, record, vendor, lastExpiry, onDone, onCancel }) {
  const start0 = record ? d(record.amcStartDate) : lastExpiry && lastExpiry >= isoDate() ? addDays(lastExpiry, 1) : isoDate();
  const [f, setF] = useState(record ? {
    startDate: d(record.amcStartDate), expiryDate: d(record.amcExpiryDate), amount: record.amount ?? vendor?.defaultAmcAmount ?? '',
    gstRate: record.gstRate ?? vendor?.defaultGstRate ?? 18, taxMode: record.taxMode ?? autoTaxMode(school.stateCode, vendor?.stateCode), remarks: record.remarks ?? '',
  } : {
    startDate: start0, expiryDate: addYear(start0), amount: vendor?.defaultAmcAmount ?? '', gstRate: vendor?.defaultGstRate ?? 18,
    taxMode: autoTaxMode(school.stateCode, vendor?.stateCode), remarks: '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const t = taxes(f.amount, f.gstRate, f.taxMode);
  const locked = !!record?.amcInvoiceId;       // an issued invoice freezes the dates and amounts
  const paid = record?.paymentStatus === 'Paid';

  async function save() {
    const errs = [];
    if (!f.startDate || !f.expiryDate || f.expiryDate <= f.startDate) errs.push('AMC expiry date must be after the start date.');
    if (f.amount === '' || Number(f.amount) < 0) errs.push('Enter the AMC amount.');
    if (f.gstRate === '' || Number(f.gstRate) < 0 || Number(f.gstRate) > 28) errs.push('GST rate: 0 to 28 %.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    if (paid && (f.startDate !== d(record.amcStartDate) || f.expiryDate !== d(record.amcExpiryDate))
        && !(await confirm({ title: 'Change the dates of a paid AMC?', text: `The licence is signed again and ${school.schoolName}'s access will run till ${fmtDate(f.expiryDate)}.`, confirmText: 'Change dates', danger: true }))) return;
    setBusy(true);
    try {
      const body = { ...f, amount: Number(f.amount), gstRate: Number(f.gstRate) };
      const { data } = record ? await api.put(`/amc/${record.schoolAmcId}`, body) : await api.post(`/schools/${school.schoolCode}/amc`, body);
      toast(data.message); onDone();
    } catch (e) { warn(err(e), 'Could not save'); } finally { setBusy(false); }
  }

  return (
    <div className="ac-form">
      <div className="lp-sec">{record ? `Edit AMC period · ${record.licenceNo}` : 'New AMC / renewal period'}</div>
      {locked && <div className="alert info small">Invoice {record.invoiceNo} is issued: dates and amounts are locked. Cancel the invoice (Invoices) to change them.</div>}
      <div className="form-grid drawer-grid">
        <label>AMC start date <span className="req">*</span><DateInput value={f.startDate} disabled={locked}
          onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, startDate: v, expiryDate: v && !record ? addYear(v) : x.expiryDate })); }} /></label>
        <label>AMC expiry date <span className="req">*</span><DateInput value={f.expiryDate} disabled={locked} onChange={(e) => set('expiryDate', e.target.value)} /></label>
        <label>AMC amount (₹, before GST) <span className="req">*</span><input type="number" min={0} step="0.01" value={f.amount} disabled={locked} onChange={(e) => set('amount', e.target.value)} /></label>
        <label>GST rate (%)<input type="number" min={0} max={28} step="0.01" value={f.gstRate} disabled={locked} onChange={(e) => set('gstRate', e.target.value)} /></label>
        <label className="wide">Tax type
          <div className="segmented ac-seg">
            <button type="button" disabled={locked} className={f.taxMode === 'Intra' ? 'on' : ''} onClick={() => set('taxMode', 'Intra')}>CGST + SGST (same state)</button>
            <button type="button" disabled={locked} className={f.taxMode === 'Inter' ? 'on' : ''} onClick={() => set('taxMode', 'Inter')}>IGST (other state)</button>
          </div>
          <span className="muted small">Suggested from the state codes: school {school.stateCode || '?'}, yours {vendor?.stateCode || '?'}.</span>
        </label>
        <label className="wide">Remarks<input maxLength={500} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
      </div>
      <div className="ac-calc">
        <div><span>AMC amount</span><b>{rs(f.amount || 0)}</b></div>
        {f.taxMode === 'Intra' ? <>
          <div><span>CGST @ {Number(f.gstRate || 0) / 2}%</span><b>{rs(t.cgst)}</b></div>
          <div><span>SGST @ {Number(f.gstRate || 0) / 2}%</span><b>{rs(t.sgst)}</b></div>
        </> : <div><span>IGST @ {Number(f.gstRate || 0)}%</span><b>{rs(t.igst)}</b></div>}
        <div className="tot"><span>Total invoice amount</span><b>{rs(t.total)}</b></div>
      </div>
      {!record && <p className="muted small" style={{ margin: 0 }}>Saved as a Draft: the school's access does not change until you verify its payment.</p>}
      <div className="actions">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : record ? 'Save changes' : 'Save AMC period'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function UploadForm({ record, onDone, onCancel }) {
  const [type, setType] = useState('PaymentReceipt');
  const [file, setFile] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  async function save() {
    if (!file) { warn('Choose the file (PDF, JPG or PNG, up to 5 MB).', 'Please check'); return; }
    if (file.size > 5 * 1024 * 1024) { warn('The file must be 5 MB or smaller.', 'Please check'); return; }
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('documentType', type); fd.append('remarks', remarks);
      const { data } = await api.post(`/amc/${record.schoolAmcId}/documents`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast(data.message); onDone();
    } catch (e) { warn(err(e), 'Could not upload'); } finally { setBusy(false); }
  }
  return (
    <div className="ac-form">
      <div className="lp-sec">Upload document · {fmtDate(record.amcStartDate)} – {fmtDate(record.amcExpiryDate)}</div>
      <div className="form-grid drawer-grid">
        <label>Document type<select value={type} onChange={(e) => setType(e.target.value)}>{DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Remarks<input maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. NEFT UTR 1234…" /></label>
      </div>
      <div className={`doc-drop ${file ? 'has' : ''}`} role="button" tabIndex={0} onClick={() => ref.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click(); } }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); setFile(e.dataTransfer.files?.[0] ?? null); }}>
        {file ? <><b>{file.name}</b><span className="muted small">{Math.max(1, Math.round(file.size / 1024))} KB · click to change</span></>
          : <><b>Choose file or drag it here</b><span className="muted small">PDF, JPG or PNG · up to 5 MB</span></>}
        <input ref={ref} type="file" hidden accept="application/pdf,image/jpeg,image/png" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      </div>
      {type === 'PaymentReceipt' && record.paymentStatus === 'Pending' && <div className="alert info small">The period moves to "Payment Received". Access changes only when you verify the payment.</div>}
      <div className="actions">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Uploading…' : 'Upload'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function VerifyForm({ school, record, onDone, onCancel }) {
  const [f, setF] = useState({ paidOn: isoDate(), paymentMode: PAYMENT_MODES[0], paymentReference: '', amountReceived: record.totalAmount ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    const errs = [];
    if (!f.paidOn || f.paidOn > isoDate()) errs.push('Payment date is required and cannot be in the future.');
    if (!(Number(f.amountReceived) > 0)) errs.push('Enter the amount received.');
    if (f.paymentMode !== 'Cash' && !f.paymentReference.trim()) errs.push('Enter the transaction / cheque / UTR reference.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    const short = record.totalAmount != null && Number(f.amountReceived) < Number(record.totalAmount);
    const text = `${school.schoolName}: access will be valid till ${fmtDate(record.amcExpiryDate)}.`
      + `${record.receiptCount ? '' : '\n\nNo payment receipt is uploaded for this period.'}${short ? `\n\nReceived ${rs(f.amountReceived)} is less than the invoice total ${rs(record.totalAmount)}.` : ''}`;
    if (!(await confirm({ title: 'Payment verified? Confirm the AMC', text, confirmText: 'Confirm & allow access', icon: short || !record.receiptCount ? 'warning' : 'question' }))) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/amc/${record.schoolAmcId}/verify`, { ...f, amountReceived: Number(f.amountReceived) });
      toast(data.message); onDone();
    } catch (e) { warn(err(e), 'Could not confirm'); } finally { setBusy(false); }
  }
  return (
    <div className="ac-form ac-verify">
      <div className="lp-sec">Verify payment · {fmtDate(record.amcStartDate)} – {fmtDate(record.amcExpiryDate)} · {rs(record.totalAmount)}</div>
      <div className="form-grid drawer-grid">
        <label>Payment date <span className="req">*</span><DateInput value={f.paidOn} max={isoDate()} onChange={(e) => set('paidOn', e.target.value)} /></label>
        <label>Payment mode <span className="req">*</span><select value={f.paymentMode} onChange={(e) => set('paymentMode', e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Reference (UTR / UPI / cheque no)<input maxLength={100} value={f.paymentReference} onChange={(e) => set('paymentReference', e.target.value)} /></label>
        <label>Amount received (₹) <span className="req">*</span><input type="number" min={0} step="0.01" value={f.amountReceived} onChange={(e) => set('amountReceived', e.target.value)} /></label>
      </div>
      <div className="alert info small">Confirming signs the AMC licence. {school.schoolName}'s access opens or extends at once, till {fmtDate(record.amcExpiryDate)}.</div>
      <div className="actions">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Confirming…' : '✓ Payment verified — confirm AMC'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function DetailsForm({ data, onDone }) {
  const s = data.details;
  const [f, setF] = useState({
    schoolName: s.schoolName ?? '', billingName: s.billingName ?? '', address: s.address ?? '', gstin: s.gstin ?? '', stateName: s.stateName ?? '',
    stateCode: s.stateCode ?? '', contactPerson: s.contactPerson ?? '', email: s.email ?? '', mobileNo: s.mobileNo ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    const errs = [];
    if (!f.schoolName.trim()) errs.push('School name is required.');
    const g = f.gstin.trim().toUpperCase();
    if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) errs.push('GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5.');
    if (f.stateCode && !/^\d{2}$/.test(f.stateCode)) errs.push('State code is two digits, e.g. 33.');
    if (g && f.stateCode && g.slice(0, 2) !== f.stateCode) errs.push('The GSTIN must start with the state code.');
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errs.push('Email is not valid.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try { const { data: r } = await api.put(`/schools/${s.schoolCode}`, { ...f, gstin: g }); toast(r.message); onDone(); }
    catch (e) { warn(err(e), 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <div className="ac-form">
      <div className="form-grid drawer-grid">
        <label className="wide">School name <span className="req">*</span><input maxLength={200} value={f.schoolName} onChange={(e) => set('schoolName', e.target.value)} /></label>
        <label className="wide">Billing name (on the invoice)<input maxLength={200} value={f.billingName} onChange={(e) => set('billingName', e.target.value)} placeholder="Trust / society name, if different" /></label>
        <label className="wide">Billing address<textarea rows={2} maxLength={500} value={f.address} onChange={(e) => set('address', e.target.value)} /></label>
        <label>GSTIN<input maxLength={15} value={f.gstin} onChange={(e) => { const v = e.target.value.toUpperCase(); setF((x) => ({ ...x, gstin: v, stateCode: /^\d{2}/.test(v) ? v.slice(0, 2) : x.stateCode })); }} placeholder="Leave empty if unregistered" /></label>
        <label>State<input maxLength={60} value={f.stateName} onChange={(e) => set('stateName', e.target.value)} placeholder="e.g. Tamil Nadu" /></label>
        <label>State code<input maxLength={2} inputMode="numeric" value={f.stateCode} onChange={(e) => set('stateCode', e.target.value.replace(/\D/g, ''))} placeholder="33" /></label>
        <label>Contact person<input maxLength={100} value={f.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></label>
        <label>Email<input type="email" maxLength={150} value={f.email} onChange={(e) => set('email', e.target.value)} /></label>
        <label>Mobile<input maxLength={20} value={f.mobileNo} onChange={(e) => set('mobileNo', e.target.value)} /></label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Used on new invoices. Issued invoices keep the details they were issued with.</p>
      <div className="actions"><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save school details'}</button></div>
    </div>
  );
}

export default function SchoolDrawer({ code, canSign, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('amc');
  const [mode, setMode] = useState(null);      // { kind: 'new' | 'edit' | 'upload' | 'verify', record }
  const load = useCallback(() => api.get(`/schools/${code}`).then((r) => setData(r.data)).catch((e) => toast(err(e), 'error')), [code]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { setMode(null); load(); onChanged(); };

  async function invoice(r) {
    const date = await ask({ title: 'Generate invoice', text: `${fmtDate(r.amcStartDate)} – ${fmtDate(r.amcExpiryDate)} · total ${rs(r.totalAmount)}. Invoice date:`, input: 'date', value: isoDate(), confirmText: 'Generate' });
    if (date === null) return;
    try { const { data: x } = await api.post(`/amc/${r.schoolAmcId}/invoice`, { invoiceDate: date || null }); toast(x.message); changed(); if (x.amcInvoiceId) downloadInvoice(x.amcInvoiceId); }
    catch (e) { warn(err(e), 'Could not generate'); }
  }
  async function cancelInvoice(inv) {
    const reason = await ask({ title: `Cancel invoice ${inv.invoiceNo}?`, text: 'The number is kept as cancelled in the invoice history. Reason:', confirmText: 'Cancel invoice', danger: true });
    if (reason === null) return;
    try { const { data: x } = await api.post(`/invoices/${inv.amcInvoiceId}/cancel`, { reason }); toast(x.message); changed(); } catch (e) { warn(err(e), 'Could not cancel'); }
  }
  async function cancelAmc(r) {
    const reason = await ask({ title: 'Cancel this AMC period?', text: `${fmtDate(r.amcStartDate)} – ${fmtDate(r.amcExpiryDate)}. Its invoice is cancelled too. Reason:`, confirmText: 'Cancel period', danger: true });
    if (reason === null) return;
    try { const { data: x } = await api.post(`/amc/${r.schoolAmcId}/cancel`, { reason }); toast(x.message); changed(); } catch (e) { warn(err(e), 'Could not cancel'); }
  }
  async function removeDoc(doc) {
    if (!(await confirm({ title: `Remove ${doc.fileName}?`, text: docTypeName(doc.documentType), confirmText: 'Remove', danger: true }))) return;
    try { const { data: x } = await api.delete(`/documents/${doc.amcDocumentId}`); toast(x.message); changed(); } catch (e) { warn(err(e), 'Could not remove'); }
  }

  const s = data?.details;
  const records = data?.records ?? [];
  const lastExpiry = records.filter((r) => r.renewalStatus !== 'Cancelled').map((r) => d(r.amcExpiryDate)).sort().pop();
  const to = { email: s?.email, mobile: s?.mobileNo };

  return (
    <Drawer wide kicker={s ? `${s.schoolCode} · ${s.hostingType}` : code} title={s?.schoolName ?? 'Loading…'} onClose={onClose}
      footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      {!data && <div className="muted">Loading…</div>}
      {data && <>
        <div className="sr-tabs" role="tablist">
          {[['amc', `AMC periods (${records.length})`], ['invoices', `Invoices (${data.invoices.length})`], ['docs', `Documents (${data.documents.length})`], ['details', 'School details']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`sr-tab ${tab === k ? 'on' : ''}`} onClick={() => { setTab(k); setMode(null); }}>{l}</button>
          ))}
        </div>

        {tab === 'amc' && <>
          {!canSign && <div className="alert error small">This server has no signing key: payments cannot be verified here.</div>}
          {mode?.kind === 'new' && <AmcForm school={{ ...s }} vendor={data.profile} lastExpiry={lastExpiry} onDone={changed} onCancel={() => setMode(null)} />}
          {mode?.kind === 'edit' && <AmcForm school={{ ...s }} vendor={data.profile} record={mode.record} onDone={changed} onCancel={() => setMode(null)} />}
          {mode?.kind === 'upload' && <UploadForm record={mode.record} onDone={changed} onCancel={() => setMode(null)} />}
          {mode?.kind === 'verify' && <VerifyForm school={s} record={mode.record} onDone={changed} onCancel={() => setMode(null)} />}
          {!mode && <button type="button" className="btn primary ac-new" onClick={() => setMode({ kind: 'new' })}>+ New AMC / renewal period</button>}
          {records.map((r) => {
            const open = r.paymentStatus !== 'Paid' && r.renewalStatus !== 'Cancelled';
            return (
              <article key={r.schoolAmcId} className={`ac-rec ${r.isCurrent ? 'current' : ''} ${r.renewalStatus === 'Cancelled' ? 'off' : ''}`}>
                <header>
                  <b>{fmtDate(r.amcStartDate)} – {fmtDate(r.amcExpiryDate)}</b>
                  <span className="tag">{r.amcType}</span>
                  {r.isCurrent && <span className="tag ok">In force</span>}
                  <span className="ac-status" style={{ '--sc': PAYMENT_COLOR[r.paymentStatus] }}>{PAYMENT_TEXT[r.paymentStatus]}</span>
                  <div className="spacer" />
                  <b className="ac-rec-total">{rs(r.totalAmount)}</b>
                </header>
                <Steps status={r.renewalStatus} />
                <dl className="ac-rec-facts">
                  <dt>AMC amount</dt><dd>{rs(r.amount)}</dd>
                  <dt>GST</dt><dd>{r.gstRate != null ? (r.taxMode === 'Intra' ? `CGST ${rs(r.cgstAmount)} + SGST ${rs(r.sgstAmount)} (${r.gstRate}%)` : `IGST ${rs(r.igstAmount)} (${r.gstRate}%)`) : '—'}</dd>
                  <dt>Invoice</dt><dd>{r.invoiceNo ? `${r.invoiceNo} · ${fmtDate(r.invoiceDate)}${r.invoiceDueDate ? ` · due ${fmtDate(r.invoiceDueDate)}` : ''}` : '—'}</dd>
                  <dt>Payment</dt><dd>{r.paidOn ? `${fmtDate(r.paidOn)} · ${r.paymentMode ?? ''}${r.paymentReference ? ` · ${r.paymentReference}` : ''}${r.amountReceived != null ? ` · ${rs(r.amountReceived)}` : ''}` : '—'}</dd>
                  {r.verifiedBy && <><dt>Verified</dt><dd>{r.verifiedBy} · {fmtDateTime(r.verifiedDateTime)}</dd></>}
                  <dt>Documents</dt><dd>{r.documentCount} {r.receiptCount ? `(${r.receiptCount} receipt${r.receiptCount > 1 ? 's' : ''})` : ''}</dd>
                  {r.remarks && <><dt>Remarks</dt><dd>{r.remarks}</dd></>}
                  {r.cancelReason && <><dt>Cancelled</dt><dd>{r.cancelReason}</dd></>}
                  {r.paymentStatus === 'Paid' && !r.licenceValid && <><dt>Licence</dt><dd className="bad">not valid — verify again with the vendor tool</dd></>}
                </dl>
                {r.renewalStatus !== 'Cancelled' && (
                  <div className="ac-rec-acts">
                    {r.amcInvoiceId ? <>
                      <button type="button" className="btn small" onClick={() => viewInvoice(r.amcInvoiceId)}>View invoice</button>
                      <button type="button" className="btn small" onClick={() => downloadInvoice(r.amcInvoiceId)}>Download PDF</button>
                      <button type="button" className="btn small" onClick={() => shareInvoice(r.amcInvoiceId, 'auto', to)}>Share</button>
                    </> : r.amount != null && <button type="button" className="btn small primary" onClick={() => invoice(r)}>Generate invoice</button>}
                    <button type="button" className="btn small" onClick={() => setMode({ kind: 'upload', record: r })}>Upload document</button>
                    {open && canSign && <button type="button" className="btn small primary" onClick={() => setMode({ kind: 'verify', record: r })}>Verify payment</button>}
                    <button type="button" className="btn small" onClick={() => setMode({ kind: 'edit', record: r })}>Edit</button>
                    {open && <button type="button" className="btn small danger" onClick={() => cancelAmc(r)}>Cancel period</button>}
                  </div>
                )}
              </article>
            );
          })}
          {records.length === 0 && !mode && <div className="muted">No AMC yet. Add the first period.</div>}
        </>}

        {tab === 'invoices' && (
          <div className="table-wrap">
            <table className="grid">
              <thead><tr><th>Invoice</th><th>Date</th><th>Period</th><th className="right">Taxable</th><th className="right">GST</th><th className="right">Total</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.invoices.map((i) => (
                  <tr key={i.amcInvoiceId} className={i.invoiceStatus === 'Cancelled' ? 'row-muted' : ''}>
                    <td><b>{i.invoiceNo}</b></td><td>{fmtDate(i.invoiceDate)}</td><td className="small">{fmtDate(i.periodStart)} – {fmtDate(i.periodEnd)}</td>
                    <td className="right">{rs(i.amount)}</td><td className="right">{rs(Number(i.cgstAmount) + Number(i.sgstAmount) + Number(i.igstAmount))}</td>
                    <td className="right"><b>{rs(i.totalAmount)}</b></td>
                    <td>{i.invoiceStatus === 'Cancelled' ? <span className="tag bad" title={i.cancelReason}>Cancelled</span> : <span className="ac-status" style={{ '--sc': PAYMENT_COLOR[i.paymentStatus] }}>{PAYMENT_TEXT[i.paymentStatus]}</span>}</td>
                    <td className="right nowrap ac-acts">
                      <button type="button" className="btn small" onClick={() => downloadInvoice(i.amcInvoiceId)}>PDF</button>
                      {i.invoiceStatus === 'Issued' && <>
                        <button type="button" className="btn small" onClick={() => shareInvoice(i.amcInvoiceId, 'email', to)}>Email</button>
                        <button type="button" className="btn small" onClick={() => shareInvoice(i.amcInvoiceId, 'whatsapp', to)}>WhatsApp</button>
                        <button type="button" className="btn small danger" onClick={() => cancelInvoice(i)}>Cancel</button>
                      </>}
                    </td>
                  </tr>
                ))}
                {data.invoices.length === 0 && <tr><td colSpan={8} className="muted center">No invoices yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'docs' && (
          <div className="ac-docs">
            {data.documents.map((x) => (
              <div key={x.amcDocumentId} className="ac-doc">
                <span className="ac-doc-ico" aria-hidden="true">{x.contentType === 'application/pdf' ? '📄' : '🖼️'}</span>
                <div className="ac-doc-who"><b>{x.fileName}</b>
                  <span className="muted small">{docTypeName(x.documentType)} · AMC {fmtDate(x.amcStartDate)} – {fmtDate(x.amcExpiryDate)} · {Math.max(1, Math.round(x.sizeBytes / 1024))} KB · {x.uploadedBy}, {fmtDateTime(x.uploadedDateTime)}{x.remarks ? ` · ${x.remarks}` : ''}</span>
                </div>
                <button type="button" className="btn small" onClick={() => openDocument(x.amcDocumentId)}>View</button>
                <button type="button" className="btn small danger" onClick={() => removeDoc(x)}>Remove</button>
              </div>
            ))}
            {data.documents.length === 0 && <div className="muted">No documents. Upload them from an AMC period (AMC periods → Upload document).</div>}
          </div>
        )}

        {tab === 'details' && <DetailsForm data={data} onDone={changed} />}
      </>}
    </Drawer>
  );
}
