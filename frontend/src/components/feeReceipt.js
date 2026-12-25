/*
 * Fee receipt as a PDF (A5 portrait), with the school letterhead, the fees paid, the ways paid, the amount in words and
 * the balance after it. Used by Fee Collection (after saving) and Receipts & Cancellation (reprint).
 * Helvetica has no ₹ sign, so the PDF writes "Rs.".
 */
import { fmtDate, fmtDateTime } from '../format.js';
import { BRAND as BLUE, GREY, INK, BAD as RED, pdfFooter, pdfHeading, pdfTable } from './reportKit.js';

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen',
  'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');

/** Indian words: 125450.5 → "Rupees One Lakh Twenty Five Thousand Four Hundred Fifty and Fifty Paise Only". */
export function rupeesInWords(amount) {
  const v = Math.round(Number(amount || 0) * 100);
  let r = Math.floor(v / 100); const p = v % 100;
  if (r === 0 && p === 0) return 'Rupees Zero Only';
  const parts = [];
  const crore = Math.floor(r / 10000000); r %= 10000000;
  const lakh = Math.floor(r / 100000); r %= 100000;
  const thousand = Math.floor(r / 1000); r %= 1000;
  if (crore) parts.push(`${crore >= 100 ? three(crore) : two(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (r) parts.push(three(r));
  return `Rupees ${parts.join(' ') || 'Zero'}${p ? ` and ${two(p)} Paise` : ''} Only`;
}

export const inr = (v, d = 2) => Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: 2 });


/** Builds the receipt and opens it in a new tab for printing (open) or downloads it. */
export async function feeReceiptPdf({ receipt: r, lines, payments, letterhead, mode = 'open' }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 26;
  const meta = [
    ['Receipt No', r.receiptNo], ['Date', fmtDateTime(r.receiptDate)],
    ['Student', r.studentName], ['Class', r.classSectionName ?? '—'],
    ['Admission No', r.admissionNo ?? '—'], ['Roll No', r.rollNo ?? '—'],
    ['Father', r.fatherName ?? '—'], ['Financial year', r.yearName],
  ];
  let y = await pdfHeading(pdf, { letterhead, title: 'Fee Receipt', meta, M, y: 22 });

  autoTable(pdf, pdfTable({
    startY: y + 2, margin: { left: M, right: M },
    head: [['#', 'Fee', 'Due date', 'Amount (Rs.)']],
    body: lines.map((l, i) => [i + 1, `${l.headName} - ${l.subHeadName}`, fmtDate(l.dueDate), inr(l.amount)]),
    foot: [['', 'Total', '', inr(r.totalAmount)]],
    styles: { fontSize: 8.5, cellPadding: 3.5 },
    columnStyles: { 0: { cellWidth: 20, halign: 'center' }, 2: { cellWidth: 62, halign: 'center' }, 3: { cellWidth: 78, halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index === 3) d.cell.styles.halign = 'right'; },
  }));
  y = pdf.lastAutoTable.finalY + 18;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8.5); pdf.setTextColor(...INK);
  const words = pdf.splitTextToSize(rupeesInWords(r.totalAmount), W - 2 * M);
  pdf.text(words, M, y); y += words.length * 10 + 6;

  pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...GREY); pdf.text('Paid by:', M, y);
  pdf.setTextColor(...INK);
  payments.forEach((p) => {
    const extra = [p.reference && `Ref ${p.reference}`, p.bankName, p.chequeDate && fmtDate(p.chequeDate)].filter(Boolean).join(', ');
    pdf.text(`${p.payMode}  Rs. ${inr(p.amount)}${extra ? `  (${extra})` : ''}`.slice(0, 95), M + 40, y);
    y += 11;
  });
  y += 4;
  pdf.setFont('helvetica', 'bold');
  pdf.text(`Balance due after this receipt: Rs. ${inr(r.balanceNow)}`, M, y);
  if (r.nextDue) { y += 11; pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...GREY); pdf.text(`Next due: ${r.nextDue}`, M, y); }
  if (r.remarks) { y += 11; pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...GREY); pdf.text(`Remarks: ${r.remarks}`.slice(0, 100), M, y); }

  if (r.status === 'Cancelled') {
    pdf.saveGraphicsState?.();
    pdf.setTextColor(...RED); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(46);
    pdf.text('CANCELLED', W / 2, H / 2, { align: 'center', angle: 25 });
    pdf.setFontSize(8.5); pdf.text(`Cancelled: ${r.cancelReason ?? ''}`.slice(0, 100), M, H - 64);
    pdf.restoreGraphicsState?.();
  }

  const sy = H - 44;
  pdf.setDrawColor(...GREY); pdf.setLineWidth(0.5); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...INK);
  pdf.text(`Counter: ${r.counterName}  ·  Cashier: ${r.cashierName ?? ''}`, M, sy + 12);
  pdf.line(W - M - 110, sy, W - M, sy); pdf.text('Cashier signature', W - M - 55, sy + 12, { align: 'center' });
  pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
  pdf.text('This is a computer generated receipt. Please keep it for your records.', W / 2, H - 14, { align: 'center' });

  const name = `Receipt ${String(r.receiptNo).replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
  if (mode === 'download') { pdf.save(name); return; }
  const url = URL.createObjectURL(pdf.output('blob'));
  const w = window.open(url, '_blank');
  if (!w) pdf.save(name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------------------------------------------------------------------------------- phase 2: statement and notices */
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-');
function deliver(pdf, name, mode) {
  if (mode === 'download') { pdf.save(name); return; }
  const url = URL.createObjectURL(pdf.output('blob'));
  const w = window.open(url, '_blank');
  if (!w) pdf.save(name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** A student's fee statement (ledger) with a running balance. rows: { entryDate, entryType, particulars, refNo, debit, credit }. */
export async function feeLedgerPdf({ student: s, rows, yearName, letterhead, mode = 'open' }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 36;
  let y = await pdfHeading(pdf, { letterhead, title: 'Fee Statement', M, meta: [['Student', s.studentName], ['Class', s.classSectionName ?? '—'], ['Admission No', s.admissionNo ?? '—'], ['Father', s.fatherName ?? '—'],
    ['Financial year', yearName || 'All years'], ['Statement date', fmtDate(new Date())]] });
  let bal = 0; let dr = 0; let cr = 0;
  const body = rows.map((r) => {
    bal += Number(r.debit) - Number(r.credit); dr += Number(r.debit); cr += Number(r.credit);
    return [fmtDate(r.entryDate), r.entryType, `${r.particulars ?? ''}${r.refNo ? ` (${r.refNo})` : ''}`, Number(r.debit) ? inr(r.debit) : '', Number(r.credit) ? inr(r.credit) : '', inr(bal)];
  });
  autoTable(pdf, pdfTable({
    startY: y + 4, margin: { left: M, right: M, bottom: 40 },
    head: [['Date', 'Entry', 'Particulars', 'Debit (Rs.)', 'Credit (Rs.)', 'Balance (Rs.)']],
    body, foot: [['', '', 'Total', inr(dr), inr(cr), inr(dr - cr)]],
    styles: { fontSize: 8, cellPadding: 3.5 },
    columnStyles: { 0: { cellWidth: 58 }, 1: { cellWidth: 60 }, 3: { cellWidth: 64, halign: 'right' }, 4: { cellWidth: 64, halign: 'right' }, 5: { cellWidth: 70, halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index >= 3) d.cell.styles.halign = 'right'; },
  }));
  y = pdf.lastAutoTable.finalY + 16;
  if (y > H - 60) { pdf.addPage(); y = 50; }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(...(dr - cr > 0 ? RED : INK));
  pdf.text(dr - cr > 0 ? `Balance due: Rs. ${inr(dr - cr)}` : 'No balance due. Thank you.', M, y);
  pdfFooter(pdf, M, 'Debit = fees and fines raised.  Credit = concessions, waivers and payments.');
  deliver(pdf, `Fee statement ${safeName(s.studentName)}.pdf`, mode);
}

/**
 * Admission slips (A5, one page per student) for Bulk Admit / Quick Admission / Admission Checklist.
 * students: [{ studentName, admissionNo, classSectionName, rollNo, admissionDate, studentType, fatherName, password, hasLogin,
 *              feeTotal, docsMissing, transportStopName, transportRouteName }]. A one-time password is printed only when given.
 */
export async function admissionSlipsPdf({ students, letterhead, mode = 'open' }) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 30;
  for (let n = 0; n < students.length; n += 1) {
    const s = students[n];
    if (n) pdf.addPage();
    let y = await pdfHeading(pdf, { letterhead, title: 'Admission Slip', M, meta: [['Student', s.studentName], ['Admission No', s.admissionNo], ['Admission date', fmtDate(s.admissionDate ?? new Date())], ['Class', s.classSectionName ?? '—'],
      ['Roll No', s.rollNo ?? '—'], ['Student type', s.studentType ?? 'Day Scholar'], ['Father', s.fatherName ?? '—']] });
    const box = (title, lines, color = BLUE) => {
      const h = 24 + lines.length * 12;
      pdf.setDrawColor(...color); pdf.setLineWidth(0.8); pdf.roundedRect(M, y, W - 2 * M, h, 4, 4);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(...color); pdf.text(title, M + 8, y + 13);
      pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...INK);
      lines.forEach((l, i) => pdf.text(String(l).slice(0, 80), M + 8, y + 26 + i * 12));
      y += h + 8;
    };
    if (s.password) box('Student / parent login', [`Username: ${s.admissionNo}`, `First password: ${s.password}`, 'A new password must be set at the first sign-in. Keep this slip safe.']);
    else box('Student / parent login', [s.hasLogin ? `Username: ${s.admissionNo} (the password was given at admission)` : 'Sign in with the roll number and the date of birth.']);
    const todo = [];
    if (Number(s.feeTotal) > 0) todo.push(`Fees due: Rs. ${inr(s.feeTotal)} - pay at the school fee counter.`);
    if (s.docsMissing) todo.push(`Bring: ${s.docsMissing}`);
    if (s.transportStopName) todo.push(`School bus asked for: ${s.transportStopName}${s.transportRouteName ? ` (${s.transportRouteName})` : ''}`);
    if (s.studentType === 'Hosteller') todo.push('Hostel: the room and bed are given by the hostel office.');
    if (todo.length) box('Next steps', todo, RED);
    const sy = H - 60;
    pdf.setDrawColor(...GREY); pdf.setLineWidth(0.5); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...INK);
    pdf.line(W - M - 120, sy, W - M, sy); pdf.text('Admission office', W - M - 60, sy + 12, { align: 'center' });
    pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
    pdf.text(`Printed on ${fmtDateTime(new Date())}. This is a computer generated slip.`, W / 2, H - 16, { align: 'center' });
  }
  deliver(pdf, students.length === 1 ? `Admission slip ${safeName(students[0].studentName)}.pdf` : `Admission slips ${students.length}.pdf`, mode);
}

/**
 * Fee due notice letters, one page per student. notices: [{ student: {...}, lines: [{ yearName, headName, subHeadName, fineReason, dueDate, balance, daysOverdue }] }].
 */
export async function dueNoticesPdf({ notices, letterhead, asOn, payBy, mode = 'open' }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 36;
  for (let n = 0; n < notices.length; n += 1) {
    const { student: s, lines } = notices[n];
    if (n) pdf.addPage();
    let y = await pdfHeading(pdf, { letterhead, title: 'Fee Due Notice', note: `Date: ${fmtDate(asOn)}`, M, meta: [['Student', s.studentName], ['Class', s.classSectionName ?? '—'], ['Admission No', s.admissionNo ?? '—'], ['Roll No', s.rollNo ?? '—']] });
    y += 8;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.setTextColor(...INK);
    pdf.text(`Dear ${s.fatherName ? `Mr./Mrs. ${s.fatherName}` : 'Parent'},`, M, y); y += 16;
    const total = lines.reduce((a, l) => a + Number(l.balance), 0);
    const para = pdf.splitTextToSize(`This is a kind reminder that the following school fees of your ward are due as on ${fmtDate(asOn)}. `
      + `Please pay Rs. ${inr(total)} at the school fee counter${payBy ? ` on or before ${fmtDate(payBy)}` : ' at the earliest'}. `
      + 'If you have already paid, please ignore this notice.', W - 2 * M);
    pdf.text(para, M, y); y += para.length * 13 + 4;
    autoTable(pdf, pdfTable({
      startY: y, margin: { left: M, right: M },
      head: [['#', 'Fee', 'Year', 'Due date', 'Late by', 'Amount due (Rs.)']],
      body: lines.map((l, i) => [i + 1, l.fineReason ? `Fine - ${l.fineReason}` : l.headName === l.subHeadName ? l.headName : `${l.headName} - ${l.subHeadName}`, l.yearName, fmtDate(l.dueDate),
        l.daysOverdue > 0 ? `${l.daysOverdue} days` : '—', inr(l.balance)]),
      foot: [['', 'Total due', '', '', '', inr(total)]],
      styles: { fontSize: 8.5, cellPadding: 4 },
      footStyles: { fillColor: [254, 242, 242], textColor: RED, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 22, halign: 'center' }, 2: { cellWidth: 52 }, 3: { cellWidth: 60 }, 4: { cellWidth: 52 }, 5: { cellWidth: 86, halign: 'right' } },
      didParseCell: (d) => { if (d.section !== 'body' && d.column.index === 5) d.cell.styles.halign = 'right'; },
    }));
    y = pdf.lastAutoTable.finalY + 20;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(...INK);
    pdf.text(pdf.splitTextToSize(rupeesInWords(total), W - 2 * M), M, y); y += 24;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...GREY);
    pdf.text(pdf.splitTextToSize('A late fee may be added to fees paid after the due date. For any question, please meet the school office.', W - 2 * M), M, y);
    const sy = Math.max(y + 60, H - 110);
    pdf.setDrawColor(...GREY); pdf.setLineWidth(0.5); pdf.setTextColor(...INK);
    pdf.line(W - M - 140, sy, W - M, sy); pdf.text('Principal / Accountant', W - M - 70, sy + 13, { align: 'center' });
    pdf.setFontSize(7); pdf.setTextColor(...GREY);
    pdf.text('This is a computer generated notice.', W / 2, H - 20, { align: 'center' });
  }
  deliver(pdf, notices.length === 1 ? `Due notice ${safeName(notices[0].student.studentName)}.pdf` : `Due notices ${fmtDate(asOn).replace(/\//g, '-')}.pdf`, mode);
}
