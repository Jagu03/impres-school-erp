/*
 * Joining letter as an A4 PDF (pdf-lib): school letterhead (logo, name, address), reference and date, the template's
 * subject and body with {{Placeholders}} filled, **bold** text, terms as a numbered list, and the signatory block.
 */
import { fmtDate } from '../format.js';

export const PLACEHOLDERS = ['StaffName', 'StaffCode', 'Designation', 'Department', 'SchoolName', 'DateOfJoining', 'ReportingTo',
  'MonthlySalary', 'PayScale', 'ProbationMonths', 'LetterDate'];

// the template writes the currency ("Rs. {{MonthlySalary}}"), so the value is the amount only
const money = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

/** The values for one staff member (extra = { letterDate, refNo, monthlySalary, payScale, probationMonths, reportingTo }). */
export function letterValues(profile, schoolName, extra) {
  return {
    StaffName: profile.staffName, StaffCode: profile.staffCode ?? '', Designation: profile.designation ?? '', Department: profile.department ?? '',
    SchoolName: schoolName, DateOfJoining: fmtDate(profile.dateOfJoining), ReportingTo: extra.reportingTo || profile.reportingTo || 'the Principal',
    MonthlySalary: money(extra.monthlySalary ?? profile.monthlySalary), PayScale: extra.payScale || profile.payScale || '',
    ProbationMonths: String(extra.probationMonths ?? 6), LetterDate: fmtDate(extra.letterDate),
  };
}

/** Fills {{Placeholders}}; brackets left empty by a blank value, e.g. "()", are dropped. */
export const fill = (text, values) => String(text ?? '')
  .replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in values ? values[k] : m))
  .replace(/\s*\(\s*\)/g, '');

/** Splits "a **b** c" into runs [{ t, b }]. */
function runs(line) {
  const out = []; let bold = false;
  String(line).split('**').forEach((part) => { if (part) out.push({ t: part, b: bold }); bold = !bold; });
  return out;
}

export async function buildJoiningLetterPdf({ template, values, letterhead, refNo }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`Joining letter - ${values.StaffName}`);
  // Helvetica: PDF viewers render it with Arial, whose widths match exactly, so mixed bold / regular runs line up
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28; const H = 841.89; const M = 56; const maxW = W - 2 * M;
  const blue = rgb(0.11, 0.25, 0.6); const grey = rgb(0.38, 0.4, 0.46); const ink = rgb(0.08, 0.09, 0.12);
  let page = doc.addPage([W, H]);
  let y = H - 48;

  async function head() {
    let textX = M;
    const logo = letterhead?.logoData;
    if (logo && /^data:image\/(png|jpe?g);base64,/.test(logo)) {
      try {
        const bytes = Uint8Array.from(atob(logo.split(',')[1]), (c) => c.charCodeAt(0));
        const img = logo.includes('image/png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const s = 56 / Math.max(img.width, img.height);
        page.drawImage(img, { x: M, y: y - 52, width: img.width * s, height: img.height * s });
        textX = M + 68;
      } catch { /* leave the logo out */ }
    }
    page.drawText(String(letterhead.schoolName ?? '').toUpperCase().slice(0, 60), { x: textX, y: y - 16, size: 17, font: bold, color: blue });
    const sub = [letterhead.address, [letterhead.phone, letterhead.email, letterhead.website].filter(Boolean).join('  |  ')].filter(Boolean);
    sub.forEach((t, i) => page.drawText(String(t).replace(/\s+/g, ' ').slice(0, 100), { x: textX, y: y - 32 - i * 12, size: 9.5, font, color: grey }));
    y -= 66;
    page.drawRectangle({ x: M, y, width: maxW, height: 1.6, color: blue });
    y -= 26;
  }
  await head();

  const ensure = (h) => { if (y - h < 70) { page = doc.addPage([W, H]); y = H - 60; } };
  /** Draws a paragraph with word wrap and bold runs. */
  function para(text, { size = 10.5, gap = 6, indent = 0, lead = null } = {}) {
    const lh = size * 1.42;
    // a space is a little wider than the font says, so words stay apart whatever font the viewer substitutes
    const adv = (w, f) => f.widthOfTextAtSize(w.t, size) + (/^\s+$/.test(w.t) ? size * 0.12 : 0);
    const words = [];
    runs(text).forEach((r) => r.t.split(/(\s+)/).forEach((w) => { if (w) words.push({ t: w, b: r.b }); }));
    let line = []; let lw = 0; const width = maxW - indent;
    const flush = (last) => {
      ensure(lh);
      let x = M + indent;
      if (lead && !flush.done) { page.drawText(lead, { x: M + indent - 16, y, size, font, color: ink }); flush.done = true; }
      // each word at its exact position (viewers substitute fonts whose widths differ slightly, so long runs would drift)
      line.forEach((w) => { const f = w.b ? bold : font; if (!/^\s+$/.test(w.t)) page.drawText(w.t, { x, y, size, font: f, color: ink }); x += adv(w, f); });
      void last;
      y -= lh; line = []; lw = 0;
    };
    words.forEach((w) => {
      const f = w.b ? bold : font; const ww = adv(w, f);
      if (/^\s+$/.test(w.t) && !line.length) return;
      if (lw + ww > width && line.length) { while (line.length && /^\s+$/.test(line[line.length - 1].t)) line.pop(); flush(false); if (/^\s+$/.test(w.t)) return; }
      line.push(w); lw += ww;
    });
    if (line.length) flush(true);
    y -= gap;
  }

  // ref + date
  page.drawText(`Ref: ${refNo || '—'}`, { x: M, y, size: 11, font, color: ink });
  const dt = `Date: ${values.LetterDate}`;
  page.drawText(dt, { x: W - M - font.widthOfTextAtSize(dt, 11), y, size: 11, font, color: ink });
  y -= 30;
  // to
  ['To,', `**${values.StaffName}**`, values.Designation, values.StaffCode ? `Staff code: ${values.StaffCode}` : ''].filter(Boolean).forEach((l) => para(l, { gap: 0 }));
  y -= 12;
  para(`**Subject: ${fill(template.subject, values)}**`, { gap: 12 });

  String(fill(template.body, values)).split(/\r?\n/).forEach((l) => { if (l.trim()) para(l.trim(), { gap: 6 }); else y -= 6; });

  const terms = String(fill(template.terms ?? '', values)).split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
  if (terms.length) {
    y -= 6; ensure(40);
    para('**Terms and conditions**', { gap: 4 });
    terms.forEach((t, i) => para(t, { indent: 20, gap: 3, size: 10, lead: `${i + 1}.` }));
  }

  y -= 18; ensure(120);
  para(`For **${values.SchoolName}**`, { gap: 34 });
  para(`**${template.signatoryName || ''}**`.replace('****', ''), { gap: 0 });
  para(template.signatoryTitle || 'Principal', { gap: 26 });

  ensure(70);
  page.drawRectangle({ x: M, y: y + 4, width: maxW, height: 0.6, color: grey });
  y -= 12;
  para('**Acceptance:** I accept the appointment on the terms and conditions stated above.', { size: 10.5, gap: 26 });
  page.drawText('Signature of the staff member: ____________________', { x: M, y, size: 10.5, font, color: ink });
  page.drawText('Date: ____________', { x: W - M - 120, y, size: 10.5, font, color: ink });

  // footer page numbers
  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}`, { x: W / 2 - 24, y: 30, size: 8.5, font, color: grey }));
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
