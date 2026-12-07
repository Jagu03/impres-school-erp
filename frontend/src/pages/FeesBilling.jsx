import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { fmtDate, isoDate } from '../format.js';
import { Empty, StudentCard, StudentSearch, YearSelect, num, openReceipt, plus, r2, rs, useFeeLookups } from './Fees.jsx';

/*
 * Fees & Billing phase 3C (backend: Controllers/FeesBillingControllers.cs, database/School/37_FeesBillingGaps.sql).
 *   Advance & Refunds     : take an advance (kept as credit), pay fees from the credit, refund a deposit (less any
 *                           deduction) or unused credit; students who left with dues or deposits; the refund register.
 *   Cheque Bounce         : a cheque / DD came back: cancel its receipt (fees due again) and add the bank charge as a fine.
 *   Year-end Carry Forward: unpaid fees of a year move to the next year as one "Previous Year Dues" line.
 */

const tabs = (list, tab, setTab, small) => (
  <div className={`fee-tabs ${small ? 'small' : ''}`} role="tablist">
    {list.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
  </div>
);
const tiles = (list) => <div className="hw-tiles">{list.map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>;
const MODES = ['Cash', 'UPI', 'Card', 'Cheque', 'DD', 'Bank transfer'];
const REFUND_MODES = ['Cash', 'UPI', 'Cheque', 'Bank transfer'];

/* =========================================================================================== advance & refunds */
function AdvanceDrawer({ student, onClose, onDone }) {
  const letterhead = useSchoolProfile();
  const [f, setF] = useState({ payMode: 'Cash', amount: '', reference: '', bankName: '', chequeDate: isoDate(), remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const cheque = f.payMode === 'Cheque' || f.payMode === 'DD';
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/billing/advance', {
        studentId: student.studentId, remarks: f.remarks,
        payments: [{ payMode: f.payMode, amount: num(f.amount), reference: f.reference, bankName: cheque ? f.bankName : null, chequeDate: cheque ? f.chequeDate : null }],
      });
      saved(data.message);
      if (data.receiptId) openReceipt(data.receiptId, letterhead);
      onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Advance & Refunds" title={`Take an advance · ${student.studentName}`} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save & print receipt'}</button></>}>
      <Flash error={error} />
      <div className="fee-modes">{MODES.map((m) => <button key={m} type="button" className={`chip ${f.payMode === m ? 'on' : ''}`} aria-pressed={f.payMode === m} onClick={() => put({ payMode: m })}>{m}</button>)}</div>
      <div className="form-grid drawer-grid">
        <label>Amount (₹) *<input type="number" min={1} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value })} required autoFocus /></label>
        {f.payMode !== 'Cash' && <label>{cheque ? 'Cheque / DD no.' : 'Reference (UPI / txn no.)'} *<input maxLength={60} value={f.reference} onChange={(e) => put({ reference: e.target.value })} required /></label>}
        {cheque && <label>Bank *<input maxLength={80} value={f.bankName} onChange={(e) => put({ bankName: e.target.value })} required /></label>}
        {cheque && <label>Cheque date *<DateInput value={f.chequeDate} onChange={(e) => put({ chequeDate: e.target.value })} /></label>}
        <label className="wide">Note<input maxLength={200} value={f.remarks} onChange={(e) => put({ remarks: e.target.value })} placeholder="e.g. Paid extra at the counter, advance for Term 3" /></label>
      </div>
      <p className="muted small">💡 Taken at your open counter with a receipt. It is kept as the student's credit: pay fees from it later, or refund what is left.</p>
    </Drawer>
  );
}

