/*
 * Exam Seating PDFs (pages/ExamSeating.jsx): room-wise allocation list, room door chart, desk roll-number stickers (with
 * the student's photo when there is one) and the class-wise "where is my seat" list for the notice board.
 * plan: a row of FetchExamSeatingPlans; rooms: FetchExamSeatingPlanRooms; seats: FetchExamSeatAllocation.
 */
import { api } from '../api.js';
import { fmtDate, fmtDateTime } from '../format.js';
import { toPdfImage } from './examReports.js';
import { photoUrl } from './photo.jsx';

const BLUE = [29, 78, 216]; const INK = [17, 24, 39]; const GREY = [100, 116, 139];
/** one colour per standard (GroupOrder 1, 2, 3 ...), same order as the screen */
export const GROUP_COLORS = ['#2563eb', '#ea580c', '#16a34a', '#9333ea', '#db2777', '#0891b2', '#ca8a04', '#dc2626'];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const groupColor = (g) => GROUP_COLORS[(Math.max(1, Number(g) || 1) - 1) % GROUP_COLORS.length];

export const shortClass = (name = '') => String(name).replace(/^\s*(class|std\.?|standard|grade)\s*/i, '');
/** "10-A / 12" (D2): class, section and roll */
export const rollLabel = (s) => `${shortClass(s.className)}-${s.sectionName} / ${s.rollNo ?? '-'}`;
/** Seat name on a desk of S seats, seat 1 = students' left: Left Corner, Middle, Right Corner (Single for one seat). */
export const seatName = (k, S) => (Number(S) === 1 ? 'Single' : Number(k) === 1 ? 'Left Corner' : Number(k) === Number(S) ? 'Right Corner' : 'Middle');
const damagedOf = (room) => new Set(String(room?.blockedSeats ?? '').split(',').map((v) => v.trim()).filter(Boolean));
export const SESSION_SHORT ={ Morning: 'FN', Afternoon: 'AN', 'Full day': 'Full day' };
const planLine = (p) => [p.testName, fmtDate(p.examDate), p.examSession].filter(Boolean).join('  |  ');
const imgType = (d) => (/^data:image\/png/i.test(d) ? 'PNG' : 'JPEG');
const imgSize = (d) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res([1, 1]); i.src = d; });
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-');

function deliver(pdf, name, mode) {
  if (mode === 'download') { pdf.save(name); return; }
  const url = URL.createObjectURL(pdf.output('blob'));
  const w = window.open(url, '_blank');
  if (!w) pdf.save(name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** School name + title band; returns the y below it. */
async function header(pdf, letterhead, title, logo, M = 36) {
  const W = pdf.internal.pageSize.getWidth(); const y = 26;
  if (logo) { const [w, h] = await imgSize(logo); const s = 40 / Math.max(w, h); pdf.addImage(logo, imgType(logo), M, y, w * s, h * s); }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...BLUE);
  pdf.text(String(letterhead?.schoolName ?? '').toUpperCase(), W / 2, y + 14, { align: 'center', maxWidth: W - 2 * M - 100 });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...GREY);
  if (letterhead?.address) pdf.text(String(letterhead.address).replace(/\s+/g, ' ').slice(0, 130), W / 2, y + 27, { align: 'center' });
  pdf.setDrawColor(...BLUE); pdf.setLineWidth(1); pdf.line(M, y + 44, W - M, y + 44);
  pdf.setFillColor(...BLUE); pdf.roundedRect(W / 2 - 110, y + 51, 220, 19, 3, 3, 'F');
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10.5); pdf.setTextColor(255, 255, 255);
  pdf.text(title, W / 2, y + 64, { align: 'center' });
  return y + 86;
}
function footer(pdf, M = 36) {
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
  pdf.text(`Printed on ${fmtDateTime(new Date())}`, M, H - 14);
  pdf.text(`Page ${pdf.getCurrentPageInfo().pageNumber}`, W - M, H - 14, { align: 'right' });
}
const byRoom = (rooms, seats) => rooms.map((r) => ({ room: r, seats: seats.filter((s) => s.roomId === r.roomId).sort((a, b) => a.deskNo - b.deskNo || a.seatNo - b.seatNo) }))
  .filter((x) => x.seats.length);

