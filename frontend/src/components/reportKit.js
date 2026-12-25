/*
 * One look for every printed report (PDF and Excel): the same school heading, title, details box, table and page footer.
 * Used by exporters.js (every table's Excel / Word / PDF button), examReports.js, examSeating.js and feeReceipt.js.
 *   pdfHeading(pdf, { letterhead, title, meta, note, M })  -> the y below it
 *   pdfTable(extra)                                       -> autoTable options with the shared table style
 *   pdfFooter(pdf, M, note)                               -> "Printed on …" and "Page 1 of 3" on every page (call it last)
 *   xlsHeading(wb, ws, { letterhead, title, meta, cols })  -> the first free row
 * The PDF font (Helvetica) has no rupee sign, so money is written "Rs." there.
 */
import { fmtDateTime } from '../format.js';

export const BRAND = [30, 64, 175]; export const INK = [17, 24, 39]; export const GREY = [91, 102, 119];
export const LINE = [217, 223, 233]; export const SOFT = [240, 244, 252]; export const ZEBRA = [248, 250, 253];
export const GOOD = [21, 128, 61]; export const BAD = [185, 28, 28];
export const HEX = { brand: '1E40AF', ink: '111827', grey: '5B6677', line: 'D9DFE9', soft: 'F0F4FC', zebra: 'F8FAFD' };

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const pdfText = (s) => String(s ?? '').replace(/₹\s?/g, 'Rs. ').replace(/[\u2009\u202f]/g, ' ').replace(/−/g, '-');

/** A data URL as JPEG/PNG that jsPDF, ExcelJS and docx accept (other formats are redrawn as PNG). */
export async function toPdfImage(src) {
  if (!src) return null;
  if (/^data:image\/(png|jpe?g);base64,/i.test(src)) return src;
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } catch { return null; }
}
export const imgType = (d) => (/^data:image\/png/i.test(d) ? 'PNG' : 'JPEG');
export const imgSize = (d) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth || 1, i.naturalHeight || 1]); i.onerror = () => res([1, 1]); i.src = d; });
export const contactLine = (l) => [l?.phone, l?.email, l?.website].map(oneLine).filter(Boolean).join('   |   ');

/* ============================================================================================== PDF */
/** Logo and school name at the top left, a line, the report title, and the details (label above value) in a soft box. */
export async function pdfHeading(pdf, { letterhead, title, meta = [], note = '', M = 36, y = 28 }) {
  const W = pdf.internal.pageSize.getWidth(); const small = W < 450;
  const logo = await toPdfImage(letterhead?.logoData); const L = small ? 38 : 46;
  let tx = M;
  if (logo) {
    const [w, h] = await imgSize(logo); const s = L / Math.max(w, h);
    pdf.addImage(logo, imgType(logo), M + (L - w * s) / 2, y + (L - h * s) / 2, w * s, h * s); tx = M + L + 12;
  }
  const tw = W - M - tx;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(small ? 12.5 : 16); pdf.setTextColor(...BRAND);
  const name = pdf.splitTextToSize(pdfText(oneLine(letterhead?.schoolName)), tw).slice(0, 2);
  let ty = y + (small ? 12 : 15);
  name.forEach((l) => { pdf.text(l, tx, ty); ty += small ? 13 : 17; });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(small ? 7.5 : 8.5); pdf.setTextColor(...GREY);
  const sub = [oneLine(letterhead?.address), contactLine(letterhead)].filter(Boolean).flatMap((s) => pdf.splitTextToSize(pdfText(s), tw).slice(0, 2));
  ty -= small ? 3 : 4;
  sub.forEach((l) => { pdf.text(l, tx, ty); ty += small ? 9 : 10.5; });
  y = Math.max(y + (logo ? L : 0), ty - 6) + 9;
  pdf.setDrawColor(...BRAND); pdf.setLineWidth(1.4); pdf.line(M, y, W - M, y);

  y += small ? 18 : 22;
  let right = 0;
  if (note) { pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(...GREY); right = pdf.getTextWidth(pdfText(note)) + 14; pdf.text(pdfText(note), W - M, y, { align: 'right' }); }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(small ? 12 : 14); pdf.setTextColor(...INK);
  const tl = pdf.splitTextToSize(pdfText(oneLine(title)), W - 2 * M - right);
  tl.forEach((l, i) => { if (i) y += 16; pdf.text(l, M, y); });
  y += 10;

  const items = meta.filter((m) => m && m[1] != null && m[1] !== '');
  if (items.length) {
    const cols = Math.min(items.length, small ? 2 : W > 700 ? 5 : items.length === 4 ? 4 : 3); const cw = (W - 2 * M - 12) / cols;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(small ? 8.5 : 9.5);
    const cells = items.map(([l, v]) => [l, pdf.splitTextToSize(pdfText(oneLine(v)), cw - 12).slice(0, 3)]);
    const rows = []; for (let i = 0; i < cells.length; i += cols) rows.push(cells.slice(i, i + cols));
    const hs = rows.map((r) => 15 + Math.max(...r.map(([, v]) => v.length)) * 11);
    const H = hs.reduce((a, b) => a + b, 0) + 8;
    pdf.setFillColor(...SOFT); pdf.roundedRect(M, y, W - 2 * M, H, 5, 5, 'F');
    let ry = y + 5;
    rows.forEach((r, ri) => {
      r.forEach(([l, v], i) => {
        const x = M + 10 + i * cw;
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...GREY); pdf.text(String(l), x, ry + 8);
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(small ? 8.5 : 9.5); pdf.setTextColor(...INK);
        v.forEach((t, k) => pdf.text(t, x, ry + 19 + k * 11));
      });
      ry += hs[ri];
    });
    y += H + 10;
  }
  return y + 2;
}

