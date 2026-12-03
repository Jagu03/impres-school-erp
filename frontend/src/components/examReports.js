/*
 * Exam reports (pages/ExamReports.jsx): the figures, and the PDF (jsPDF + autotable) and Excel (ExcelJS) files.
 * Input rows: SchoolAcad.FetchGradeCard (one row per student × subject of a test in a class-section).
 *   subjectMarkList(rows, subjectId, grades)  -> { subject, list: [...], stats }
 *   reportCards(rows, grades)                  -> [{ student, subjects: [...], total, max, pct, grade, result, rank }]
 *   markSheet(rows, grades)                    -> { subjects, cards }
 * Every file has the school letterhead (logo, name, address), the report title, the exam and class, and the date.
 */
import { fmtDate } from '../format.js';

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (v == null || v === '' ? null : Number(v));
export const gradeFor = (pct, grades) => (pct == null ? null : [...grades].sort((a, b) => b.minPercentage - a.minPercentage).find((g) => pct >= Number(g.minPercentage)) ?? null);
const markOf = (s) => (s.finalMarks != null ? Number(s.finalMarks) : null);
const statusOf = (s) => (s.finalMarks == null && !s.isAbsent ? 'Pending' : s.isPass ? 'Pass' : 'Fail');
export const markText = (s) => (s.finalMarks != null ? String(Number(s.finalMarks)) : s.isAbsent ? 'AB' : '—');

/** Subjects of the rows in report order. */
export function subjectsOf(rows) {
  const m = new Map();
  rows.forEach((r) => { if (!m.has(r.subjectId)) m.set(r.subjectId, { subjectId: r.subjectId, subjectName: r.subjectName, order: r.subjectOrder ?? 999, maxMarks: Number(r.maxMarks), passMarks: Number(r.passMarks) }); });
  return [...m.values()].sort((a, b) => a.order - b.order || a.subjectName.localeCompare(b.subjectName));
}

const byRoll = (a, b) => (Number(a.rollNo ?? 9999) - Number(b.rollNo ?? 9999)) || a.studentName.localeCompare(b.studentName);

/** One subject of the class: every student's mark, grade and result, with the class figures. */
export function subjectMarkList(rows, subjectId, grades) {
  const items = rows.filter((r) => String(r.subjectId) === String(subjectId)).sort(byRoll);
  const subject = subjectsOf(items)[0] ?? null;
  const list = items.map((s) => {
    const pct = s.percentage != null ? Number(s.percentage) : null;
    return { ...s, mark: markOf(s), pct, grade: s.gradeName ?? gradeFor(pct, grades)?.gradeName ?? null, status: statusOf(s) };
  });
  const appeared = list.filter((s) => s.mark != null);
  const marks = appeared.map((s) => s.mark);
  const pass = list.filter((s) => s.status === 'Pass').length;
  const top = appeared.length ? appeared.reduce((a, b) => (b.mark > a.mark ? b : a)) : null;
  const low = appeared.length ? appeared.reduce((a, b) => (b.mark < a.mark ? b : a)) : null;
  const dist = {};
  list.forEach((s) => { if (s.grade) dist[s.grade] = (dist[s.grade] ?? 0) + 1; });
  // rank by mark (same mark = same rank)
  const sorted = [...appeared].sort((a, b) => b.mark - a.mark);
  list.forEach((s) => { s.rank = s.mark == null ? null : sorted.findIndex((x) => x.mark === s.mark) + 1; });
  return {
    subject, list,
    stats: {
      students: list.length, appeared: appeared.length, absent: list.filter((s) => s.isAbsent && s.mark == null).length,
      pending: list.filter((s) => s.status === 'Pending').length, pass, fail: list.filter((s) => s.status === 'Fail').length,
      passPct: appeared.length ? r2((pass * 100) / appeared.length) : null,
      average: marks.length ? r2(marks.reduce((a, b) => a + b, 0) / marks.length) : null,
      highest: top ? { mark: top.mark, name: top.studentName } : null, lowest: low ? { mark: low.mark, name: low.studentName } : null,
      grades: dist, provisional: list.some((s) => s.markStatus !== 'Verified'),
    },
  };
}

