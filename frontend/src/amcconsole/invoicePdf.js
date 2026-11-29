/*
 * AMC tax invoice as a PDF (jsPDF + autotable, loaded only when needed). Built from the invoice as issued:
 * seller and buyer details are the copies kept with the invoice (Central.AmcInvoice), so later edits never change it.
 * The standard PDF font has no ₹ sign, so amounts are printed as "Rs.".
 */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');

/** 118000.5 -> "Rupees One Lakh Eighteen Thousand and Fifty Paise Only" (Indian numbering). */
export function amountInWords(amount) {
  const v = Math.round(Number(amount || 0) * 100);
  let r = Math.floor(v / 100); const paise = v % 100;
  if (r === 0 && paise === 0) return 'Rupees Zero Only';
  const parts = [];
  const crore = Math.floor(r / 10000000); r %= 10000000;
  const lakh = Math.floor(r / 100000); r %= 100000;
  const thousand = Math.floor(r / 1000); r %= 1000;
  if (crore) parts.push(`${crore < 100 ? two(crore) : three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (r) parts.push(three(r));
  return `Rupees ${parts.join(' ') || 'Zero'}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}

export const money = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const parse = (j) => { try { return typeof j === 'string' ? JSON.parse(j) : (j ?? {}); } catch { return {}; } };

export const invoiceFileName = (inv) => `${String(inv.invoiceNo).replace(/[\\/]+/g, '-')}_${inv.schoolCode}.pdf`;

/** Returns { doc, blob, fileName } for an invoice from GET /api/vendor/invoices/{id}. */
export async function buildInvoicePdf(inv) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const s = parse(inv.sellerJson); const b = parse(inv.buyerJson);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(); const M = 40;
  const ink = [15, 23, 42]; const mute = [100, 116, 139]; const brand = [36, 87, 197];
  const intra = inv.taxMode === 'Intra';
  const rate = Number(inv.gstRate || 0);

  // header band
  doc.setFillColor(...brand); doc.rect(0, 0, W, 6, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...ink);
  doc.text(s.gstin ? 'TAX INVOICE' : 'INVOICE', W - M, 44, { align: 'right' });
  doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(...mute);
  doc.text('Original for recipient', W - M, 58, { align: 'right' });

  // seller
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...ink);
  doc.text(s.companyName || '', M, 44);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...mute);
  const sellerLines = [
    ...doc.splitTextToSize(s.address || '', 280),
    [s.stateName && `State: ${s.stateName}${s.stateCode ? ` (${s.stateCode})` : ''}`].filter(Boolean).join(''),
    [s.gstin && `GSTIN: ${s.gstin}`, s.pan && `PAN: ${s.pan}`].filter(Boolean).join('   '),
    [s.phone && `Ph: ${s.phone}`, s.email].filter(Boolean).join('   '),
  ].filter(Boolean);
  doc.text(sellerLines, M, 60);

  // invoice details box
  let y = Math.max(60 + sellerLines.length * 11, 90) + 12;
  doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.8);
  doc.roundedRect(M, y, W - 2 * M, 112, 6, 6);
  doc.line(W / 2, y, W / 2, y + 112);
  doc.setFontSize(8.5); doc.setTextColor(...mute); doc.setFont('helvetica', 'bold');
  doc.text('BILL TO', M + 12, y + 18);
  doc.text('INVOICE DETAILS', W / 2 + 12, y + 18);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...ink);
  doc.text(doc.splitTextToSize(b.billingName || b.schoolName || inv.schoolName || '', W / 2 - M - 24), M + 12, y + 34);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...mute);
  const buyerLines = [
    ...doc.splitTextToSize(b.address || '', W / 2 - M - 24).slice(0, 3),
    [b.stateName && `State: ${b.stateName}${b.stateCode ? ` (${b.stateCode})` : ''}`].filter(Boolean).join(''),
    b.gstin ? `GSTIN: ${b.gstin}` : 'GSTIN: Unregistered',
    [b.contactPerson, b.mobileNo, b.email].filter(Boolean).join(' · '),
  ].filter(Boolean);
  doc.text(buyerLines, M + 12, y + 48);
  const meta = [['Invoice No', inv.invoiceNo], ['Invoice Date', dmy(inv.invoiceDate)], ['Due Date', dmy(inv.dueDate)],
    ['School Code', inv.schoolCode], ['Place of Supply', b.stateName ? `${b.stateName}${b.stateCode ? ` (${b.stateCode})` : ''}` : (b.stateCode || '-')],
    ['Financial Year', inv.financialYear]];
  meta.forEach(([k, v], i) => {
    doc.setTextColor(...mute); doc.text(k, W / 2 + 12, y + 36 + i * 13);
    doc.setTextColor(...ink); doc.setFont('helvetica', 'bold'); doc.text(String(v ?? ''), W - M - 12, y + 36 + i * 13, { align: 'right' });
    doc.setFont('helvetica', 'normal');
  });
  y += 128;

  // line item
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'grid',
    head: [['#', 'Description', 'SAC', 'Period', 'Amount (Rs.)']],
    body: [['1', `Annual Maintenance Contract (${inv.amcType === 'New' ? 'new' : 'renewal'}) - School ERP application, support and updates`,
      s.sacCode || '-', `${dmy(inv.periodStart)} to ${dmy(inv.periodEnd)}`, money(inv.amount)]],
    styles: { fontSize: 9, cellPadding: 6, textColor: ink, lineColor: [226, 232, 240] },
    headStyles: { fillColor: [241, 245, 249], textColor: ink, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 24, halign: 'center' }, 2: { cellWidth: 50, halign: 'center' }, 3: { cellWidth: 120 }, 4: { cellWidth: 90, halign: 'right' } },
  });
  y = doc.lastAutoTable.finalY + 10;

  // tax summary (right) + words (left)
  const taxRows = [['Taxable value', money(inv.amount)]];
  if (intra) {
    taxRows.push([`CGST @ ${rate / 2}%`, money(inv.cgstAmount)], [`SGST @ ${rate / 2}%`, money(inv.sgstAmount)]);
  } else {
    taxRows.push([`IGST @ ${rate}%`, money(inv.igstAmount)]);
  }
  taxRows.push(['Total (Rs.)', money(inv.totalAmount)]);
  autoTable(doc, {
    startY: y, margin: { left: W / 2 + 20, right: M }, theme: 'plain', body: taxRows,
    styles: { fontSize: 9.5, cellPadding: 4, textColor: ink },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    didParseCell: (d) => { if (d.row.index === taxRows.length - 1) { d.cell.styles.fontSize = 11.5; d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [232, 239, 255]; } },
  });
  doc.setFontSize(8.5); doc.setTextColor(...mute); doc.setFont('helvetica', 'bold');
  doc.text('AMOUNT IN WORDS', M, y + 12);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(...ink); doc.setFontSize(9.5);
  doc.text(doc.splitTextToSize(amountInWords(inv.totalAmount), W / 2 - M - 10), M, y + 26);
  doc.setFontSize(8.5); doc.setTextColor(...mute);
  doc.text(intra ? 'Intra-state supply: CGST + SGST' : 'Inter-state supply: IGST', M, y + 58);
  y = Math.max(doc.lastAutoTable.finalY, y + 70) + 18;

  // payment details + notes
  const bank = [s.bankAccountName && `Account name: ${s.bankAccountName}`, s.bankName && `Bank: ${s.bankName}`,
    s.bankAccountNo && `Account no: ${s.bankAccountNo}`, s.bankIfsc && `IFSC: ${s.bankIfsc}`, s.upiId && `UPI: ${s.upiId}`].filter(Boolean);
  if (bank.length) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...mute); doc.text('PAYMENT DETAILS', M, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...ink); doc.text(bank, M, y + 14);
  }
  if (s.invoiceNotes) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...mute); doc.text('NOTES', W / 2 + 20, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...ink);
    doc.text(doc.splitTextToSize(s.invoiceNotes, W / 2 - M - 20).slice(0, 8), W / 2 + 20, y + 14);
  }
  y += Math.max(bank.length * 11, 60) + 40;

  // signature
  doc.setFontSize(9); doc.setTextColor(...ink); doc.setFont('helvetica', 'bold');
  doc.text(`For ${s.companyName || ''}`, W - M, y, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(...mute);
  doc.text('Authorised Signatory', W - M, y + 40, { align: 'right' });
  doc.setFontSize(8);
  doc.text('This is a computer-generated invoice.', W / 2, doc.internal.pageSize.getHeight() - 24, { align: 'center' });

  if (inv.invoiceStatus === 'Cancelled') {
    doc.setTextColor(220, 38, 38); doc.setFontSize(72); doc.setFont('helvetica', 'bold');
    doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.15 }));
    doc.text('CANCELLED', W / 2, 460, { align: 'center', angle: 30 });
    doc.restoreGraphicsState();
    doc.setFontSize(9); doc.setTextColor(220, 38, 38); doc.setFont('helvetica', 'normal');
    doc.text(`Cancelled: ${inv.cancelReason || ''}`, M, doc.internal.pageSize.getHeight() - 40);
  }
  const fileName = invoiceFileName(inv);
  return { doc, blob: doc.output('blob'), fileName };
}
