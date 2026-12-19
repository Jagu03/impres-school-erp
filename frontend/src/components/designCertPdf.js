/*
 * Certificates made in the Certificate Designer, as a one-page PDF (pdf-lib). The layout follows the design:
 * page and orientation, border, accent colour, font, block order (letterhead, number & date, title, subtitle, body,
 * signatures, footer), title style, sizes, alignment, line spacing, watermark and signature labels.
 * The body uses **bold**; text longer than the page shrinks a little so the certificate stays on one page.
 * The same rules drive the on-screen preview (pages/CertificateDesigner.jsx).
 */
import { fmtDate } from '../format.js';
import { applyPaper, embedFamily, fontByKey } from './pdfFonts.js';

/** A script font (Great Vibes, Pinyon): titles keep their capitals as typed. */
export const isScript = (k) => !!fontByKey(k).script;

export const BLOCKS = {
  letterhead: 'School letterhead', numberDate: 'Number and date', title: 'Title', subtitle: 'Subtitle',
  body: 'Certificate text', signatures: 'Signatures', footer: 'Footer note',
};

export const DEFAULT_DESIGN = {
  orientation: 'portrait', paper: 'A4', border: 'double', accent: '#1d4ed8', font: 'serif', titleFont: '', titleStyle: 'underline',
  titleSize: 24, bodySize: 13, align: 'justify', lineGap: 1.9, boldValues: true, watermark: true, seal: true,
  subtitle: 'TO WHOMSOEVER IT MAY CONCERN', footer: '', signatures: ['Principal'],
  blocks: ['letterhead', 'numberDate', 'title', 'subtitle', 'body', 'signatures', 'footer'], hidden: [],
};

/** Design with defaults filled in (older or partial designs still work). */
export function withDefaults(d) {
  const x = { ...DEFAULT_DESIGN, ...(d && typeof d === 'object' ? d : {}) };
  const known = Object.keys(BLOCKS);
  x.blocks = [...(Array.isArray(x.blocks) ? x.blocks : []).filter((b) => known.includes(b)), ...known.filter((b) => !(x.blocks ?? []).includes(b))];
  x.hidden = (Array.isArray(x.hidden) ? x.hidden : []).filter((b) => known.includes(b));
  x.signatures = (Array.isArray(x.signatures) ? x.signatures : []).map((s) => String(s ?? '').slice(0, 40)).slice(0, 3);
  return x;
}

export const PAGE = { portrait: [595.28, 841.89], landscape: [841.89, 595.28] };
export const MARGIN = 64;

/** Fills {{Key}} like the server does ({{heShe}} gives "he"); `mark` wraps each value (bold markers or a highlight). */
const PRONOUNS = ['HeShe', 'HisHer', 'HimHer'];
export function fillText(text, values, { bold = false, mark = null } = {}) {
  return String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) => {
    const pro = PRONOUNS.find((p) => p.toLowerCase() === key.toLowerCase());
    let v = values?.[pro ?? key];
    if (v == null) return m;
    v = String(v).replace(/\*/g, '');
    if (pro && key[0] === key[0].toLowerCase() && v) v = v[0].toLowerCase() + v.slice(1);
    if (mark) return v ? mark(v, key) : m;   // the preview shows a field with no value as its grey chip
    return bold && v && !pro ? `**${v}**` : v;
  });
}

const hex = (h, rgb) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? '')); const n = m ? parseInt(m[1], 16) : 0x1d4ed8; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