/** 1. Room-wise roll number allocation: one section per room (desk, position, roll, name, class). */
export async function roomWisePdf({ plan, rooms, seats, letterhead, mode = 'open' }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 36;
  const logo = await toPdfImage(letterhead?.logoData);
  const list = byRoom(rooms, seats);
  for (let n = 0; n < list.length; n += 1) {
    const { room, seats: rs } = list[n];
    if (n) pdf.addPage();
    let y = await header(pdf, letterhead, 'ROOM-WISE SEATING ALLOCATION', logo);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.setTextColor(...INK);
    pdf.text(`Room ${room.roomNo}${room.roomName ? ` - ${room.roomName}` : ''}`, M, y);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...GREY);
    pdf.text(planLine(plan), W - M, y, { align: 'right' }); y += 14;
    const counts = Object.entries(rs.reduce((a, s) => { const k = `${shortClass(s.className)}-${s.sectionName}`; a[k] = (a[k] ?? 0) + 1; return a; }, {}));
    pdf.text(`${rs.length} students: ${counts.map(([k, v]) => `${k} (${v})`).join(', ')}${room.invigilatorName ? `   |   Invigilator: ${room.invigilatorName}` : ''}`, M, y, { maxWidth: W - 2 * M });
    y += 10;
    autoTable(pdf, {
      startY: y, margin: { left: M, right: M, bottom: 50 },
      head: [['Desk', 'Seat', 'Roll No', 'Student name', 'Class', 'Adm No', 'Sign']],
      body: rs.map((s) => [s.deskNo, s.seatPosition, rollLabel(s), s.studentName, s.classSectionName, s.admissionNo, '']),
      styles: { fontSize: 8.5, cellPadding: 3.5, textColor: INK, lineColor: [226, 232, 240], lineWidth: 0.4 },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { halign: 'center', cellWidth: 34 }, 1: { cellWidth: 44 }, 2: { fontStyle: 'bold', cellWidth: 66 }, 6: { cellWidth: 70 } },
      didDrawPage: () => footer(pdf, M),
    });
    const sy = Math.min(H - 60, (pdf.lastAutoTable?.finalY ?? y) + 40);
    pdf.setDrawColor(...GREY); pdf.setLineWidth(0.5); pdf.line(W - M - 150, sy, W - M, sy);
    pdf.setFontSize(8); pdf.setTextColor(...INK); pdf.text('Invigilator signature', W - M - 75, sy + 11, { align: 'center' });
  }
  if (!list.length) { await header(pdf, letterhead, 'ROOM-WISE SEATING ALLOCATION', logo); pdf.text('No seats yet.', M, 140); }
  deliver(pdf, `Seating ${safeName(plan.planName)} ${plan.examDate?.slice?.(0, 10) ?? ''}.pdf`, mode);
}