/** One card per student (all subjects) with total, percentage, overall grade, result and class rank. */
export function reportCards(rows, grades) {
  const subjects = subjectsOf(rows);
  const map = new Map();
  rows.forEach((r) => { if (!map.has(r.studentId)) map.set(r.studentId, { student: r, bySubject: new Map() }); map.get(r.studentId).bySubject.set(r.subjectId, r); });
  const cards = [...map.values()].map(({ student, bySubject }) => {
    const subs = subjects.map((sub) => {
      const s = bySubject.get(sub.subjectId);
      if (!s) return { ...sub, missing: true, mark: null, status: '—', grade: null, pct: null, text: '—' };
      const pct = s.percentage != null ? Number(s.percentage) : null;
      return { ...sub, ...s, maxMarks: Number(s.maxMarks), passMarks: Number(s.passMarks), mark: markOf(s), pct, text: markText(s),
        grade: s.gradeName ?? gradeFor(pct, grades)?.gradeName ?? null, status: statusOf(s) };
    });
    const done = subs.filter((s) => !s.missing && (s.mark != null || s.isAbsent));
    const total = r2(done.reduce((a, s) => a + (s.mark ?? 0), 0));
    const max = done.reduce((a, s) => a + s.maxMarks, 0);
    const pct = max ? r2((total * 100) / max) : null;
    const pending = subs.filter((s) => s.status === 'Pending').length;
    const failed = subs.filter((s) => s.status === 'Fail').length;
    return { student, subjects: subs, total, max, pct, grade: gradeFor(pct, grades), pending, failed,
      result: pending ? 'Pending' : failed ? 'Fail' : 'Pass', provisional: subs.some((s) => !s.missing && s.markStatus !== 'Verified') };
  }).sort((a, b) => byRoll(a.student, b.student));
  const ranked = cards.filter((c) => c.pct != null && !c.pending).sort((a, b) => b.pct - a.pct);
  cards.forEach((c) => { const i = ranked.findIndex((x) => x.pct === c.pct); c.rank = c.pct != null && !c.pending && i >= 0 ? i + 1 : null; c.rankOf = ranked.length; });
  return cards;
}

export const markSheet = (rows, grades) => ({ subjects: subjectsOf(rows), cards: reportCards(rows, grades) });

/* ============================================================================================ images */
/** A data URL as JPEG/PNG that jsPDF and ExcelJS accept (other formats are redrawn as PNG). */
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
const imgType = (d) => (/^data:image\/png/i.test(d) ? 'PNG' : 'JPEG');
const imgSize = (d) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res([1, 1]); i.src = d; });

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const BLUE = [29, 78, 216]; const INK = [17, 24, 39]; const GREY = [100, 116, 139];

/* ============================================================================================== PDF */
async function pdfStart({ letterhead, title, meta, landscape = false }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const M = 36;
  let y = 34;
  const logo = await toPdfImage(letterhead?.logoData);
  let tx = W / 2;
  if (logo) {
    const [w, h] = await imgSize(logo); const s = 52 / Math.max(w, h);
    pdf.addImage(logo, imgType(logo), M, y, w * s, h * s);
  }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(17); pdf.setTextColor(...BLUE);
  pdf.text(String(letterhead?.schoolName ?? '').toUpperCase(), tx, y + 16, { align: 'center' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...GREY);
  const sub = [letterhead?.address, [letterhead?.phone, letterhead?.email].filter(Boolean).join('  |  ')].filter(Boolean).map((s) => String(s).replace(/\s+/g, ' '));
  sub.forEach((s, i) => pdf.text(s.slice(0, 120), tx, y + 30 + i * 11, { align: 'center' }));
  y += 62;
  pdf.setDrawColor(...BLUE); pdf.setLineWidth(1.4); pdf.line(M, y, W - M, y);
  y += 8;
  // title band
  pdf.setFillColor(...BLUE); pdf.roundedRect(W / 2 - 150, y, 300, 22, 4, 4, 'F');
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.setTextColor(255, 255, 255);
  pdf.text(title.toUpperCase(), W / 2, y + 15, { align: 'center' });
  y += 34;
  // meta: label / value pairs, two per line
  pdf.setFontSize(9.5);
  for (let i = 0; i < meta.length; i += 2) {
    [meta[i], meta[i + 1]].forEach((m, j) => {
      if (!m) return;
      const x = j ? W / 2 + 10 : M;
      pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...GREY); pdf.text(`${m[0]}:`, x, y);
      pdf.setFont('helvetica', 'bold'); pdf.setTextColor(...INK); pdf.text(String(m[1] ?? '—'), x + pdf.getTextWidth(`${m[0]}:  `), y);
    });
    y += 14;
  }
  return { pdf, autoTable, W, M, y: y + 2 };
}