/** Words of a paragraph: [[{ t, b }]] (a word can be part bold, e.g. "**Arun**,"). */
function words(text) {
  const out = []; let cur = []; let bold = false;
  String(text).split('**').forEach((part, i) => {
    if (i > 0) bold = !bold;
    part.split(/(\s+)/).forEach((p) => {
      if (!p) return;
      if (/^\s+$/.test(p)) { if (cur.length) out.push(cur); cur = []; } else cur.push({ t: p, b: bold });
    });
  });
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Builds the PDF. cert = { title, body, design, certificateNo, issueDate }; letterhead = { schoolName, address, phone, email, logoData }.
 * Returns the bytes.
 */
export async function buildDesignedCertificatePdf({ cert, letterhead }) {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib');
  const d = withDefaults(cert.design);
  const doc = await PDFDocument.create();
  doc.setTitle(`${cert.title} - ${cert.personName ?? ''}`.trim());
  // font names (components/pdfFonts.js): the text font, and the title font when the design picks another one
  const { font, bold, italic } = await embedFamily(doc, d.font, StandardFonts);
  const tf = d.titleFont && d.titleFont !== d.font ? await embedFamily(doc, d.titleFont, StandardFonts) : { bold };
  const titleScript = isScript(d.titleFont || d.font);
  const [W, H] = PAGE[d.orientation] ?? PAGE.portrait;
  const M = MARGIN; const maxW = W - 2 * M;
  const accent = hex(d.accent, rgb); const ink = rgb(0.08, 0.09, 0.12); const grey = rgb(0.4, 0.42, 0.47);
  // the standard PDF fonts have Latin letters only: anything else prints as "?"
  const ok = (s) => [...String(s ?? '')].map((ch) => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');
  const page = doc.addPage([W, H]);
  let logo = null;
  if (letterhead?.logoData && /^data:image\/(png|jpe?g);base64,/.test(letterhead.logoData)) {
    try { const b = Uint8Array.from(atob(letterhead.logoData.split(',')[1]), (ch) => ch.charCodeAt(0)); logo = letterhead.logoData.includes('image/png') ? await doc.embedPng(b) : await doc.embedJpg(b); } catch { logo = null; }
  }

  // ---- frame and watermark ----
  const frame = () => {
    if (d.border === 'single') page.drawRectangle({ x: 26, y: 26, width: W - 52, height: H - 52, borderColor: accent, borderWidth: 2 });
    if (d.border === 'double' || d.border === 'classic') {
      page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: accent, borderWidth: 3 });
      page.drawRectangle({ x: 31, y: 31, width: W - 62, height: H - 62, borderColor: accent, borderWidth: 0.8 });
    }
    if (d.border === 'classic') {
      [[24, 24], [W - 24, 24], [24, H - 24], [W - 24, H - 24]].forEach(([x, y]) => {
        page.drawRectangle({ x: x - 9, y: y - 9, width: 18, height: 18, color: accent });
        page.drawRectangle({ x: x - 4, y: y - 4, width: 8, height: 8, color: rgb(1, 1, 1) });
      });
    }
    if (d.watermark && letterhead?.schoolName) {
      const t = ok(String(letterhead.schoolName).toUpperCase()); let s = 60;
      while (s > 20 && bold.widthOfTextAtSize(t, s) > Math.hypot(W, H) * 0.72) s -= 2;
      const w = bold.widthOfTextAtSize(t, s); const a = Math.atan2(H, W);
      page.drawText(t, { x: W / 2 - (w / 2) * Math.cos(a) + (s / 3) * Math.sin(a), y: H / 2 - (w / 2) * Math.sin(a) - (s / 3) * Math.cos(a), size: s, font: bold, color: accent, opacity: 0.06, rotate: degrees((a * 180) / Math.PI) });
    }
  };

  /** Lays out (and when draw is true, draws) the blocks; returns the lowest y used by the flowing blocks. */
  function layout(draw, bodySize) {
    let y = H - 62;
    const text = (s, o) => { if (draw) page.drawText(s, o); };
    const center = (s, size, f, color, gap = 0) => { let z = size; const v = ok(s); while (z > 7 && f.widthOfTextAtSize(v, z) > maxW) z -= 0.5; text(v, { x: (W - f.widthOfTextAtSize(v, z)) / 2, y, size: z, font: f, color }); y -= z + gap; };
    const para = (p, size, lh) => {
      const ws = words(ok(p)); const wd = (w) => w.reduce((a, x) => a + (x.b ? bold : font).widthOfTextAtSize(x.t, size), 0);
      const sp = font.widthOfTextAtSize(' ', size) + size * 0.06;
      let line = []; let lw = 0;
      const out = (last) => {
        const total = line.reduce((a, w) => a + wd(w), 0);
        let gap = sp; let x = M;
        if (d.align === 'justify' && !last && line.length > 1) gap = (maxW - total) / (line.length - 1);
        else if (d.align === 'center') x = M + (maxW - total - sp * (line.length - 1)) / 2;
        line.forEach((w) => { w.forEach((piece) => { const f = piece.b ? bold : font; text(piece.t, { x, y, size, font: f, color: ink }); x += f.widthOfTextAtSize(piece.t, size); }); x += gap; });
        y -= lh; line = []; lw = 0;
      };
      ws.forEach((w) => { const a = wd(w); if (line.length && lw + sp + a > maxW) out(false); lw += (line.length ? sp : 0) + a; line.push(w); });
      if (line.length) out(true);
    };
    for (const b of d.blocks) {
      if (d.hidden.includes(b)) continue;
      if (b === 'letterhead') {
        if (logo) { const s = 54 / Math.max(logo.width, logo.height); if (draw) page.drawImage(logo, { x: (W - logo.width * s) / 2, y: y - logo.height * s + 12, width: logo.width * s, height: logo.height * s }); y -= logo.height * s + 2; }
        y -= 6; center(String(letterhead?.schoolName ?? '').toUpperCase(), 19, bold, accent, 6);
        [letterhead?.address, [letterhead?.phone, letterhead?.email].filter(Boolean).join('  |  ')].filter(Boolean).forEach((s) => center(String(s).replace(/\s+/g, ' '), 9.5, font, grey, 4));
        y -= 4; if (draw) page.drawRectangle({ x: M, y, width: maxW, height: 1.3, color: accent }); y -= 26;
      } else if (b === 'numberDate') {
        const no = ok(`No: ${cert.certificateNo ?? '—'}`); const dt = `Date: ${fmtDate(cert.issueDate)}`;
        text(no, { x: M, y, size: 11, font, color: ink }); text(dt, { x: W - M - font.widthOfTextAtSize(dt, 11), y, size: 11, font, color: ink }); y -= 38;
      } else if (b === 'title') {
        const tb = tf.bold; const okT = (s) => [...String(s ?? '')].map((ch) => { try { tb.encodeText(ch); return ch; } catch { return '?'; } }).join('');
        // script fonts are written as typed (capitals in a script font are hard to read)
        const t = okT(titleScript ? String(cert.title ?? '') : String(cert.title ?? '').toUpperCase()); let z = (Number(d.titleSize) || 24) * (titleScript ? 1.35 : 1); while (z > 10 && tb.widthOfTextAtSize(t, z) > maxW - 30) z -= 0.5;
        const tw = tb.widthOfTextAtSize(t, z);
        if (d.titleStyle === 'ribbon') {
          if (draw) page.drawRectangle({ x: (W - tw) / 2 - 22, y: y - z * 0.45, width: tw + 44, height: z * 1.75, color: accent });
          text(t, { x: (W - tw) / 2, y, size: z, font: tb, color: rgb(1, 1, 1) }); y -= z + 26;
        } else {
          text(t, { x: (W - tw) / 2, y, size: z, font: tb, color: accent });
          if (d.titleStyle === 'underline' && draw) { page.drawRectangle({ x: (W - tw) / 2, y: y - 7, width: tw, height: 1.4, color: accent }); page.drawRectangle({ x: (W - tw) / 2 + tw * 0.25, y: y - 11, width: tw * 0.5, height: 0.8, color: accent }); }
          y -= z + 24;
        }
      } else if (b === 'subtitle') {
        if (String(d.subtitle ?? '').trim()) { center(d.subtitle, 11.5, italic, grey, 22); }
      } else if (b === 'body') {
        const lh = bodySize * (Number(d.lineGap) || 1.9);
        String(cert.body ?? '').split(/\r?\n/).forEach((p) => { if (p.trim()) { para(p.trim(), bodySize, lh); y -= bodySize * 0.6; } else y -= bodySize * 0.6; });
        y -= 10;
      }
    }
    return y;
  }

  // the signatures and footer sit at the bottom; the text above shrinks a little when it is long
  const sigOn = !d.hidden.includes('signatures') && (d.signatures.length || d.seal);
  const footOn = !d.hidden.includes('footer') && String(d.footer ?? '').trim();
  const bottom = 50 + (footOn ? 18 : 0) + (sigOn ? 70 : 0);
  let size = Number(d.bodySize) || 13;
  while (size > 8 && layout(false, size) < bottom) size -= 0.5;
  frame();
  layout(true, size);

  if (sigOn) {
    const slots = [...(d.seal ? ['__seal'] : []), ...d.signatures];
    const yb = 50 + (footOn ? 18 : 0) + 14;
    slots.forEach((s, i) => {
      const cx = M + (i + 0.5) * (maxW / slots.length);
      if (s === '__seal') {
        page.drawCircle({ x: cx, y: yb + 26, size: 24, borderColor: grey, borderWidth: 0.7, borderDashArray: [2, 2] });
        const t = 'School seal'; page.drawText(t, { x: cx - font.widthOfTextAtSize(t, 9.5) / 2, y: yb - 8, size: 9.5, font, color: grey });
      } else {
        const t = ok(s); const lw = Math.max(110, bold.widthOfTextAtSize(t, 11) + 20);
        page.drawRectangle({ x: cx - lw / 2, y: yb + 8, width: lw, height: 0.7, color: ink });
        page.drawText(t, { x: cx - bold.widthOfTextAtSize(t, 11) / 2, y: yb - 6, size: 11, font: bold, color: ink });
      }
    });
  }
  if (footOn) { const t = ok(d.footer).slice(0, 140); let z = 8.5; while (z > 6 && font.widthOfTextAtSize(t, z) > maxW) z -= 0.25; page.drawText(t, { x: (W - font.widthOfTextAtSize(t, z)) / 2, y: 44, size: z, font, color: grey }); }
  applyPaper(doc, d.paper);   // drawn on A4, scaled to A3 / A5
  return doc.save();
}
