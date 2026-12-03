/*
 * Achievers / Centum banners as images (canvas), for the school notice board and social media.
 *   drawBanners({ theme, people, ... }) -> [canvas]   one 1080 × 1350 poster (portrait, Instagram / WhatsApp size) per
 *                                                    up to 6 students; more students make more posters
 * Each poster: school logo and name, a "Congratulations" ribbon with the exam and class, then one card per student
 * with the photo (gold ring), rank or 💯 medal, name, class, total marks and %, and every subject's mark (full marks
 * highlighted). Canvas text uses the system fonts, so names in Tamil and other scripts print correctly.
 */

export const BANNER_W = 1080;
export const BANNER_H = 1350;
const PER_PAGE = 6;

const THEMES = {
  achievers: { bg: ['#0b1f5c', '#1d4ed8', '#0ea5e9'], ribbon: ['#f59e0b', '#fbbf24'], ribbonText: '#3b2300', accent: '#fbbf24', card: '#ffffff', title: 'CONGRATULATIONS', emoji: '🏆' },
  centum: { bg: ['#3b0764', '#7c3aed', '#db2777'], ribbon: ['#facc15', '#fde68a'], ribbonText: '#3b2300', accent: '#facc15', card: '#ffffff', title: 'CENTUM ACHIEVERS', emoji: '💯' },
};

const loadImg = (src) => new Promise((res) => { if (!src) { res(null); return; } const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Text shrunk to fit a width. */
function fitText(ctx, text, x, y, maxW, size, weight = '700', family = 'Segoe UI, Roboto, Noto Sans Tamil, Nirmala UI, sans-serif') {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${family}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > 10);
  ctx.fillText(text, x, y);
}

function initialsOf(name) { return String(name).split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase(); }

/** A short subject name for the chips: "Social Science" -> "Social Sci.", "Computer Science" -> "Comp. Sci." */
const shortSub = (s) => (s.length <= 11 ? s : s.replace('Computer', 'Comp.').replace('Science', 'Sci.').replace('Mathematics', 'Maths').replace('Social', 'Social').slice(0, 13));

function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, BANNER_W, BANNER_H);
  g.addColorStop(0, t.bg[0]); g.addColorStop(0.55, t.bg[1]); g.addColorStop(1, t.bg[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, BANNER_W, BANNER_H);
  // soft circles and confetti
  ctx.save(); ctx.globalAlpha = 0.08; ctx.fillStyle = '#fff';
  [[120, 180, 220], [980, 260, 180], [900, 1240, 260], [80, 1180, 160]].forEach(([x, y, r]) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
  ctx.restore();
  const colours = ['#fbbf24', '#f472b6', '#34d399', '#60a5fa', '#fde68a'];
  let seed = 7; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 70; i++) {
    ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = colours[i % colours.length];
    const x = rnd() * BANNER_W; const y = rnd() < 0.5 ? rnd() * 300 : BANNER_H - rnd() * 140;
    ctx.translate(x, y); ctx.rotate(rnd() * Math.PI); ctx.fillRect(-6, -2.5, 12, 5); ctx.restore();
  }
}

