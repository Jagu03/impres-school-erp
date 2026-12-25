/**
 * Excel / Word / PDF export of a grid: the visible columns and every row that passes the filters (all pages).
 * The libraries are loaded only when an export is clicked, so they do not slow down the app.
 *   doc = { title, letterhead, meta: [[label, value]], columns: [{ label, money?, sum?, center? }], rows: [[text, …]], fileName,
 *           compact?, legend?, tone?(text) -> [r, g, b] }
 * Every file has the school heading (logo, name, address), the title, the details (period, class, filters), numbers lined
 * up on the right, a total row for the columns marked `sum`, and page numbers. The look itself is in reportKit.js.
 */
import { fmtDateTime } from '../format.js';
import { NUM, columnKind, inr, isRight } from './columnKind.js';
import { HEX, XL_MONEY, contactLine, imgSize, pdfFooter, pdfHeading, pdfTable, pdfText, toPdfImage, xlBox, xlFill, xlPage, xlsHeading } from './reportKit.js';

const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'export';
// control characters (from pasted text) make Excel / Word report the file as damaged: tabs become spaces, the rest go
// eslint-disable-next-line no-control-regex
const clean = (v) => String(v ?? '').replace(/\t/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
// Excel sheet names: at most 31 characters, none of \ / ? * [ ] :
const sheetName = (t) => clean(t).replace(/[\\/?*[\]:]+/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet1';
const asNumber = (v) => (NUM.test(v) ? Number(v) : v);

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Cleans every text once and works out column kinds and totals, for all three formats. */
function prepare(raw) {
  const columns = raw.columns.map((c) => ({ ...c, label: clean(c.label) })); const rows = raw.rows.map((r) => r.map(clean));
  const kinds = columns.map((c, i) => columnKind(c, rows.map((r) => r[i])));
  const dec = columns.map((_, i) => (kinds[i] === 'money' && rows.some((r) => /\.\d*[1-9]/.test(r[i])) ? 2 : 0));
  const sums = columns.map((c, i) => (c.sum && rows.length ? Math.round(rows.reduce((a, r) => a + (Number(r[i]) || 0), 0) * 100) / 100 : null));
  const show = (v, i) => (kinds[i] === 'money' && NUM.test(v) ? inr(v, dec[i]) : v);
  const total = sums.some((s) => s != null) ? sums.map((s, i) => (s != null ? (kinds[i] === 'money' ? inr(s, dec[i]) : String(s)) : i === 0 ? 'Total' : '')) : null;
  const letterhead = raw.letterhead ?? {};
  return { ...raw, title: clean(raw.title).trim() || 'Report', columns, rows, kinds, dec, sums, total, show, letterhead,
    meta: [...(raw.meta ?? []).map(([l, v]) => [l, clean(v)]), ['Records', String(rows.length)]],
    landscape: raw.landscape ?? columns.length > 6 };
}

export async function exportExcel(raw) {
  const doc = prepare(raw); const n = doc.columns.length;
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'School ERP'; wb.created = new Date();
  const ws = wb.addWorksheet(sheetName(doc.title), xlPage(doc.landscape));
  ws.headerFooter.oddFooter = '&L&8Printed on &D &T&R&8Page &P of &N';
  const h = await xlsHeading(wb, ws, { letterhead: doc.letterhead, title: doc.title, meta: doc.meta, cols: n });
  const align = (i) => ({ vertical: 'middle', wrapText: !doc.compact, indent: doc.compact || doc.columns[i].center ? 0 : 1, horizontal: doc.columns[i].center ? 'center' : isRight(doc.kinds[i]) ? 'right' : 'left' });
  const head = ws.getRow(h); head.height = 22;
  doc.columns.forEach((c, i) => { const x = head.getCell(i + 1); x.value = asNumber(c.label); x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = xlFill(HEX.brand); x.alignment = align(i); x.border = xlBox; });
  doc.rows.forEach((r, ri) => {
    const row = ws.getRow(h + 1 + ri);
    r.forEach((v, i) => {
      const x = row.getCell(i + 1); x.value = v === '' ? null : asNumber(v); x.alignment = align(i); x.border = xlBox;
      if (doc.kinds[i] === 'money') x.numFmt = XL_MONEY;
      if (ri % 2) x.fill = xlFill(HEX.zebra);
      const t = doc.tone?.(v); if (t) x.font = { bold: true, color: { argb: `FF${t.map((k) => k.toString(16).padStart(2, '0')).join('').toUpperCase()}` } };
    });
  });
  const last = h + doc.rows.length;
  if (doc.total) {
    const row = ws.getRow(last + 1); row.height = 20;
    doc.columns.forEach((c, i) => {
      const x = row.getCell(i + 1); const col = ws.getColumn(i + 1).letter;
      // SUBTOTAL follows the filter: hide rows in Excel and the total changes with them
      x.value = doc.sums[i] != null ? { formula: `SUBTOTAL(109,${col}${h + 1}:${col}${last})`, result: doc.sums[i] } : doc.total[i] || null;
      if (doc.kinds[i] === 'money') x.numFmt = XL_MONEY;
      x.font = { bold: true }; x.fill = xlFill(HEX.soft); x.alignment = align(i); x.border = { ...xlBox, top: { style: 'medium', color: { argb: `FF${HEX.brand}` } } };
    });
  }
  if (doc.legend) ws.getCell(last + 3, 1).value = clean(doc.legend);
  ws.views = [{ state: 'frozen', ySplit: h }]; ws.pageSetup.printTitlesRow = `${h}:${h}`;   // the headings again on every printed page
  ws.autoFilter = { from: { row: h, column: 1 }, to: { row: Math.max(h, last), column: Math.max(1, n) } };
  const widths = doc.columns.map((c, i) => Math.min(48, Math.max(doc.columns[i].center ? 5 : 9, 3 + Math.max(c.label.length, (doc.total?.[i] ?? '').length, ...doc.rows.map((r) => doc.show(r[i], i).length)) + (doc.kinds[i] === 'money' && !doc.dec[i] ? 3 : 0))));
  // the school name and address need some width even for a two-column report
  const need = Math.min(90, Math.max(60, [doc.letterhead.address, contactLine(doc.letterhead)].filter(Boolean).join('   |   ').length)); const have = widths.reduce((a, b) => a + b, 0);
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = have < need ? (w * need) / have : w; });
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safe(doc.fileName)}.xlsx`);
}

export async function exportPdf(raw) {
  const doc = prepare(raw); const M = doc.compact ? 24 : 36;
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: doc.landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const y = await pdfHeading(pdf, { letterhead: doc.letterhead, title: doc.title, meta: doc.meta, M });
  const halign = (i) => (doc.columns[i].center ? 'center' : isRight(doc.kinds[i]) ? 'right' : 'left');
  const n = doc.columns.length;
  const styles = doc.compact ? { fontSize: 6.4, cellPadding: { top: 3, bottom: 3, left: 1.2, right: 1.2 } } : { fontSize: n > 11 ? 7 : n > 8 ? 7.8 : 8.5 };
  autoTable(pdf, pdfTable({
    startY: y, margin: { left: M, right: M, top: 36, bottom: 40 },
    head: [doc.columns.map((c) => pdfText(c.label))],
    body: doc.rows.map((r) => r.map((v, i) => pdfText(doc.show(v, i)))),
    foot: doc.total ? [doc.total.map(pdfText)] : undefined,
    styles,
    columnStyles: Object.fromEntries(doc.columns.map((c, i) => [i, { ...(c.width ? { cellWidth: c.width } : {}), ...(c.bold ? { fontStyle: 'bold' } : {}) }])),
    didParseCell: (d) => {
      d.cell.styles.halign = halign(d.column.index);
      if (d.section === 'body' && doc.tone) { const t = doc.tone(doc.rows[d.row.index][d.column.index]); if (t) { d.cell.styles.textColor = t; d.cell.styles.fontStyle = 'bold'; } }
    },
  }));
  if (doc.legend) {
    let ly = pdf.lastAutoTable.finalY + 16; const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
    if (ly > H - 44) { pdf.addPage(); ly = 44; }
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(91, 102, 119); pdf.text(pdf.splitTextToSize(pdfText(doc.legend), W - 2 * M), M, ly);
  }
  pdfFooter(pdf, M);
  pdf.save(`${safe(doc.fileName)}.pdf`);
}

export async function exportWord(raw) {
  const doc = prepare(raw);
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, PageOrientation, AlignmentType, BorderStyle, ImageRun, Footer, PageNumber,
    VerticalAlign, TabStopType, TableLayoutType } = await import('docx');
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }; const bare = { top: none, bottom: none, left: none, right: none };
  const thin = { style: BorderStyle.SINGLE, size: 4, color: HEX.line };
  const inner = doc.landscape ? 15398 : 10466;                                   // A4 less the margins, in twips
  const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), font: 'Calibri', size: 18, color: HEX.ink, ...o });
  const shade = (fill) => ({ type: ShadingType.CLEAR, color: 'auto', fill });
  const align = (i) => (doc.columns[i].center ? AlignmentType.CENTER : isRight(doc.kinds[i]) ? AlignmentType.RIGHT : AlignmentType.LEFT);

  // school heading: logo beside the name and address
  const logo = await toPdfImage(doc.letterhead.logoData);
  let pic = null;
  if (logo) {
    const [w, h] = await imgSize(logo); const s = 58 / Math.max(w, h);
    const data = Uint8Array.from(atob(logo.split(',')[1]), (c) => c.charCodeAt(0));
    pic = new ImageRun({ type: /png/i.test(logo.slice(0, 20)) ? 'png' : 'jpg', data, transformation: { width: Math.round(w * s), height: Math.round(h * s) } });
  }
  const heading = new Table({
    width: { size: inner, type: WidthType.DXA }, columnWidths: pic ? [1100, inner - 1100] : [inner], layout: TableLayoutType.FIXED, borders: { ...bare, insideHorizontal: none, insideVertical: none },
    rows: [new TableRow({ children: [
      ...(pic ? [new TableCell({ borders: bare, width: { size: 1100, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ children: [pic] })] })] : []),
      new TableCell({ borders: bare, width: { size: pic ? inner - 1100 : inner, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [
        new Paragraph({ children: [run(clean(doc.letterhead.schoolName), { bold: true, size: 32, color: HEX.brand })] }),
        ...[doc.letterhead.address, contactLine(doc.letterhead)].filter(Boolean).map((t) => new Paragraph({ children: [run(clean(t).replace(/\s+/g, ' '), { size: 17, color: HEX.grey })] })),
      ] }),
    ] })],
  });
  const meta = doc.meta.filter(([, v]) => v);
  const cell = (text, i, o = {}) => new TableCell({
    children: [new Paragraph({ alignment: align(i), children: [run(text, { bold: o.bold, color: o.color ?? HEX.ink, size: doc.columns.length > 9 ? 15 : 18 })] })],
    shading: o.fill ? shade(o.fill) : undefined, verticalAlign: VerticalAlign.CENTER, margins: { top: 60, bottom: 60, left: 80, right: 80 },
    borders: { top: o.top ?? thin, bottom: thin, left: none, right: none },
  });
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: doc.columns.map((c, i) => cell(c.label, i, { bold: true, color: 'FFFFFF', fill: HEX.brand })) }),
      ...doc.rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(doc.show(v, i), i, { fill: ri % 2 ? HEX.zebra : undefined })) })),
      ...(doc.total ? [new TableRow({ cantSplit: true, children: doc.total.map((v, i) => cell(v, i, { bold: true, fill: HEX.soft, top: { style: BorderStyle.SINGLE, size: 12, color: HEX.brand } })) })] : []),
    ],
  });
  const foot = { size: 15, color: HEX.grey };
  const file = new Document({
    creator: 'School ERP', title: doc.title,
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838, orientation: doc.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
      footers: { default: new Footer({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: inner }],
        children: [run(`Printed on ${fmtDateTime(new Date())}`, foot), new TextRun({ ...foot, font: 'Calibri', children: ['\tPage ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES] })] })] }) },
      children: [
        heading,
        new Paragraph({ spacing: { after: 160 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: HEX.brand, space: 4 } }, children: [] }),
        new Paragraph({ spacing: { after: 80 }, children: [run(doc.title, { bold: true, size: 28 })] }),
        new Paragraph({ spacing: { after: 0, line: 320 }, shading: shade(HEX.soft), children: meta.flatMap(([l, v], i) => [run(`${i ? '      ' : ' '}${l}: `, { color: HEX.grey }), run(v, { bold: true })]) }),
        new Paragraph({ spacing: { after: 0 }, children: [run('', { size: 12 })] }),
        table,
        ...(doc.legend ? [new Paragraph({ spacing: { before: 160 }, children: [run(clean(doc.legend), { size: 16, color: HEX.grey })] })] : []),
      ],
    }],
  });
  download(await Packer.toBlob(file), `${safe(doc.fileName)}.docx`);
}
