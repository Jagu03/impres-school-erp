import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { feeReceiptPdf } from '../components/feeReceipt.js';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { Empty, num, openReceipt, plus, r2, rs } from './Fees.jsx';

/*
 * Fees & Billing phase 3D: online fee payment (backend: Controllers/FeesOnlineControllers.cs, Services/PaymentGateway.cs,
 * database/School/38_FeesOnlinePayment.sql).
 *   My Fees          : (student login) the fees to pay, Pay now through the school's gateway (UPI / GPay / PhonePe,
 *                      card, net banking), receipts to download, the online payment history.
 *   Online Payments  : (office) every online payment with its receipt, the ones still waiting, kept as credit, or
 *                      waiting for the office; check with the gateway; gateway set-up status.
 */

const tiles = (list) => <div className="hw-tiles">{list.map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>;
const STATUS = {
  Paid: ['s-ok', 'Paid'], Credit: ['s-ok', 'Paid · kept as credit'], Review: ['s-warn', 'Paid · office to confirm'],
  Created: ['s-warn', 'Waiting'], Failed: ['s-done', 'Not completed'],
};
const statusChip = (r) => { const [c, l] = STATUS[r.status] ?? ['', r.status]; return <span className={`status ${c}`} title={r.message ?? ''}>{r.status === 'Created' && r.isStale ? 'Not completed' : l}</span>; };
const METHOD = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet', emi: 'EMI' };

/** Loads Razorpay's checkout script once. */
function loadRazorpay() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('The payment page could not be opened. Check the internet connection and try again.'));
    document.body.appendChild(s);
  });
}

async function myReceipt(receiptId, letterhead, mode = 'download') {
  try {
    const { data } = await api.get(`/my-fees/receipts/${receiptId}`);
    await feeReceiptPdf({ ...data, letterhead, mode });
  } catch (e) { warn(errorText(e), 'Could not open the receipt'); }
}

/* ======================================================================================= payment methods */
/** The ways to pay, as the student picks them. `rz` is the Razorpay method; `group` is the section on the chooser. */
const PAY_METHODS = [
  { k: 'gpay', group: 'UPI apps', name: 'Google Pay', sub: 'UPI · pay from your bank account', rz: 'upi', badge: 'G', color: '#1a73e8' },
  { k: 'phonepe', group: 'UPI apps', name: 'PhonePe', sub: 'UPI · pay from your bank account', rz: 'upi', badge: 'Pe', color: '#5f259f' },
  { k: 'paytm', group: 'UPI apps', name: 'Paytm', sub: 'UPI · pay from your bank account', rz: 'upi', badge: 'P', color: '#00b9f1' },
  { k: 'upi', group: 'UPI apps', name: 'Other UPI app / UPI ID', sub: 'BHIM, bank apps… or type your UPI ID', rz: 'upi', badge: 'UPI', color: '#0f766e' },
  { k: 'debit', group: 'Cards', name: 'Debit Card', sub: 'Visa, Mastercard, RuPay', rz: 'card', badge: '💳', color: '#2563eb' },
  { k: 'credit', group: 'Cards', name: 'Credit Card', sub: 'Visa, Mastercard, RuPay, Amex', rz: 'card', badge: '💳', color: '#7c3aed' },
  { k: 'netbanking', group: 'Other ways', name: 'Net Banking', sub: 'All major Indian banks', rz: 'netbanking', badge: '🏦', color: '#b45309' },
  { k: 'wallet', group: 'Other ways', name: 'Wallets', sub: 'Amazon Pay, Mobikwik, Freecharge…', rz: 'wallet', badge: '👛', color: '#be185d' },
];
const methodOf = (k) => PAY_METHODS.find((m) => m.k === k) ?? PAY_METHODS[0];
const isCard = (k) => k === 'debit' || k === 'credit';
const MethodBadge = ({ m, big }) => <span className={`pm-badge ${big ? 'big' : ''}`} style={{ '--pc': m.color }} aria-hidden="true">{m.badge}</span>;

