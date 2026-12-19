import { AuthImg, photoUrl } from './photo.jsx';
/*
 * Drawings for the Hostel Dashboard (SVG, no image files):
 *   GenderBadge   - Boys' / Girls' hostel icon (person + ♂ / ♀ sign) with the word, never colour alone
 *   BuildingArt   - a hostel block: one storey per floor, one window per room, coloured by occupancy
 *   FloorPlanArt  - one floor seen from above: rooms with their beds (occupied / free / maintenance)
 * Status colours (validated, see dataviz check): occupied #2563eb, free #16a34a, maintenance #d97706 + hatch.
 */
export const BED = { occupied: '#2563eb', free: '#16a34a', maintenance: '#d97706' };

/** "Block A / Floor 1" -> { block: 'Block A', floor: 'Floor 1' }. */
export function splitBlockFloor(text) {
  const parts = String(text ?? '').split('/').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { block: parts[0], floor: parts.slice(1).join(' / ') };
  if (parts.length === 1) return /floor|ground/i.test(parts[0]) ? { block: 'Main block', floor: parts[0] } : { block: parts[0], floor: 'Ground floor' };
  return { block: 'Main block', floor: 'Ground floor' };
}
const floorOrder = (f) => (/ground/i.test(f) ? 0 : Number((f.match(/\d+/) ?? [99])[0]));

/** Rooms -> [{ block, floors: [{ floor, rooms }] }], floors bottom-up. */
export function groupRooms(rooms) {
  const blocks = new Map();
  for (const r of rooms) {
    const { block, floor } = splitBlockFloor(r.blockFloor);
    if (!blocks.has(block)) blocks.set(block, new Map());
    const floors = blocks.get(block);
    if (!floors.has(floor)) floors.set(floor, []);
    floors.get(floor).push(r);
  }
  return [...blocks.entries()].map(([block, floors]) => ({
    block,
    floors: [...floors.entries()].map(([floor, rs]) => ({ floor, rooms: rs.sort((a, b) => String(a.roomNo).localeCompare(String(b.roomNo), undefined, { numeric: true })) }))
      .sort((a, b) => floorOrder(a.floor) - floorOrder(b.floor)),
  }));
}

const roomState = (r) => (r.roomStatus === 'Maintenance' ? 'maintenance' : Number(r.occupiedBeds) >= Number(r.capacity) ? 'occupied' : Number(r.occupiedBeds) > 0 ? 'partly' : 'free');

function Hatch({ id }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill={BED.maintenance} opacity="0.85" />
      <line x1="0" y1="0" x2="0" y2="6" stroke="#fff" strokeWidth="2" opacity="0.7" />
    </pattern>
  );
}

/* ------------------------------------------------------------------------------------------ gender badge */
export function GenderBadge({ type, size = 44 }) {
  const girls = type === 'Girls';
  const c = girls ? '#db2777' : '#2563eb';
  return (
    <span className={`gender-badge ${girls ? 'girls' : 'boys'}`} title={`${type}' hostel`}>
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="23" fill={c} opacity="0.12" />
        {/* person */}
        <circle cx="20" cy="16" r="6" fill={c} />
        {girls
          ? <path d="M20 23c-5 0-8 4-9 11h18c-1-7-4-11-9-11z" fill={c} />
          : <path d="M12 36v-5c0-5 3.5-8 8-8s8 3 8 8v5z" fill={c} />}
        {/* sign */}
        {girls ? (
          <g stroke={c} strokeWidth="2.4" fill="none" strokeLinecap="round"><circle cx="35" cy="27" r="5" /><path d="M35 32v8M31.5 37h7" /></g>
        ) : (
          <g stroke={c} strokeWidth="2.4" fill="none" strokeLinecap="round"><circle cx="33" cy="31" r="5" /><path d="M36.5 27.5L41 23M37 23h4v4" /></g>
        )}
      </svg>
      <span>{girls ? "Girls' hostel" : "Boys' hostel"}</span>
    </span>
  );
}

