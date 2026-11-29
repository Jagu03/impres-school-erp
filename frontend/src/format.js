/*
 * Display formats used everywhere in the app:
 *   dates  DD/MM/YYYY      (18/11/2026)
 *   times  h:mm AM / PM    (1:00 PM) — no 24-hour "railway" time
 * The API keeps ISO values (yyyy-mm-dd, HH:mm:ss); only what the user sees changes.
 */

const pad = (n) => String(n).padStart(2, '0');

/** yyyy-mm-dd of a Date in local time (toISOString alone gives the UTC date). */
export function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** '2026-11-18' | '2026-11-18T10:30:00' | Date → '18/11/2026'. Empty for nothing. */
export function fmtDate(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
}

/** '13:00' | '13:00:00' → '1:00 PM'. */
export function fmtTime(v) {
  if (v == null || v === '') return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v));
  if (!m) return String(v);
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** '09:00', '09:45' → '9:00 AM – 9:45 AM'. */
export const fmtTimeRange = (from, to) => [fmtTime(from), fmtTime(to)].filter(Boolean).join(' – ');

/** ISO date-time → '18/11/2026, 3:45 PM'. */
export function fmtDateTime(v) {
  if (v == null || v === '') return '';
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(v));
  return m ? `${fmtDate(m[1])}, ${fmtTime(m[2])}` : fmtDate(v);
}

/** '18/11/2026' (also 18-11-2026, 18.11.2026) → '2026-11-18', or null when it is not a real date. */
export function parseDmy(text) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** Looks like an ISO date or date-time (used to format grid values). */
export const isIsoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v);
