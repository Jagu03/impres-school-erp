/*
 * Joining letter as a PDF (pdf-lib): school letterhead (logo, name, address), reference and date, the template's
 * subject and body with {{Placeholders}} filled, **bold** text, terms as a numbered list, and the signatory block.
 * The Joining Letter designer (pages/JoiningLetterDesigner.jsx) saves a design with the template (DesignJson):
 * paper A3 / A4 / A5, font names, text size, line spacing, alignment, colour, border and the order of the blocks.
 * A template without a design prints exactly as before (A4, Helvetica, left letterhead).
 */
import { fmtDate } from '../format.js';
import { applyPaper, embedFamily } from './pdfFonts.js';

export const PLACEHOLDERS = ['StaffName', 'StaffCode', 'Designation', 'Department', 'SchoolName', 'DateOfJoining', 'ReportingTo',
  'MonthlySalary', 'PayScale', 'ProbationMonths', 'LetterDate'];

/** Friendly names the designer inserts ({{staff_name}} ...) and the values they stand for. */
export const ALIASES = {
  staff_name: 'StaffName', employee_id: 'StaffCode', designation: 'Designation', department: 'Department', joining_date: 'DateOfJoining',
  institution_name: 'SchoolName', salary: 'MonthlySalary', address: 'Address',
};

// the template writes the currency ("Rs. {{MonthlySalary}}"), so the value is the amount only
const money = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const oneLine = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ', ').replace(/\s+/g, ' ').replace(/,\s*,/g, ',').trim();

/** The values for one staff member (extra = { letterDate, refNo, monthlySalary, payScale, probationMonths, reportingTo }). */
export function letterValues(profile, schoolName, extra) {
  return {
    StaffName: profile.staffName, StaffCode: profile.staffCode ?? '', Designation: profile.designation ?? '', Department: profile.department ?? '',
    SchoolName: schoolName, DateOfJoining: fmtDate(profile.dateOfJoining), ReportingTo: extra.reportingTo || profile.reportingTo || 'the Principal',
    MonthlySalary: money(extra.monthlySalary ?? profile.monthlySalary), PayScale: extra.payScale || profile.payScale || '',
    ProbationMonths: String(extra.probationMonths ?? 6), LetterDate: fmtDate(extra.letterDate),
    Address: oneLine(profile.address || [profile.permanentAddress, profile.city, profile.stateName, profile.pincode].filter(Boolean).join(', ')),
  };
}

/** The value for {{key}}: exact name, a friendly alias ({{staff_name}}) or any capitalisation; undefined when unknown. */
export function valueOf(values, key) {
  if (key in values) return values[key];
  const a = ALIASES[key.toLowerCase()];
  if (a && a in values) return values[a];
  const k = Object.keys(values).find((x) => x.toLowerCase() === key.toLowerCase().replace(/_/g, ''));
  return k === undefined ? undefined : values[k];
}

/** Fills {{Placeholders}}; brackets left empty by a blank value, e.g. "()", are dropped. */
export const fill = (text, values) => String(text ?? '')
  .replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => { const v = valueOf(values, k); return v === undefined ? m : v; })
  .replace(/\s*\(\s*\)/g, '');

/** Splits "a **b** c" into runs [{ t, b }]. */
function runs(line) {
  const out = []; let bold = false;
  String(line).split('**').forEach((part) => { if (part) out.push({ t: part, b: bold }); bold = !bold; });
  return out;
}

export const LETTER_BLOCKS = {
  letterhead: 'School letterhead', refDate: 'Reference and date', to: 'To (staff details)', subject: 'Subject',
  body: 'Letter text', terms: 'Terms and conditions', signature: 'Signature', acceptance: 'Acceptance by the staff member',
};
/** The standard look: the letter as it printed before the designer existed. */
export const LETTER_DEFAULT = {
  paper: 'A4', font: 'sans', headFont: '', accent: '#1c4099', bodySize: 10.5, lineGap: 1.42, align: 'left',
  headAlign: 'left', border: 'none', toAddress: false, pageNumbers: true,
  blocks: Object.keys(LETTER_BLOCKS), hidden: [],
};
/** A saved design (JSON text or object) with defaults filled in. */
export function letterDesign(raw) {
  let d = raw;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  const x = { ...LETTER_DEFAULT, ...(d && typeof d === 'object' ? d : {}) };
  const known = Object.keys(LETTER_BLOCKS);
  x.blocks = [...(Array.isArray(x.blocks) ? x.blocks : []).filter((b) => known.includes(b)), ...known.filter((b) => !(x.blocks ?? []).includes(b))];
  x.hidden = (Array.isArray(x.hidden) ? x.hidden : []).filter((b) => known.includes(b));
  x.bodySize = Math.min(16, Math.max(8, Number(x.bodySize) || 10.5));
  x.lineGap = Math.min(2.4, Math.max(1.1, Number(x.lineGap) || 1.42));
  return x;
}
const hexRgb = (h, rgb) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? '')); const n = m ? parseInt(m[1], 16) : 0x1c4099; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