function UseCreditDrawer({ student, credit, onClose, onDone }) {
  const [dues, setDues] = useState(null);
  const [pay, setPay] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/fees/students/${student.studentId}/dues`, { params: { openOnly: true } }).then((r) => {
      const open = r.data.dues.filter((d) => num(d.balance) > 0 && !d.isClosed);
      setDues(open);
      let left = credit; const p = {};
      open.forEach((d) => { const a = Math.min(left, num(d.balance)); if (a > 0) { p[d.demandId] = a; left = r2(left - a); } });
      setPay(p);
    }).catch((e) => { setError(errorText(e)); setDues([]); });
  }, [student, credit]);
  const total = r2(Object.values(pay).reduce((a, v) => a + num(v), 0));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/billing/advance/adjust', { studentId: student.studentId, allocations: Object.entries(pay).filter(([, v]) => num(v) > 0).map(([k, v]) => ({ demandId: Number(k), amount: num(v) })) });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Advance & Refunds" title={`Pay fees from credit · ${rs(credit, 2)}`} onClose={onClose} onSubmit={submit}
      footer={<><span className={total > credit ? 'fee-bad' : 'muted'}>Using {rs(total, 2)} of {rs(credit, 2)}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || total <= 0 || total > credit}>{busy ? 'Saving…' : 'Pay from credit'}</button></>}>
      <Flash error={error} />
      {!dues ? <p className="muted">Loading…</p> : !dues.length ? <p className="muted">🎉 Nothing is due.</p> : (
        <table className="fee-table">
          <thead><tr><th>Fee</th><th>Due</th><th>Balance</th><th>Pay now</th></tr></thead>
          <tbody>{dues.map((d) => (
            <tr key={d.demandId}>
              <td><span className="fee-chip" style={{ '--fc': d.color ?? '#2563eb' }}>{d.headName}</span> {d.subHeadName}<div className="muted small">{d.yearName}</div></td>
              <td>{fmtDate(d.dueDate)}</td>
              <td>{rs(d.balance, 2)}</td>
              <td><input type="number" min={0} max={num(d.balance)} step="0.01" className="fee-pay-input" value={pay[d.demandId] ?? ''} onChange={(e) => setPay((p) => ({ ...p, [d.demandId]: e.target.value }))} aria-label={`Pay ${d.subHeadName}`} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="muted small">💡 The oldest fees are filled first. They show as paid on the advance receipt and in every report.</p>
    </Drawer>
  );
}

function RefundDrawer({ student, row, onClose, onDone }) {
  const deposit = row.kind === 'Deposit';
  const [f, setF] = useState({ amount: num(row.amountLeft), deduction: 0, payMode: 'Cash', reference: '', refundDate: isoDate(), reason: deposit ? 'Left school, deposit returned' : 'Unused advance returned to the parent' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const over = num(f.amount) + num(f.deduction) > num(row.amountLeft);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/billing/refunds', {
        studentId: student.studentId, refundType: row.kind, demandId: deposit ? row.demandId : null, receiptId: deposit ? null : row.receiptId,
        amount: num(f.amount), deduction: deposit ? num(f.deduction) : 0, payMode: num(f.amount) > 0 ? f.payMode : 'Adjusted', reference: f.reference, refundDate: f.refundDate, reason: f.reason,
      });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Advance & Refunds" title={`Refund ${deposit ? row.ref : `advance ${row.ref}`}`} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || over}>{busy ? 'Saving…' : 'Save refund'}</button></>}>
      <Flash error={error} />
      <p className="muted small">{student.studentName} · can be refunded: <b>{rs(row.amountLeft, 2)}</b></p>
      <div className="form-grid drawer-grid">
        <label>Pay back (₹) *<input type="number" min={0} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value, deduction: deposit ? r2(Math.max(0, num(row.amountLeft) - num(e.target.value))) : 0 })} /></label>
        {deposit && <label>Kept (deduction ₹)<input type="number" min={0} step="0.01" value={f.deduction} onChange={(e) => put({ deduction: e.target.value })} /></label>}
        {num(f.amount) > 0 && <label>Paid by<select value={f.payMode} onChange={(e) => put({ payMode: e.target.value })}>{REFUND_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>}
        {num(f.amount) > 0 && f.payMode !== 'Cash' && <label>Reference *<input maxLength={60} value={f.reference} onChange={(e) => put({ reference: e.target.value })} required /></label>}
        <label>Refund date<DateInput value={f.refundDate} max={isoDate()} onChange={(e) => put({ refundDate: e.target.value })} /></label>
        <label className="wide">Reason *<input maxLength={300} value={f.reason} onChange={(e) => put({ reason: e.target.value })} required placeholder={deposit ? 'e.g. Left school; ₹500 kept for the broken cupboard' : ''} /></label>
      </div>
      {over && <p className="fee-bad small">Pay back + kept is more than {rs(row.amountLeft, 2)}.</p>}
      <p className="muted small">💡 A refund is money paid back. It does not change the fees: the deposit stays paid.</p>
    </Drawer>
  );
}

function StudentCredit({ student, rights, onClear }) {
  const [rows, setRows] = useState(null);
  const [clear, setClear] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setRows(null);
    api.get(`/fees/billing/students/${student.studentId}/credit`).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
    api.get(`/fees/billing/clearance/${student.studentId}`).then((r) => setClear(r.data)).catch(() => setClear(null));
  }, [student]);
  useEffect(() => { load(); }, [load]);
  const credit = r2((rows ?? []).filter((r) => r.kind === 'Advance').reduce((a, r) => a + num(r.amountLeft), 0));
  const done = () => { setDrawer(null); load(); };
  return (
    <>
      <StudentCard s={student} onClear={onClear} />
      {clear && tiles([['Fees unpaid', rs(clear.balance), '#ea580c'], ['Due now', rs(clear.dueNow), '#dc2626'], ['Advance credit', rs(clear.advanceLeft), '#16a34a'], ['Deposit to refund', rs(clear.depositToRefund), '#2563eb']])}
      <div className="page-head">
        <h3 className="fee-sub">Credit &amp; deposits</h3>
        <div className="spacer" />
        {rights?.canEdit && credit > 0 && num(clear?.balance) > 0 && <button type="button" className="btn" onClick={() => setDrawer({ kind: 'use' })}>💳 Pay fees from credit</button>}
        {rights?.canAdd && student.studentStatus === 'Active' && <button type="button" className="btn primary" onClick={() => setDrawer({ kind: 'advance' })}>＋ Take advance</button>}
      </div>
      <Flash error={error} />
      {!rows ? <p className="muted">Loading…</p> : !rows.length ? <Empty icon="💰" title="No advance or deposit" text="Take an advance when a parent pays before the fees are raised, or pays more than is due." /> : (
        <table className="fee-table">
          <thead><tr><th>What</th><th>Paid</th><th>Used on fees</th><th>Refunded</th><th>Kept</th><th>Left</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={`${r.kind}-${r.receiptId ?? r.demandId}`}>
              <td><b>{r.kind === 'Advance' ? `Advance ${r.ref}` : r.ref}</b><div className="muted small">{r.kind === 'Advance' ? fmtDate(r.onDate) : `${r.yearName} · refundable`}</div></td>
              <td>{rs(r.amount, 2)}</td>
              <td>{num(r.used) ? rs(r.used, 2) : '—'}</td>
              <td>{num(r.refunded) ? rs(r.refunded, 2) : '—'}</td>
              <td>{num(r.deducted) ? rs(r.deducted, 2) : '—'}</td>
              <td><b className={num(r.amountLeft) > 0 ? 'fee-ok' : ''}>{rs(r.amountLeft, 2)}</b></td>
              <td>{rights?.canAdd && num(r.amountLeft) > 0 && <button type="button" className="btn small" onClick={() => setDrawer({ kind: 'refund', row: r })}>↩️ Refund</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {clear?.unpaidFees && <p className="muted small">Unpaid: {clear.unpaidFees}</p>}
      {drawer?.kind === 'advance' && <AdvanceDrawer student={student} onClose={() => setDrawer(null)} onDone={done} />}
      {drawer?.kind === 'use' && <UseCreditDrawer student={student} credit={credit} onClose={() => setDrawer(null)} onDone={done} />}
      {drawer?.kind === 'refund' && <RefundDrawer student={student} row={drawer.row} onClose={() => setDrawer(null)} onDone={done} />}
    </>
  );
}

function Leaving({ onPick }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/fees/billing/leaving').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, []);
  const columns = useMemo(() => [
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'} · {r.classSectionName ?? '—'}</div></> },
    { key: 'ss', label: 'Status', text: (r) => r.studentStatus, filter: 'select', cell: (r) => <span className="status s-done">{r.studentStatus}</span> },
    { key: 'fa', label: 'Father', text: (r) => r.fatherName ?? '' },
    { key: 'ph', label: 'Parent mobile', text: (r) => r.parentMobile ?? '' },
    { key: 'b', label: 'Fees unpaid', text: (r) => String(r.balance), cell: (r) => (num(r.balance) > 0 ? <b className="fee-bad">{rs(r.balance)}</b> : '—') },
    { key: 'd', label: 'Deposit to refund', text: (r) => String(r.depositToRefund), cell: (r) => (num(r.depositToRefund) > 0 ? rs(r.depositToRefund) : '—') },
    { key: 'a', label: 'Advance left', text: (r) => String(r.advanceLeft), cell: (r) => (num(r.advanceLeft) > 0 ? rs(r.advanceLeft) : '—') },
  ], []);
  const grid = useGrid(rows ?? [], columns, { id: 'fee-leaving', title: 'Students who left: fees and refunds', pageSize: 50 });
  return (
    <>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.studentId} loading={!rows} total={rows?.length ?? 0} empty="🎉 Every student who left is settled."
        actions={(r) => <button type="button" className="btn small" onClick={() => onPick(r)}>Open</button>} />
      <p className="muted small">💡 Students with a TC or discontinued who still owe fees, or have a deposit or advance to be paid back.</p>
    </>
  );
}

function RefundRegister({ rights }) {
  const [from, setFrom] = useState(plus(-89));
  const [to, setTo] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setRows(null); api.get('/fees/billing/refunds', { params: { from, to } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, [from, to]);
  useEffect(() => { load(); }, [load]);
  async function cancel(r) {
    const reason = await ask({ title: `Cancel refund ${r.refundNo}?`, text: 'The amount becomes refundable again.', input: 'text', placeholder: 'Reason', confirmText: 'Cancel refund' });
    if (!reason) return;
    try { const { data } = await api.post(`/fees/billing/refunds/${r.refundId}/cancel`, { reason }); saved(data.message); load(); } catch (e) { setError(errorText(e)); }
  }
  const columns = useMemo(() => [
    { key: 'no', label: 'Refund no.', text: (r) => r.refundNo, cell: (r) => <><b>{r.refundNo}</b><div className="muted small">{fmtDate(r.refundDate)}</div></> },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'of', label: 'Refund of', text: (r) => r.refundOf ?? '' },
    { key: 'am', label: 'Paid back', text: (r) => String(r.amount), cell: (r) => <b>{rs(r.amount, 2)}</b> },
    { key: 'de', label: 'Kept', text: (r) => String(r.deduction), cell: (r) => (num(r.deduction) ? rs(r.deduction, 2) : '—') },
    { key: 'pm', label: 'Paid by', text: (r) => `${r.payMode}${r.reference ? ` ${r.reference}` : ''}`, filter: 'select' },
    { key: 're', label: 'Reason', text: (r) => r.reason },
    { key: 'by', label: 'By', text: (r) => r.byName ?? '' },
    { key: 's', label: 'Status', text: (r) => (r.status === 'Active' ? 'Paid back' : 'Cancelled'), filter: 'select', cell: (r) => <span className={`status ${r.status === 'Active' ? 's-ok' : 's-bad'}`} title={r.cancelReason ?? ''}>{r.status === 'Active' ? 'Paid back' : 'Cancelled'}</span> },
  ], []);
  const grid = useGrid(rows ?? [], columns, { id: 'fee-refunds', title: `Refunds ${fmtDate(from)} – ${fmtDate(to)}`, pageSize: 50 });
  const active = (rows ?? []).filter((r) => r.status === 'Active');
  return (
    <>
      <div className="page-head tc-range">
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      {tiles([['Refunds', active.length, '#2563eb'], ['Paid back', rs(active.reduce((a, r) => a + num(r.amount), 0)), '#ea580c'], ['Kept from deposits', rs(active.reduce((a, r) => a + num(r.deduction), 0)), '#16a34a']])}
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.refundId} loading={!rows} total={rows?.length ?? 0} empty="No refunds in these dates." rowClass={(r) => (r.status === 'Active' ? '' : 'tc-removed')}
        actions={rights?.canDelete ? (r) => (r.status === 'Active' ? <button type="button" className="btn small" title="Cancel refund" onClick={() => cancel(r)}>✖</button> : null) : undefined} />
    </>
  );
}

export function AdvanceRefunds({ rights }) {
  const [tab, setTab] = useState('student');
  const [student, setStudent] = useState(null);
  const pick = (s) => { setStudent(s); setTab('student'); };
  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Advance & Refunds" text="Take an advance or the extra a parent paid and keep it as credit, pay fees from the credit, and pay back a caution deposit (less any deduction) or unused credit when a student leaves."
        art={<span className="tc-pump" aria-hidden="true">💰</span>} />
      {tabs([['student', '👤 Student'], ['leaving', '🚪 Students who left'], ['register', '📒 Refund register']], tab, setTab)}
      {tab === 'student' && (student ? <StudentCredit key={student.studentId} student={student} rights={rights} onClear={() => setStudent(null)} />
        : <StudentSearch onPick={pick} placeholder="Search student: name, admission no. or class" />)}
      {tab === 'leaving' && <Leaving onPick={pick} />}
      {tab === 'register' && <RefundRegister rights={rights} />}
    </div>
  );
}

/* ============================================================================================== cheque bounce */
function BounceDrawer({ row, onClose, onDone }) {
  const [f, setF] = useState({ bounceDate: isoDate(), reason: 'Insufficient funds', bankCharge: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault();
    if (!await confirm({ title: `Cancel receipt ${row.receiptNo}?`, text: `${rs(row.totalAmount, 2)} of ${row.studentName}'s fees become due again${num(f.bankCharge) > 0 ? ` and ${rs(f.bankCharge, 2)} bank charge is added as a fine` : ''}.`, confirmText: 'Mark bounced', icon: 'warning' })) return;
    setBusy(true); setError('');
    try { const { data } = await api.post(`/fees/billing/cheques/${row.receiptId}/bounce`, { bounceDate: f.bounceDate, reason: f.reason, bankCharge: num(f.bankCharge) }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Cheque Bounce" title={`${row.payMode} ${row.chequeNo} bounced`} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn danger-solid" disabled={busy}>{busy ? 'Saving…' : 'Mark bounced'}</button></>}>
      <Flash error={error} />
      <p className="muted small">{row.studentName} · receipt {row.receiptNo} of {fmtDate(row.receiptDate)} · {row.bankName} · {rs(row.chequeAmount, 2)}</p>
      <div className="form-grid drawer-grid">
        <label>Bounced on<DateInput value={f.bounceDate} max={isoDate()} onChange={(e) => put({ bounceDate: e.target.value })} /></label>
        <label>Bank charge to recover (₹)<input type="number" min={0} max={10000} step="0.01" value={f.bankCharge} onChange={(e) => put({ bankCharge: e.target.value })} /></label>
        <label className="wide">Bank's reason *<input maxLength={300} value={f.reason} onChange={(e) => put({ reason: e.target.value })} required /></label>
      </div>
      <div className="fee-tabs small">{['Insufficient funds', 'Signature mismatch', 'Payment stopped by drawer', 'Account closed', 'Cheque date expired'].map((r) => <button key={r} type="button" className={`chip ${f.reason === r ? 'on' : ''}`} onClick={() => put({ reason: r })}>{r}</button>)}</div>
      <p className="muted small">💡 The receipt is cancelled (never deleted) with the reason, so the fees show as unpaid again. Collect them again at Fee Collection.</p>
    </Drawer>
  );
}