/** The shared table: blue heading, light rows, thin lines, a clear total row on the last page. */
export function pdfTable({ styles, headStyles, footStyles, didParseCell, ...rest } = {}) {
  return {
    theme: 'plain', showFoot: 'lastPage', rowPageBreak: 'avoid', alternateRowStyles: { fillColor: ZEBRA },
    ...rest,
    // headings and totals line up with the column under them
    didParseCell: (d) => {
      const a = rest.columnStyles?.[d.column.index]?.halign; if (a && d.section !== 'body') d.cell.styles.halign = a;
      didParseCell?.(d);
    },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 4.5, bottom: 4.5, left: 5, right: 5 }, textColor: INK, overflow: 'linebreak', valign: 'middle', lineColor: LINE, lineWidth: { bottom: 0.5 }, ...styles },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold', lineWidth: 0, ...headStyles },
    footStyles: { fillColor: SOFT, textColor: INK, fontStyle: 'bold', lineColor: BRAND, lineWidth: { top: 1 }, ...footStyles },
  };
}

export function pdfFooter(pdf, M = 36, note = '') {
  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i += 1) {
    pdf.setPage(i);
    const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
    pdf.setDrawColor(...LINE); pdf.setLineWidth(0.5); pdf.line(M, H - 28, W - M, H - 28);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(...GREY);
    pdf.text(`Printed on ${fmtDateTime(new Date())}`, M, H - 17);
    if (note) pdf.text(note, W / 2, H - 17, { align: 'center' });
    pdf.text(`Page ${i} of ${n}`, W - M, H - 17, { align: 'right' });
  }
}

/* ============================================================================================ Excel */
export const xlFill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${hex}` } });
export const xlLine = { style: 'thin', color: { argb: `FF${HEX.line}` } };
export const xlBox = { top: xlLine, left: xlLine, bottom: xlLine, right: xlLine };
/** Indian digit groups: 12,34,567.00 */
export const XL_MONEY = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00';

export async function xlsHeading(wb, ws, { letterhead, title, meta = [], cols }) {
  const n = Math.max(1, cols);
  const logo = await toPdfImage(letterhead?.logoData);
  if (logo) {
    const id = wb.addImage({ base64: logo, extension: /png/i.test(logo.slice(0, 20)) ? 'png' : 'jpeg' });
    const [w, h] = await imgSize(logo); const s = 54 / Math.max(w, h);
    ws.addImage(id, { tl: { col: 0.1, row: 0.15 }, ext: { width: w * s, height: h * s } });
  }
  const line = (r, value, font, height, horizontal = 'center') => {
    if (n > 1) ws.mergeCells(r, 1, r, n);
    const c = ws.getCell(r, 1); c.value = value; if (font) c.font = font; c.alignment = { horizontal, vertical: 'middle' }; ws.getRow(r).height = height; return c;
  };
  line(1, oneLine(letterhead?.schoolName), { bold: true, size: 16, color: { argb: `FF${HEX.brand}` } }, 26);
  line(2, [oneLine(letterhead?.address), contactLine(letterhead)].filter(Boolean).join('   |   '), { size: 9, color: { argb: `FF${HEX.grey}` } }, 18);
  line(3, oneLine(title), { bold: true, size: 13, color: { argb: 'FFFFFFFF' } }, 24).fill = xlFill(HEX.brand);
  let r = 4;
  meta.filter((m) => m && m[1] != null && m[1] !== '').forEach(([l, v]) => {
    line(r, { richText: [{ text: `${l}:  `, font: { name: 'Calibri', size: 10, color: { argb: `FF${HEX.grey}` } } }, { text: oneLine(v), font: { name: 'Calibri', size: 10, bold: true } }] }, null, 17, 'left').fill = xlFill(HEX.soft);
    r += 1;
  });
  return r + 1;
}
export const xlPage = (landscape) => ({ pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 } } });

/** Colours of the codes in an attendance register. */
export const attendanceTone = (v) => (v === 'AB' || v === 'A' ? BAD : v === 'P' ? GOOD : v === 'L' ? [180, 83, 9] : v === 'H' ? [37, 87, 197] : v === 'OD' ? [109, 40, 217] : /^(HD|[A-Z]{1,2}\/[A-Z]{1,2})$/.test(v) ? [194, 65, 12] : null);