/* ------------------------------------------------------------------------------------------ building */
export function BuildingArt({ name, type, rooms = [], idKey = 'b' }) {
  const groups = groupRooms(rooms);
  const floors = groups.flatMap((g) => g.floors.map((f) => ({ ...f, block: g.block })));
  const storeys = Math.max(1, Math.min(6, floors.length));
  const perRow = Math.max(3, Math.min(8, Math.max(...floors.map((f) => f.rooms.length), 3)));
  const W = 260, storeyH = 30, top = 46, bodyW = 52 + perRow * 24, x0 = (W - bodyW) / 2;   // room on the right for the entrance
  const H = top + storeys * storeyH + 34;
  const girls = type === 'Girls';
  const tint = girls ? '#fbcfe8' : '#bfdbfe', deep = girls ? '#be185d' : '#1d4ed8';
  const shown = floors.slice(0, storeys).reverse();   // top storey first
  return (
    <svg className="hostel-building" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${floors.length} floor(s), ${rooms.length} room(s)`}>
      <defs>
        <linearGradient id={`${idKey}-sky`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tint} stopOpacity="0.55" /><stop offset="1" stopColor={tint} stopOpacity="0.08" /></linearGradient>
        <Hatch id={`${idKey}-hatch`} />
      </defs>
      <rect x="0" y="0" width={W} height={H} rx="14" fill={`url(#${idKey}-sky)`} />
      <circle cx={W - 34} cy="26" r="12" fill="#fde68a" opacity="0.9" />
      {/* trees */}
      <g opacity="0.85"><circle cx="20" cy={H - 40} r="13" fill="#86efac" /><rect x="18" y={H - 30} width="4" height="12" fill="#a16207" />
        <circle cx={W - 20} cy={H - 38} r="11" fill="#86efac" /><rect x={W - 22} y={H - 29} width="4" height="11" fill="#a16207" /></g>
      {/* roof + name board */}
      <path d={`M${x0 - 10} ${top} L${W / 2} ${top - 30} L${x0 + bodyW + 10} ${top} Z`} fill={deep} opacity="0.85" />
      <rect x={W / 2 - 46} y={top - 16} width="92" height="14" rx="4" fill="#fff" opacity="0.95" />
      <text x={W / 2} y={top - 6} textAnchor="middle" fontSize="9" fontWeight="700" fill={deep}>{String(name).slice(0, 20)}</text>
      {/* storeys */}
      <rect x={x0} y={top} width={bodyW} height={storeys * storeyH} fill="#fff" stroke="#cbd5e1" />
      {shown.map((f, i) => {
        const y = top + i * storeyH;
        return (
          <g key={`${f.block}-${f.floor}`}>
            {i > 0 && <line x1={x0} x2={x0 + bodyW} y1={y} y2={y} stroke="#e2e8f0" />}
            <text x={x0 + 4} y={y + 18} fontSize="7" fill="#64748b">{(f.floor.match(/\d+/) ?? ['G'])[0]}</text>
            {f.rooms.slice(0, perRow).map((r, j) => {
              const st = roomState(r);
              const fill = st === 'maintenance' ? `url(#${idKey}-hatch)` : st === 'occupied' ? BED.occupied : st === 'partly' ? '#93c5fd' : BED.free;
              return (
                <g key={r.hostelRoomId}>
                  <rect x={x0 + 20 + j * 24} y={y + 7} width="16" height="16" rx="3" fill={fill} stroke="#fff" strokeWidth="2">
                    <title>{`Room ${r.roomNo}: ${r.occupiedBeds}/${r.capacity} beds taken${r.roomStatus === 'Maintenance' ? ' (maintenance)' : ''}`}</title>
                  </rect>
                </g>
              );
            })}
          </g>
        );
      })}
      {/* door + ground */}
      <rect x={x0 + bodyW - 24} y={top + storeys * storeyH - 20} width="18" height="20" rx="3" fill={deep} opacity="0.75" /><circle cx={x0 + bodyW - 10} cy={top + storeys * storeyH - 10} r="1.4" fill="#fff" />
      <rect x="10" y={top + storeys * storeyH} width={W - 20} height="5" rx="2" fill="#94a3b8" opacity="0.6" />
      <text x={W / 2} y={H - 10} textAnchor="middle" fontSize="9" fill="#475569">
        {floors.length ? `${groups.length} block${groups.length === 1 ? '' : 's'} · ${floors.length} floor${floors.length === 1 ? '' : 's'} · ${rooms.length} rooms` : 'No rooms yet'}
      </text>
    </svg>
  );
}

/* ------------------------------------------------------------------------------------------ floor plan */
export function FloorPlanArt({ block, floor, rooms, idKey = 'f' }) {
  const cols = Math.min(2, Math.max(1, rooms.length));   // two rooms a row: every floor plan is drawn at the same scale
  const rows = Math.ceil(rooms.length / cols) || 1;
  const cw = 128, ch = 70, pad = 12;
  const W = pad * 2 + cols * cw + (cols - 1) * 8, H = pad * 2 + rows * ch + (rows - 1) * 8 + 16;
  return (
    <svg className="hostel-floor" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${block}, ${floor}: ${rooms.length} rooms`}>
      <defs><Hatch id={`${idKey}-hatch`} /></defs>
      <rect x="1" y="1" width={W - 2} height={H - 2} rx="10" fill="var(--surface)" stroke="var(--border)" />
      {/* corridor */}
      <rect x={pad} y={H - pad - 10} width={W - pad * 2} height="8" rx="3" fill="#e2e8f0" />
      {rooms.map((r, i) => {
        const cx = pad + (i % cols) * (cw + 8), cy = pad + Math.floor(i / cols) * (ch + 8);
        const maint = r.roomStatus === 'Maintenance';
        const beds = Number(r.capacity);
        const per = Math.min(beds, 4);
        return (
          <g key={r.hostelRoomId}>
            <title>{`Room ${r.roomNo} · ${r.roomTypeName} · ${r.occupiedBeds}/${r.capacity} beds taken${maint ? ' · maintenance' : ''}`}</title>
            <rect x={cx} y={cy} width={cw} height={ch} rx="8" fill={maint ? '#fffbeb' : '#f8fafc'} stroke={maint ? BED.maintenance : '#cbd5e1'} strokeWidth={maint ? 1.5 : 1} />
            <text x={cx + 8} y={cy + 15} fontSize="11" fontWeight="700" fill="#0f172a">{r.roomNo}</text>
            <text x={cx + cw - 8} y={cy + 15} fontSize="8" textAnchor="end" fill="#64748b">{String(r.roomTypeName).slice(0, 14)}</text>
            {Array.from({ length: beds }, (_, b) => {
              const bx = cx + 8 + (b % per) * ((cw - 16) / per), by = cy + 24 + Math.floor(b / per) * 20;
              const fill = maint ? `url(#${idKey}-hatch)` : b < Number(r.occupiedBeds) ? BED.occupied : BED.free;
              return <rect key={b} x={bx} y={by} width={(cw - 16) / per - 4} height="15" rx="4" fill={fill} stroke="#fff" strokeWidth="2" />;
            })}
          </g>
        );
      })}
      <text x={pad} y={H - 4} fontSize="8" fill="#64748b">corridor</text>
    </svg>
  );
}