/** Draws one room's desks as a grid in the box (x, y, w, h); front (board) at the top. */
function drawRoomGrid(pdf, room, rs, seatsPerDesk, x, y, w, h, { highlight } = {}) {
  const rows = Number(room.deskRows); const cols = Number(room.deskColumns); const S = Number(seatsPerDesk);
  const blocked = new Set(String(room.blockedDesks ?? '').split(',').map((v) => Number(v)).filter(Boolean));
  const damaged = damagedOf(room);
  pdf.setFillColor(51, 65, 85); pdf.roundedRect(x + w * 0.25, y, w * 0.5, 14, 3, 3, 'F');
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(7.5); pdf.setTextColor(255, 255, 255);
  pdf.text('BOARD  /  FRONT', x + w / 2, y + 9.5, { align: 'center' });
  const top = y + 22; const gap = 6;
  const dw = (w - gap * (cols - 1)) / cols; const dh = Math.min(70, (h - 22 - gap * (rows - 1)) / rows);
  const at = new Map(rs.map((s) => [`${s.deskNo}-${s.seatNo}`, s]));
  for (let r = 1; r <= rows; r += 1) {
    for (let c = 1; c <= cols; c += 1) {
      const desk = (r - 1) * cols + c; const dx = x + (c - 1) * (dw + gap); const dy = top + (r - 1) * (dh + gap);
      if (blocked.has(desk)) {
        pdf.setDrawColor(203, 213, 225); pdf.setLineDashPattern([2, 2], 0); pdf.rect(dx, dy, dw, dh); pdf.setLineDashPattern([], 0);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6); pdf.setTextColor(...GREY); pdf.text(`D${desk} NOT USED`, dx + dw / 2, dy + dh / 2, { align: 'center' });
        continue;
      }
      pdf.setDrawColor(148, 163, 184); pdf.setLineWidth(0.6); pdf.setFillColor(248, 250, 252); pdf.roundedRect(dx, dy, dw, dh, 3, 3, 'FD');
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(6); pdf.setTextColor(...GREY); pdf.text(`D${desk}`, dx + 3, dy + 7);
      const sw = (dw - 6) / S;
      for (let k = 1; k <= S; k += 1) {
        const s = at.get(`${desk}-${k}`); const sx = dx + 3 + (k - 1) * sw;
        if (!s && damaged.has(`${desk}-${k}`)) {
          pdf.setDrawColor(220, 38, 38); pdf.setLineWidth(0.8);
          pdf.line(sx + 4, dy + 13, sx + sw - 4, dy + dh - 6); pdf.line(sx + sw - 4, dy + 13, sx + 4, dy + dh - 6);
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(5.5); pdf.setTextColor(220, 38, 38); pdf.text('DAMAGED', sx + sw / 2, dy + dh - 2, { align: 'center' });
          continue;
        }
        if (!s) continue;
        const col = rgb(groupColor(s.groupOrder));
        const hi = highlight && s.studentId === highlight;
        pdf.setFillColor(...(hi ? [254, 240, 138] : col.map((v) => Math.round(v + (255 - v) * 0.85))));
        pdf.setDrawColor(...col); pdf.roundedRect(sx + 1, dy + 10, sw - 2, dh - 13, 2, 2, 'FD');
        const fs = Math.max(5.5, Math.min(9, sw / 7));
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(fs); pdf.setTextColor(...col);
        pdf.text(rollLabel(s), sx + sw / 2, dy + 10 + (dh - 13) / 2 - 1, { align: 'center', maxWidth: sw - 4 });
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(Math.max(5, fs - 2)); pdf.setTextColor(...INK);
        pdf.text(String(s.studentName ?? '').split(' ')[0].slice(0, 14), sx + sw / 2, dy + 10 + (dh - 13) / 2 + fs - 1, { align: 'center', maxWidth: sw - 4 });
      }
    }
  }
}