export function ChequeBounce({ rights }) {
  const [from, setFrom] = useState(plus(-60));
  const [to, setTo] = useState(isoDate());
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [bouncing, setBouncing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setRows(null); api.get('/fees/billing/cheques', { params: { from, to } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }); }, [from, to]);
  useEffect(() => { load(); }, [load]);
  const columns = useMemo(() => [
    { key: 'no', label: 'Receipt', text: (r) => r.receiptNo, cell: (r) => <><b>{r.receiptNo}</b><div className="muted small">{fmtDate(r.receiptDate)}{r.isAdvance ? ' · advance' : ''}</div></> },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">{r.classSectionName ?? '—'} · Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'ch', label: 'Cheque / DD', text: (r) => `${r.payMode} ${r.chequeNo ?? ''}`, cell: (r) => <>{r.payMode} <b>{r.chequeNo}</b><div className="muted small">{r.bankName} · {fmtDate(r.chequeDate)}</div></> },
    { key: 'am', label: 'Amount', text: (r) => String(r.chequeAmount), cell: (r) => rs(r.chequeAmount, 2) },
    { key: 's', label: 'Status', text: (r) => (r.bounceId ? 'Bounced' : 'Cleared / pending'), filter: 'select',
      cell: (r) => (r.bounceId ? <span className="status s-bad" title={r.bounceReason}>Bounced {fmtDate(r.bounceDate)}</span> : <span className="status s-ok">Cleared / pending</span>) },
    { key: 'bc', label: 'Bank charge', text: (r) => String(r.bankCharge ?? ''), cell: (r) => (num(r.bankCharge) ? rs(r.bankCharge, 2) : '—') },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-cheques', title: `Cheque / DD receipts ${fmtDate(from)} – ${fmtDate(to)}`, pageSize: 50 });
  const bounced = (rows ?? []).filter((r) => r.bounceId);
  return (
    <div className="hostel-page">
      <HostelBanner tone="rose" title="Cheque Bounce" text="When a cheque or DD comes back unpaid, mark it bounced: its receipt is cancelled with the reason, the fees become due again and the bank charge can be added to the student as a fine."
        art={<span className="tc-pump" aria-hidden="true">🧾</span>} />
      <div className="page-head tc-range">
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <input className="search" placeholder="Search student, cheque no.…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {tiles([['Cheque / DD receipts', (rows ?? []).length, '#2563eb'], ['Amount', rs((rows ?? []).reduce((a, r) => a + num(r.chequeAmount), 0)), '#7c3aed'], ['Bounced', bounced.length, '#dc2626'], ['Bounced amount', rs(bounced.reduce((a, r) => a + num(r.chequeAmount), 0)), '#ea580c']])}
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => `${r.receiptId}-${r.chequeNo}`} loading={!rows} total={rows?.length ?? 0} empty="No cheque or DD receipts in these dates."
        rowClass={(r) => (r.bounceId ? 'fee-row-late' : '')}
        actions={rights?.canAdd ? (r) => (!r.bounceId && r.status === 'Active' ? <button type="button" className="btn small" disabled={r.mixed} title={r.mixed ? 'Paid partly another way: cancel at Receipts' : 'Mark bounced'} onClick={() => setBouncing(r)}>⚠️ Bounced</button> : null) : undefined} />
      {bouncing && <BounceDrawer row={bouncing} onClose={() => setBouncing(null)} onDone={() => { setBouncing(null); load(); }} />}
    </div>
  );
}