/* ================================================================================ shared visual pieces (UI refresh) */

/** ♂ / ♀ sign alone (small), with the word for screen readers. */
export function GenderIcon({ gender, size = 14 }) {
  const f = gender === 'Female';
  const m = gender === 'Male';
  if (!f && !m) return null;
  const c = f ? '#db2777' : '#2563eb';
  return (
    <svg className="gender-icon" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={f ? 'Female' : 'Male'}>
      <title>{f ? 'Female' : 'Male'}</title>
      {f ? <g stroke={c} strokeWidth="2.6" fill="none" strokeLinecap="round"><circle cx="12" cy="9" r="6" /><path d="M12 15v7M8.5 19h7" /></g>
        : <g stroke={c} strokeWidth="2.6" fill="none" strokeLinecap="round"><circle cx="10" cy="14" r="6" /><path d="M14.5 9.5L21 3M15.5 3H21v5.5" /></g>}
    </svg>
  );
}

const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** A student's photo (from Student Records) or their initials, with a ♂ / ♀ mark. */
export function StudentAvatar({ id, name, gender, photoPath, size = 44 }) {
  const tone = gender === 'Female' ? 'f' : gender === 'Male' ? 'm' : 'n';
  const fallback = <span className={`av-initials av-${tone}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;
  return (
    <span className={`av av-${tone}`} style={{ width: size, height: size }}>
      <AuthImg url={photoUrl('student', id, photoPath)} alt={name} className="av-img" style={{ width: size, height: size }} fallback={fallback} />
      {gender && <span className="av-badge"><GenderIcon gender={gender} size={Math.max(11, size * 0.28)} /></span>}
    </span>
  );
}

/** Initials avatar for staff (no photo call needed in lists). */
export function PersonChip({ name, sub, tone = 'n' }) {
  return (
    <span className="pchip">
      <span className={`av-initials av-${tone}`} style={{ width: 26, height: 26, fontSize: 10.5 }}>{initials(name)}</span>
      <span><b>{name}</b>{sub && <small>{sub}</small>}</span>
    </span>
  );
}

export const ClockIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);

/** Small building with the floor of the room highlighted: "Block A / Floor 2". */
export function BlockFloorThumb({ blockFloor, type, size = 46 }) {
  const { block, floor } = splitBlockFloor(blockFloor);
  const n = /ground/i.test(floor) ? 0 : Math.min(4, Number((floor.match(/\d+/) ?? [1])[0]));
  const storeys = Math.max(3, n + 1);
  const c = type === 'Girls' ? '#db2777' : '#2563eb';
  const h = 10 + storeys * 9;
  return (
    <span className="bf-thumb" title={`${block} · ${floor}`}>
      <svg width={size} height={size} viewBox={`0 0 40 ${h + 6}`} aria-hidden="true">
        <path d={`M4 10 L20 2 L36 10 Z`} fill={c} opacity="0.85" />
        <rect x="6" y="10" width="28" height={storeys * 9} rx="1.5" fill="#fff" stroke="#cbd5e1" />
        {Array.from({ length: storeys }, (_, i) => {
          const fl = storeys - 1 - i;          // top storey first
          const on = fl === n;
          return <g key={i}>{[10, 18, 26].map((x) => <rect key={x} x={x} y={12 + i * 9} width="5" height="5" rx="1" fill={on ? c : '#e2e8f0'} />)}</g>;
        })}
        <rect x="2" y={10 + storeys * 9} width="36" height="2.5" rx="1" fill="#94a3b8" />
      </svg>
      <span><b>{block}</b><small>{floor}</small></span>
    </span>
  );
}

/** Shift picture: sunrise (morning), sun (afternoon / evening), moon (night). Chosen from the name, else the start hour. */
export function shiftKind(name = '', start = '') {
  if (/night/i.test(name)) return 'night';
  if (/morning/i.test(name)) return 'morning';
  if (/afternoon|evening/i.test(name)) return /evening/i.test(name) ? 'evening' : 'afternoon';
  const h = Number(String(start).slice(0, 2));
  return h >= 20 || h < 4 ? 'night' : h < 11 ? 'morning' : h < 16 ? 'afternoon' : 'evening';
}
export function ShiftArt({ name, start, size = 64 }) {
  const k = shiftKind(name, start);
  const sky = { morning: ['#fde68a', '#fef3c7'], afternoon: ['#7dd3fc', '#e0f2fe'], evening: ['#fdba74', '#fce7f3'], night: ['#1e3a8a', '#4338ca'] }[k];
  return (
    <svg className="shift-art" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${name} shift`}>
      <defs><linearGradient id={`sk-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky[0]} /><stop offset="1" stopColor={sky[1]} /></linearGradient></defs>
      <rect width="64" height="64" rx="16" fill={`url(#sk-${k})`} />
      {k === 'morning' && <g><circle cx="32" cy="40" r="11" fill="#f59e0b" /><g stroke="#f59e0b" strokeWidth="3" strokeLinecap="round">{[[32, 20, 32, 25], [16, 27, 20, 30], [48, 27, 44, 30], [10, 40, 15, 40], [54, 40, 49, 40]].map((l, i) => <line key={i} x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} />)}</g><rect x="6" y="44" width="52" height="14" fill="#86efac" /></g>}
      {k === 'afternoon' && <g><circle cx="32" cy="28" r="12" fill="#fbbf24" /><g stroke="#fbbf24" strokeWidth="3" strokeLinecap="round">{Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return <line key={i} x1={32 + Math.cos(a) * 16} y1={28 + Math.sin(a) * 16} x2={32 + Math.cos(a) * 20} y2={28 + Math.sin(a) * 20} />; })}</g><ellipse cx="44" cy="46" rx="12" ry="6" fill="#fff" opacity="0.9" /></g>}
      {k === 'evening' && <g><circle cx="32" cy="42" r="12" fill="#f97316" /><rect x="0" y="42" width="64" height="22" fill="#fb923c" opacity="0.35" /><g stroke="#fff" strokeWidth="2" opacity="0.7"><line x1="14" y1="48" x2="50" y2="48" /><line x1="20" y1="53" x2="44" y2="53" /></g></g>}
      {k === 'night' && <g><path d="M38 14a16 16 0 1 0 12 26A13 13 0 0 1 38 14z" fill="#fde68a" />{[[14, 16], [22, 10], [12, 30], [50, 14], [54, 26]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.6" fill="#fff" />)}</g>}
    </svg>
  );
}

/* ---------------------------------------------------------------- menu folder tiles (replace the folder emoji) */
const TILE = (from, to, d) => ({ from, to, d });
const FOLDER_TILES = {
  'Hostel Setup': TILE('#2563eb', '#7c3aed', ['M4 20V9l8-5 8 5v11', 'M9 20v-5h6v5', 'M8 11h2M14 11h2']),
  'Hostel Students': TILE('#0d9488', '#22c55e', ['M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6', 'M3 15h18', 'M7 10V8a2 2 0 1 1 4 0v2', 'M3 18v2M21 18v2']),
  'Daily Operations': TILE('#f59e0b', '#ef4444', ['M9 4h6v3H9z', 'M7 5H5v15h14V5h-2', 'M8.5 13l2.5 2.5L16 10']),
  'Wardens & Staff': TILE('#db2777', '#8b5cf6', ['M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z', 'M12 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M8.5 17a4 4 0 0 1 7 0']),
  // Transport Management folders
  'Transport Setup': TILE('#f59e0b', '#ea580c', ['M5 17V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11z', 'M5 11h14', 'M8 20v-3M16 20v-3', 'M8 14h.01M16 14h.01']),
  'Fuel & Maintenance': TILE('#16a34a', '#0d9488', ['M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16', 'M3 21h12', 'M4 10h10', 'M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3']),
  'Driver Duty': TILE('#7c3aed', '#db2777', ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M3.5 12H10M14 12h6.5M12 14v7']),
  'GPS Tracking': TILE('#0d9488', '#2563eb', ['M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z', 'M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z']),
  Assignments: TILE('#0891b2', '#2563eb', ['M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7']),
  // Fees & Billing folders
  'Fee Counter': TILE('#16a34a', '#0d9488', ['M3 7h18v10H3z', 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6 10v.01M18 14v.01']),
  'Fee Setup': TILE('#7c3aed', '#2563eb', ['M4 6h16M4 12h16M4 18h10', 'M18 16l2 2-2 2']),
  'Fee Reports': TILE('#ea580c', '#db2777', ['M4 20V10M10 20V4M16 20v-7M22 20H2']),
  // Leave folder (Leave Request, Leave Approval, Leave Types): a calendar with the days off marked
  Leave: TILE('#6366f1', '#0d9488', ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M4 10h16', 'M8 3v4M16 3v4', 'M8 14h3v3H8z', 'M13 14h3']),
  'Fines & Concessions': TILE('#d97706', '#7c3aed', ['M20 12v9H4v-9', 'M2 7h20v5H2z', 'M12 21V7', 'M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z', 'M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z']),
};
/** Gradient icon tile for a menu folder, or null when the folder has none. */
export function folderArt(name, size = 22) {
  const t = FOLDER_TILES[name];
  if (!t) return null;
  return tileSvg(t, `ft-${name.replace(/\W/g, '')}`, size);
}

/* ------------------------------------------------- screen icon tiles (drawn icons that say what the screen does) */
const CAL = ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M4 10h16', 'M8 3v4M16 3v4'];
const SCREEN_TILES = {
  // Student Leave: a calendar with a student's graduation cap on the day off
  STUDENT_LEAVE: TILE('#f97316', '#e11d48', [...CAL, 'M7.5 15l4.5-2.2 4.5 2.2-4.5 2.2z', 'M9.5 16v1.6c1.5 1 3.5 1 5 0V16']),
  // Leave Request: a leave letter going out (sheet with lines and a send arrow)
  LEAVE: TILE('#6366f1', '#2563eb', ['M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8l4 4v5', 'M8 9h6M8 13h5M8 17h3', 'M15 18h6M18.5 15.5L21 18l-2.5 2.5']),
  // Leave Approval: a calendar with a big tick
  LEAVE_APPROVAL: TILE('#16a34a', '#0d9488', [...CAL, 'M8.5 15l2.5 2.5 4.5-5']),
  // Leave Types: a calendar with a tag
  LEAVE_TYPE: TILE('#7c3aed', '#db2777', [...CAL, 'M9 13h4l3 3-3 3H9z', 'M11 16h.01']),
  // My Exam Seat: a desk with a chair and a pin on it
  MY_EXAM_SEAT: TILE('#2563eb', '#7c3aed', ['M3 10h18', 'M5 10v9M19 10v9', 'M9 15h6v4M9 15v4', 'M12 7.5s-2-1.7-2-3.2a2 2 0 1 1 4 0c0 1.5-2 3.2-2 3.2z']),
  // Lesson Plan: an open book with a tick
  LESSON_PLAN: TILE('#0d9488', '#2563eb', ['M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5z', 'M12 6.5v13', 'M14.8 11.5l1.5 1.5 2.7-3']),
  // Homework Management: a notebook with a pencil
  HOMEWORK: TILE('#2563eb', '#7c3aed', ['M13 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5', 'M3 8h3M3 12h3M3 16h3', 'M9.5 8h6M9.5 12h3', 'M14 19.5l5.5-5.5 2 2-5.5 5.5H14z']),
  // Homework Submission: a tray that receives a checked sheet
  HOMEWORK_SUBMISSION: TILE('#16a34a', '#0d9488', ['M3 14h5l1.5 3h5l1.5-3h5v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M6 14V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v9', 'M9.5 8.5l1.8 1.8 3.4-3.6']),
  // Assignment Management: a clipboard with a star
  ASSIGNMENT: TILE('#7c3aed', '#db2777', ['M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2', 'M8 3h8v4H8z', 'M12 10.2l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z']),
  // My Fees: a card with a rupee sign
  MY_FEES: TILE('#16a34a', '#2563eb', ['M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 9.5h18', 'M10 11.5h5M10 13.5h5M11 11.5c2.6 0 2.6 3.5 0 3.5l2.8 2.8']),
};
/** Drawn icon tile for a screen, or null when the screen uses its emoji. */
export function screenArt(code, size = 22) {
  const t = SCREEN_TILES[code];
  return t ? tileSvg(t, `st-${code}`, size) : null;
}

function tileSvg(t, id, size) {
  return (
    <svg className="folder-tile" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={t.from} /><stop offset="1" stopColor={t.to} /></linearGradient></defs>
      <rect width="24" height="24" rx="7" fill={`url(#${id})`} />
      <g transform="translate(3 3) scale(0.75)" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{t.d.map((p) => <path key={p} d={p} />)}</g>
    </svg>
  );
}

/** Slim illustrated header for the hostel screens. */
export function HostelBanner({ title, text, tone = 'blue', art, children }) {
  return (
    <section className={`hb hb-${tone}`}>
      {art && <div className="hb-art" aria-hidden="true">{art}</div>}
      <div className="hb-text"><h2>{title}</h2>{text && <p>{text}</p>}</div>
      {children && <div className="hb-side">{children}</div>}
    </section>
  );
}
/** Banner picture for Student Room Allocation: a bed with a key tag. */
export const BedArt = ({ size = 76 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <defs><linearGradient id="bed-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ccfbf1" /><stop offset="1" stopColor="#99f6e4" /></linearGradient></defs>
    <rect width="64" height="64" rx="16" fill="url(#bed-g)" />
    <rect x="9" y="30" width="46" height="12" rx="3" fill="#0d9488" />
    <rect x="9" y="22" width="12" height="9" rx="3" fill="#fff" />
    <rect x="22" y="24" width="33" height="7" rx="3" fill="#5eead4" />
    <rect x="9" y="42" width="4" height="8" rx="1.5" fill="#115e59" /><rect x="51" y="42" width="4" height="8" rx="1.5" fill="#115e59" />
    <g transform="translate(40 8)"><circle cx="6" cy="6" r="5" fill="none" stroke="#f59e0b" strokeWidth="2.5" /><path d="M10 9l7 7M14 13l2-2M16 15l2-2" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" /></g>
  </svg>
);