/*
 * Font names and paper sizes for the designed PDFs (Certificate Designer, Joining Letter designer).
 * The first three are the PDF standard fonts (nothing to load). The others are free Google Fonts (SIL Open Font
 * Licence, public/fonts/OFL-*.txt) loaded only when a design uses them; the same files drive the on-screen preview
 * through @font-face in styles.css (font-family "Erp <Name>").
 */
export const FONTS = [
  { key: 'serif', name: 'Times New Roman', css: '"Times New Roman", Times, serif', std: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic'] },
  { key: 'sans', name: 'Helvetica (Arial)', css: 'Helvetica, Arial, sans-serif', std: ['Helvetica', 'HelveticaBold', 'HelveticaOblique'] },
  { key: 'mono', name: 'Courier (typewriter)', css: '"Courier New", Courier, monospace', std: ['Courier', 'CourierBold', 'CourierOblique'] },
  { key: 'poppins', name: 'Poppins (modern)', css: '"Erp Poppins", sans-serif', files: ['Poppins-Regular', 'Poppins-Bold', 'Poppins-Italic'] },
  { key: 'oldstandard', name: 'Old Standard (classic)', css: '"Erp Old Standard", serif', files: ['OldStandard-Regular', 'OldStandard-Bold', 'OldStandard-Italic'] },
  { key: 'greatvibes', name: 'Great Vibes (script)', css: '"Erp Great Vibes", cursive', files: ['GreatVibes-Regular'], script: true },
  { key: 'pinyon', name: 'Pinyon Script (script)', css: '"Erp Pinyon Script", cursive', files: ['PinyonScript-Regular'], script: true },
];
export const fontByKey = (k) => FONTS.find((f) => f.key === k) ?? FONTS[0];
/** CSS font-family for the preview. */
export const fontCss = (k) => fontByKey(k).css;

/** Paper sizes. Every layout is drawn on A4 and the page is scaled, so A3 and A5 look the same, only bigger or smaller. */
export const PAPERS = [['A3', 'A3', '297 × 420 mm', Math.SQRT2], ['A4', 'A4', '210 × 297 mm', 1], ['A5', 'A5', '148 × 210 mm', Math.SQRT1_2]];
export const paperScale = (p) => (PAPERS.find(([k]) => k === p) ?? PAPERS[1])[3];
export const paperLabel = (p) => { const x = PAPERS.find(([k]) => k === p) ?? PAPERS[1]; return `${x[1]} · ${x[2]}`; };

const cache = new Map();
async function bytes(name) {
  if (!cache.has(name)) cache.set(name, fetch(`/fonts/${name}.ttf`).then((r) => { if (!r.ok) throw new Error(`Font ${name} could not be loaded.`); return r.arrayBuffer(); }));
  return cache.get(name);
}

/**
 * Embeds a font family in a pdf-lib document: { font, bold, italic }. A script font has one style, used for all three.
 * Fonts are subset, so the PDF only carries the letters it prints.
 */
export async function embedFamily(doc, key, StandardFonts) {
  const f = fontByKey(key);
  if (f.std) {
    const [r, b, i] = f.std;
    return { font: await doc.embedFont(StandardFonts[r]), bold: await doc.embedFont(StandardFonts[b]), italic: await doc.embedFont(StandardFonts[i]) };
  }
  if (!doc.__fontkit) { const fontkit = (await import('@pdf-lib/fontkit')).default; doc.registerFontkit(fontkit); doc.__fontkit = true; }
  const [r, b = r, i = r] = f.files;
  const font = await doc.embedFont(await bytes(r), { subset: true });
  const bold = b === r ? font : await doc.embedFont(await bytes(b), { subset: true });
  const italic = i === r ? font : await doc.embedFont(await bytes(i), { subset: true });
  return { font, bold, italic };
}

/** Scales every page of the document to the chosen paper (the layout is drawn on A4). */
export function applyPaper(doc, paper) {
  const s = paperScale(paper);
  if (s !== 1) doc.getPages().forEach((p) => p.scale(s, s));
}