async function drawHeader(ctx, t, { letterhead, heading, sub }) {
  // logo in a white circle
  const logo = await loadImg(letterhead?.logoData);
  ctx.save(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(BANNER_W / 2, 92, 58, 0, Math.PI * 2); ctx.fill();
  if (logo) { const s = 84 / Math.max(logo.width, logo.height); ctx.drawImage(logo, BANNER_W / 2 - (logo.width * s) / 2, 92 - (logo.height * s) / 2, logo.width * s, logo.height * s); }
  else { ctx.fillStyle = t.bg[1]; ctx.font = '800 46px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(initialsOf(letterhead?.schoolName ?? 'S'), BANNER_W / 2, 94); }
  ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
  fitText(ctx, String(letterhead?.schoolName ?? '').toUpperCase(), BANNER_W / 2, 196, 960, 46, '800');
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  if (letterhead?.address) fitText(ctx, String(letterhead.address).replace(/\s+/g, ' '), BANNER_W / 2, 230, 900, 20, '500');
  // ribbon
  const rw = 760; const rx = (BANNER_W - rw) / 2; const ry = 258;
  const rg = ctx.createLinearGradient(rx, 0, rx + rw, 0); rg.addColorStop(0, t.ribbon[0]); rg.addColorStop(1, t.ribbon[1]);
  ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(rx - 30, ry + 36); ctx.lineTo(rx, ry); ctx.lineTo(rx + rw, ry); ctx.lineTo(rx + rw + 30, ry + 36); ctx.lineTo(rx + rw, ry + 72); ctx.lineTo(rx, ry + 72); ctx.closePath(); ctx.fill();
  ctx.fillStyle = t.ribbonText; fitText(ctx, `${t.emoji}  ${heading}  ${t.emoji}`, BANNER_W / 2, ry + 50, rw - 40, 40, '900');
  ctx.fillStyle = '#fff'; fitText(ctx, sub, BANNER_W / 2, ry + 116, 960, 28, '600');
}

/** One student card. */
async function drawCard(ctx, t, p, x, y, w, h, big) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  ctx.fillStyle = t.card; roundRect(ctx, x, y, w, h, 26); ctx.fill();
  ctx.restore();
  // top colour strip
  ctx.save(); roundRect(ctx, x, y, w, h, 26); ctx.clip(); const sg = ctx.createLinearGradient(x, 0, x + w, 0); sg.addColorStop(0, t.bg[1]); sg.addColorStop(1, t.bg[2]); ctx.fillStyle = sg; ctx.fillRect(x, y, w, big ? 150 : 92); ctx.restore();
  const pr = big ? 108 : Math.min(72, w * 0.2); const cx = x + w / 2; const cy = y + (big ? 150 : 92);
  // photo with gold ring
  ctx.save(); ctx.fillStyle = t.accent; ctx.beginPath(); ctx.arc(cx, cy, pr + 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
  const ph = await loadImg(p.photo);
  if (ph) { const s = Math.max((pr * 2) / ph.width, (pr * 2) / ph.height); ctx.drawImage(ph, cx - (ph.width * s) / 2, cy - (ph.height * s) / 2, ph.width * s, ph.height * s); }
  else { const ig = ctx.createLinearGradient(cx - pr, cy - pr, cx + pr, cy + pr); ig.addColorStop(0, p.gender === 'Female' ? '#db2777' : '#2563eb'); ig.addColorStop(1, p.gender === 'Female' ? '#a855f7' : '#0ea5e9'); ctx.fillStyle = ig; ctx.fillRect(cx - pr, cy - pr, pr * 2, pr * 2); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `800 ${pr * 0.8}px Segoe UI, sans-serif`; ctx.fillText(initialsOf(p.name), cx, cy + 2); }
  ctx.restore();
  // medal
  if (p.badge) {
    const mx = cx + pr * 0.78; const my = cy - pr * 0.72; const mr = big ? 40 : 28;
    const mg = ctx.createRadialGradient(mx - 6, my - 6, 4, mx, my, mr); mg.addColorStop(0, '#fff7c2'); mg.addColorStop(1, p.badgeColor ?? '#f59e0b');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#3b2300'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; fitText(ctx, p.badge, mx, my + 2, mr * 1.6, big ? 30 : 21, '900');
  }
  // name, class, total
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  let ty = cy + pr + (big ? 58 : 40);
  ctx.fillStyle = '#0f172a'; fitText(ctx, p.name, cx, ty, w - 30, big ? 44 : 27, '800');
  ty += big ? 36 : 26; ctx.fillStyle = '#64748b'; fitText(ctx, p.cls, cx, ty, w - 30, big ? 24 : 17, '600');
  ty += big ? 62 : 40;
  ctx.fillStyle = t.bg[1]; fitText(ctx, p.score, cx, ty, w - 30, big ? 60 : 36, '900');
  if (p.scoreNote) { ty += big ? 32 : 22; ctx.fillStyle = '#475569'; fitText(ctx, p.scoreNote, cx, ty, w - 30, big ? 24 : 16, '700'); }
  // subject chips
  const chips = p.subjects; const pad = big ? 34 : 14; const area = w - pad * 2;
  const cols = big ? Math.min(3, chips.length) : Math.min(2, chips.length) || 1;
  const chipW = (area - (cols - 1) * 8) / cols; const chipH = big ? 54 : 44; let cyy = ty + (big ? 30 : 18);
  const rows = Math.ceil(chips.length / cols);
  const room = y + h - 16 - cyy; const ch = Math.min(chipH, (room - (rows - 1) * 7) / Math.max(rows, 1));
  chips.forEach((s, i) => {
    const col = i % cols; const row = Math.floor(i / cols);
    const bx = x + pad + col * (chipW + 8); const by = cyy + row * (ch + 7);
    ctx.fillStyle = s.full ? '#fef3c7' : '#eff6ff'; roundRect(ctx, bx, by, chipW, ch, ch / 2.6); ctx.fill();
    if (s.full) { ctx.lineWidth = 2; ctx.strokeStyle = '#f59e0b'; ctx.stroke(); }
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = '#334155';
    fitText(ctx, `${s.full ? '★ ' : ''}${shortSub(s.name)}`, bx + 10, by + ch / 2 + 1, chipW * 0.6, big ? 22 : Math.max(11, ch * 0.42), '600');
    ctx.textAlign = 'right'; ctx.fillStyle = s.full ? '#b45309' : '#1d4ed8';
    fitText(ctx, s.mark, bx + chipW - 10, by + ch / 2 + 1, chipW * 0.38, big ? 24 : Math.max(11, ch * 0.46), '800');
  });
  ctx.textBaseline = 'alphabetic';
}

function drawFooter(ctx, { letterhead, footer, page, pages }) {
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, BANNER_H - 70, BANNER_W, 70);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  fitText(ctx, footer, BANNER_W / 2, BANNER_H - 38, 940, 24, '700');
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  fitText(ctx, [letterhead?.website, letterhead?.phone].filter(Boolean).join('   ·   ') + (pages > 1 ? `      ${page} / ${pages}` : ''), BANNER_W / 2, BANNER_H - 13, 940, 16, '500');
}

/**
 * people: [{ name, cls, photo (data URL), gender, badge ('1', '2', '💯'), badgeColor, score ('512 / 600'), scoreNote ('85.3%'),
 *            subjects: [{ name, mark ('98'), full }] }]
 */
export async function drawBanners({ theme = 'achievers', people, letterhead, heading, sub, footer }) {
  const t = THEMES[theme] ?? THEMES.achievers;
  if (document.fonts?.ready) await document.fonts.ready;
  const pages = Math.max(1, Math.ceil(people.length / PER_PAGE));
  const out = [];
  for (let p = 0; p < pages; p++) {
    const group = people.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
    const c = document.createElement('canvas'); c.width = BANNER_W; c.height = BANNER_H;
    const ctx = c.getContext('2d');
    drawBackground(ctx, t);
    await drawHeader(ctx, t, { letterhead, heading: heading ?? t.title, sub });
    const top = 420; const bottom = BANNER_H - 90; const H = bottom - top; const gap = 26;
    const n = group.length;
    const cols = n === 1 ? 1 : n <= 4 ? 2 : 3; const rows = Math.ceil(n / cols);
    const cw = n === 1 ? 640 : (BANNER_W - 70 - (cols - 1) * gap) / cols;
    // one student: a shorter card in the middle; otherwise the rows fill the space
    const ch = n === 1 ? Math.min(H, 600 + Math.ceil(group[0].subjects.length / 3) * 62) : (H - (rows - 1) * gap) / rows;
    const y0 = n === 1 ? top + (H - ch) / 2 : top;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols); const inRow = Math.min(cols, n - row * cols);
      const rowW = inRow * cw + (inRow - 1) * gap; const x0 = (BANNER_W - rowW) / 2;
      await drawCard(ctx, t, group[i], x0 + (i % cols) * (cw + gap), y0 + row * (ch + gap), cw, ch, n === 1);
    }
    drawFooter(ctx, { letterhead, footer, page: p + 1, pages });
    out.push(c);
  }
  return out;
}

/** Saves each poster as PNG. */
export async function saveBannerPngs(canvases, baseName) {
  for (let i = 0; i < canvases.length; i++) {
    const blob = await new Promise((res) => canvases[i].toBlob(res, 'image/png'));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${baseName}${canvases.length > 1 ? ` - ${i + 1}` : ''}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    await new Promise((r) => setTimeout(r, 350));   // browsers allow several downloads one after another
  }
}

/** All posters in one PDF (one per page, A4 portrait), for printing on the notice board. */
export async function saveBannerPdf(canvases, baseName) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(); const Hh = pdf.internal.pageSize.getHeight();
  canvases.forEach((c, i) => {
    if (i) pdf.addPage();
    const s = Math.min((W - 30) / BANNER_W, (Hh - 30) / BANNER_H); const w = BANNER_W * s; const h = BANNER_H * s;
    pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', (W - w) / 2, (Hh - h) / 2, w, h);
  });
  const blob = pdf.output('blob'); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `${baseName}.pdf`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
