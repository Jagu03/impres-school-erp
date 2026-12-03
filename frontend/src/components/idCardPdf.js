/*
 * Student ID cards as a print-ready A4 PDF (pdf-lib). Cards are CR80 size (85.6 x 54 mm), portrait (9 per page) or
 * landscape (10 per page), with thin cut marks. When the template prints a back side, each front page is followed by
 * its back page with the columns mirrored, so a duplex print (flip on long edge) lines up.
 */
import { fmtDate } from '../format.js';

// every detail a card can print; the template keeps the chosen ones in the order they print ("studentType" is the
// Hosteller / Day scholar badge under the name, printed only when chosen)
export const CARD_FIELDS = [
  ['class', 'Class & section'], ['className', 'Class'], ['section', 'Section'], ['rollNo', 'Roll no'], ['rollCode', 'Roll code'],
  ['admissionNo', 'Adm. no'], ['dob', 'DOB'], ['bloodGroup', 'Blood group'], ['fatherName', 'Father'], ['motherName', 'Mother'],
  ['fatherMobile', "Father's mobile"], ['motherMobile', "Mother's mobile"], ['mobile', 'Mobile'], ['address', 'Address'], ['year', 'Year'],
  ['studentType', 'Hosteller / Day scholar'],
];
export const FIELD_LABEL = { ...Object.fromEntries(CARD_FIELDS), class: 'Class', fatherMobile: 'Father mob.', motherMobile: 'Mother mob.' };
/** The detail rows of a card (the type badge is drawn separately). */
export const rowFields = (fields) => fields.filter((k) => k !== 'studentType');

/** The value of a field for one student. */
export function fieldValue(s, k) {
  switch (k) {
    case 'class': return [s.className, s.sectionName].filter(Boolean).join(' - ');
    case 'className': return s.className ?? '';
    case 'section': return s.sectionName ?? '';
    case 'rollNo': return s.rollNo != null ? String(s.rollNo) : '';
    case 'rollCode': return s.rollCode ?? '';
    case 'fatherMobile': return s.fatherMobileNo ?? '';
    case 'motherMobile': return s.motherMobileNo ?? '';
    case 'studentType': return s.studentType === 'Hosteller' ? 'Hosteller' : 'Day Scholar';
    case 'admissionNo': return s.admissionNo ?? '';
    case 'dob': return fmtDate(s.dob);
    case 'bloodGroup': return s.bloodGroup ?? '';
    case 'fatherName': return s.fatherName ?? '';
    case 'motherName': return s.motherName ?? '';
    case 'mobile': return s.mobileNo ?? '';
    case 'address': return (s.address ?? '').replace(/\s+/g, ' ');
    case 'year': return s.yearName ?? '';
    default: return '';
  }
}

const MM = 72 / 25.4;
const hex = (h, rgb) => { const n = parseInt(String(h).replace('#', ''), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const lighten = (h, rgb, k = 0.86) => { const n = parseInt(String(h).replace('#', ''), 16); const c = (v) => (v + (255 - v) * k) / 255; return rgb(c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)); };

function fit(font, text, size, maxW, min = 5) {
  let s = size; const t = String(text ?? '');
  while (s > min && font.widthOfTextAtSize(t, s) > maxW) s -= 0.25;
  if (font.widthOfTextAtSize(t, s) <= maxW) return { t, s };
  let cut = t;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, s) > maxW) cut = cut.slice(0, -1);
  return { t: `${cut}…`, s };
}
function wrap(font, text, size, maxW, maxLines) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean); const lines = []; let line = '';
  for (const w of words) {
    const tryL = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(tryL, size) <= maxW) line = tryL; else { if (line) lines.push(line); line = w; }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

async function embedImage(doc, bytes, type) {
  if (!bytes) return null;
  try { return /png/.test(type) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes); } catch { return null; }
}
const dataUrlBytes = (u) => (u && /^data:image\/(png|jpe?g);base64,/.test(u) ? { bytes: Uint8Array.from(atob(u.split(',')[1]), (c) => c.charCodeAt(0)), type: u.slice(5, u.indexOf(';')) } : null);