/** Step 1 of Pay now: choose how to pay. Nothing is created until the student presses Continue. */
function PayMethodPicker({ amount, count, onPick, onClose }) {
  const [k, setK] = useState('gpay');
  const groups = [...new Set(PAY_METHODS.map((m) => m.group))];
  return (
    <Drawer kicker="Pay now · step 1 of 2" title={`Pay ${rs(amount, 2)}`} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Back</button><div className="spacer" />
        <button type="button" className="btn primary" onClick={() => onPick(k)}>Continue with {methodOf(k).name.split(' /')[0]} →</button></>}>
      <div className="pm-sum"><span aria-hidden="true">🧾</span><div><b>{rs(amount, 2)}</b><small>{count} fee{count === 1 ? '' : 's'} ticked</small></div></div>
      <h4 className="pm-h">Choose how to pay</h4>
      {groups.map((g) => (
        <div key={g} className="pm-group">
          <small>{g}</small>
          <div className="pm-list" role="radiogroup" aria-label={g}>
            {PAY_METHODS.filter((m) => m.group === g).map((m) => (
              <button key={m.k} type="button" role="radio" aria-checked={k === m.k} className={`pm-opt ${k === m.k ? 'on' : ''}`} onClick={() => setK(m.k)} onDoubleClick={() => onPick(m.k)}>
                <MethodBadge m={m} /><span className="pm-opt-text"><b>{m.name}</b><small>{m.sub}</small></span><i className="pm-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="muted small pm-safe">🔒 Payments are processed by the school&apos;s payment gateway. The school never sees or stores your card or bank details.</p>
    </Drawer>
  );
}

/* ---------- card helpers (demo page only: the numbers stay in this browser tab and are never sent anywhere) */
const digits = (s) => String(s ?? '').replace(/\D/g, '');
function cardBrand(n) {
  if (/^3[47]/.test(n)) return 'Amex';
  if (/^4/.test(n)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(n)) return 'Mastercard';
  if (/^(60|65|81|82|508)/.test(n)) return 'RuPay';
  return '';
}
function luhn(n) {
  let sum = 0;
  for (let i = 0; i < n.length; i += 1) { let x = Number(n[n.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return n.length >= 12 && sum % 10 === 0;
}
const groupCard = (n, amex) => (amex ? [n.slice(0, 4), n.slice(4, 10), n.slice(10, 15)] : n.match(/.{1,4}/g) ?? []).filter(Boolean).join(' ');
function expiryOk(v) {
  const m = /^(\d{2})\/(\d{2})$/.exec(v); if (!m) return false;
  const mm = Number(m[1]); const yy = 2000 + Number(m[2]); if (mm < 1 || mm > 12) return false;
  const now = new Date(); return yy > now.getFullYear() || (yy === now.getFullYear() && mm >= now.getMonth() + 1);
}

/** Debit / credit card screen: card number, cardholder name, valid through, CVV, with a live card picture. */
function CardForm({ kind, card, setCard }) {
  const n = digits(card.number); const brand = cardBrand(n); const amex = brand === 'Amex';
  const err = {
    number: n && (n.length < (amex ? 15 : 16) ? 'Enter the full card number.' : !luhn(n) ? 'This card number is not valid. Please check it.' : ''),
    expiry: card.expiry.length === 5 && !expiryOk(card.expiry) ? 'This date is in the past or not valid.' : '',
    cvv: card.cvv && card.cvv.length < (amex ? 4 : 3) ? `CVV has ${amex ? 4 : 3} digits.` : '',
  };
  const setExpiry = (v) => { let d = digits(v).slice(0, 4); if (d.length === 1 && Number(d) > 1) d = `0${d}`; setCard({ ...card, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); };
  return (
    <div className="pm-card-wrap">
      <div className={`pm-cardpic ${kind}`} aria-hidden="true">
        <div className="pm-cardpic-top"><span className="pm-chip" /><span>{kind === 'credit' ? 'CREDIT' : 'DEBIT'}</span></div>
        <div className="pm-cardpic-no">{groupCard(n.padEnd(amex ? 15 : 16, '•'), amex)}</div>
        <div className="pm-cardpic-bottom">
          <span><small>CARDHOLDER</small>{card.name.trim().toUpperCase() || 'YOUR NAME'}</span>
          <span><small>VALID THRU</small>{card.expiry || 'MM/YY'}</span>
          <b>{brand}</b>
        </div>
      </div>
      <div className="form-grid drawer-grid pm-card-form">
        <label className="wide">Card number <span className="req">*</span>
          <input inputMode="numeric" autoComplete="off" placeholder="1234 5678 9012 3456" value={groupCard(n, amex)} maxLength={amex ? 17 : 19}
            onChange={(e) => setCard({ ...card, number: digits(e.target.value).slice(0, 16) })} aria-invalid={!!err.number} />
          {err.number ? <small className="pm-err">{err.number}</small> : brand && <small className="muted">{brand} card</small>}</label>
        <label className="wide">Cardholder name <span className="req">*</span>
          <input autoComplete="off" placeholder="Name as printed on the card" maxLength={40} value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value.replace(/[^A-Za-z .']/g, '') })} /></label>
        <label>Expiry date (valid through) <span className="req">*</span>
          <input inputMode="numeric" autoComplete="off" placeholder="MM/YY" maxLength={5} value={card.expiry} onChange={(e) => setExpiry(e.target.value)} aria-invalid={!!err.expiry} />
          {err.expiry && <small className="pm-err">{err.expiry}</small>}</label>
        <label>CVV <span className="req">*</span>
          <input type="password" inputMode="numeric" autoComplete="off" placeholder={amex ? '4 digits' : '3 digits'} maxLength={amex ? 4 : 3} value={card.cvv}
            onChange={(e) => setCard({ ...card, cvv: digits(e.target.value) })} aria-invalid={!!err.cvv} />
          {err.cvv ? <small className="pm-err">{err.cvv}</small> : <small className="muted">The 3 digits on the back of the card</small>}</label>
      </div>
    </div>
  );
}
const cardReady = (c) => { const n = digits(c.number); const amex = cardBrand(n) === 'Amex'; return n.length === (amex ? 15 : 16) && luhn(n) && c.name.trim().length >= 2 && expiryOk(c.expiry) && c.cvv.length === (amex ? 4 : 3); };

const BANKS = ['State Bank of India', 'Indian Bank', 'Indian Overseas Bank', 'Canara Bank', 'Bank of Baroda', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Karur Vysya Bank', 'City Union Bank', 'Tamilnad Mercantile Bank', 'Other bank'];
const WALLETS = ['Amazon Pay', 'Mobikwik', 'Freecharge', 'JioMoney'];

/** Step 2 on a development PC: the pretend payment page (no gateway account, no money moves). Only the method is sent. */
function DemoCheckout({ order, method: first, onPaid, onClose }) {
  const [method, setMethod] = useState(first ?? 'gpay');
  const [card, setCard] = useState({ number: '', name: '', expiry: '', cvv: '' });
  const [upiId, setUpiId] = useState('');
  const [bank, setBank] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const m = methodOf(method);
  const ready = isCard(method) ? cardReady(card) : method === 'upi' ? /^[\w.-]{2,}@[A-Za-z]{2,}$/.test(upiId.trim()) : method === 'netbanking' || method === 'wallet' ? !!bank : true;
  function change(k) { setMethod(k); setBank(''); }
  async function pay(succeed) {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/my-fees/pay/${order.onlinePaymentId}/demo`, { method, succeed });
      setCard({ number: '', name: '', expiry: '', cvv: '' });
      if (succeed) onPaid(data); else onClose(data.message);
    } catch (e) { setError(errorText(e)); setBusy(false); }
  }
  return (
    <Drawer kicker="Pay now · step 2 of 2" title={`Pay ${rs(order.amount, 2)}`} onClose={() => !busy && pay(false)}
      footer={<><button type="button" className="btn" disabled={busy} onClick={() => pay(false)}>Cancel payment</button><div className="spacer" />
        <button type="button" className="btn primary" disabled={busy || !ready} onClick={() => pay(true)}>{busy ? 'Paying…' : `🔒 Pay ${rs(order.amount, 2)}`}</button></>}>
      <Flash error={error} />
      <p className="fee-warn small">🧪 Demo mode (test PC): no money moves and nothing you type here leaves this page. On the school&apos;s server the secure Razorpay page opens instead.</p>
      <div className="pm-switch" role="tablist" aria-label="Payment method">
        {PAY_METHODS.map((x) => <button key={x.k} type="button" role="tab" aria-selected={method === x.k} className={method === x.k ? 'on' : ''} disabled={busy} onClick={() => change(x.k)}><MethodBadge m={x} />{x.name.split(' /')[0]}</button>)}
      </div>
      <div className="pm-head"><MethodBadge m={m} big /><div><b>{m.name}</b><small>Order {order.orderNo}</small></div></div>

      {isCard(method) && <>
        <CardForm kind={method} card={card} setCard={setCard} />
        <p className="muted small">Test card for this demo: 4111 1111 1111 1111, any future date, any 3-digit CVV. Never type a real card here.</p>
      </>}
      {['gpay', 'phonepe', 'paytm'].includes(method) && (
        <ol className="pm-steps">
          <li><b>Open {m.name}</b> on your phone.</li>
          <li>You get a payment request for <b>{rs(order.amount, 2)}</b> from the school.</li>
          <li>Check the amount and approve it with your <b>UPI PIN</b>.</li>
          <li>Come back here: the receipt is ready as soon as it goes through.</li>
        </ol>
      )}
      {method === 'upi' && (
        <div className="form-grid drawer-grid"><label className="wide">Your UPI ID <span className="req">*</span>
          <input autoComplete="off" placeholder="e.g. name@okaxis" value={upiId} maxLength={60} onChange={(e) => setUpiId(e.target.value.trim())} />
          <small className="muted">A payment request goes to the UPI app linked to this ID. Approve it with your UPI PIN.</small></label></div>
      )}
      {(method === 'netbanking' || method === 'wallet') && (
        <div className="pm-banks">{(method === 'wallet' ? WALLETS : BANKS).map((b) => <button key={b} type="button" className={`pm-bank ${bank === b ? 'on' : ''}`} aria-pressed={bank === b} onClick={() => setBank(b)}><span aria-hidden="true">{method === 'wallet' ? '👛' : '🏦'}</span>{b}</button>)}</div>
      )}
      {!ready && <p className="muted small">{isCard(method) ? 'Fill in all four card details to pay.' : method === 'upi' ? 'Type your UPI ID to pay.' : method === 'netbanking' ? 'Choose your bank to pay.' : method === 'wallet' ? 'Choose your wallet to pay.' : ''}</p>}
    </Drawer>
  );
}

/** Razorpay Checkout options that open the page on the chosen method (the other methods stay available below it). */
function razorpayMethodConfig(k) {
  const m = methodOf(k);
  const instrument = isCard(k) ? { method: 'card', types: [k] } : { method: m.rz };
  return {
    prefill: { method: m.rz },
    config: { display: { blocks: { chosen: { name: `Pay by ${m.name.split(' /')[0]}`, instruments: [instrument] } }, sequence: ['block.chosen'], preferences: { show_default_blocks: true } } },
  };
}

/* ================================================================================================= My Fees */
export function MyFees({ rights }) {
  const letterhead = useSchoolProfile();
  const [d, setD] = useState(null);
  const [picked, setPicked] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(null);
  const [choose, setChoose] = useState(false);
  const [done, setDone] = useState(null);
  const [tab, setTab] = useState('pay');

  const load = useCallback(() => api.get('/my-fees').then((r) => {
    setD(r.data);
    const now = isoDate();
    setPicked(Object.fromEntries((r.data.dues ?? []).filter((x) => !x.isClosed && String(x.dueDate).slice(0, 10) <= now).map((x) => [x.demandId, true])));
  }).catch((e) => { setError(errorText(e)); setD({ dues: [], receipts: [], payments: [], gateway: {} }); }), []);
  useEffect(() => { load(); }, [load]);

  const dues = d?.dues ?? [];
  const chosen = dues.filter((x) => picked[x.demandId]);
  const total = r2(chosen.reduce((a, x) => a + num(x.balance), 0));
  const dueNow = r2(dues.filter((x) => String(x.dueDate).slice(0, 10) <= isoDate()).reduce((a, x) => a + num(x.balance), 0));
  const all = r2(dues.reduce((a, x) => a + num(x.balance), 0));
  const gw = d?.gateway ?? {};

  function finished(data) {
    setDemo(null); setBusy(false);
    setDone({ ...data, amount: total });
    saved(data.message);
    load();
  }
  function notCompleted(message) {
    setDemo(null); setBusy(false);
    warn(message || 'The payment was not completed. No fees were marked paid. You can try again.', 'Payment not completed');
    load();
  }

  async function payNow(method) {
    setChoose(false);
    setBusy(true); setError(''); setDone(null);
    let order;
    try { order = (await api.post('/my-fees/pay', { demandIds: chosen.map((x) => x.demandId) })).data; }
    catch (e) { setError(errorText(e)); setBusy(false); return; }
    if (order.provider === 'Demo') { setDemo({ ...order, method }); return; }
    try { await loadRazorpay(); } catch (e) { await api.post(`/my-fees/pay/${order.onlinePaymentId}/failed`, { message: 'Payment page could not load.' }).catch(() => {}); setError(e.message); setBusy(false); return; }
    let paid = false;
    const rzp = new window.Razorpay({
      key: order.keyId, amount: order.amountPaise, currency: 'INR', order_id: order.gatewayOrderId,
      name: letterhead?.schoolName ?? 'School fees', description: `School fees · ${order.orderNo}`,
      notes: { order: order.orderNo }, theme: { color: '#2563eb' }, ...razorpayMethodConfig(method),
      handler: async (resp) => {
        paid = true;
        try {
          const { data } = await api.post(`/my-fees/pay/${order.onlinePaymentId}/verify`, {
            gatewayOrderId: resp.razorpay_order_id, gatewayPaymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature,
          });
          if (data.status === 'Created') { setBusy(false); warn(data.message, 'Payment received by the bank'); load(); } else finished(data);
        } catch (e) { setBusy(false); warn(`${errorText(e)} If money was taken, it will show under Online payments within a few minutes.`, 'Please check'); load(); }
      },
      modal: { ondismiss: () => { if (!paid) api.post(`/my-fees/pay/${order.onlinePaymentId}/failed`, { message: 'Payment window closed.' }).finally(() => notCompleted()); } },
    });
    rzp.open();
  }

  async function check(p) {
    try { const { data } = await api.post(`/my-fees/pay/${p.onlinePaymentId}/check`); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }

  if (!d) return <div className="hostel-page"><div className="card muted center">Loading…</div></div>;
  if (d.forStudents) return <div className="hostel-page"><Empty icon="🧑‍🎓" title="My Fees is for the student login" text="Parents see and pay their child's fees here. The office uses Fee Collection and Online Payments." /></div>;

  const today = isoDate();
  const groups = [
    ['late', '⚠️ Late — please pay', dues.filter((x) => x.daysOverdue > 0)],
    ['now', '📌 Due today', dues.filter((x) => !(x.daysOverdue > 0) && String(x.dueDate).slice(0, 10) <= today)],
    ['soon', '🗓️ Coming up', dues.filter((x) => String(x.dueDate).slice(0, 10) > today)],
  ].filter((g) => g[2].length);
  const activeReceipts = (d.receipts ?? []).filter((r) => r.status === 'Active');
  const paidSoFar = r2(activeReceipts.reduce((a, r) => a + num(r.totalAmount), 0));
  const next = dues.find((x) => String(x.dueDate).slice(0, 10) > today);
  const paidPct = paidSoFar + all > 0 ? Math.round((paidSoFar / (paidSoFar + all)) * 100) : 100;
  const tickGroup = (lines, on) => setPicked((p) => ({ ...p, ...Object.fromEntries(lines.filter((x) => !x.isClosed).map((x) => [x.demandId, on])) }));
  const fineText = (d.fineNote ?? '').replace(/\s*\(\d+ students?\)/, '');
  const canPay = gw.enabled;

  return (
    <div className="hostel-page my-fees mf">
      <section className="mf-hero">
        <div className="mf-hero-main">
          <span className="mf-kicker">💳 My Fees</span>
          {all > 0 ? <><small>Total fees to pay</small><b className="mf-big">{rs(all, 2)}</b>
            <div className="mf-hero-row">
              <span><small>Due now</small><b>{rs(dueNow, 2)}</b></span>
              <span><small>Paid so far</small><b>{rs(paidSoFar, 2)}</b></span>
              {next && <span><small>Next due</small><b>{fmtDate(next.dueDate)}</b></span>}
            </div></>
            : <><b className="mf-big">All paid 🎉</b><small>Every fee raised so far is paid. Thank you!</small></>}
        </div>
        <div className="mf-progress" aria-label={`${paidPct}% of the fees paid`}>
          <div className="mf-bar"><i style={{ width: `${paidPct}%` }} /></div>
          <span>{paidPct}% paid</span>
        </div>
      </section>

      <div className="mf-tabs" role="tablist">
        {[['pay', '💳', 'Pay fees', dues.length], ['receipts', '🧾', 'Receipts', activeReceipts.length], ['online', '🌐', 'Payments', (d.payments ?? []).length]].map(([k, i, l, n]) =>
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><i aria-hidden="true">{i}</i>{l}{n ? <span>{n}</span> : null}</button>)}
      </div>
      <Flash error={error} />

      {tab === 'pay' && (
        <>
          {fineText && <p className="mf-note warn">⏰ {fineText}</p>}
          {done && (
            <div className="card fee-done">
              <div className="fee-done-tick" aria-hidden="true">✓</div>
              <h2>{rs(done.amount, 2)} paid</h2>
              <p>{done.message}</p>
              <div className="fee-done-acts">
                {done.receiptId && <button type="button" className="btn primary" onClick={() => myReceipt(done.receiptId, letterhead)}>⬇️ Download receipt</button>}
                {done.receiptId && <button type="button" className="btn" onClick={() => myReceipt(done.receiptId, letterhead, 'open')}>🖨️ Open to print</button>}
                <button type="button" className="btn" onClick={() => setDone(null)}>OK</button>
              </div>
            </div>
          )}
          {!dues.length ? <Empty icon="🎉" title="Nothing to pay" text="Every fee raised so far is paid. Thank you!" /> : (
            <>
              <div className="mf-help"><span>Tick the fees you want to pay, then press <b>Pay now</b>.</span>
                <span className="mf-help-acts"><button type="button" className="link-btn" onClick={() => tickGroup(dues, true)}>Tick all</button>
                  <button type="button" className="link-btn" onClick={() => setPicked({})}>Clear</button></span></div>
              {groups.map(([k, title, lines]) => {
                const allOn = lines.filter((x) => !x.isClosed).every((x) => picked[x.demandId]);
                return (
                  <section key={k} className={`card mf-group ${k}`}>
                    <header>
                      <h3>{title}</h3>
                      <span className="mf-group-sum">{rs(lines.reduce((a, x) => a + num(x.balance), 0), 2)}</span>
                      <button type="button" className="link-btn small" disabled={busy} onClick={() => tickGroup(lines, !allOn)}>{allOn ? 'Untick' : 'Tick all'}</button>
                    </header>
                    <ul className="mf-lines">
                      {lines.map((x) => (
                        <li key={x.demandId} className={`${picked[x.demandId] ? 'on' : ''} ${x.isClosed ? 'off' : ''}`}>
                          <label>
                            <input type="checkbox" checked={!!picked[x.demandId]} disabled={x.isClosed || busy} onChange={(e) => setPicked((p) => ({ ...p, [x.demandId]: e.target.checked }))} />
                            <span className="mf-line-main">
                              <span className="mf-line-name"><span className="fee-chip" style={{ '--fc': x.color ?? '#2563eb' }}>{x.headCode}</span> {x.headName} · {x.subHeadName}</span>
                              <span className="muted small">
                                {x.daysOverdue > 0 ? <b className="fee-late">{x.daysOverdue} day{x.daysOverdue === 1 ? '' : 's'} late · was due {fmtDate(x.dueDate)}</b> : <>Due {fmtDate(x.dueDate)}</>}
                                {' · '}{x.yearName}{x.fineReason ? ` · ${x.fineReason}` : ''}
                                {num(x.paid) > 0 ? ` · ${rs(x.paid)} paid` : ''}{num(x.concessionAmount) > 0 ? ` · ${rs(x.concessionAmount)} concession` : ''}
                                {x.isClosed ? ' · pay at the school office' : ''}
                              </span>
                            </span>
                            <b className="mf-amt">{rs(x.balance, 2)}</b>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              {!gw.enabled && <p className="mf-note warn">Online payment is not available yet. Please pay at the school office.</p>}
              {gw.enabled && (
                <p className="muted small mf-secure">🔒 You pay on the {gw.provider === 'Demo' ? 'demo' : 'secure Razorpay'} payment page. Press <b>Pay now</b> and choose Google Pay, PhonePe, Paytm or any UPI app, a debit / credit card, net banking or a wallet. The receipt is ready here as soon as the payment goes through.
                  {gw.provider === 'Demo' && <b> Demo mode (test PC): no money moves.</b>}{gw.provider === 'Razorpay' && gw.testMode && <b> Test mode: use Razorpay test details only.</b>}</p>
              )}
              {canPay && (
                <div className="mf-paybar">
                  <div><small>{chosen.length} fee{chosen.length === 1 ? '' : 's'} ticked</small><b>{rs(total, 2)}</b></div>
                  <button type="button" className="btn primary big" disabled={busy || total <= 0 || !rights?.canAdd} onClick={() => setChoose(true)}>{busy ? 'Opening…' : '💳 Pay now'}</button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'receipts' && (
        !(d.receipts ?? []).length ? <Empty icon="🧾" title="No receipts yet" text="Receipts for fees paid at the office or online show here." /> : (
          <ul className="mf-cards">
            {d.receipts.map((r) => (
              <li key={r.receiptId} className={`card mf-card ${r.status === 'Cancelled' ? 'off' : ''}`}>
                <div className="mf-card-main">
                  <b>{r.receiptNo}</b>
                  <span className="muted small">{fmtDate(r.receiptDate)} · {r.counterName}{r.modes ? ` · ${r.modes}` : ''}</span>
                  <span className="small">{r.fees || 'Advance (kept as credit)'}</span>
                  {r.status === 'Cancelled' && <span className="status s-done">Cancelled</span>}
                </div>
                <div className="mf-card-side">
                  <b>{rs(r.totalAmount, 2)}</b>
                  {r.status === 'Active' && <button type="button" className="btn small" onClick={() => myReceipt(r.receiptId, letterhead)}>⬇️ Download</button>}
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'online' && (
        <>
          {!(d.payments ?? []).length ? <Empty icon="🌐" title="No online payments yet" text="Each online payment you start shows here with its status." /> : (
            <ul className="mf-cards">
              {d.payments.map((p) => (
                <li key={p.onlinePaymentId} className="card mf-card">
                  <div className="mf-card-main">
                    <b>{p.orderNo}</b>
                    <span className="muted small">{fmtDateTime(p.createdDateTime)}{p.payMethod ? ` · ${METHOD[p.payMethod] ?? p.payMethod}` : ''}</span>
                    {p.fees && <span className="small">{p.fees}</span>}
                    <span>{statusChip(p)}{p.receiptNo && <span className="muted small"> Receipt {p.receiptNo}</span>}</span>
                  </div>
                  <div className="mf-card-side">
                    <b>{rs(p.amount, 2)}</b>
                    {p.receiptId ? <button type="button" className="btn small" onClick={() => myReceipt(p.receiptId, letterhead)}>⬇️ Receipt</button>
                      : p.status === 'Created' && p.provider === 'Razorpay' ? <button type="button" className="btn small" onClick={() => check(p)}>🔄 Check again</button> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">If money was taken but the fee still shows unpaid, wait a few minutes and press 🔄 Check again, or contact the school office with the order number.</p>
        </>
      )}

      {choose && <PayMethodPicker amount={total} count={chosen.length} onPick={payNow} onClose={() => setChoose(false)} />}
      {demo && <DemoCheckout order={demo} method={demo.method} onPaid={finished} onClose={notCompleted} />}
    </div>
  );
}

/* ========================================================================================= Online Payments */
export function OnlinePayments({ rights }) {
  const letterhead = useSchoolProfile();
  const [from, setFrom] = useState(plus(-30));
  const [to, setTo] = useState(isoDate());
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setD(null); api.get('/fees/online', { params: { from, to } }).then((r) => setD(r.data)).catch((e) => { setError(errorText(e)); setD({ rows: [], gateway: {} }); }); }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const rows = d?.rows ?? [];
  const shown = useMemo(() => (status ? rows.filter((r) => (status === 'Waiting' ? r.status === 'Created' : r.status === status)) : rows), [rows, status]);
  const columns = useMemo(() => [
    { key: 'dt', label: 'Date', text: (r) => r.createdDateTime, cell: (r) => <>{fmtDateTime(r.createdDateTime)}{r.paidDateTime && <div className="muted small">paid {fmtDateTime(r.paidDateTime)}</div>}</> },
    { key: 'no', label: 'Order', text: (r) => `${r.orderNo} ${r.gatewayPaymentId ?? ''}`, cell: (r) => <><b>{r.orderNo}</b><div className="muted small">{r.gatewayPaymentId ?? r.gatewayOrderId ?? '—'}</div></> },
    { key: 'st', label: 'Student', text: (r) => `${r.studentName} ${r.admissionNo ?? ''}`, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'fe', label: 'Fees', text: (r) => r.fees ?? '', cell: (r) => <span className="small">{r.fees}</span> },
    { key: 'am', label: 'Amount', text: (r) => String(r.amount), cell: (r) => <><b>{rs(r.amount, 2)}</b>{r.payMethod && <div className="muted small">{METHOD[r.payMethod] ?? r.payMethod}</div>}</> },
    { key: 's', label: 'Status', text: (r) => STATUS[r.status]?.[1] ?? r.status, filter: 'select', cell: (r) => <>{statusChip(r)}{r.message && <div className="muted small">{r.message}</div>}</> },
    { key: 'rc', label: 'Receipt', text: (r) => r.receiptNo ?? '', cell: (r) => (r.receiptNo ? <>{r.receiptNo}{r.receiptStatus === 'Cancelled' && <div><span className="status s-done">Cancelled</span></div>}</> : '—') },
  ], []);
  const grid = useGrid(shown, columns, { search, id: 'fee-online', title: `Online payments ${fmtDate(from)} – ${fmtDate(to)}`, pageSize: 50 });
  const received = rows.filter((r) => ['Paid', 'Credit', 'Review'].includes(r.status));
  const count = (s) => rows.filter((r) => r.status === s).length;

  async function check(r) {
    try { const { data } = await api.post(`/fees/online/${r.onlinePaymentId}/check`); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  async function resolve(r) {
    const note = await ask({ title: `Close ${r.orderNo}?`, text: `${r.studentName} · ${rs(r.amount, 2)}. Write what was done: e.g. receipt made at the counter, or refunded on the gateway.`, placeholder: 'What was done', confirmText: 'Close it' });
    if (!note) return;
    try { const { data } = await api.post(`/fees/online/${r.onlinePaymentId}/resolve`, { note }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }

  const gw = d?.gateway ?? {};
  const hook = gw.webhookPath ? `${window.location.origin}${gw.webhookPath}` : '';
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Online Payments" text="Fees parents paid online in My Fees. A paid order gets its receipt at once (Online Payments counter); if the fees had changed meanwhile the money is kept as credit. Orders marked for the office need a look."
        art={<span className="tc-pump" aria-hidden="true">🌐</span>} />
      {d && (
        <div className={`card op-gateway ${gw.enabled ? '' : 'off'}`}>
          <b>Payment gateway: </b>
          {gw.provider === 'Razorpay' ? <>Razorpay {gw.testMode ? <span className="status s-warn">Test mode</span> : <span className="status s-ok">Live</span>} <span className="muted small">key {gw.keyId}</span>
            {' · '}Webhook {gw.webhookSecret ? <span className="status s-ok">secret set</span> : <span className="status s-bad">secret missing</span>}
            <div className="muted small">Webhook URL for the Razorpay dashboard (events payment.captured, payment.failed, order.paid): <code>{hook}</code></div></>
            : gw.provider === 'Demo' ? <><span className="status s-warn">Demo (this test PC only)</span> <span className="muted small">No money moves. Put the school&apos;s Razorpay keys in appsettings.Payments.local.json on the server to take real payments.</span></>
              : <><span className="status s-bad">Not set up</span> <span className="muted small">Parents cannot pay online yet. Put the school&apos;s Razorpay keys in appsettings.Payments.local.json on the server.</span></>}
        </div>
      )}
      <div className="page-head tc-range">
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <input className="search" placeholder="Search order, student…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {tiles([['Received online', rs(received.reduce((a, r) => a + num(r.paidAmount ?? r.amount), 0)), '#16a34a'], ['Paid with receipt', count('Paid'), '#2563eb'],
        ['Kept as credit', count('Credit'), '#7c3aed'], ['For the office', count('Review'), '#ea580c'], ['Waiting / not completed', count('Created') + count('Failed'), '#64748b']])}
      <div className="fee-tabs small"><span className="muted small">Show</span>{[['', 'All'], ['Paid', 'Paid'], ['Credit', 'Kept as credit'], ['Review', 'For the office'], ['Waiting', 'Waiting'], ['Failed', 'Not completed']].map(([k, l]) =>
        <button key={l} type="button" className={`chip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.onlinePaymentId} loading={!d} total={shown.length} empty="No online payments in these dates."
        rowClass={(r) => (r.status === 'Review' ? 'fee-row-late' : r.status === 'Failed' ? 'tc-removed' : '')}
        actions={(r) => (
          <span className="tc-acts">
            {r.receiptId && <button type="button" className="btn small" title="Receipt" onClick={() => openReceipt(r.receiptId, letterhead)}>🖨️</button>}
            {rights?.canEdit && r.provider === 'Razorpay' && ['Created', 'Failed'].includes(r.status) && r.gatewayOrderId && <button type="button" className="btn small" title="Ask the gateway whether it was paid" onClick={() => check(r)}>🔄</button>}
            {rights?.canEdit && r.status === 'Review' && <button type="button" className="btn small" onClick={() => resolve(r)}>✓ Close</button>}
          </span>
        )} />
      <p className="muted small">💡 Money kept as credit shows in Advance &amp; Refunds for the student: use “Pay fees from credit” there. A refund to the parent is made on the Razorpay dashboard.</p>
    </div>
  );
}