function pdfFooter(pdf, M) {
  const n = pdf.getNumberOfPages(); const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...GREY);
    pdf.text(`Generated on ${fmtDate(new Date())}`, M, H - 18); pdf.text(`Page ${i} of ${n}`, W - M, H - 18, { align: 'right' });
  }
}

function pdfSignatures(pdf, y, M, labels) {
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
  if (y > H - 80) { pdf.addPage(); y = 60; }
  const yy = Math.max(y + 46, H - 70);
  const w = (W - 2 * M) / labels.length;
  pdf.setDrawColor(...GREY); pdf.setLineWidth(0.6); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...INK);
  labels.forEach((l, i) => { const cx = M + w * i + w / 2; pdf.line(cx - 55, yy, cx + 55, yy); pdf.text(l, cx, yy + 12, { align: 'center' }); });
}

const statusColor = (s) => (s === 'Pass' ? [21, 128, 61] : s === 'Fail' ? [185, 28, 28] : GREY);

/** Report 1: one subject, every student. */
export async function subjectListPdf({ data, test, cls, letterhead }) {
  const { subject, list, stats } = data;
  const { pdf, autoTable, M, y } = await pdfStart({ letterhead, title: `${subject.subjectName} - Mark List`,
    meta: [['Exam', test.testName], ['Academic year', list[0]?.yearName], ['Class', cls], ['Subject', subject.subjectName],
      ['Maximum marks', subject.maxMarks], ['Minimum (pass) marks', subject.passMarks]] });
  autoTable(pdf, {
    startY: y, margin: { left: M, right: M },
    head: [['S.No', 'Roll', 'Student name', 'Admission no', 'Max', 'Min', 'Marks', '%', 'Grade', 'Rank', 'Result']],
    body: list.map((s, i) => [i + 1, s.rollNo ?? '', s.studentName, s.admissionNo ?? '', s.maxMarks, s.passMarks, markText(s), s.pct ?? '', s.grade ?? '—', s.rank ?? '', s.status]),
    styles: { fontSize: 9, cellPadding: 4, lineColor: [226, 232, 240], lineWidth: 0.5 },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { halign: 'center', cellWidth: 30 }, 1: { halign: 'center', cellWidth: 32 }, 2: { fontStyle: 'bold' }, 4: { halign: 'right' }, 5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }, 7: { halign: 'right' }, 8: { halign: 'center' }, 9: { halign: 'center' }, 10: { halign: 'center' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (h) => { if (h.section === 'body' && h.column.index === 10) { h.cell.styles.textColor = statusColor(h.cell.raw); h.cell.styles.fontStyle = 'bold'; } },
  });
  let yy = pdf.lastAutoTable.finalY + 14;
  autoTable(pdf, {
    startY: yy, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: [241, 245, 249], textColor: INK, fontStyle: 'bold' },
    head: [['Students', 'Appeared', 'Absent', 'Passed', 'Failed', 'Pass %', 'Class average', 'Highest', 'Lowest']],
    body: [[stats.students, stats.appeared, stats.absent, stats.pass, stats.fail, stats.passPct ?? '—', stats.average ?? '—',
      stats.highest ? `${stats.highest.mark} (${stats.highest.name})` : '—', stats.lowest ? `${stats.lowest.mark} (${stats.lowest.name})` : '—']],
  });
  yy = pdf.lastAutoTable.finalY + 12;
  const dist = Object.entries(stats.grades).map(([g, n]) => `${g}: ${n}`).join('   ');
  if (dist) { pdf.setFontSize(9); pdf.setTextColor(...INK); pdf.text(`Grade distribution:  ${dist}`, M, yy); yy += 12; }
  if (stats.provisional) { pdf.setTextColor(180, 83, 9); pdf.text('Provisional: some marks are not verified yet.', M, yy); yy += 12; }
  pdfSignatures(pdf, yy, M, ['Subject teacher', 'Class teacher', 'Principal']);
  pdfFooter(pdf, M);
  save(pdf.output('blob'), `${fileName(`${cls} ${subject.subjectName} mark list - ${test.testName}`)}.pdf`);
}