/** 2. Room door chart: the whole room's seating as a picture, one A4 landscape page per room. */
export async function doorChartPdf({ plan, rooms, seats, letterhead, mode = 'open' }) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 30;
  const logo = await toPdfImage(letterhead?.logoData);
  const list = byRoom(rooms, seats);
  for (let n = 0; n < list.length; n += 1) {
    const { room, seats: rs } = list[n];
    if (n) pdf.addPage();
    const y = await header(pdf, letterhead, 'EXAM HALL SEATING CHART', logo, M);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(20); pdf.setTextColor(...INK);
    pdf.text(`ROOM ${room.roomNo}`, M, y + 4);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...GREY);
    pdf.text(`${planLine(plan)}   |   ${rs.length} students${room.invigilatorName ? `   |   Invigilator: ${room.invigilatorName}` : ''}`, W - M, y + 4, { align: 'right' });
    // legend: one chip per class in the room
    const classes = [...new Map(rs.map((s) => [s.classSectionName, s])).values()];
    let lx = M; const ly = y + 14;
    classes.forEach((s) => {
      const col = rgb(groupColor(s.groupOrder)); const label = `${s.classSectionName} (${rs.filter((x) => x.classSectionName === s.classSectionName).length})`;
      pdf.setFillColor(...col); pdf.roundedRect(lx, ly, 8, 8, 2, 2, 'F');
      pdf.setFontSize(8); pdf.setTextColor(...INK); pdf.text(label, lx + 11, ly + 7); lx += pdf.getTextWidth(label) + 24;
    });
    drawRoomGrid(pdf, room, rs, plan.seatsPerDesk, M, ly + 16, W - 2 * M, H - (ly + 16) - 30);
    footer(pdf, M);
  }
  if (!list.length) { await header(pdf, letterhead, 'EXAM HALL SEATING CHART', logo, M); pdf.text('No seats yet.', M, 140); }
  deliver(pdf, `Door charts ${safeName(plan.planName)}.pdf`, mode);
}

async function photoData(s) {
  const url = photoUrl('student', s.studentId, s.photoPath);
  if (!url) return null;
  try { const { data } = await api.get(url, { responseType: 'blob' }); const o = URL.createObjectURL(data); const d = await toPdfImage(o); URL.revokeObjectURL(o); return d; } catch { return null; }
}

/** 3. Desk roll-number stickers: one sticker per desk (10 on an A4 page) with each seat's roll number, name, class and photo. */
export async function deskLabelsPdf({ plan, rooms, seats, letterhead, withPhotos = true, mode = 'open', onProgress }) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight(); const M = 24;
  const S = Number(plan.seatsPerDesk);
  const photos = new Map();
  if (withPhotos) {
    const withP = seats.filter((s) => s.photoPath);
    for (let i = 0; i < withP.length; i += 1) { photos.set(withP[i].studentId, await photoData(withP[i])); onProgress?.(i + 1, withP.length); }
  }
  const desks = byRoom(rooms, seats).flatMap(({ room, seats: rs }) => [...new Set(rs.map((s) => s.deskNo))].map((d) => ({ room, desk: d, seats: rs.filter((s) => s.deskNo === d) })));
  const cols = 2; const rowsPer = 5; const gap = 10;
  const lw = (W - 2 * M - gap) / cols; const lh = (H - 2 * M - gap * (rowsPer - 1)) / rowsPer;
  for (let i = 0; i < desks.length; i += 1) {
    if (i && i % (cols * rowsPer) === 0) pdf.addPage();
    const k = i % (cols * rowsPer); const x = M + (k % cols) * (lw + gap); const y = M + Math.floor(k / cols) * (lh + gap);
    const { room, desk, seats: ds } = desks[i];
    pdf.setDrawColor(...GREY); pdf.setLineDashPattern([3, 2], 0); pdf.setLineWidth(0.5); pdf.rect(x, y, lw, lh); pdf.setLineDashPattern([], 0);
    pdf.setFillColor(...BLUE); pdf.rect(x, y, lw, 18, 'F');
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9.5); pdf.setTextColor(255, 255, 255);
    pdf.text(`ROOM ${room.roomNo}   |   DESK ${desk}`, x + 6, y + 12.5);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.text(`${fmtDate(plan.examDate)} ${SESSION_SHORT[plan.examSession] ?? ''}`, x + lw - 6, y + 12.5, { align: 'right' });
    const sw = (lw - 8) / S;
    for (let n = 1; n <= S; n += 1) {
      const s = ds.find((v) => v.seatNo === n); const sx = x + 4 + (n - 1) * sw; const sy = y + 22; const sh = lh - 26;
      pdf.setDrawColor(226, 232, 240); pdf.setLineWidth(0.5); pdf.roundedRect(sx + 1, sy, sw - 2, sh, 3, 3);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
      pdf.text((s?.seatPosition ?? seatName(n, S)).toUpperCase(), sx + sw / 2, sy + 9, { align: 'center' });
      if (!s) {
        const bad = damagedOf(room).has(`${desk}-${n}`);
        if (bad) pdf.setTextColor(220, 38, 38);
        pdf.text(bad ? 'DAMAGED - DO NOT USE' : '(empty)', sx + sw / 2, sy + sh / 2, { align: 'center', maxWidth: sw - 6 });
        continue;
      }
      const col = rgb(groupColor(s.groupOrder));
      const ph = photos.get(s.studentId);
      let ty = sy + 14;
      if (ph) {
        const [pw, phh] = await imgSize(ph); const box = Math.min(sh * 0.42, sw * 0.5); const sc = box / Math.max(pw, phh);
        pdf.addImage(ph, imgType(ph), sx + sw / 2 - (pw * sc) / 2, ty, pw * sc, phh * sc); ty += box + 4;
      } else ty += 6;
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(Math.min(16, sw / 5.5)); pdf.setTextColor(...col);
      pdf.text(rollLabel(s), sx + sw / 2, ty + 10, { align: 'center', maxWidth: sw - 6 });
      pdf.setFontSize(7.5); pdf.setTextColor(...INK);
      pdf.text(String(s.studentName ?? ''), sx + sw / 2, ty + 22, { align: 'center', maxWidth: sw - 6 });
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
      pdf.text(`${s.classSectionName}  |  Adm ${s.admissionNo ?? ''}`, sx + sw / 2, ty + 31, { align: 'center', maxWidth: sw - 6 });
    }
  }
  if (!desks.length) pdf.text('No seats yet.', M, 60);
  deliver(pdf, `Desk labels ${safeName(plan.planName)}.pdf`, mode);
}