/**
 * students: rows of /api/id-cards/{csa}; photos: Map studentId -> { bytes, type }; school: { schoolName, address, phone, logoData }.
 */
export async function buildIdCardsPdf({ template: t, students, photos, school }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`ID cards - ${school.schoolName}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const P = hex(t.primaryColor, rgb); const A = hex(t.accentColor, rgb); const soft = lighten(t.primaryColor, rgb, 0.9);
  const white = rgb(1, 1, 1); const ink = rgb(0.1, 0.11, 0.14); const grey = rgb(0.42, 0.45, 0.5);
  const lg = dataUrlBytes(school.logoData);
  const logo = lg ? await embedImage(doc, lg.bytes, lg.type) : null;
  const imgs = new Map();
  for (const [id, ph] of photos) { const im = await embedImage(doc, ph.bytes, ph.type); if (im) imgs.set(id, im); }

  const portrait = t.orientation !== 'Landscape';
  const cw = (portrait ? 54 : 85.6) * MM; const ch = (portrait ? 85.6 : 54) * MM;
  const cols = portrait ? 3 : 2; const rows = portrait ? 3 : 5; const per = cols * rows;
  const PW = 595.28; const PH = 841.89; const gap = 4 * MM;
  const ox = (PW - cols * cw - (cols - 1) * gap) / 2; const oy = (PH - rows * ch - (rows - 1) * gap) / 2;
  const fields = String(t.fields ?? '').split(',').map((x) => x.trim()).filter(Boolean);

  const cut = (page, x, y) => {
    const L = 3 * MM; const c = rgb(0.75, 0.77, 0.8);
    [[x, y], [x + cw, y], [x, y + ch], [x + cw, y + ch]].forEach(([px, py]) => {
      page.drawLine({ start: { x: px - L, y: py }, end: { x: px - 1, y: py }, thickness: 0.3, color: c });
      page.drawLine({ start: { x: px + 1, y: py }, end: { x: px + L, y: py }, thickness: 0.3, color: c });
      page.drawLine({ start: { x: px, y: py - L }, end: { x: px, y: py - 1 }, thickness: 0.3, color: c });
      page.drawLine({ start: { x: px, y: py + 1 }, end: { x: px, y: py + L }, thickness: 0.3, color: c });
    });
  };

  function header(page, x, y, h) {
    page.drawRectangle({ x, y: y + ch - h, width: cw, height: h, color: P });
    page.drawRectangle({ x, y: y + ch - h - 2, width: cw, height: 2, color: A });
    let tx = x + 5; const ls = h - 10;
    if (logo) { const s = ls / Math.max(logo.width, logo.height); page.drawImage(logo, { x: x + 5, y: y + ch - h + (h - logo.height * s) / 2, width: logo.width * s, height: logo.height * s }); tx = x + 8 + ls; }
    const nameW = cw - (tx - x) - 5;
    const lines = wrap(bold, String(school.schoolName ?? '').toUpperCase(), 7.2, nameW, 2);
    const ty = y + ch - 11;
    lines.forEach((l, i) => { const f = fit(bold, l, 7.2, nameW); page.drawText(f.t, { x: tx, y: ty - i * 8.4, size: f.s, font: bold, color: white }); });
    if (school.address) { const f = fit(font, school.address.replace(/\s+/g, ' '), 4.6, nameW, 3.6); page.drawText(f.t, { x: tx, y: ty - lines.length * 8.4 - 0.5, size: f.s, font, color: white }); }
  }

  function photoBox(page, s, x, y, w, h) {
    page.drawRectangle({ x: x - 1.2, y: y - 1.2, width: w + 2.4, height: h + 2.4, color: A });
    page.drawRectangle({ x, y, width: w, height: h, color: soft });
    const im = imgs.get(s.studentId);
    if (im) {
      // photos are centre-cropped to the box shape before embedding (see IdCards.jsx), so fit-inside fills the box
      const fs = Math.min(w / im.width, h / im.height); const fw = im.width * fs; const fh = im.height * fs;
      page.drawImage(im, { x: x + (w - fw) / 2, y: y + (h - fh) / 2, width: fw, height: fh });
    } else {
      const ini = String(s.studentName ?? '?').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
      page.drawText(ini, { x: x + w / 2 - bold.widthOfTextAtSize(ini, 16) / 2, y: y + h / 2 - 6, size: 16, font: bold, color: P });
    }
  }

  function footer(page, x, y) {
    page.drawRectangle({ x, y, width: cw, height: 11, color: P });
    if (t.validityText) { const f = fit(font, t.validityText, 5.2, cw / 2 - 6); page.drawText(f.t, { x: x + 5, y: y + 3.6, size: f.s, font, color: white }); }
    if (t.signatureLabel) {
      const f = fit(bold, t.signatureLabel, 5.2, cw / 2 - 6);
      page.drawText(f.t, { x: x + cw - 5 - bold.widthOfTextAtSize(f.t, f.s), y: y + 3.6, size: f.s, font: bold, color: white });
      page.drawLine({ start: { x: x + cw - 46, y: y + 18 }, end: { x: x + cw - 6, y: y + 18 }, thickness: 0.4, color: grey });
    }
  }

  // the student's category under the name, when the template chooses it (never colour alone: the word is on it)
  function typeBadge(page, s, cx, by, align = 'center') {
    const label = s.studentType === 'Hosteller' ? 'HOSTELLER' : 'DAY SCHOLAR';
    const col = s.studentType === 'Hosteller' ? rgb(0.486, 0.227, 0.929) : rgb(0.051, 0.580, 0.533);
    const w = bold.widthOfTextAtSize(label, 5.4) + 10;
    const bx = align === 'center' ? cx - w / 2 : cx;
    page.drawRectangle({ x: bx, y: by - 2.4, width: w, height: 8, color: col });
    page.drawText(label, { x: bx + 5, y: by, size: 5.4, font: bold, color: white });
  }

  function front(page, s, x, y) {
    page.drawRectangle({ x, y, width: cw, height: ch, color: white, borderColor: rgb(0.85, 0.87, 0.9), borderWidth: 0.4 });
    const hh = portrait ? 30 : 26;
    header(page, x, y, hh);
    // title pill
    const title = String(t.titleText ?? 'STUDENT IDENTITY CARD').toUpperCase();
    const tf = fit(bold, title, 5.6, cw - 16);
    const tw = bold.widthOfTextAtSize(tf.t, tf.s) + 10;
    const rows2 = rowFields(fields).map((k) => [FIELD_LABEL[k] ?? k, fieldValue(s, k)]).filter(([, v]) => v);
    const badge = fields.includes('studentType');
    if (portrait) {
      const py = y + ch - hh - 13;
      page.drawRectangle({ x: x + (cw - tw) / 2, y: py - 2.5, width: tw, height: 8.5, color: A });
      page.drawText(tf.t, { x: x + (cw - tw) / 2 + 5, y: py, size: tf.s, font: bold, color: white });
      const pw = 46; const ph = 54; const px = x + (cw - pw) / 2; const pyy = py - 6 - ph;
      photoBox(page, s, px, pyy, pw, ph);
      const nf = fit(bold, s.studentName, 8.2, cw - 10);
      page.drawText(nf.t, { x: x + (cw - bold.widthOfTextAtSize(nf.t, nf.s)) / 2, y: pyy - 11, size: nf.s, font: bold, color: P });
      if (badge) typeBadge(page, s, x + cw / 2, pyy - 21);
      let ly = badge ? pyy - 30 : pyy - 21; const lx = x + 7; const vx = x + 34;
      rows2.forEach(([l, v]) => {
        if (ly < y + 24) return;
        page.drawText(l, { x: lx, y: ly, size: 5.3, font, color: grey });
        const vf = fit(bold, v, 5.6, cw - (vx - x) - 5, 4.2);
        page.drawText(vf.t, { x: vx, y: ly, size: vf.s, font: bold, color: ink });
        ly -= 7.2;
      });
    } else {
      const py = y + ch - hh - 10;
      page.drawRectangle({ x: x + cw - tw - 5, y: py - 2.5, width: tw, height: 8.5, color: A });
      page.drawText(tf.t, { x: x + cw - tw, y: py, size: tf.s, font: bold, color: white });
      const pw = 44; const ph = 52; const px = x + 6; const pyy = y + 15;
      photoBox(page, s, px, pyy, pw, ph);
      const lx = px + pw + 7; const maxW = cw - (lx - x) - 5;
      const nf = fit(bold, s.studentName, 8.4, maxW);
      page.drawText(nf.t, { x: lx, y: py - 10, size: nf.s, font: bold, color: P });
      if (badge) typeBadge(page, s, lx, py - 19, 'left');
      let ly = badge ? py - 28 : py - 19; const vx = lx + 27;
      rows2.forEach(([l, v]) => {
        if (ly < y + 14) return;
        page.drawText(l, { x: lx, y: ly, size: 5.1, font, color: grey });
        const vf = fit(bold, v, 5.4, cw - (vx - x) - 5, 4.2);
        page.drawText(vf.t, { x: vx, y: ly, size: vf.s, font: bold, color: ink });
        ly -= 6.6;
      });
    }
    footer(page, x, y);
  }

  function back(page, s, x, y) {
    page.drawRectangle({ x, y, width: cw, height: ch, color: white, borderColor: rgb(0.85, 0.87, 0.9), borderWidth: 0.4 });
    page.drawRectangle({ x, y: y + ch - 6, width: cw, height: 6, color: P });
    page.drawRectangle({ x, y, width: cw, height: 6, color: P });
    let ly = y + ch - 18; const mw = cw - 12;
    page.drawText('If found, please return to:', { x: x + 6, y: ly, size: 5.6, font, color: grey }); ly -= 9;
    wrap(bold, school.schoolName, 7, mw, 2).forEach((l) => { page.drawText(l, { x: x + 6, y: ly, size: 7, font: bold, color: P }); ly -= 8.5; });
    if (school.address) wrap(font, school.address.replace(/\s+/g, ' '), 5.6, mw, 3).forEach((l) => { page.drawText(l, { x: x + 6, y: ly, size: 5.6, font, color: ink }); ly -= 7; });
    if (school.phone) { page.drawText(`Phone: ${school.phone}`, { x: x + 6, y: ly, size: 5.6, font, color: ink }); ly -= 9; }
    ly -= 3;
    String(t.backText ?? '').split(/\r?\n/).filter((l) => l.trim()).forEach((para) => {
      wrap(font, para.replace(/^\s*[-*•]\s*/, '• '), 5.4, mw, 4).forEach((l) => { if (ly > y + 12) { page.drawText(l, { x: x + 6, y: ly, size: 5.4, font, color: ink }); ly -= 6.8; } });
    });
    const em = [s.fatherName && `Parent: ${s.fatherName}`, s.mobileNo && `Mobile: ${s.mobileNo}`].filter(Boolean).join('   ');
    if (em) { const f = fit(bold, em, 5.6, mw); page.drawText(f.t, { x: x + 6, y: y + 10, size: f.s, font: bold, color: ink }); }
  }

  for (let i = 0; i < students.length; i += per) {
    const chunk = students.slice(i, i + per);
    const page = doc.addPage([PW, PH]);
    chunk.forEach((s, j) => {
      const c = j % cols; const r = Math.floor(j / cols);
      const x = ox + c * (cw + gap); const y = PH - oy - (r + 1) * ch - r * gap;
      front(page, s, x, y); cut(page, x, y);
    });
    if (t.printBack) {
      const bp = doc.addPage([PW, PH]);
      chunk.forEach((s, j) => {
        const c = cols - 1 - (j % cols); const r = Math.floor(j / cols);
        const x = ox + c * (cw + gap); const y = PH - oy - (r + 1) * ch - r * gap;
        back(bp, s, x, y); cut(bp, x, y);
      });
    }
  }
  return doc.save();
}