/** Report 2: one student, all subjects (photo, totals, percentage, grade, rank). */
export async function reportCardPdf({ card, test, letterhead, photo, grades, showRank = true }) {
  const st = card.student;
  const { pdf, autoTable, W, M, y } = await pdfStart({ letterhead, title: 'Student Report Card',
    meta: [['Exam', test.testName], ['Academic year', st.yearName]] });
  // student panel with photo
  const ph = await toPdfImage(photo);
  const top = y; const boxH = 92;
  pdf.setDrawColor(203, 213, 225); pdf.setFillColor(248, 250, 252); pdf.roundedRect(M, top, W - 2 * M, boxH, 6, 6, 'FD');
  if (ph) { const [w, h] = await imgSize(ph); const s = Math.min(70 / w, 80 / h); pdf.addImage(ph, imgType(ph), W - M - 12 - w * s, top + (boxH - h * s) / 2, w * s, h * s); }
  else { pdf.setDrawColor(...GREY); pdf.rect(W - M - 82, top + 6, 70, 80); pdf.setFontSize(8); pdf.setTextColor(...GREY); pdf.text('Photo', W - M - 47, top + 48, { align: 'center' }); }
  const field = (l, v, x, yy) => { pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(...GREY); pdf.text(l, x, yy); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10.5); pdf.setTextColor(...INK); pdf.text(String(v ?? '—'), x, yy + 13); };
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.setTextColor(...BLUE); pdf.text(st.studentName, M + 14, top + 24);
  field('Class', st.classSectionName, M + 14, top + 44); field('Roll no', st.rollNo ?? '—', M + 130, top + 44); field('Admission no', st.admissionNo, M + 210, top + 44);
  field('Date of birth', fmtDate(st.dob) || '—', M + 14, top + 72); field('Attendance', st.attendancePercent != null ? `${st.attendancePercent}%` : '—', M + 130, top + 72);
  if (showRank) field('Class rank', card.rank ? `${card.rank} of ${card.rankOf}` : '—', M + 210, top + 72);
  autoTable(pdf, {
    startY: top + boxH + 14, margin: { left: M, right: M },
    head: [['#', 'Subject', 'Max marks', 'Min marks', 'Marks obtained', '%', 'Grade', 'Result']],
    body: card.subjects.map((s, i) => [i + 1, s.subjectName, s.maxMarks, s.passMarks, s.text, s.pct ?? '', s.grade ?? '—', s.status]),
    foot: [['', 'Total', card.max, '', card.total, card.pct ?? '', card.grade?.gradeName ?? '—', card.result]],
    styles: { fontSize: 10, cellPadding: 5, lineColor: [226, 232, 240], lineWidth: 0.5 },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: [219, 234, 254], textColor: INK, fontStyle: 'bold' },
    columnStyles: { 0: { halign: 'center', cellWidth: 26 }, 1: { fontStyle: 'bold' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' }, 5: { halign: 'right' }, 6: { halign: 'center' }, 7: { halign: 'center' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (h) => {
      // the total row lines up with the columns above it
      if (h.section === 'foot') h.cell.styles.halign = ['center', 'left', 'right', 'right', 'right', 'right', 'center', 'center'][h.column.index];
      if ((h.section === 'body' || h.section === 'foot') && h.column.index === 7) { h.cell.styles.textColor = statusColor(h.cell.raw); h.cell.styles.fontStyle = 'bold'; }
    },
  });
  let yy = pdf.lastAutoTable.finalY + 16;
  // summary tiles
  const tiles = [['Total marks', `${card.total} / ${card.max}`], ['Overall percentage', card.pct != null ? `${card.pct}%` : '—'], ['Overall grade', card.grade?.gradeName ?? '—'], ['Result', card.result]];
  const tw = (W - 2 * M - 30) / 4;
  tiles.forEach(([l, v], i) => {
    const x = M + i * (tw + 10);
    pdf.setFillColor(...(i === 3 ? statusColor(card.result) : BLUE)); pdf.roundedRect(x, yy, tw, 44, 6, 6, 'F');
    pdf.setTextColor(255, 255, 255); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.text(l, x + tw / 2, yy + 15, { align: 'center' });
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.text(String(v), x + tw / 2, yy + 34, { align: 'center' });
  });
  yy += 60;
  if (grades.length) {
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(...INK); pdf.text('Grading scale', M, yy);
    pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...GREY);
    pdf.text([...grades].sort((a, b) => b.minPercentage - a.minPercentage).map((g) => `${g.gradeName}: ${Number(g.minPercentage)}-${Number(g.maxPercentage)}%`).join('    '), M, yy + 12, { maxWidth: W - 2 * M });
    yy += 30;
  }
  if (card.provisional) { pdf.setFontSize(9); pdf.setTextColor(180, 83, 9); pdf.text('Provisional: some marks are not verified yet.', M, yy); yy += 12; }
  pdfSignatures(pdf, yy, M, ['Class teacher', letterhead?.principalName ? `${letterhead.principalName} (Principal)` : 'Principal', 'Parent / guardian']);
  pdfFooter(pdf, M);
  save(pdf.output('blob'), `${fileName(`${st.studentName} report card - ${test.testName}`)}.pdf`);
}