/** 4. Class-wise "where is my seat" list for the notice board: per class-section, roll by roll. */
export async function classWisePdf({ plan, seats, letterhead, mode = 'open' }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const M = 36;
  const logo = await toPdfImage(letterhead?.logoData);
  const classes = [...new Set(seats.map((s) => s.classSectionName))]
    .sort((a, b) => { const x = seats.find((s) => s.classSectionName === a); const y = seats.find((s) => s.classSectionName === b); return (x.groupOrder - y.groupOrder) || a.localeCompare(b); });
  for (let n = 0; n < classes.length; n += 1) {
    if (n) pdf.addPage();
    let y = await header(pdf, letterhead, 'WHERE IS MY SEAT?', logo);
    const cs = seats.filter((s) => s.classSectionName === classes[n]).sort((a, b) => (a.rollNo ?? 9999) - (b.rollNo ?? 9999) || String(a.studentName).localeCompare(b.studentName));
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...INK); pdf.text(classes[n], M, y);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(...GREY); pdf.text(planLine(plan), W - M, y, { align: 'right' }); y += 8;
    autoTable(pdf, {
      startY: y, margin: { left: M, right: M, bottom: 40 },
      head: [['Roll No', 'Student name', 'Room', 'Desk', 'Seat']],
      body: cs.map((s) => [rollLabel(s), s.studentName, s.roomNo, s.deskNo, s.seatPosition]),
      styles: { fontSize: 9.5, cellPadding: 4, textColor: INK, lineColor: [226, 232, 240], lineWidth: 0.4 },
      headStyles: { fillColor: BLUE, textColor: 255 },
      columnStyles: { 0: { fontStyle: 'bold' }, 2: { fontStyle: 'bold', halign: 'center' }, 3: { halign: 'center' } },
      didDrawPage: () => footer(pdf, M),
    });
  }
  if (!classes.length) { await header(pdf, letterhead, 'WHERE IS MY SEAT?', logo); pdf.text('No seats yet.', M, 140); }
  deliver(pdf, `Seat list by class ${safeName(plan.planName)}.pdf`, mode);
}
