/**
 * Excel / Word / PDF export of a grid: the visible columns and every row that passes the filters (all pages).
 * The libraries are loaded only when an export is clicked, so they do not slow down the app.
 *   doc = { title, subtitle, columns: [{ label }], rows: [[text, …]], fileName }
 */
import { fmtDateTime, isoDate } from '../format.js';

const stamp = () => fmtDateTime(`${isoDate()}T${new Date().toTimeString().slice(0, 5)}`);
const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'export';
// control characters (from pasted text) make Excel / Word report the file as damaged: tabs become spaces, the rest go
// eslint-disable-next-line no-control-regex
const clean = (v) => String(v ?? '').replace(/\t/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
// Excel sheet names: at most 31 characters, none of \ / ? * [ ] :
const sheetName = (t) => clean(t).replace(/[\\/?*[\]:]+/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet1';
// a number only when it stays the same in Excel: no leading zero (phone, PIN, codes) and at most 15 digits
const asNumber = (v) => /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/.test(v) ? Number(v) : v;

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const accentHex = () => {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : '#2457C5';
};

/** Cleans the text of every title, column and cell once, for all three formats. */
const tidy = (doc) => ({
  ...doc, title: clean(doc.title) || 'Report', subtitle: clean(doc.subtitle),
  columns: doc.columns.map((c) => ({ ...c, label: clean(c.label) })), rows: doc.rows.map((r) => r.map(clean)),
});

export async function exportExcel(raw) {
  const doc = tidy(raw);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'School ERP'; wb.created = new Date();
  const ws = wb.addWorksheet(sheetName(doc.title), { views: [{ state: 'frozen', ySplit: 4 }] });
  const n = doc.columns.length;
  ws.mergeCells(1, 1, 1, Math.max(1, n));
  ws.getCell(1, 1).value = doc.title;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, Math.max(1, n));
  ws.getCell(2, 1).value = `${doc.subtitle} · Exported ${stamp()} · ${doc.rows.length} records`;
  ws.getCell(2, 1).font = { size: 9, color: { argb: 'FF667085' } };
  const header = ws.getRow(4);
  doc.columns.forEach((c, i) => { header.getCell(i + 1).value = c.label; });
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${accentHex().slice(1)}` } };
    cell.alignment = { vertical: 'middle' };
  });
  doc.rows.forEach((r) => ws.addRow(r.map(asNumber)));
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: Math.max(1, n) } };
  doc.columns.forEach((c, i) => {
    const longest = Math.max(c.label.length, ...doc.rows.map((r) => String(r[i] ?? '').length));
    ws.getColumn(i + 1).width = Math.min(60, Math.max(8, longest + 2));
  });
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safe(doc.fileName)}.xlsx`);
}

export async function exportPdf(raw) {
  const doc = tidy(raw);
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const landscape = doc.columns.length > 5;
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const accent = accentHex();
  const rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  pdf.setFontSize(15); pdf.setFont(undefined, 'bold'); pdf.text(doc.title, 40, 42);
  pdf.setFontSize(9); pdf.setFont(undefined, 'normal'); pdf.setTextColor(102, 112, 133);
  pdf.text(`${doc.subtitle} · Exported ${stamp()} · ${doc.rows.length} records`, 40, 58);
  autoTable(pdf, {
    startY: 72,
    head: [doc.columns.map((c) => c.label)],
    body: doc.rows.map((r) => r.map((v) => String(v ?? ''))),
    styles: { fontSize: 8.5, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: rgb, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
    didDrawPage: () => {
      const page = pdf.getNumberOfPages();
      pdf.setFontSize(8); pdf.setTextColor(150);
      pdf.text(`Page ${page}`, pdf.internal.pageSize.getWidth() - 80, pdf.internal.pageSize.getHeight() - 20);
    },
  });
  pdf.save(`${safe(doc.fileName)}.pdf`);
}

export async function exportWord(raw) {
  const doc = tidy(raw);
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, PageOrientation, AlignmentType } = d;
  const accent = accentHex().slice(1);
  const cell = (text, head) => new TableCell({
    children: [new Paragraph({ children: [new TextRun({ text: String(text ?? ''), bold: head, color: head ? 'FFFFFF' : undefined, size: 18 })] })],
    shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: accent } : undefined,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  });
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: doc.columns.map((c) => cell(c.label, true)) }),
      ...doc.rows.map((r) => new TableRow({ children: r.map((v) => cell(v, false)) })),
    ],
  });
  const landscape = doc.columns.length > 5;
  const file = new Document({
    creator: 'School ERP', title: doc.title,
    sections: [{
      properties: { page: { size: { orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
      children: [
        new Paragraph({ children: [new TextRun({ text: doc.title, bold: true, size: 30 })] }),
        new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 200 },
          children: [new TextRun({ text: `${doc.subtitle} · Exported ${stamp()} · ${doc.rows.length} records`, size: 18, color: '667085' })] }),
        table,
      ],
    }],
  });
  download(await Packer.toBlob(file), `${safe(doc.fileName)}.docx`);
}
