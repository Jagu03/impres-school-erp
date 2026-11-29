/*
 * Pictures and badges for the hostel screens (SVG, no image files):
 *   CategoryArt   - maintenance categories: water tap, fan, light bulb, electrical, plumbing, bathroom, water supply, door lock, furniture, other
 *   FacilityBadge - hostel facilities as colour-coded badges with an icon (Mess, Wi-Fi, Study hall, RO water, Hot water, CCTV …)
 *   roomTypeTone  - one fixed colour per room type (Double Sharing, Triple Sharing, Single AC …) used on every screen
 *   BedIcon       - a bed with its number
 *   ConfigIcon    - room type facilities: beds, AC, cupboard, study table, Wi-Fi, attached bathroom
 *   CalendarIcon / ClockIcon12 helpers for date and time fields
 */
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };

/* --------------------------------------------------------------------------------------- maintenance */
const CATEGORY = {
  'Water Tap': { tone: '#0284c7', bg: '#e0f2fe', draw: <g {...S}><path d="M6 9h9a3 3 0 0 1 3 3v2" /><path d="M10 9V6h3v3" /><path d="M8 5h7" /><path d="M18 17c0 1.2-.9 2-2 2" stroke="#38bdf8" /><path d="M18 14v1.5" stroke="#38bdf8" /></g> },
  Fan: { tone: '#0d9488', bg: '#ccfbf1', draw: <g {...S}><circle cx="12" cy="11" r="1.6" /><path d="M12 9.4c0-3 1-5 3-5 1.5 0 1.8 2.2.2 3.8-.9.9-2.1 1.2-3.2 1.2z" /><path d="M13.6 11.6c2.6 1.5 3.8 3.4 2.8 5.1-.8 1.3-2.8.5-3.4-1.6-.4-1.2-.2-2.5.6-3.5z" /><path d="M10.4 11.6c-2.6 1.5-4.8 1.5-5.8-.2-.8-1.3 1-2.6 3.1-2.1 1.2.3 2.2 1.2 2.7 2.3z" /><path d="M12 13v7M9 20h6" /></g> },
  'Room Light': { tone: '#ca8a04', bg: '#fef9c3', draw: <g {...S}><path d="M9 17h6M10 20h4" /><path d="M8.5 14.5A5.5 5.5 0 1 1 15.5 14.5c-.8.7-1.3 1.6-1.4 2.5h-4.2c-.1-.9-.6-1.8-1.4-2.5z" /><path d="M12 3V1.5M4.5 6 3.4 4.9M19.5 6l1.1-1.1" /></g> },
  Electrical: { tone: '#ea580c', bg: '#ffedd5', draw: <g {...S}><path d="M13 2 5 13h6l-1 9 8-11h-6z" /></g> },
  Plumbing: { tone: '#4f46e5', bg: '#e0e7ff', draw: <g {...S}><path d="M3 8h7v4h7" /><path d="M17 8v8" /><path d="M14 16h6" /><path d="M3 6v4M10 6v2" /><path d="M20 19c0 1-.8 1.8-1.8 1.8S16.4 20 16.4 19c0-.9 1.8-3 1.8-3s1.8 2.1 1.8 3z" stroke="#818cf8" /></g> },
  Bathroom: { tone: '#7c3aed', bg: '#ede9fe', draw: <g {...S}><path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M6 12V5a2 2 0 0 1 4 0" /><path d="M8 19l-1 2M16 19l1 2" /></g> },
  'Water Supply': { tone: '#2563eb', bg: '#dbeafe', draw: <g {...S}><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /><path d="M9 14a3 3 0 0 0 3 3" /></g> },
  'Door Lock': { tone: '#475569', bg: '#e2e8f0', draw: <g {...S}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /><path d="M12 15v2" /></g> },
  Furniture: { tone: '#a16207', bg: '#fef3c7', draw: <g {...S}><path d="M7 3h10v8H7z" /><path d="M5 11h14v3H5z" /><path d="M6 14v7M18 14v7M8 17h8" /></g> },
  Other: { tone: '#64748b', bg: '#f1f5f9', draw: <g {...S}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" /></g> },
};
export const CATEGORY_LIST = ['Water Tap', 'Fan', 'Room Light', 'Electrical', 'Plumbing', 'Bathroom', 'Water Supply', 'Door Lock', 'Furniture', 'Other'];
export const categoryTone = (c) => (CATEGORY[c] ?? CATEGORY.Other).tone;

export function CategoryArt({ category, size = 44 }) {
  const c = CATEGORY[category] ?? CATEGORY.Other;
  return (
    <span className="cat-art" style={{ width: size, height: size, background: c.bg, color: c.tone }} title={category}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24" aria-hidden="true">{c.draw}</svg>
    </span>
  );
}

/* ------------------------------------------------------------------------------------------ facilities */
const FAC = [
  [/mess|food|dining|canteen/i, 'Mess', '#ea580c', <g {...S}><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" /><path d="M17 3c-2 0-3 2-3 5s1 4 3 4v9" /></g>],
  [/wi-?fi|internet/i, 'Wi-Fi', '#2563eb', <g {...S}><path d="M2 9a15 15 0 0 1 20 0" /><path d="M5 12.5a10 10 0 0 1 14 0" /><path d="M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19" r="1" /></g>],
  [/study|reading|library/i, 'Study hall', '#7c3aed', <g {...S}><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z" /><path d="M4 19V5M8 7h6" /></g>],
  [/\bro\b|drinking|purified/i, 'RO water', '#0891b2', <g {...S}><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /><path d="M9.5 14l1.7 1.7L15 12" /></g>],
  [/hot water|geyser|heater/i, 'Hot water', '#dc2626', <g {...S}><path d="M8 3c0 2 2 2 2 4M12 3c0 2 2 2 2 4M16 3c0 2 2 2 2 4" /><path d="M5 10h14v6a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5z" /></g>],
  [/cctv|camera|security cam/i, 'CCTV', '#475569', <g {...S}><path d="M3 7l13-3 1.5 5L4.5 12z" /><path d="M10 11l1.5 5H17" /><path d="M17 13v6" /></g>],
  [/gym|fitness/i, 'Gym', '#16a34a', <g {...S}><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" /></g>],
  [/laundry|washing/i, 'Laundry', '#0d9488', <g {...S}><rect x="4" y="3" width="16" height="18" rx="2" /><circle cx="12" cy="13" r="4" /><path d="M7 6h2" /></g>],
  [/security|guard|lady/i, 'Security', '#be185d', <g {...S}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></g>],
];
export function FacilityBadge({ name }) {
  const hit = FAC.find(([re]) => re.test(name));
  const [, , color, draw] = hit ?? [null, name, '#64748b', <g {...S}><path d="M5 12l4 4 10-10" /></g>];
  return (
    <span className="fac-badge" style={{ '--fac': color }}>
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">{draw}</svg>{name}
    </span>
  );
}
export const facilityList = (text) => String(text ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/* ------------------------------------------------------------------------------------------ room types */
// Fixed colour per room type, so "Double Sharing" looks the same on every screen. Others take the next free colour.
const TYPE_TONES = [['double', '#2563eb'], ['triple', '#7c3aed'], ['single ac', '#0d9488'], ['single', '#d97706'], ['four|quad', '#db2777'], ['dorm', '#16a34a']];
const SPARE = ['#0891b2', '#ea580c', '#4f46e5', '#65a30d'];
export function roomTypeTone(name = '') {
  const n = name.toLowerCase();
  if (/single/.test(n) && /\bac\b/.test(n) && !/non/.test(n)) return '#0d9488';
  const hit = TYPE_TONES.find(([k]) => new RegExp(k).test(n) && k !== 'single ac');
  if (hit) return hit[1];
  let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length];
}
export function RoomTypeBadge({ name }) {
  return <span className="rt-badge" style={{ '--rt': roomTypeTone(name) }}>{name}</span>;
}

export function BedIcon({ no, tone = 'currentColor', size = 18 }) {
  return (
    <span className="bed-icon" style={{ color: tone }}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><g {...S}><path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7" /><path d="M3 14h18" /><path d="M3 18v2M21 18v2" /><path d="M6 9V7.5A1.5 1.5 0 0 1 7.5 6h3A1.5 1.5 0 0 1 12 7.5V9" /></g></svg>
      {no != null && <b>Bed {no}</b>}
    </span>
  );
}

const CONFIG = {
  beds: ['Beds', <g {...S}><path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2" /></g>],
  ac: ['AC', <g {...S}><path d="M12 2v20M4.9 6.5l14.2 11M4.9 17.5l14.2-11" /><path d="M9 4l3 2 3-2M9 20l3-2 3 2" /></g>],
  cupboard: ['Cupboard', <g {...S}><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M12 3v18M10 12h.01M14 12h.01" /></g>],
  desk: ['Study table', <g {...S}><path d="M3 10h18M5 10v10M19 10v10M14 10v6h5" /><path d="M8 10V6h4" /></g>],
  wifi: ['Wi-Fi', <g {...S}><path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19" r="1" /></g>],
  tv: ['TV', <g {...S}><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8M12 17v4" /></g>],
  bath: ['Attached bathroom', <g {...S}><path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M6 12V5a2 2 0 0 1 4 0" /></g>],
};
export function ConfigIcon({ kind, on = true, label }) {
  const [name, draw] = CONFIG[kind];
  return (
    <span className={`cfg-icon ${on ? 'on' : 'off'}`} title={`${label ?? name}${on ? '' : ': no'}`}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">{draw}</svg>
      <span>{label ?? name}</span>
    </span>
  );
}

/* --------------------------------------------------------------------------------------- date / time */
export const CalendarIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><g {...S}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></g></svg>
);
export const ClockSmall = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><g {...S}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></g></svg>
);
/** "2:59 PM" from a date-time. */
export function time12(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}
/** "27/11/2026" from a date or date-time. */
export function date10(v) {
  if (!v) return '';
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}
export function DateTimeChip({ value, showTime = true }) {
  return (
    <span className="dt-chip">
      <span><CalendarIcon /> {date10(value)}</span>
      {showTime && <span><ClockSmall /> {time12(value)}</span>}
    </span>
  );
}