/* ===================================================================================== year-end carry forward */
export function CarryForward({ rights }) {
  const [look] = useFeeLookups();
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const years = useMemo(() => [...(look?.years ?? [])].sort((a, b) => String(a.fromDate).localeCompare(String(b.fromDate))), [look]);
  useEffect(() => {
    if (!years.length || fromId) return;
    const cur = years.findIndex((y) => y.isCurrent);
    const i = cur > 0 ? cur - 1 : Math.max(0, years.length - 2);
    setFromId(years[i]?.finYearId ?? ''); setToId(years[i + 1]?.finYearId ?? years[i]?.finYearId ?? '');
  }, [years, fromId]);
  const load = useCallback(() => {
    if (!fromId || !toId) return;
    setRows(null); setPicked(new Set());
    api.get('/fees/billing/carry-forward', { params: { fromFinYearId: fromId, toFinYearId: toId } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [fromId, toId]);
  useEffect(() => { load(); }, [load]);
  const from = years.find((y) => y.finYearId === fromId);
  const to = years.find((y) => y.finYearId === toId);
  const todo = (rows ?? []).filter((r) => !r.carryId);
  const done = (rows ?? []).filter((r) => r.carryId);
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const columns = useMemo(() => [
    { key: 'pick', label: '✓', text: () => '', cell: (r) => (r.carryId ? '' : <input type="checkbox" checked={picked.has(r.studentId)} onChange={() => toggle(r.studentId)} aria-label={`Pick ${r.studentName}`} />) },
    { key: 'cls', label: 'Class now', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'l', label: 'Unpaid lines', text: (r) => String(r.lines) },
    { key: 'o', label: 'Oldest due', text: (r) => (r.oldestDue ? fmtDate(r.oldestDue) : '') },
    { key: 'b', label: 'Unpaid', text: (r) => String(r.carryId ? r.carried : r.balance), cell: (r) => <b>{rs(r.carryId ? r.carried : r.balance, 2)}</b> },
    { key: 's', label: 'Status', text: (r) => (r.carryId ? 'Carried' : 'To carry'), filter: 'select',
      cell: (r) => (r.carryId ? <span className="status s-ok">Carried {fmtDate(r.carriedOn)}{num(r.arrearsPaid) > 0 ? ` · ${rs(r.arrearsPaid)} paid` : ''}</span> : <span className="status s-warn">To carry</span>) },
  ], [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-carry', title: `Dues of ${from?.yearName ?? ''} to ${to?.yearName ?? ''}`, pageSize: 50 });
  async function carry(ids) {
    const list = ids ? todo.filter((r) => ids.includes(r.studentId)) : todo;
    const amt = list.reduce((a, r) => a + num(r.balance), 0);
    if (!await confirm({ title: `Carry ${rs(amt, 2)} to ${to?.yearName}?`, text: `${list.length} student${list.length === 1 ? '' : 's'}: each gets one "Previous Year Dues" line in ${to?.yearName}; the ${from?.yearName} lines are closed with the reason "Carried forward". It can be undone while nothing of it is paid.`, confirmText: 'Carry forward', icon: 'question' })) return;
    setBusy(true); setError('');
    try { const { data } = await api.post('/fees/billing/carry-forward', { fromFinYearId: fromId, toFinYearId: toId, studentIds: ids ?? null }); saved(data.message); load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function undo(r) {
    if (!await confirm({ title: `Undo for ${r.studentName}?`, text: `The ${rs(r.carried, 2)} goes back to ${from?.yearName}.`, confirmText: 'Undo', icon: 'warning' })) return;
    try { const { data } = await api.post(`/fees/billing/carry-forward/${r.carryId}/undo`); saved(data.message); load(); } catch (e) { setError(errorText(e)); }
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Year-end Carry Forward" text="At the year end, move each student's unpaid fees to the new year as one 'Previous Year Dues' line, so the cashier collects them with the new fees. Students who left keep their dues in the old year."
        art={<span className="tc-pump" aria-hidden="true">📆</span>} />
      <div className="page-head tc-range">
        <YearSelect years={years} value={fromId} onChange={setFromId} label="From year" />
        <YearSelect years={years} value={toId} onChange={setToId} label="To year" />
        <input className="search" placeholder="Search student…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        {rights?.canAdd && <button type="button" className="btn" disabled={busy || !picked.size} onClick={() => carry([...picked])}>Carry selected ({picked.size})</button>}
        {rights?.canAdd && <button type="button" className="btn primary" disabled={busy || !todo.length || from?.isClosed} onClick={() => carry(null)}>{busy ? 'Carrying…' : `📆 Carry all ${todo.length}`}</button>}
      </div>
      {from?.isClosed && <div className="alert info">{from.yearName} is closed. Open it in Financial Year to carry its dues forward, then close it again.</div>}
      {tiles([['Students to carry', todo.length, '#ea580c'], ['Unpaid to carry', rs(todo.reduce((a, r) => a + num(r.balance), 0)), '#dc2626'], ['Carried already', done.length, '#16a34a'], ['Amount carried', rs(done.reduce((a, r) => a + num(r.carried), 0)), '#2563eb']])}
      <Flash error={error} />
      {fromId && fromId === toId ? <Empty icon="📆" title="Choose two different years" /> : (
        <GridTable grid={grid} rowKey={(r) => r.studentId} loading={!rows} total={rows?.length ?? 0} empty={`🎉 No student studying now owes fees of ${from?.yearName ?? 'this year'}.`}
          actions={rights?.canDelete ? (r) => (r.carryId && !num(r.arrearsPaid) ? <button type="button" className="btn small" title="Undo" onClick={() => undo(r)}>↶</button> : null) : undefined} />
      )}
    </div>
  );
}