export async function buildJoiningLetterPdf({ template, values, letterhead, refNo }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const d = letterDesign(template.designJson ?? template.design);
  const doc = await PDFDocument.create();
  doc.setTitle(`Joining letter - ${values.StaffName}`);
  // Helvetica (the standard font): PDF viewers render it with Arial, whose widths match exactly, so mixed bold / regular runs line up
  const { font, bold } = await embedFamily(doc, d.font, StandardFonts);
  const headBold = d.headFont && d.headFont !== d.font ? (await embedFamily(doc, d.headFont, StandardFonts)).bold : bold;
  // a font without a letter prints "?" for it instead of failing
  const okWith = (f) => (s) => [...String(s ?? '')].map((ch) => { try { f.encodeText(ch); return ch; } catch { return '?'; } }).join('');
  const ok = okWith(font); const okB = okWith(bold); const okH = okWith(headBold);
  const W = 595.28; const H = 841.89; const M = 56; const maxW = W - 2 * M;
  const blue = hexRgb(d.accent, rgb); const grey = rgb(0.38, 0.4, 0.46); const ink = rgb(0.08, 0.09, 0.12);
  const frame = (p) => {
    if (d.border === 'single') p.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: blue, borderWidth: 1.5 });
    if (d.border === 'double') { p.drawRectangle({ x: 22, y: 22, width: W - 44, height: H - 44, borderColor: blue, borderWidth: 2.5 }); p.drawRectangle({ x: 28, y: 28, width: W - 56, height: H - 56, borderColor: blue, borderWidth: 0.7 }); }
  };
  const newPage = () => { const p = doc.addPage([W, H]); frame(p); return p; };
  let page = newPage();
  let y = H - 48;
  const on = (b) => !d.hidden.includes(b);

  async function head() {
    let textX = M;
    const centred = d.headAlign === 'center';
    const logo = letterhead?.logoData;
    let img = null;
    if (logo && /^data:image\/(png|jpe?g);base64,/.test(logo)) {
      try {
        const bytes = Uint8Array.from(atob(logo.split(',')[1]), (c) => c.charCodeAt(0));
        img = logo.includes('image/png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      } catch { img = null; /* leave the logo out */ }
    }
    const name = okH(String(letterhead.schoolName ?? '').toUpperCase().slice(0, 60));
    const sub = [letterhead.address, [letterhead.phone, letterhead.email, letterhead.website].filter(Boolean).join('  |  ')].filter(Boolean).map((t) => ok(String(t).replace(/\s+/g, ' ').slice(0, 100)));
    if (centred) {
      if (img) { const s = 52 / Math.max(img.width, img.height); page.drawImage(img, { x: (W - img.width * s) / 2, y: y - img.height * s, width: img.width * s, height: img.height * s }); y -= img.height * s + 8; }
      let z = 17; while (z > 10 && headBold.widthOfTextAtSize(name, z) > maxW) z -= 0.5;
      page.drawText(name, { x: (W - headBold.widthOfTextAtSize(name, z)) / 2, y: y - 14, size: z, font: headBold, color: blue });
      y -= 18;
      sub.forEach((t) => { let s = 9.5; while (s > 7 && font.widthOfTextAtSize(t, s) > maxW) s -= 0.25; y -= 12; page.drawText(t, { x: (W - font.widthOfTextAtSize(t, s)) / 2, y, size: s, font, color: grey }); });
      y -= 10;
    } else {
      if (img) { const s = 56 / Math.max(img.width, img.height); page.drawImage(img, { x: M, y: y - 52, width: img.width * s, height: img.height * s }); textX = M + 68; }
      page.drawText(name, { x: textX, y: y - 16, size: 17, font: headBold, color: blue });
      sub.forEach((t, i) => page.drawText(t, { x: textX, y: y - 32 - i * 12, size: 9.5, font, color: grey }));
      y -= 66;
    }
    page.drawRectangle({ x: M, y, width: maxW, height: 1.6, color: blue });
    y -= 26;
  }

  const ensure = (h) => { if (y - h < 70) { page = newPage(); y = H - 60; } };
  /** Draws a paragraph with word wrap, bold runs and the design's alignment. */
  function para(text, { size = d.bodySize, gap = 6, indent = 0, lead = null, align = d.align } = {}) {
    const lh = size * d.lineGap;
    // a space is a little wider than the font says, so words stay apart whatever font the viewer substitutes
    const adv = (w, f) => f.widthOfTextAtSize(w.t, size) + (/^\s+$/.test(w.t) ? size * 0.12 : 0);
    const words = [];
    runs(text).forEach((r) => r.t.split(/(\s+)/).forEach((w) => { if (w) words.push({ t: r.b ? okB(w) : ok(w), b: r.b }); }));
    let line = []; let lw = 0; const width = maxW - indent; let first = true;
    const flush = (last) => {
      ensure(lh);
      let x = M + indent; let extra = 0;
      const spaces = line.filter((w) => /^\s+$/.test(w.t)).length;
      if (align === 'justify' && !last && spaces) extra = (width - lw) / spaces;
      else if (align === 'center') x += (width - lw) / 2;
      else if (align === 'right') x += width - lw;
      if (lead && first) { page.drawText(lead, { x: M + indent - 16, y, size, font, color: ink }); }
      first = false;
      // each word at its exact position (viewers substitute fonts whose widths differ slightly, so long runs would drift)
      line.forEach((w) => { const f = w.b ? bold : font; if (!/^\s+$/.test(w.t)) page.drawText(w.t, { x, y, size, font: f, color: ink }); x += adv(w, f) + (/^\s+$/.test(w.t) ? extra : 0); });
      y -= lh; line = []; lw = 0;
    };
    words.forEach((w) => {
      const f = w.b ? bold : font; const ww = adv(w, f);
      if (/^\s+$/.test(w.t) && !line.length) return;
      if (lw + ww > width && line.length) {
        while (line.length && /^\s+$/.test(line[line.length - 1].t)) { lw -= adv(line[line.length - 1], font); line.pop(); }
        flush(false); if (/^\s+$/.test(w.t)) return;
      }
      line.push(w); lw += ww;
    });
    if (line.length) flush(true);
    y -= gap;
  }

  for (const b of d.blocks) {
    if (!on(b)) continue;
    if (b === 'letterhead') await head();
    else if (b === 'refDate') {
      ensure(30);
      page.drawText(ok(`Ref: ${refNo || '—'}`), { x: M, y, size: 11, font, color: ink });
      const dt = ok(`Date: ${values.LetterDate}`);
      page.drawText(dt, { x: W - M - font.widthOfTextAtSize(dt, 11), y, size: 11, font, color: ink });
      y -= 30;
    } else if (b === 'to') {
      ['To,', `**${values.StaffName}**`, values.Designation, values.StaffCode ? `Staff code: ${values.StaffCode}` : '', d.toAddress ? values.Address : '']
        .filter(Boolean).forEach((l) => para(l, { gap: 0, align: 'left', size: 10.5 }));
      y -= 12;
    } else if (b === 'subject') {
      para(`**Subject: ${fill(template.subject, values)}**`, { gap: 12, align: 'left' });
    } else if (b === 'body') {
      String(fill(template.body, values)).split(/\r?\n/).forEach((l) => { if (l.trim()) para(l.trim(), { gap: 6 }); else y -= 6; });
    } else if (b === 'terms') {
      const terms = String(fill(template.terms ?? '', values)).split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
      if (terms.length) {
        y -= 6; ensure(40);
        para('**Terms and conditions**', { gap: 4, align: 'left' });
        terms.forEach((t, i) => para(t, { indent: 20, gap: 3, size: d.bodySize - 0.5, lead: `${i + 1}.` }));
      }
    } else if (b === 'signature') {
      y -= 18; ensure(120);
      para(`For **${values.SchoolName}**`, { gap: 34, align: 'left' });
      para(`**${template.signatoryName || ''}**`.replace('****', ''), { gap: 0, align: 'left' });
      para(template.signatoryTitle || 'Principal', { gap: 26, align: 'left' });
    } else if (b === 'acceptance') {
      ensure(70);
      page.drawRectangle({ x: M, y: y + 4, width: maxW, height: 0.6, color: grey });
      y -= 12;
      para('**Acceptance:** I accept the appointment on the terms and conditions stated above.', { size: 10.5, gap: 26, align: 'left' });
      page.drawText('Signature of the staff member: ____________________', { x: M, y, size: 10.5, font, color: ink });
      page.drawText('Date: ____________', { x: W - M - 120, y, size: 10.5, font, color: ink });
      y -= 20;
    }
  }

  // footer page numbers
  const pages = doc.getPages();
  if (d.pageNumbers) pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}`, { x: W / 2 - 24, y: 30, size: 8.5, font, color: grey }));
  applyPaper(doc, d.paper);   // drawn on A4, scaled to A3 / A5
  return doc.save();
}
export function downloadBytes(bytes, name, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Bonafide / Conduct / Study certificate (A4, letterhead, framed) from a row of /api/certificates. */
export async function buildCertificatePdf({ c, letterhead }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`${c.certificateType} certificate - ${c.studentName}`);
  const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28; const H = 841.89; const M = 60; const blue = rgb(0.11, 0.25, 0.6); const ink = rgb(0.08, 0.09, 0.12); const grey = rgb(0.38, 0.4, 0.46);
  const ok = (s) => [...String(s ?? '')].map((ch) => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');   // the standard font has Latin letters only
  const page = doc.addPage([W, H]);
  page.drawRectangle({ x: 28, y: 28, width: W - 56, height: H - 56, borderColor: blue, borderWidth: 2 });
  page.drawRectangle({ x: 33, y: 33, width: W - 66, height: H - 66, borderColor: blue, borderWidth: 0.6 });
  let y = H - 90;
  const center = (s, size, f, color) => { let z = size; const v = ok(s); while (z > 7 && f.widthOfTextAtSize(v, z) > W - 2 * M) z -= 0.5; page.drawText(v, { x: (W - f.widthOfTextAtSize(v, z)) / 2, y, size: z, font: f, color }); };
  const logo = letterhead?.logoData;
  if (logo && /^data:image\/(png|jpe?g);base64,/.test(logo)) {
    try { const b = Uint8Array.from(atob(logo.split(',')[1]), (ch) => ch.charCodeAt(0)); const im = logo.includes('image/png') ? await doc.embedPng(b) : await doc.embedJpg(b); const s = 60 / Math.max(im.width, im.height); page.drawImage(im, { x: (W - im.width * s) / 2, y: y - 8, width: im.width * s, height: im.height * s }); y -= 32; } catch { /* no logo */ }
  }
  center(String(letterhead.schoolName ?? '').toUpperCase(), 20, bold, blue); y -= 18;
  [letterhead.address, [letterhead.phone, letterhead.email].filter(Boolean).join('  |  ')].filter(Boolean).forEach((s) => { center(String(s).replace(/\s+/g, ' '), 9.5, font, grey); y -= 14; });
  y -= 8; page.drawRectangle({ x: M, y, width: W - 2 * M, height: 1.4, color: blue }); y -= 30;
  page.drawText(ok(`No: ${c.certificateNo}`), { x: M, y, size: 11, font, color: ink });
  const dt = `Date: ${fmtDate(c.issueDate)}`; page.drawText(dt, { x: W - M - font.widthOfTextAtSize(dt, 11), y, size: 11, font, color: ink });
  y -= 60; center(`${c.certificateType.toUpperCase()} CERTIFICATE`, 18, bold, ink); y -= 50;
  const child = c.gender === 'Female' ? 'daughter' : c.gender === 'Male' ? 'son' : 'child';
  const ref = c.gender === 'Female' ? ['She', 'Her'] : c.gender === 'Male' ? ['He', 'His'] : ['The student', 'The student\'s'];
  const who = `**${c.studentName}**${c.parentName ? `, ${child} of **${c.parentName}**,` : ''} (Admission No. **${c.admissionNo}**${c.dob ? `, date of birth **${fmtDate(c.dob)}**` : ''})`;
  const body = { Bonafide: `This is to certify that ${who} is a bonafide student of this school, studying in **${c.className}** during the academic year **${c.yearName}**.`,
    Study: `This is to certify that ${who} is on the rolls of this school in **${c.className}** for the academic year **${c.yearName}**.`,
    Conduct: `This is to certify that ${who} studied in **${c.className}** of this school during the academic year **${c.yearName}**. ${ref[1]} conduct and character during this period were **${c.conduct}**.` }[c.certificateType];
  const para = (text, size = 13) => {
    const words = []; runs(ok(text)).forEach((r) => r.t.split(/(\s+)/).forEach((w) => { if (w) words.push({ t: w, b: r.b }); }));
    const adv = (w) => (w.b ? bold : font).widthOfTextAtSize(w.t, size) + (/^\s+$/.test(w.t) ? size * 0.12 : 0);
    let line = []; let lw = 0;
    const out = () => { let x = M; line.forEach((w) => { if (w.t.trim()) page.drawText(w.t, { x, y, size, font: w.b ? bold : font, color: ink }); x += adv(w); }); y -= size * 1.9; line = []; lw = 0; };
    words.forEach((w) => { const a = adv(w); const sp = /^\s+$/.test(w.t); if (sp && !line.length) return; if (lw + a > W - 2 * M && line.length) { out(); if (sp) return; } line.push(w); lw += a; });
    if (line.length) out();
  };
  para(body); y -= 10; para(`This certificate is issued on request for the purpose of **${c.purpose}**.`);
  y = Math.min(y - 70, 230);
  page.drawText('School seal', { x: M, y, size: 11, font, color: grey });
  page.drawText('Principal', { x: W - M - bold.widthOfTextAtSize('Principal', 12), y, size: 12, font: bold, color: ink });
  return doc.save();
}