/** Report 3: every student × subject on one sheet (landscape). */
export async function markSheetPdf({ sheet, test, cls, letterhead }) {
  const { subjects, cards } = sheet;
  const { pdf, autoTable, M, y } = await pdfStart({ letterhead, title: 'Class Mark Sheet', landscape: true,
    meta: [['Exam', test.testName], ['Class', cls], ['Academic year', cards[0]?.student.yearName], ['Students', cards.length]] });
  autoTable(pdf, {
    startY: y, margin: { left: M, right: M },
    head: [['Roll', 'Student name', ...subjects.map((s) => `${s.subjectName}\n(${s.maxMarks})`), 'Total', '%', 'Grade', 'Rank', 'Result']],
    body: cards.map((c) => [c.student.rollNo ?? '', c.student.studentName, ...c.subjects.map((s) => s.text), `${c.total}/${c.max}`, c.pct ?? '', c.grade?.gradeName ?? '—', c.rank ?? '', c.result]),
    styles: { fontSize: 8.5, cellPadding: 3.5, halign: 'center', lineColor: [226, 232, 240], lineWidth: 0.5 },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold', valign: 'middle' },
    columnStyles: { 1: { halign: 'left', fontStyle: 'bold' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (h) => {
      if (h.section !== 'body') return;
      const c = cards[h.row.index]; const si = h.column.index - 2;
      if (si >= 0 && si < subjects.length && c.subjects[si].status === 'Fail') { h.cell.styles.textColor = [185, 28, 28]; h.cell.styles.fontStyle = 'bold'; }
      if (h.column.index === subjects.length + 6) { h.cell.styles.textColor = statusColor(h.cell.raw); h.cell.styles.fontStyle = 'bold'; }
    },
  });
  pdfSignatures(pdf, pdf.lastAutoTable.finalY + 10, M, ['Class teacher', 'Examination in-charge', 'Principal']);
  pdfFooter(pdf, M);
  save(pdf.output('blob'), `${fileName(`${cls} mark sheet - ${test.testName}`)}.pdf`);
}

/* ============================================================================================ Excel */
const thin = { style: 'thin', color: { argb: 'FFCBD5E1' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

async function xlsStart({ letterhead, title, meta, cols }) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'School ERP'; wb.created = new Date();
  const ws = wb.addWorksheet(title.replace(/[\\/?*[\]:]+/g, '-').slice(0, 31), { pageSetup: { paperSize: 9, orientation: cols > 9 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
  ws.headerFooter.oddFooter = '&LGenerated &D&RPage &P of &N';
  const logo = await toPdfImage(letterhead?.logoData);
  if (logo) {
    const id = wb.addImage({ base64: logo, extension: /png/i.test(logo.slice(0, 20)) ? 'png' : 'jpeg' });
    const [w, h] = await imgSize(logo); const s = 56 / Math.max(w, h);
    ws.addImage(id, { tl: { col: 0.15, row: 0.15 }, ext: { width: w * s, height: h * s } });
  }
  const line = (r, text, font, height) => { ws.mergeCells(r, 1, r, cols); const c = ws.getCell(r, 1); c.value = text; c.font = font; c.alignment = { horizontal: 'center', vertical: 'middle' }; if (height) ws.getRow(r).height = height; };
  line(1, String(letterhead?.schoolName ?? '').toUpperCase(), { bold: true, size: 16, color: { argb: 'FF1D4ED8' } }, 26);
  line(2, [letterhead?.address, letterhead?.phone, letterhead?.email].filter(Boolean).join('  |  ').replace(/\s+/g, ' '), { size: 9, color: { argb: 'FF64748B' } }, 16);
  line(3, title.toUpperCase(), { bold: true, size: 12, color: { argb: 'FFFFFFFF' } }, 22);
  ws.getCell(3, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
  let r = 4;
  meta.forEach(([l, v]) => {
    ws.mergeCells(r, 1, r, cols);
    ws.getCell(r, 1).value = { richText: [{ text: `${l}: `, font: { color: { argb: 'FF64748B' }, size: 10 } }, { text: String(v ?? '—'), font: { bold: true, size: 10 } }] };
    r += 1;
  });
  return { wb, ws, r: r + 1 };
}

function xlsTable(ws, r, head, body, opts = {}) {
  const hr = ws.getRow(r);
  head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = box; });
  hr.height = opts.headHeight ?? 20;
  body.forEach((row, ri) => {
    const xr = ws.getRow(r + 1 + ri);
    row.forEach((v, i) => {
      const c = xr.getCell(i + 1); c.value = v === '' ? null : v; c.border = box;
      c.alignment = { horizontal: opts.left?.includes(i) ? 'left' : 'center', vertical: 'middle' };
      if (ri % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (opts.bold?.includes(i)) c.font = { bold: true };
      if (v === 'Pass') c.font = { bold: true, color: { argb: 'FF15803D' } };
      if (v === 'Fail' || v === 'AB') c.font = { bold: true, color: { argb: 'FFB91C1C' } };
    });
  });
  return r + 1 + body.length;
}
const n = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? v ?? '' : Number(v));
async function xlsSave(wb, name) { save(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileName(name)}.xlsx`); }

export async function subjectListExcel({ data, test, cls, letterhead }) {
  const { subject, list, stats } = data;
  const head = ['S.No', 'Roll', 'Student name', 'Admission no', 'Max', 'Min', 'Marks', '%', 'Grade', 'Rank', 'Result'];
  const { wb, ws, r } = await xlsStart({ letterhead, title: `${subject.subjectName} - Mark List`, cols: head.length,
    meta: [['Exam', test.testName], ['Class', cls], ['Subject', subject.subjectName], ['Maximum / minimum marks', `${subject.maxMarks} / ${subject.passMarks}`]] });
  let end = xlsTable(ws, r, head, list.map((s, i) => [i + 1, n(s.rollNo), s.studentName, s.admissionNo ?? '', n(s.maxMarks), n(s.passMarks), s.mark ?? (s.isAbsent ? 'AB' : ''), n(s.pct), s.grade ?? '', s.rank ?? '', s.status]), { left: [2], bold: [2, 6] });
  ws.views = [{ state: 'frozen', ySplit: r }];
  end += 1;
  end = xlsTable(ws, end, ['Students', 'Appeared', 'Absent', 'Passed', 'Failed', 'Pass %', 'Average', 'Highest', 'Lowest'],
    [[stats.students, stats.appeared, stats.absent, stats.pass, stats.fail, stats.passPct ?? '', stats.average ?? '', stats.highest?.mark ?? '', stats.lowest?.mark ?? '']]);
  const dist = Object.entries(stats.grades).map(([g, c]) => `${g}: ${c}`).join('   ');
  if (dist) ws.getCell(end + 1, 1).value = `Grade distribution:  ${dist}`;
  [6, 7, 28, 15, 7, 7, 9, 8, 8, 7, 9].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  await xlsSave(wb, `${cls} ${subject.subjectName} mark list - ${test.testName}`);
}

export async function reportCardExcel({ card, test, letterhead, photo }) {
  const st = card.student;
  const head = ['#', 'Subject', 'Max marks', 'Min marks', 'Marks obtained', '%', 'Grade', 'Result'];
  const { wb, ws, r } = await xlsStart({ letterhead, title: 'Student Report Card', cols: head.length,
    meta: [['Exam', `${test.testName} (${st.yearName})`], ['Student', st.studentName], ['Class', st.classSectionName], ['Roll no / Admission no', `${st.rollNo ?? '—'} / ${st.admissionNo}`],
      ['Class rank', card.rank ? `${card.rank} of ${card.rankOf}` : '—'], ['Attendance', st.attendancePercent != null ? `${st.attendancePercent}%` : '—']] });
  const ph = await toPdfImage(photo);
  if (ph) { const id = wb.addImage({ base64: ph, extension: /png/i.test(ph.slice(0, 20)) ? 'png' : 'jpeg' }); const [w, h] = await imgSize(ph); const s = Math.min(80 / w, 96 / h); ws.addImage(id, { tl: { col: 6.2, row: 3.2 }, ext: { width: w * s, height: h * s } }); }
  let end = xlsTable(ws, r, head, card.subjects.map((s, i) => [i + 1, s.subjectName, n(s.maxMarks), n(s.passMarks), s.mark ?? s.text, n(s.pct), s.grade ?? '', s.status]), { left: [1], bold: [1, 4] });
  const tr = ws.getRow(end);
  ['', 'Total', card.max, '', card.total, card.pct ?? '', card.grade?.gradeName ?? '', card.result].forEach((v, i) => { const c = tr.getCell(i + 1); c.value = v === '' ? null : v; c.font = { bold: true }; c.border = box; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } }; c.alignment = { horizontal: i === 1 ? 'left' : 'center' }; });
  end += 2;
  [['Total marks', `${card.total} / ${card.max}`], ['Overall percentage', card.pct != null ? `${card.pct}%` : '—'], ['Overall grade', card.grade?.gradeName ?? '—'], ['Result', card.result]].forEach(([l, v], i) => {
    ws.getCell(end + i, 2).value = l; ws.getCell(end + i, 2).font = { color: { argb: 'FF64748B' } };
    ws.getCell(end + i, 3).value = v; ws.getCell(end + i, 3).font = { bold: true, size: 12 };
  });
  [5, 26, 11, 11, 14, 9, 9, 10].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  await xlsSave(wb, `${st.studentName} report card - ${test.testName}`);
}

export async function markSheetExcel({ sheet, test, cls, letterhead }) {
  const { subjects, cards } = sheet;
  const head = ['Roll', 'Student name', ...subjects.map((s) => `${s.subjectName} (${s.maxMarks})`), 'Total', 'Max', '%', 'Grade', 'Rank', 'Result'];
  const { wb, ws, r } = await xlsStart({ letterhead, title: 'Class Mark Sheet', cols: head.length, meta: [['Exam', test.testName], ['Class', cls], ['Students', cards.length]] });
  xlsTable(ws, r, head, cards.map((c) => [n(c.student.rollNo), c.student.studentName, ...c.subjects.map((s) => s.mark ?? s.text), c.total, c.max, c.pct ?? '', c.grade?.gradeName ?? '', c.rank ?? '', c.result]), { left: [1], bold: [1], headHeight: 34 });
  ws.views = [{ state: 'frozen', ySplit: r, xSplit: 2 }];
  head.forEach((_, i) => { ws.getColumn(i + 1).width = i === 1 ? 26 : i === 0 ? 6 : 11; });
  await xlsSave(wb, `${cls} mark sheet - ${test.testName}`);
}

/* ===================================================================================== rank / achievers / centum */
/** Ranked students (best percentage first; equal percentage = equal rank, the next rank skips), then the unranked. */
export function rankList(rows, grades) {
  const cards = reportCards(rows, grades);
  const ranked = cards.filter((c) => c.pct != null && !c.pending).sort((a, b) => b.pct - a.pct || b.total - a.total || a.student.studentName.localeCompare(b.student.studentName));
  ranked.forEach((c) => { c.classRank = ranked.findIndex((x) => x.pct === c.pct) + 1; });
  const unranked = cards.filter((c) => !ranked.includes(c));
  return { ranked, unranked, subjects: subjectsOf(rows) };
}

/** Students at or above a threshold: { by: 'marks' | 'percent', value }. */
export function achievers(rows, grades, { by = 'marks', value = 0 } = {}) {
  const { ranked } = rankList(rows, grades);
  return ranked.filter((c) => (by === 'percent' ? c.pct >= Number(value) : c.total >= Number(value)));
}

/** Students with full marks in at least one subject, with those subjects. */
export function centums(rows, grades) {
  return reportCards(rows, grades)
    .map((c) => ({ ...c, full: c.subjects.filter((s) => s.mark != null && s.maxMarks > 0 && s.mark >= s.maxMarks) }))
    .filter((c) => c.full.length)
    .sort((a, b) => b.full.length - a.full.length || (b.pct ?? 0) - (a.pct ?? 0));
}

const classOf = (c) => c.student.classSectionName;

export async function rankListPdf({ data, test, title, letterhead, top }) {
  const list = top ? data.ranked.filter((c) => c.classRank <= top) : data.ranked;
  const { pdf, autoTable, M, y } = await pdfStart({ letterhead, title: 'Rank List',
    meta: [['Exam', test.testName], ['Class', title], ['Academic year', list[0]?.student.yearName], ['Ranked students', `${list.length}${top ? ` (top ${top})` : ''}`]] });
  const medal = [[202, 138, 4], [100, 116, 139], [180, 83, 9]];
  autoTable(pdf, {
    startY: y, margin: { left: M, right: M },
    head: [['Rank', 'Student name', 'Class / section', 'Roll', 'Marks obtained', 'Maximum', 'Percentage', 'Grade', 'Result']],
    body: list.map((c) => [c.classRank, c.student.studentName, classOf(c), c.student.rollNo ?? '', c.total, c.max, `${c.pct}%`, c.grade?.gradeName ?? '—', c.result]),
    styles: { fontSize: 10, cellPadding: 5, halign: 'center', lineColor: [226, 232, 240], lineWidth: 0.5 },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'left', fontStyle: 'bold' }, 4: { fontStyle: 'bold' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (h) => {
      if (h.section !== 'body') return;
      const r = list[h.row.index].classRank;
      if (r <= 3) { h.cell.styles.fillColor = [[254, 249, 195], [241, 245, 249], [255, 237, 213]][r - 1]; if (h.column.index === 0) { h.cell.styles.textColor = medal[r - 1]; h.cell.styles.fontStyle = 'bold'; h.cell.styles.fontSize = 13; } }
      if (h.column.index === 8) { h.cell.styles.textColor = statusColor(h.cell.raw); h.cell.styles.fontStyle = 'bold'; }
    },
  });
  let yy = pdf.lastAutoTable.finalY + 10;
  if (!top && data.unranked.length) { pdf.setFontSize(9); pdf.setTextColor(...GREY); pdf.text(`Not ranked (marks pending): ${data.unranked.map((c) => c.student.studentName).join(', ')}`, M, yy, { maxWidth: pdf.internal.pageSize.getWidth() - 2 * M }); yy += 14; }
  pdfSignatures(pdf, yy, M, ['Class teacher', 'Examination in-charge', 'Principal']);
  pdfFooter(pdf, M);
  save(pdf.output('blob'), `${fileName(`${title} rank list - ${test.testName}`)}.pdf`);
}

export async function rankListExcel({ data, test, title, letterhead, top }) {
  const list = top ? data.ranked.filter((c) => c.classRank <= top) : data.ranked;
  const head = ['Rank', 'Student name', 'Class / section', 'Roll', ...data.subjects.map((s) => `${s.subjectName} (${s.maxMarks})`), 'Marks obtained', 'Maximum', '%', 'Grade', 'Result'];
  const { wb, ws, r } = await xlsStart({ letterhead, title: 'Rank List', cols: head.length, meta: [['Exam', test.testName], ['Class', title], ['Ranked students', list.length]] });
  xlsTable(ws, r, head, list.map((c) => [c.classRank, c.student.studentName, classOf(c), n(c.student.rollNo), ...c.subjects.map((s) => s.mark ?? s.text), c.total, c.max, c.pct, c.grade?.gradeName ?? '', c.result]), { left: [1], bold: [0, 1], headHeight: 32 });
  list.forEach((c, i) => { if (c.classRank <= 3) ws.getRow(r + 1 + i).eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ['FFFEF9C3', 'FFF1F5F9', 'FFFFEDD5'][c.classRank - 1] } }; }); });
  ws.views = [{ state: 'frozen', ySplit: r, xSplit: 2 }];
  head.forEach((_, i) => { ws.getColumn(i + 1).width = i === 1 ? 26 : i === 2 ? 18 : 11; });
  await xlsSave(wb, `${title} rank list - ${test.testName}`);
}

export async function centumExcel({ list, test, title, letterhead }) {
  const head = ['#', 'Student name', 'Class / section', 'Roll', 'Centum subjects', 'All subject marks', 'Total', '%'];
  const { wb, ws, r } = await xlsStart({ letterhead, title: 'Centum Achievers', cols: head.length, meta: [['Exam', test.testName], ['Class', title], ['Achievers', list.length]] });
  xlsTable(ws, r, head, list.map((c, i) => [i + 1, c.student.studentName, classOf(c), n(c.student.rollNo), c.full.map((s) => `${s.subjectName} ${s.mark}/${s.maxMarks}`).join(', '),
    c.subjects.map((s) => `${s.subjectName}: ${s.text}`).join(', '), `${c.total}/${c.max}`, c.pct ?? '']), { left: [1, 4, 5], bold: [1, 4] });
  [5, 24, 18, 7, 30, 60, 11, 8].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  await xlsSave(wb, `${title} centum achievers - ${test.testName}`);
}
