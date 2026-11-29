import axios from 'axios';
import { toast } from '../components/alerts.jsx';
import { buildInvoicePdf } from './invoicePdf.js';
import { fmtDate } from '../format.js';

/* Console API (Super Admin token, kept for this browser tab only). */
export const TOKEN = 'erp.console.token';
export const api = axios.create({ baseURL: '/api/vendor' });
api.interceptors.request.use((c) => { const t = sessionStorage.getItem(TOKEN); if (t) c.headers.Authorization = `Bearer ${t}`; return c; });
export const err = (e) => e?.response?.data?.message || (e?.response?.status === 404 ? 'The AMC console is not enabled on this server.' : e?.message) || 'Something went wrong.';

export const d = (v) => (v ? String(v).slice(0, 10) : '');
export const rs = (v) => (v == null || v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
// 20-11-2026 -> 20-11-2027 (the AMC runs to the same date next year, as in the agreed examples)
export const addYear = (iso) => { const x = new Date(`${iso}T00:00:00`); x.setFullYear(x.getFullYear() + 1); return isoD(x); };
export const addDays = (iso, n) => { const x = new Date(`${iso}T00:00:00`); x.setDate(x.getDate() + n); return isoD(x); };
const isoD = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

/** Same rule as the server: Intra -> CGST = SGST = amount x rate / 2; Inter -> IGST = amount x rate. */
export function taxes(amount, rate, mode) {
  const a = Number(amount) || 0; const r = Number(rate) || 0;
  const half = Math.round(a * r / 2) / 100;
  const igst = Math.round(a * r) / 100;
  const cgst = mode === 'Intra' ? half : 0;
  const ig = mode === 'Inter' ? igst : 0;
  return { cgst, sgst: cgst, igst: ig, total: Math.round((a + cgst * 2 + ig) * 100) / 100 };
}

/** CGST + SGST when the school is in the vendor's state, IGST otherwise (or when a state is not known yet: CGST + SGST). */
export const autoTaxMode = (schoolState, vendorState) => (schoolState && vendorState && schoolState !== vendorState ? 'Inter' : 'Intra');

export const PAYMENT_MODES = ['Bank transfer (NEFT / RTGS / IMPS)', 'UPI', 'Cheque', 'Demand draft', 'Cash', 'Card', 'Other'];
export const DOC_TYPES = [['PaymentReceipt', 'Payment receipt'], ['InvoiceCopy', 'Invoice copy (signed / sent)'], ['PurchaseOrder', 'Purchase order'], ['Other', 'Other']];
export const docTypeName = (k) => DOC_TYPES.find(([v]) => v === k)?.[1] ?? k;

export const STEPS = ['Draft', 'Invoiced', 'Payment Received', 'Confirmed'];
export const RENEWAL_COLOR = { Draft: '#64748b', Invoiced: '#2457c5', 'Payment Received': '#b7791f', Confirmed: '#1f8a4c', Cancelled: '#c4372f' };
export const PAYMENT_COLOR = { Pending: '#c2410c', Received: '#b7791f', Paid: '#1f8a4c' };
export const PAYMENT_TEXT = { Pending: 'Payment pending', Received: 'Receipt uploaded · to verify', Paid: 'Paid · verified' };
export const STATUS = {
  Active: ['Active', '#1f8a4c'], Reminder: ['Renewal due (≤ 30 days)', '#b7791f'], Warning: ['Expiring (≤ 7 days)', '#c2410c'],
  Expired: ['Expired · blocked', '#c4372f'], NoAmc: ['No AMC · blocked', '#64748b'], Invalid: ['Licence invalid · blocked', '#7e22ce'],
};

/* ---------------- invoice PDF actions ---------------- */
async function loadInvoice(id) { return (await api.get(`/invoices/${id}`)).data; }

export async function downloadInvoice(id) {
  try {
    const inv = await loadInvoice(id);
    const { doc, fileName } = await buildInvoicePdf(inv);
    doc.save(fileName);
  } catch (e) { toast(err(e), 'error'); }
}

export async function viewInvoice(id) {
  const w = window.open('', '_blank');
  try {
    const { blob } = await buildInvoicePdf(await loadInvoice(id));
    const url = URL.createObjectURL(blob);
    if (w) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { w?.close(); toast(err(e), 'error'); }
}

const shareText = (inv) => `Dear ${inv.schoolName},\n\nPlease find the AMC invoice ${inv.invoiceNo} dated ${fmtDate(inv.invoiceDate)} for the period `
  + `${fmtDate(inv.periodStart)} to ${fmtDate(inv.periodEnd)}.\nTotal: Rs. ${Number(inv.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
  + `${inv.dueDate ? `, due by ${fmtDate(inv.dueDate)}` : ''}.\n\nKindly arrange the payment to continue the application without interruption.\n\nThank you.`;

/**
 * Share: the device's share sheet with the PDF attached when the browser supports it (phones, Edge / Chrome on
 * Windows); otherwise the PDF is downloaded and an email (or WhatsApp) opens with the text — attach the file there.
 */
export async function shareInvoice(id, via = 'auto', to = {}) {
  try {
    const inv = await loadInvoice(id);
    const { doc, blob, fileName } = await buildInvoicePdf(inv);
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const subject = `AMC Invoice ${inv.invoiceNo} - ${inv.schoolName}`;
    if (via === 'auto' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: subject, text: shareText(inv) });
      return;
    }
    doc.save(fileName);
    if (via === 'whatsapp') {
      const phone = String(to.mobile || '').replace(/\D/g, '');
      window.open(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(shareText(inv))}`, '_blank', 'noopener');
    } else {
      window.location.href = `mailto:${encodeURIComponent(to.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareText(inv))}`;
    }
    toast(`${fileName} downloaded — attach it to the message.`);
  } catch (e) {
    if (e?.name !== 'AbortError') toast(err(e), 'error');
  }
}

export async function openDocument(id) {
  const w = window.open('', '_blank');
  try {
    const r = await api.get(`/documents/${id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (w) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { w?.close(); toast(err(e), 'error'); }
}

/** Rows -> CSV download (Excel opens it). cols: [[header, row => value], ...] */
export function downloadCsv(name, cols, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = [cols.map(([h]) => esc(h)).join(','), ...rows.map((r) => cols.map(([, f]) => esc(f(r))).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
