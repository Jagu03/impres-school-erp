import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { ExamHallArt } from '../components/StudentArt.jsx';
import { fmtDate, isoDate } from '../format.js';
import { GROUP_COLORS, SESSION_SHORT, classWisePdf, deskLabelsPdf, doorChartPdf, roomWisePdf, rollLabel, seatName, shortClass } from '../components/examSeating.js';

/*
 * Exam Seating Allocation (backend: Controllers/ExamSeatingControllers.cs, Services/SeatingPlanner.cs,
 * database/School/39_ExamSeating.sql).
 *   Exam Room Layout   : each room's desks (rows x columns), seats per desk, desks not used and damaged seats.
 *   Seating Allocation : seating plans per exam date and session; Generate seats with a pattern, move / swap by hand,
 *                        Publish (students see it in My Exam Seat) and Lock; print desk labels and charts.
 *   Seating Reports    : the printable reports and the full seat list (Excel / PDF).
 *   My Exam Seat       : (student login) room, desk and seat, with a small map of the room.
 * Seats on a desk are numbered from the students' left: 1 = Left Corner, last = Right Corner, between = Middle.
 */

const plus = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return isoDate(d); };
const day = (v) => String(v ?? '').slice(0, 10);
const gColor = (g) => GROUP_COLORS[(Math.max(1, Number(g) || 1) - 1) % GROUP_COLORS.length];
const blockedSet = (text) => new Set(String(text ?? '').split(',').map((v) => Number(v)).filter((n) => n > 0));
/** damaged seats "3-1,7-2" → Set {"3-1", "7-2"} */
const damagedSet = (text) => new Set(String(text ?? '').split(',').map((v) => v.trim()).filter((v) => /^\d+-\d+$/.test(v)));
/** usable seats of a room when S students sit on each desk */
function roomSeats(room, S) {
  const total = Number(room.deskRows) * Number(room.deskColumns);
  if (!total) return 0;
  const blocked = blockedSet(room.blockedDesks);
  const desks = total - [...blocked].filter((d) => d <= total).length;
  const damaged = [...damagedSet(room.blockedSeats)].map((v) => v.split('-').map(Number)).filter(([d, k]) => d <= total && !blocked.has(d) && k <= S).length;
  return desks * S - damaged;
}
const SESSIONS = ['Morning', 'Afternoon', 'Full day'];
const STATUS = { Draft: ['', '✏️ Draft'], Published: ['s-ok', '📢 Published'], Locked: ['s-done', '🔒 Locked'] };
const statusChip = (s) => { const [c, l] = STATUS[s] ?? ['', s]; return <span className={`status ${c}`}>{l}</span>; };

/** The four patterns of the request (1 to 4). */
const PATTERNS = [
  { key: 'desk2', pattern: 'Desk', seats: 2, no: '①', title: 'Two per desk, mixed', text: 'Right Corner: 1st standard, Left Corner: 2nd standard, on every desk.' },
  { key: 'desk3', pattern: 'Desk', seats: 3, no: '②', title: 'Three per desk', text: 'Right Corner: 1st standard, Middle: 3rd standard, Left Corner: 2nd standard.' },
  { key: 'vmix', pattern: 'VerticalMixed', seats: null, no: '③', title: 'Vertical, mixed', text: 'Standards alternate down each column and side by side, like a chessboard.' },
  { key: 'vsame', pattern: 'VerticalSame', seats: null, no: '④', title: 'Vertical, same standard', text: 'Each column is one standard; the next column the next standard.' },
];
const patternOf = (p) => PATTERNS.find((x) => x.pattern === p.pattern && (x.seats == null || x.seats === Number(p.seatsPerDesk))) ?? PATTERNS[0];
const patternLabel = (pattern, seats) => `${patternOf({ pattern, seatsPerDesk: seats }).no} ${patternOf({ pattern, seatsPerDesk: seats }).title}${pattern !== 'Desk' ? ` · ${seats} per desk` : ''}`;

/** The four steps of a seating plan, with the one to do now. */
function PlanFlow({ p, seated }) {
  const now = !seated ? 1 : p.status === 'Draft' ? 2 : p.status === 'Published' ? 3 : 4;
  const steps = [
    ['Plan made', '✓'],
    ['Students seated', 'Press ⚙️ Generate seats.'],
    ['Published', 'Check the rooms below (tap a student, then a seat, to move). Then press 📢 Publish so students see their seat.'],
    ['Locked', 'Print the desk labels and room lists. On the exam day press 🔒 Lock.'],
  ];
  return (
    <div className="es-flow card">
      <ol>{steps.map(([l], i) => <li key={l} className={i < now ? 'done' : i === now ? 'on' : ''}><span>{i < now ? '✓' : i + 1}</span><div>{l}</div></li>)}</ol>
      <p>{now >= 4 ? '🎉 All done. The seats are fixed; print the reports below.' : <>👉 <b>Next:</b> {steps[now][1]}</>}</p>
    </div>
  );
}

/** a mini drawing of a pattern for the pattern cards */
function PatternPic({ p }) {
  const cells = [];
  const S = p.seats ?? 2;
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      const seatsInDesk = [];
      for (let k = 0; k < S; k += 1) {
        const col = c * S + k;
        // seat k from the left; Desk pattern: Right Corner = 1st, Left Corner = 2nd, Middle = 3rd standard
        const g = p.pattern === 'Desk' ? (k === S - 1 ? 1 : k === 0 ? 2 : 3) : p.pattern === 'VerticalMixed' ? ((r + col) % 2) + 1 : (col % 2) + 1;
        seatsInDesk.push(<i key={k} style={{ background: gColor(g) }} />);
      }
      cells.push(<span key={`${r}-${c}`}>{seatsInDesk}</span>);
    }
  }
  return <div className="es-pic" aria-hidden="true">{cells}</div>;
}

/** A small picture of a chair (seen from above: seat with the backrest at the back). */
const ChairIcon = ({ tone = 'ok', size = 22 }) => (
  <svg className={`es-chair-ico ${tone}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="3" width="16" height="13" rx="3" className="seat" />
    <rect x="3" y="16" width="18" height="5" rx="2" className="back" />
    {tone === 'bad' && <path d="M7 6 L17 14 M17 6 L7 14" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />}
  </svg>
);
/** A small picture of a desk (table top) with S chairs behind it. */
const DeskIcon = ({ seats = 2, size = 44 }) => (
  <svg width={size} height={size * 0.75} viewBox="0 0 40 30" aria-hidden="true" className="es-desk-ico">
    <rect x="2" y="2" width="36" height="11" rx="2.5" className="top" />
    {Array.from({ length: seats }, (_, k) => {
      const w = 36 / seats; const x = 2 + k * w + w / 2 - 5;
      return <g key={k}><rect x={x} y="16" width="10" height="8" rx="2" className="seat" /><rect x={x - 0.5} y="24" width="11" height="3.5" rx="1.5" className="back" /></g>;
    })}
  </svg>
);

/* ============================================================================================== room grid */
/**
 * One room drawn as tables with chairs (board at the top, students face the board).
 * seats: rows of FetchExamSeatAllocation for this room. onSeat(seatOrNull, deskNo, seatNo) when editable;
 * selectedId = the student picked to move. Desks not used and damaged seats are shown and cannot be used.
 */
function RoomGrid({ room, seatsPerDesk, seats, clashes, selectedId, highlightId, onSeat, editable, compact }) {
  const rows = Number(room.deskRows) || 0; const cols = Number(room.deskColumns) || 0; const S = Number(seatsPerDesk) || 1;
  const blocked = blockedSet(room.blockedDesks);
  const damaged = damagedSet(room.blockedSeats);
  const at = useMemo(() => new Map(seats.map((s) => [`${s.deskNo}-${s.seatNo}`, s])), [seats]);
  if (!rows || !cols) return <p className="muted">This room has no desk layout.</p>;
  const desks = [];
  for (let r = 1; r <= rows; r += 1) {
    for (let c = 1; c <= cols; c += 1) {
      const d = (r - 1) * cols + c;
      if (blocked.has(d)) {
        desks.push(<div key={d} className="es-unit off" title={`Desk ${d}: not used`}><div className="es-table">{!compact && <>D{d} · not used</>}</div><div className="es-chairs" /></div>);
        continue;
      }
      const cells = [];
      for (let k = 1; k <= S; k += 1) {
        const s = at.get(`${d}-${k}`);
        const bad = damaged.has(`${d}-${k}`);
        const pos = seatName(k, S);
        const cls = ['es-chair', s ? 'on' : bad ? 'bad' : 'empty', s && clashes?.has(s.studentId) ? 'clash' : '', s && s.studentId === selectedId ? 'picked' : '',
          s && s.studentId === highlightId ? 'found' : '', editable && !bad && (s || selectedId) ? 'click' : ''].filter(Boolean).join(' ');
        const label = s ? `${s.studentName} · ${rollLabel(s)} · ${s.classSectionName} · Desk ${d}, ${pos}` : bad ? `Desk ${d}, ${pos}: damaged seat` : `Desk ${d}, ${pos}: empty`;
        const inner = s
          ? <><b>{compact ? `${shortClass(s.className)}${s.sectionName}-${s.rollNo ?? ''}` : rollLabel(s)}</b>{!compact && <small>{String(s.studentName).split(' ')[0]}</small>}</>
          : bad ? <><ChairIcon tone="bad" size={compact ? 12 : 18} />{!compact && <small>Damaged</small>}</>
            : !compact && <ChairIcon tone="empty" size={18} />;
        const tag = !compact && <em className="es-pos">{pos}</em>;
        cells.push(editable && !bad
          ? <button key={k} type="button" className={cls} style={s ? { '--gc': gColor(s.groupOrder) } : undefined} title={label} aria-label={label} onClick={() => onSeat?.(s ?? null, d, k)}>{inner}{tag}</button>
          : <span key={k} className={cls} style={s ? { '--gc': gColor(s.groupOrder) } : undefined} title={label}>{inner}{tag}</span>);
      }
      desks.push(
        <div key={d} className="es-unit">
          <div className="es-table">{compact ? '' : `Desk ${d}`}</div>
          <div className="es-chairs" style={{ gridTemplateColumns: `repeat(${S}, minmax(0, 1fr))` }}>{cells}</div>
        </div>,
      );
    }
  }
  return (
    <div className={`es-room ${compact ? 'compact' : ''}`}>
      <div className="es-board">{compact ? 'Board' : '🟩 Board / front of the room'}</div>
      <div className="es-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(${compact ? 30 : Math.max(96, S * 62)}px, 1fr))` }}>{desks}</div>
      {!compact && <div className="es-back">Back of the room · 🚪</div>}
    </div>
  );
}

/** Students whose desk neighbour (or, in the vertical mixed pattern, the student in front) is of the same standard. */
function findClashes(seats, pattern) {
  const at = new Map(seats.map((s) => [`${s.roomId}-${s.deskRow}-${s.deskColumn}-${s.seatNo}`, s]));
  const out = new Set();
  seats.forEach((s) => {
    for (const n of seats) {
      if (n !== s && n.roomId === s.roomId && n.deskNo === s.deskNo && n.groupOrder === s.groupOrder && Math.abs(n.seatNo - s.seatNo) === 1) out.add(s.studentId);
    }
    if (pattern === 'VerticalMixed') {
      const f = at.get(`${s.roomId}-${s.deskRow - 1}-${s.deskColumn}-${s.seatNo}`);
      if (f && f.groupOrder === s.groupOrder) out.add(s.studentId);
    }
  });
  return out;
}

/** Legend of the room pictures. */
const RoomLegend = ({ children }) => (
  <div className="es-legend es-room-legend">
    <span><ChairIcon tone="empty" size={16} /> Good seat</span>
    <span><ChairIcon tone="bad" size={16} /> Damaged seat</span>
    <span><i className="es-legend-off" /> Desk not used</span>
    {children}
  </div>
);

/* ======================================================================================== Exam Room Layout */
function Stepper({ label, value, min, max, onChange, hint }) {
  const n = Number(value) || min;
  return (
    <div className="es-stepper">
      <span>{label}</span>
      <div>
        <button type="button" className="btn small" disabled={n <= min} onClick={() => onChange(n - 1)} aria-label={`Fewer ${label}`}>−</button>
        <input type="number" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
        <button type="button" className="btn small" disabled={n >= max} onClick={() => onChange(n + 1)} aria-label={`More ${label}`}>+</button>
      </div>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}

function LayoutDrawer({ room, onClose, onDone }) {
  const [f, setF] = useState({ deskRows: room.deskRows ?? 5, deskColumns: room.deskColumns ?? 4, seatsPerDesk: room.seatsPerDesk ?? 2, remarks: room.remarks ?? '' });
  const [blocked, setBlocked] = useState(() => blockedSet(room.blockedDesks));
  const [damaged, setDamaged] = useState(() => damagedSet(room.blockedSeats));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = Math.max(1, Math.min(30, Number(f.deskRows) || 1)); const cols = Math.max(1, Math.min(12, Number(f.deskColumns) || 1));
  const S = Number(f.seatsPerDesk);
  const total = rows * cols;
  const offDesks = [...blocked].filter((d) => d <= total);
  const badSeats = [...damaged].map((v) => v.split('-').map(Number)).filter(([d, k]) => d <= total && !blocked.has(d) && k <= S);
  const usableDesks = total - offDesks.length;
  const usableSeats = usableDesks * S - badSeats.length;
  const toggleDesk = (d) => setBlocked((b) => { const n = new Set(b); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const toggleSeat = (d, k) => setDamaged((b) => { const n = new Set(b); const key = `${d}-${k}`; if (n.has(key)) n.delete(key); else n.add(key); return n; });

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post(`/exam-seating/rooms/${room.roomId}`, {
        deskRows: rows, deskColumns: cols, seatsPerDesk: S, remarks: f.remarks,
        blockedDesks: offDesks.sort((a, b) => a - b).join(','),
        blockedSeats: badSeats.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([d, k]) => `${d}-${k}`).join(','),
      });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <Drawer wide kicker="Exam Room Layout" title={`Room ${room.roomNo}${room.roomName ? ` · ${room.roomName}` : ''}`} onClose={onClose} onSubmit={submit}
      footer={<><span className="muted small">{usableSeats} usable seats</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : '✓ Save layout'}</button></>}>
      <Flash error={error} />
      <div className="es-lay-top">
        <div className="es-lay-size">
          <h4 className="es-step">1 · How many desks?</h4>
          <Stepper label="Rows (front to back)" value={f.deskRows} min={1} max={30} onChange={(v) => setF({ ...f, deskRows: v })} />
          <Stepper label="Desks in each row" value={f.deskColumns} min={1} max={12} onChange={(v) => setF({ ...f, deskColumns: v })} />
          <h4 className="es-step">2 · Seats on each desk</h4>
          <div className="es-seat-choice">
            {[1, 2, 3].map((n) => (
              <button key={n} type="button" className={`es-seat-opt ${S === n ? 'on' : ''}`} onClick={() => setF({ ...f, seatsPerDesk: n })} aria-pressed={S === n}>
                <DeskIcon seats={n} /><b>{n} {n === 1 ? 'seat' : 'seats'}</b>
                <small>{n === 1 ? 'Single' : n === 2 ? 'Left & Right Corner' : 'Left, Middle, Right'}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="es-lay-sum">
          <div><b>{usableDesks}</b><span>usable desks</span></div>
          <div className="good"><b>{usableSeats}</b><span>exam seats</span></div>
          <div className={badSeats.length ? 'bad' : ''}><b>{badSeats.length}</b><span>damaged seats</span></div>
          <div className={offDesks.length ? 'warn' : ''}><b>{offDesks.length}</b><span>desks not used</span></div>
          <p className="muted small">Room Master capacity: {room.capacity ?? '—'}</p>
        </div>
      </div>

      <h4 className="es-step">3 · Mark damaged seats and unused desks</h4>
      <div className="es-howtap">
        <span><ChairIcon tone="bad" size={18} /> Tap a <b>chair</b> to mark that seat damaged (tap again when repaired).</span>
        <span><i className="es-legend-off" /> Tap a <b>table</b> to mark the whole desk not used.</span>
        {(offDesks.length > 0 || badSeats.length > 0) && <button type="button" className="link-btn" onClick={() => { setBlocked(new Set()); setDamaged(new Set()); }}>↺ Clear all marks</button>}
      </div>
      <div className="es-room es-room-edit">
        <div className="es-board">🟩 Board / front of the room</div>
        <div className="es-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(${Math.max(76, S * 46)}px, 1fr))` }}>
          {Array.from({ length: total }, (_, i) => i + 1).map((d) => {
            const off = blocked.has(d);
            return (
              <div key={d} className={`es-unit ${off ? 'off' : ''}`}>
                <button type="button" className="es-table pick" onClick={() => toggleDesk(d)} aria-pressed={off} title={off ? `Desk ${d}: not used (tap to use it)` : `Desk ${d} (tap if the desk is not used)`}>
                  {off ? `D${d} · not used` : `Desk ${d}`}
                </button>
                <div className="es-chairs" style={{ gridTemplateColumns: `repeat(${S}, minmax(0, 1fr))` }}>
                  {!off && Array.from({ length: S }, (_, i) => i + 1).map((k) => {
                    const bad = damaged.has(`${d}-${k}`);
                    return (
                      <button key={k} type="button" className={`es-chair pick ${bad ? 'bad' : 'empty'}`} onClick={() => toggleSeat(d, k)} aria-pressed={bad}
                        title={`Desk ${d}, ${seatName(k, S)}${bad ? ': damaged (tap when repaired)' : ' (tap if damaged)'}`}>
                        <ChairIcon tone={bad ? 'bad' : 'empty'} size={20} /><em className="es-pos">{seatName(k, S)}</em>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="es-back">Back of the room · 🚪</div>
      </div>
      <label className="wide es-lay-remarks">Remarks<input maxLength={300} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} placeholder="e.g. desk 7 right corner chair broken, fan noise near desk 12" /></label>
    </Drawer>
  );
}

export function ExamRoomLayout({ rights }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all');
  const load = useCallback(() => api.get('/exam-seating/rooms').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const all = rows ?? [];
  const ready = all.filter((r) => r.hasLayout);
  const FILTERS = [['all', 'All rooms', all.length], ['ready', '✓ Ready', ready.length], ['todo', '⚠️ Not set up', all.length - ready.length],
    ['damage', '🛠️ Has damage', ready.filter((r) => Number(r.damagedSeats) > 0 || blockedSet(r.blockedDesks).size > 0).length]];
  const list = all
    .filter((r) => show === 'all' || (show === 'ready' ? r.hasLayout : show === 'todo' ? !r.hasLayout : r.hasLayout && (Number(r.damagedSeats) > 0 || blockedSet(r.blockedDesks).size > 0)))
    .filter((r) => !search || `${r.roomNo} ${r.roomName ?? ''} ${r.buildingName ?? ''} ${r.roomTypeName}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Exam Room Layout" text="Draw each exam room once: rows of desks, seats on each desk, and any damaged seats or desks not to use. Seating Allocation seats students only on good seats."
        art={<DeskIcon seats={2} size={86} />} />
      <Flash error={error} />
      <div className="hw-tiles">
        {[['Rooms', all.length, '#2563eb'], ['Ready for exams', ready.length, '#16a34a'], ['Exam seats', ready.reduce((a, r) => a + roomSeats(r, Number(r.seatsPerDesk)), 0), '#7c3aed'],
          ['Damaged seats', ready.reduce((a, r) => a + Number(r.damagedSeats ?? 0), 0), '#dc2626']].map(([l, v, c]) => <div key={l} className="hw-tile static" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}
      </div>
      <div className="page-head es-filter-bar">
        <div className="fee-tabs">{FILTERS.map(([k, l, n]) => <button key={k} type="button" className={`chip ${show === k ? 'on' : ''}`} onClick={() => setShow(k)}>{l} <small>({n})</small></button>)}</div>
        <input className="search" placeholder="Search room…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!rows ? <div className="card muted center">Loading…</div> : (
        <div className="es-rooms">
          {list.map((r) => {
            const off = blockedSet(r.blockedDesks).size; const bad = Number(r.damagedSeats ?? 0);
            return (
              <article key={r.roomId} className={`card es-room-card ${r.hasLayout ? '' : 'todo'}`}>
                <header>
                  <div><b>Room {r.roomNo}</b>{r.roomName && <span className="muted small"> · {r.roomName}</span>}
                    <div className="muted small">{[r.roomTypeName, r.buildingName, r.floorNo != null ? `Floor ${r.floorNo}` : null].filter(Boolean).join(' · ')}</div></div>
                  {r.hasLayout ? <span className="status s-ok">✓ Ready</span> : <span className="status s-warn">Not set up</span>}
                </header>
                {r.hasLayout ? (
                  <>
                    <div className="es-mini"><RoomGrid compact room={r} seatsPerDesk={r.seatsPerDesk} seats={[]} /></div>
                    <div className="es-room-facts">
                      <span><DeskIcon seats={Number(r.seatsPerDesk)} size={26} /> <b>{r.deskRows}×{r.deskColumns}</b> desks, {r.seatsPerDesk} per desk</span>
                      <span>🪑 <b>{roomSeats(r, Number(r.seatsPerDesk))}</b> seats</span>
                    </div>
                    {(bad > 0 || off > 0) && <div className="es-room-damage">🛠️ {[bad ? `${bad} damaged seat${bad === 1 ? '' : 's'}` : '', off ? `${off} desk${off === 1 ? '' : 's'} not used` : ''].filter(Boolean).join(' · ')}</div>}
                  </>
                ) : (
                  <div className="es-room-none"><DeskIcon seats={2} size={56} /><span className="muted small">Set the desks once to use this room for exams.</span></div>
                )}
                <footer>
                  {r.upcomingPlans > 0 && <span className="muted small">📅 {r.upcomingPlans} upcoming plan{r.upcomingPlans === 1 ? '' : 's'}</span>}
                  <div className="spacer" />
                  {rights?.canEdit && <button type="button" className={`btn small ${r.hasLayout ? '' : 'primary'}`} onClick={() => setEditing(r)}>{r.hasLayout ? '✏️ Change / mark damage' : '+ Set up desks'}</button>}
                </footer>
              </article>
            );
          })}
          {!list.length && <p className="muted">No rooms here. {all.length ? 'Try another filter.' : 'Add rooms in Room Master first.'}</p>}
        </div>
      )}
      {editing && <LayoutDrawer room={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}

/* ====================================================================================== plan wizard (drawer) */
const WIZ_STEPS = [['📝', 'Exam'], ['👥', 'Classes'], ['🪑', 'Seating style'], ['🚪', 'Rooms'], ['✅', 'Check & create']];
const byRoomNo = (a, b) => String(a.roomNo).localeCompare(String(b.roomNo), undefined, { numeric: true });

/** New / change seating plan, one simple question per step. */
function PlanDrawer({ plan, detail, lookups, rooms, onClose, onDone }) {
  const todayIso = isoDate();
  const years = lookups.years ?? [];
  const activeYear = years.find((y) => y.isActive && day(y.fromDate) <= todayIso && day(y.toDate) >= todayIso) ?? years.find((y) => y.isActive) ?? years[0];
  const [step, setStep] = useState(0);
  const [f, setF] = useState(() => (plan ? {
    testId: plan.testId ?? '', examDate: day(plan.examDate), examSession: plan.examSession, planName: plan.planName, pattern: plan.pattern,
    seatsPerDesk: Number(plan.seatsPerDesk), sortBy: plan.sortBy, remarks: plan.remarks ?? '',
  } : { testId: '', examDate: plus(1), examSession: 'Morning', planName: '', pattern: 'Desk', seatsPerDesk: 2, sortBy: 'Roll', remarks: '' }));
  const [picked, setPicked] = useState(() => new Set((detail?.classes ?? []).map((c) => c.classSectionAllotmentId)));
  const [order, setOrder] = useState(() => [...new Set((detail?.classes ?? []).slice().sort((a, b) => a.groupOrder - b.groupOrder).map((c) => c.classId))]);
  const [roomIds, setRoomIds] = useState(() => (detail?.rooms ?? []).slice().sort((a, b) => a.roomOrder - b.roomOrder).map((r) => r.roomId));
  const [invig, setInvig] = useState(() => Object.fromEntries((detail?.rooms ?? []).map((r) => [r.roomId, r.invigilatorStaffId ?? ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));

  const test = (lookups.tests ?? []).find((t) => String(t.testId) === String(f.testId));
  const yearId = test?.acadYearId ?? activeYear?.acadYearId;
  const sections = (lookups.classSections ?? []).filter((c) => c.acadYearId === yearId);
  const classes = [...new Map(sections.map((c) => [c.classId, c])).values()];
  const ticked = sections.filter((c) => picked.has(c.classSectionAllotmentId));
  const tickedClasses = [...new Set(ticked.map((c) => c.classId))];
  const ordered = [...order.filter((c) => tickedClasses.includes(c)), ...tickedClasses.filter((c) => !order.includes(c))];
  const nameOf = (cid) => classes.find((c) => c.classId === cid)?.className ?? '';
  const students = ticked.reduce((a, c) => a + Number(c.strength ?? 0), 0);
  const S = Number(f.seatsPerDesk);
  const usable = (r) => r.hasLayout && Number(r.seatsPerDesk) >= S;
  const seatsIn = (r) => roomSeats(r, S);
  const chosen = roomIds.map((id) => rooms.find((r) => r.roomId === id)).filter(Boolean);
  const seats = chosen.reduce((a, r) => a + seatsIn(r), 0);
  const autoName = `${test?.testName ?? 'Exam'} - ${f.examSession}`;

  // a room that cannot take this many students per desk drops out
  useEffect(() => { setRoomIds((x) => x.filter((id) => { const r = rooms.find((y) => y.roomId === id); return r && usable(r); })); }, [S]); // eslint-disable-line react-hooks/exhaustive-deps

  const [A, B, C] = [nameOf(ordered[0]) || '1st class', nameOf(ordered[1]) || '2nd class', nameOf(ordered[2]) || '3rd class'];
  const STYLES = [
    { key: 'desk2', pattern: 'Desk', seats: 2, title: '2 students on a desk', text: `${A} in the Right Corner, ${B} in the Left Corner of every desk.` },
    { key: 'desk3', pattern: 'Desk', seats: 3, title: '3 students on a desk', text: `${A} in the Right Corner, ${C} in the Middle, ${B} in the Left Corner.` },
    { key: 'vmix', pattern: 'VerticalMixed', seats: null, title: 'Mixed columns', text: `${A} and ${B} take turns down every column, like a chessboard.` },
    { key: 'vsame', pattern: 'VerticalSame', seats: null, title: 'One class per column', text: `Column 1 is ${A}, column 2 is ${B}, and so on.` },
  ];
  const styleKey = patternOf({ pattern: f.pattern, seatsPerDesk: S }).key;
  const style = STYLES.find((s) => s.key === styleKey);
  const suggested = ordered.length >= 3 ? 'desk3' : ordered.length === 2 ? 'desk2' : 'vsame';

  const problems = [
    !f.examDate ? 'Choose the exam date.' : '',
    !ticked.length ? 'Tick the classes writing this exam.' : !students ? 'The ticked classes have no students.' : '',
    '',
    !roomIds.length ? 'Tick a room, or press “Pick rooms for me”.' : seats < students ? `${students - seats} more seats needed: tick one more room.` : '',
    '',
  ];
  const firstProblem = problems.findIndex(Boolean);
  const canReach = (i) => firstProblem === -1 || i <= firstProblem;

  function toggleClass(cid) {
    const secs = sections.filter((c) => c.classId === cid); const all = secs.every((c) => picked.has(c.classSectionAllotmentId));
    setPicked((p) => { const n = new Set(p); secs.forEach((c) => (all ? n.delete(c.classSectionAllotmentId) : n.add(c.classSectionAllotmentId))); return n; });
    if (!order.includes(cid)) setOrder((o) => [...o, cid]);
  }
  function toggleSection(c) {
    setPicked((p) => { const n = new Set(p); if (n.has(c.classSectionAllotmentId)) n.delete(c.classSectionAllotmentId); else n.add(c.classSectionAllotmentId); return n; });
    if (!order.includes(c.classId)) setOrder((o) => [...o, c.classId]);
  }
  const rotate = () => setOrder([...ordered.slice(1), ordered[0]]);
  const chooseStyle = (s) => put({ pattern: s.pattern, seatsPerDesk: s.seats ?? (f.pattern === 'Desk' ? (ordered.length <= 1 ? 1 : 2) : S) });
  const toggleRoom = (id) => setRoomIds((x) => (x.includes(id) ? x.filter((v) => v !== id) : [...x, id]));
  function autoPick() {
    const ids = []; let n = 0;
    for (const r of rooms.filter(usable).sort(byRoomNo)) { if (n >= students) break; ids.push(r.roomId); n += seatsIn(r); }
    setRoomIds(ids);
  }

  async function save(generate) {
    setBusy(true); setError('');
    const body = {
      testId: f.testId ? Number(f.testId) : null, examDate: f.examDate, examSession: f.examSession,
      planName: f.planName || autoName, pattern: f.pattern, seatsPerDesk: S, sortBy: f.sortBy, remarks: f.remarks,
      classes: ticked.map((c) => ({ classSectionAllotmentId: c.classSectionAllotmentId, groupOrder: ordered.indexOf(c.classId) + 1 })),
      rooms: roomIds.map((id, i) => ({ roomId: id, roomOrder: i + 1, invigilatorStaffId: invig[id] ? Number(invig[id]) : null })),
    };
    try {
      const { data } = plan ? await api.put(`/exam-seating/plans/${plan.seatingPlanId}`, body) : await api.post('/exam-seating/plans', body);
      onDone(data.seatingPlanId ?? plan?.seatingPlanId, generate, data.message);
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }
  const last = step === WIZ_STEPS.length - 1;
  const next = (e) => { e?.preventDefault?.(); if (problems[step]) return; if (last) save(true); else setStep(step + 1); };

  const legend = ordered.length > 0 && (
    <div className="es-legend es-wiz-legend">{ordered.map((cid, i) => <span key={cid} style={{ '--gc': gColor(i + 1) }}><i />{nameOf(cid)}</span>)}</div>
  );

  return (
    <Drawer wide kicker={plan ? 'Change seating plan' : 'New seating plan'} title={`Step ${step + 1} of ${WIZ_STEPS.length}: ${WIZ_STEPS[step][1]}`} onClose={onClose} onSubmit={next}
      footer={<>
        {step > 0 ? <button type="button" className="btn" onClick={() => setStep(step - 1)}>← Back</button> : <button type="button" className="btn" onClick={onClose}>Cancel</button>}
        <div className="spacer" />
        {problems[step] && <span className="fee-warn small es-wiz-why">{problems[step]}</span>}
        {last && <button type="button" className="btn" disabled={busy} onClick={() => save(false)}>Save only</button>}
        <button className="btn primary" disabled={busy || !!problems[step]}>{busy ? 'Saving…' : last ? (plan ? '✓ Save and seat again' : '✓ Create and seat students') : 'Next →'}</button>
      </>}>
      <Flash error={error} />
      <ol className="es-wiz-steps">
        {WIZ_STEPS.map(([i, l], k) => (
          <li key={l} className={k === step ? 'on' : k < step ? 'done' : ''}>
            <button type="button" disabled={!canReach(k) || k === step} onClick={() => setStep(k)}><span>{k < step ? '✓' : i}</span>{l}</button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="es-wiz-body">
          <p className="es-wiz-q">Which exam, and when?</p>
          <div className="form-grid drawer-grid">
            <label className="wide">Exam<select value={f.testId} onChange={(e) => { const t = (lookups.tests ?? []).find((x) => String(x.testId) === e.target.value); put({ testId: e.target.value, examDate: t && f.examDate < day(t.startDate) ? day(t.startDate) : f.examDate }); }}>
              <option value="">— Choose the exam (optional) —</option>{(lookups.tests ?? []).map((t) => <option key={t.testId} value={t.testId}>{t.testDisplayName ?? t.testName}</option>)}</select></label>
            <label>Exam date *<DateInput value={f.examDate} onChange={(e) => put({ examDate: e.target.value })} required /></label>
            <div><span className="muted small">Session *</span><div className="fee-tabs">{SESSIONS.map((s) => <button key={s} type="button" className={`chip ${f.examSession === s ? 'on' : ''}`} onClick={() => put({ examSession: s })}>{s === 'Morning' ? '🌅 ' : s === 'Afternoon' ? '🌇 ' : '☀️ '}{s}</button>)}</div></div>
          </div>
          <p className="muted small">Make one seating plan for each exam day and session. For the next day you can copy it.</p>
        </div>
      )}

      {step === 1 && (
        <div className="es-wiz-body">
          <p className="es-wiz-q">Which classes write the exam in these rooms? <span className="muted small">Tap a class. Tap a section to leave it out.</span></p>
          <div className="es-classes">
            {classes.map((c) => {
              const secs = sections.filter((x) => x.classId === c.classId);
              const on = secs.some((x) => picked.has(x.classSectionAllotmentId));
              const count = secs.reduce((a, x) => a + Number(x.strength ?? 0), 0);
              return (
                <div key={c.classId} className={`es-class es-class-tap ${on ? 'on' : ''} ${count ? '' : 'empty'}`}>
                  <button type="button" className="es-class-head" onClick={() => toggleClass(c.classId)} aria-pressed={on}>
                    <span className="es-tick">{on ? '✓' : ''}</span><b>{c.className}</b><small>{count} students</small>
                  </button>
                  {secs.length > 1 && <div className="es-secs">{secs.map((x) => (
                    <button key={x.classSectionAllotmentId} type="button" className={`chip ${picked.has(x.classSectionAllotmentId) ? 'on' : ''}`} onClick={() => toggleSection(x)}>
                      {x.sectionName} <small>({x.strength ?? 0})</small></button>))}</div>}
                </div>
              );
            })}
            {!classes.length && <p className="muted small">No classes found for this academic year.</p>}
          </div>
          <div className={`es-capacity ${students ? 'ok' : 'bad'}`}><span>👥 <b>{students}</b> students in {ordered.length} class{ordered.length === 1 ? '' : 'es'}</span>{ordered.length === 1 && <span>Tip: tick 2 or 3 classes so classmates do not sit together.</span>}</div>
        </div>
      )}

      {step === 2 && (
        <div className="es-wiz-body">
          <p className="es-wiz-q">How should they sit?</p>
          {legend}
          <div className="es-patterns">
            {STYLES.map((s) => (
              <button key={s.key} type="button" className={`es-pattern ${styleKey === s.key ? 'on' : ''}`} onClick={() => chooseStyle(s)} aria-pressed={styleKey === s.key}>
                {suggested === s.key && <span className="es-suggest">Suggested</span>}
                <PatternPic p={{ ...s, seats: s.seats ?? (styleKey === s.key ? S : 2) }} />
                <b>{s.title}</b><small>{s.text}</small>
              </button>
            ))}
          </div>
          {f.pattern !== 'Desk' && <div><span className="muted small">Students on each desk</span><div className="fee-tabs">{[1, 2, 3].map((n) => <button key={n} type="button" className={`chip ${S === n ? 'on' : ''}`} onClick={() => put({ seatsPerDesk: n })}>{n}</button>)}</div></div>}
          {ordered.length >= 2 && (
            <div className="es-swap">
              <span>{f.pattern === 'Desk' ? `Right Corner: ${A} · Left Corner: ${B}${S === 3 ? ` · Middle: ${C}` : ''}` : `First column: ${A}`}</span>
              <button type="button" className="btn small" onClick={rotate}>⇄ Change places</button>
            </div>
          )}
          {f.pattern === 'Desk' && ordered.length < S && ordered.length > 0 && <p className="fee-warn small">Only {ordered.length} class ticked: some desks will have classmates side by side. Tick {S} classes, or choose fewer students per desk.</p>}
        </div>
      )}

      {step === 3 && (
        <div className="es-wiz-body">
          <p className="es-wiz-q">Which rooms? <span className="muted small">Rooms fill in the order you tick them.</span></p>
          <div className={`es-capacity es-big ${seats >= students ? 'ok' : 'bad'}`}>
            <span>👥 Students <b>{students}</b></span><span>🪑 Seats <b>{seats}</b></span>
            <span>{seats >= students ? `✓ Enough seats${seats > students ? ` (${seats - students} spare)` : ''}` : `✗ ${students - seats} seats short`}</span>
            <button type="button" className="btn small primary" onClick={autoPick}>✨ Pick rooms for me</button>
          </div>
          <div className="es-room-pick">
            {rooms.slice().sort(byRoomNo).map((r) => {
              const on = roomIds.includes(r.roomId); const ok = usable(r);
              return (
                <div key={r.roomId} className={`es-room-opt ${on ? 'on' : ''} ${ok ? '' : 'off'}`}>
                  <label><input type="checkbox" checked={on} disabled={!ok && !on} onChange={() => toggleRoom(r.roomId)} />
                    <span><b>{on ? `${roomIds.indexOf(r.roomId) + 1}. ` : ''}Room {r.roomNo}</b>
                      <small>{!r.hasLayout ? 'Desks not set yet (Exam Room Layout)' : !ok ? `Only ${r.seatsPerDesk} per desk` : `${seatsIn(r)} seats`}</small></span></label>
                  {on && (
                    <select value={invig[r.roomId] ?? ''} onChange={(e) => setInvig((x) => ({ ...x, [r.roomId]: e.target.value }))} aria-label={`Invigilator for room ${r.roomNo}`}>
                      <option value="">Invigilator (optional)</option>{(lookups.staff ?? []).map((s) => <option key={s.staffId} value={s.staffId}>{s.name}</option>)}</select>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="es-wiz-body">
          <p className="es-wiz-q">Please check, then press <b>{plan ? 'Save and seat again' : 'Create and seat students'}</b>.</p>
          <ul className="es-sum">
            <li><i>📝</i><span>Exam</span><b>{test ? (test.testDisplayName ?? test.testName) : 'Not linked to an exam'}</b></li>
            <li><i>📅</i><span>When</span><b>{fmtDate(f.examDate)}, {f.examSession}</b></li>
            <li><i>👥</i><span>Students</span><b>{students} from {ordered.map(nameOf).join(', ')}</b></li>
            <li><i>🪑</i><span>Seating</span><b>{style?.title}{f.pattern !== 'Desk' ? `, ${S} per desk` : ''}: {style?.text}</b></li>
            <li><i>🚪</i><span>Rooms</span><b>{chosen.map((r) => r.roomNo).join(', ')}: {seats} seats ({seats - students} spare)</b></li>
          </ul>
          <details className="es-more">
            <summary>More options</summary>
            <div className="form-grid drawer-grid">
              <label>Plan name<input maxLength={100} value={f.planName} onChange={(e) => put({ planName: e.target.value })} placeholder={autoName} /></label>
              <div><span className="muted small">Order inside a class</span><div className="fee-tabs">{[['Roll', 'Roll number'], ['Name', 'Name (A–Z)']].map(([k, l]) => <button key={k} type="button" className={`chip ${f.sortBy === k ? 'on' : ''}`} onClick={() => put({ sortBy: k })}>{l}</button>)}</div></div>
              <label className="wide">Remarks<input maxLength={500} value={f.remarks} onChange={(e) => put({ remarks: e.target.value })} /></label>
            </div>
          </details>
          <p className="muted small">Next, the room plan opens: you can move any student, then press 📢 Publish so students see their seat, and print the desk labels.</p>
        </div>
      )}
    </Drawer>
  );
}
function CopyDrawer({ plan, lookups, onClose, onDone }) {
  const [f, setF] = useState({ examDate: plus(1), examSession: plan.examSession, planName: plan.planName, testId: plan.testId ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post(`/exam-seating/plans/${plan.seatingPlanId}/copy`, { ...f, testId: f.testId ? Number(f.testId) : null });
      saved(data.message); onDone(data.seatingPlanId);
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }
  return (
    <Drawer kicker="Copy seating plan" title={plan.planName} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Copying…' : 'Copy'}</button></>}>
      <Flash error={error} />
      <p className="muted small">The same classes, rooms, pattern and seats are copied to the new date as a draft.</p>
      <div className="form-grid drawer-grid">
        <label>Exam date *<DateInput value={f.examDate} onChange={(e) => setF({ ...f, examDate: e.target.value })} required /></label>
        <div><span className="muted small">Session *</span><div className="fee-tabs">{SESSIONS.map((s) => <button key={s} type="button" className={`chip ${f.examSession === s ? 'on' : ''}`} onClick={() => setF({ ...f, examSession: s })}>{s}</button>)}</div></div>
        <label className="wide">Plan name<input maxLength={100} value={f.planName} onChange={(e) => setF({ ...f, planName: e.target.value })} /></label>
        <label className="wide">Exam (test)<select value={f.testId} onChange={(e) => setF({ ...f, testId: e.target.value })}><option value="">— Not linked —</option>
          {(lookups.tests ?? []).map((t) => <option key={t.testId} value={t.testId}>{t.testDisplayName ?? t.testName}</option>)}</select></label>
      </div>
    </Drawer>
  );
}

/* ========================================================================================== print buttons */
function PrintButtons({ d, letterhead, small }) {
  const [busy, setBusy] = useState('');
  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { warn(errorText(e), 'Could not make the PDF'); } finally { setBusy(''); }
  };
  const args = { plan: d.plan, rooms: d.rooms, seats: d.seats, letterhead };
  const none = !d.seats.length;
  return (
    <div className={`es-prints ${small ? 'small' : ''}`}>
      {[['room', '🧾', 'Room-wise list', 'Desk, seat, roll no, name and a sign column, per room', () => roomWisePdf(args)],
        ['door', '🚪', 'Room door charts', 'The room drawn desk by desk, to stick on the door', () => doorChartPdf(args)],
        ['labels', '🏷️', 'Desk roll-number labels', 'One sticker per desk with photo, roll no and seat', () => deskLabelsPdf({ ...args, withPhotos: true, onProgress: (i, n) => setBusy(`labels ${i}/${n}`) })],
        ['class', '📋', 'Where is my seat', 'Class-wise list for the notice board', () => classWisePdf(args)]].map(([k, i, l, sub, fn]) => (
        <button key={k} type="button" className="btn es-print" disabled={none || !!busy} onClick={() => run(k, fn)}>
          <i aria-hidden="true">{i}</i>
          <span><b>{busy.startsWith(k) ? (busy.includes('/') ? `Photos ${busy.split(' ')[1]}…` : 'Making…') : l}</b>{!small && <small>{sub}</small>}</span>
        </button>
      ))}
    </div>
  );
}

/* ======================================================================================= plan detail view */
function PlanView({ id, rights, lookups, rooms, onBack, onChanged, onOpen }) {
  const letterhead = useSchoolProfile();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [roomId, setRoomId] = useState(null);
  const [picked, setPicked] = useState(null);
  const [notes, setNotes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copying, setCopying] = useState(false);
  const [find, setFind] = useState('');
  const [compact, setCompact] = useState(false);
  const load = useCallback(() => api.get(`/exam-seating/plans/${id}`).then((r) => { setD(r.data); setRoomId((x) => x ?? r.data.rooms[0]?.roomId ?? null); })
    .catch((e) => setError(errorText(e))), [id]);
  useEffect(() => { load(); }, [load]);

  const p = d?.plan;
  const clashes = useMemo(() => (d ? findClashes(d.seats, p.pattern) : new Set()), [d, p]);
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q || !d) return null;
    return d.seats.find((s) => `${s.studentName} ${rollLabel(s)} ${s.admissionNo}`.toLowerCase().includes(q)) ?? null;
  }, [find, d]);
  useEffect(() => { if (found) setRoomId(found.roomId); }, [found]);

  if (!d) return <div className="hostel-page">{error ? <Flash error={error} /> : <div className="card muted center">Loading…</div>}</div>;
  const room = d.rooms.find((r) => r.roomId === roomId) ?? d.rooms[0];
  const inRoom = d.seats.filter((s) => s.roomId === room?.roomId);
  const capacity = d.rooms.reduce((a, r) => a + roomSeats(r, Number(p.seatsPerDesk)), 0);
  const locked = p.status === 'Locked';
  const canMove = rights?.canEdit && !locked;
  const legend = [...new Map(d.seats.map((s) => [s.classSectionName, s])).values()].sort((a, b) => a.groupOrder - b.groupOrder || a.classSectionName.localeCompare(b.classSectionName));

  async function act(fn, ok) {
    setBusy(true); setError('');
    try { const msg = await fn(); if (msg) saved(msg); ok?.(); await load(); onChanged(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const generate = async () => {
    if (d.seats.length && !await confirm({ title: 'Generate the seats again?', text: 'Every seat of this plan is worked out again; changes made by hand are lost.', confirmText: 'Generate' })) return;
    act(async () => { const { data } = await api.post(`/exam-seating/plans/${id}/generate`); setNotes(data.notes ?? []); setPicked(null); return data.message; });
  };
  const status = async (action, text) => {
    if (text && !await confirm({ title: `${action} this plan?`, text, confirmText: action })) return;
    act(async () => (await api.post(`/exam-seating/plans/${id}/status`, { action })).data.message);
  };
  const remove = async () => {
    if (!await confirm({ title: `Delete ${p.planName}?`, text: 'The plan and all its seats are removed.', confirmText: 'Delete', danger: true })) return;
    act(async () => (await api.delete(`/exam-seating/plans/${id}`)).data.message, onBack);
  };
  async function onSeat(s, deskNo, seatNo) {
    if (!canMove) return;
    if (!picked) { if (s) setPicked(s); return; }
    if (s && s.studentId === picked.studentId) { setPicked(null); return; }
    const who = picked; setPicked(null);
    act(async () => (await api.post(`/exam-seating/plans/${id}/move`, { studentId: who.studentId, roomId: room.roomId, deskNo, seatNo })).data.message);
  }

  return (
    <div className="hostel-page es-plan">
      <div className="es-plan-head card">
        <button type="button" className="btn small ghost" onClick={onBack}>← All plans</button>
        <div className="es-plan-title">
          <h2>{p.planName}</h2>
          <div className="es-plan-meta">
            <span>📅 {fmtDate(p.examDate)} · {p.examSession}</span>{p.testName && <span>📝 {p.testName}</span>}
            <span>🪑 {patternLabel(p.pattern, Number(p.seatsPerDesk))}</span>{statusChip(p.status)}
          </div>
          {p.classes && <div className="muted small">Classes: {p.classes}</div>}
        </div>
        <div className="es-plan-acts">
          {p.status === 'Draft' && rights?.canEdit && <button type="button" className="btn" disabled={busy} onClick={() => setEditing(true)}>✏️ Change plan</button>}
          {!locked && rights?.canEdit && <button type="button" className={`btn ${d.seats.length ? '' : 'primary'}`} disabled={busy} onClick={generate}>⚙️ {d.seats.length ? 'Generate again' : 'Generate seats'}</button>}
          {p.status === 'Draft' && rights?.canEdit && <button type="button" className="btn primary" disabled={busy || !d.seats.length} onClick={() => status('Publish', 'Students will see their room, desk and seat in My Exam Seat.')}>📢 Publish</button>}
          {p.status === 'Published' && rights?.canEdit && <button type="button" className="btn" disabled={busy} onClick={() => status('Unpublish', 'Students will no longer see these seats.')}>↩️ Unpublish</button>}
          {p.status === 'Published' && rights?.canEdit && <button type="button" className="btn primary" disabled={busy} onClick={() => status('Lock', 'After locking nobody can change the seats (only someone with Delete right can unlock).')}>🔒 Lock</button>}
          {locked && rights?.canDelete && <button type="button" className="btn" disabled={busy} onClick={() => status('Unlock', 'The seats can then be changed again.')}>🔓 Unlock</button>}
          {rights?.canAdd && <button type="button" className="btn" disabled={busy} onClick={() => setCopying(true)}>📋 Copy to another day</button>}
          {!locked && rights?.canDelete && <button type="button" className="btn danger-text" disabled={busy} onClick={remove}>🗑️ Delete</button>}
        </div>
      </div>
      <Flash error={error} />
      <PlanFlow p={p} seated={d.seats.length} />
      {notes.map((n) => <p key={n} className="fee-warn small">⚠️ {n}</p>)}
      {d.busy?.length > 0 && <p className="fee-warn small">⚠️ {d.busy.length} student(s) are already seated by another plan of this session and are left out: {d.busy.slice(0, 5).map((b) => `${b.studentName} (${b.busyPlan})`).join(', ')}{d.busy.length > 5 ? '…' : ''}</p>}

      <div className="hw-tiles">
        {[['Students', d.students, '#2563eb'], ['Seated', d.seats.length, '#16a34a'], ['Seats in the rooms', capacity, '#7c3aed'], ['Rooms', d.rooms.length, '#0891b2'],
          ['Same standard next to each other', clashes.size, clashes.size ? '#dc2626' : '#64748b']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}
      </div>

      {!d.seats.length ? (
        <div className="card es-empty"><div>🪑</div><b>No seats yet</b><span className="muted small">{rights?.canEdit ? 'Press ⚙️ Generate seats to seat every student with the chosen pattern.' : 'The exam office has not seated the students yet.'}</span></div>
      ) : (
        <>
          <PrintButtons d={d} letterhead={letterhead} />
          <div className="es-roombar">
            {d.rooms.map((r) => (
              <button key={r.roomId} type="button" className={`es-roomtab ${r.roomId === room?.roomId ? 'on' : ''}`} onClick={() => setRoomId(r.roomId)}>
                <b>Room {r.roomNo}</b><small>{r.seated} / {roomSeats(r, Number(p.seatsPerDesk))} seated</small>
              </button>
            ))}
            <div className="spacer" />
            <input className="search" placeholder="Find a student or roll no…" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          {find && !found && <p className="muted small">No seated student matches “{find}”.</p>}
          {found && <p className="es-found">📍 <b>{found.studentName}</b> ({rollLabel(found)}) sits in <b>Room {found.roomNo}</b>, desk <b>{found.deskNo}</b>, <b>{found.seatPosition}</b> seat.</p>}
          <section className="card es-room-card-big">
            <header className="es-room-head">
              <div><h3>Room {room?.roomNo}{room?.roomName ? ` · ${room.roomName}` : ''}</h3>
                <span className="muted small">{inRoom.length} students{room?.invigilatorName ? ` · Invigilator: ${room.invigilatorName}` : ''}</span></div>
              <div className="es-view-toggle fee-tabs small">
                {[[false, '🔍 Large view'], [true, '▦ Compact view']].map(([v, l]) => <button key={l} type="button" className={`chip ${compact === v ? 'on' : ''}`} onClick={() => setCompact(v)}>{l}</button>)}
              </div>
            </header>
            <div className="es-legend">{legend.map((s) => <span key={s.classSectionName} style={{ '--gc': gColor(s.groupOrder) }}><i />{s.classSectionName} ({inRoom.filter((x) => x.classSectionName === s.classSectionName).length})</span>)}</div>
            <RoomLegend>{clashes.size > 0 && <span className="es-legend-clash"><i />same class side by side</span>}</RoomLegend>
            {canMove && <p className="muted small es-movehelp">{picked ? <>Moving <b>{picked.studentName}</b> ({rollLabel(picked)}): tap an empty seat to move, or a student to swap. <button type="button" className="link-btn" onClick={() => setPicked(null)}>Cancel</button></>
              : '✋ To change a seat: tap a student, then tap the new seat (an empty one, or another student to swap).'}</p>}
            {room && <RoomGrid room={room} seatsPerDesk={p.seatsPerDesk} seats={inRoom} clashes={clashes} selectedId={picked?.studentId} highlightId={found?.studentId} onSeat={onSeat} editable={canMove} compact={compact} />}
          </section>
        </>
      )}

      {editing && <PlanDrawer plan={p} detail={d} lookups={lookups} rooms={rooms} onClose={() => setEditing(false)}
        onDone={async (pid, gen, msg) => {
          setEditing(false); saved(msg);
          if (gen) { try { const { data } = await api.post(`/exam-seating/plans/${pid}/generate`); setNotes(data.notes ?? []); saved(data.message); } catch (e) { setError(errorText(e)); } }
          await load(); onChanged();
        }} />}
      {copying && <CopyDrawer plan={p} lookups={lookups} onClose={() => setCopying(false)} onDone={(nid) => { setCopying(false); onChanged(); if (nid) onOpen(nid); }} />}
    </div>
  );
}

/* ===================================================================================== Seating Allocation */
export function SeatingAllocation({ rights }) {
  const [from, setFrom] = useState(plus(-7));
  const [to, setTo] = useState(plus(60));
  const [plans, setPlans] = useState(null);
  const [lookups, setLookups] = useState({});
  const [rooms, setRooms] = useState([]);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState([]);
  const load = useCallback(() => api.get('/exam-seating/plans', { params: { from, to } }).then((r) => setPlans(r.data)).catch((e) => { setError(errorText(e)); setPlans([]); }), [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get('/exam-seating/lookups').then((r) => setLookups(r.data)).catch((e) => setError(errorText(e)));
    api.get('/exam-seating/rooms').then((r) => setRooms(r.data)).catch(() => {});
  }, []);

  if (open) return <PlanView key={open} id={open} rights={rights} lookups={lookups} rooms={rooms} onBack={() => { setOpen(null); load(); }} onChanged={load} onOpen={setOpen} />;
  const withLayout = rooms.filter((r) => r.hasLayout).length;
  const byDate = (plans ?? []).slice().sort((a, b) => day(a.examDate).localeCompare(day(b.examDate))).reduce((a, p) => { const k = day(p.examDate); (a[k] ??= []).push(p); return a; }, {});
  return (
    <div className="hostel-page">
      <HostelBanner tone="purple" title="Seating Allocation" text="Seat students of different classes together in the exam rooms, desk by desk, with the pattern you choose. Publish it so students see their seat, then print the desk labels and room charts."
        art={<span className="tc-pump" aria-hidden="true">🪑</span>}>
        {rights?.canAdd && <button type="button" className="btn primary" disabled={!withLayout} onClick={() => setAdding(true)}>+ New seating plan</button>}
      </HostelBanner>
      <Flash error={error} />
      {notes.map((n) => <p key={n} className="fee-warn small">⚠️ {n}</p>)}
      {!withLayout && rooms.length > 0 && <p className="fee-warn">⚠️ No room has a desk layout yet. Set the desks in <b>Exam Room Layout</b> first.</p>}
      <div className="es-howto">
        <b>How to make a seating plan</b>
        <ol>
          <li><span>1</span><div>Set the desks of each room once, in <b>Exam Room Layout</b>{withLayout ? ` (${withLayout} room${withLayout === 1 ? '' : 's'} ready ✓)` : ''}.</div></li>
          <li><span>2</span><div>Press <b>+ New seating plan</b> and answer 5 short questions.</div></li>
          <li><span>3</span><div>Check the rooms, move anyone you like, press <b>📢 Publish</b>.</div></li>
          <li><span>4</span><div>Print the desk labels and room lists.</div></li>
        </ol>
      </div>
      <div className="page-head tc-range">
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      {!plans ? <div className="card muted center">Loading…</div> : !plans.length ? (
        <div className="card es-empty"><div>🗓️</div><b>No seating plans in these dates</b><span className="muted small">Press “+ New seating plan” to seat the students for an exam.</span></div>
      ) : Object.entries(byDate).map(([date, list]) => (
        <section key={date} className="es-day">
          <h3>{fmtDate(date)} <span className="muted small">{new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}</span></h3>
          <div className="es-plans">
            {list.map((p) => (
              <button key={p.seatingPlanId} type="button" className={`card es-plan-card ${p.status.toLowerCase()}`} onClick={() => setOpen(p.seatingPlanId)}>
                <header><span className="es-session">{SESSION_SHORT[p.examSession]}</span><b>{p.planName}</b>{statusChip(p.status)}</header>
                <span className="muted small">{p.testName ?? 'Not linked to a test'} · {patternLabel(p.pattern, Number(p.seatsPerDesk))}</span>
                <span className="small">{p.classes}</span>
                <footer><span>🪑 <b>{p.seated}</b> seated</span><span>🚪 Rooms {p.roomNos}</span><span className="es-open">Open ›</span></footer>
              </button>
            ))}
          </div>
        </section>
      ))}
      {adding && <PlanDrawer lookups={lookups} rooms={rooms} onClose={() => setAdding(false)}
        onDone={async (pid, gen, msg) => {
          setAdding(false); saved(msg); setNotes([]);
          if (gen && pid) { try { const { data } = await api.post(`/exam-seating/plans/${pid}/generate`); saved(data.message); } catch (e) { warn(errorText(e), 'Seats not generated'); } }
          await load(); if (pid) setOpen(pid);
        }} />}
    </div>
  );
}

/* ======================================================================================== Seating Reports */
export function SeatingReports() {
  const letterhead = useSchoolProfile();
  const [from, setFrom] = useState(plus(-7));
  const [to, setTo] = useState(plus(60));
  const [plans, setPlans] = useState(null);
  const [planId, setPlanId] = useState('');
  const [d, setD] = useState(null);
  const [roomId, setRoomId] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/exam-seating/plans', { params: { from, to } }).then((r) => {
      const list = r.data.slice().sort((a, b) => day(a.examDate).localeCompare(day(b.examDate)) || String(a.examSession).localeCompare(String(b.examSession)));
      setPlans(list);
      setPlanId((x) => (x && list.some((p) => String(p.seatingPlanId) === String(x)) ? x
        : String((list.find((p) => p.seated > 0 && p.status !== 'Draft') ?? list.find((p) => p.seated > 0))?.seatingPlanId ?? '')));
    })
      .catch((e) => { setError(errorText(e)); setPlans([]); });
  }, [from, to]);
  useEffect(() => { setD(null); setRoomId(''); if (planId) api.get(`/exam-seating/plans/${planId}`).then((r) => setD(r.data)).catch((e) => setError(errorText(e))); }, [planId]);

  const rows = useMemo(() => (d?.seats ?? []).filter((s) => !roomId || String(s.roomId) === String(roomId)), [d, roomId]);
  const columns = useMemo(() => [
    { key: 'room', label: 'Room', text: (s) => String(s.roomNo), cell: (s) => <b>{s.roomNo}</b>, filter: 'select' },
    { key: 'desk', label: 'Desk', text: (s) => String(s.deskNo).padStart(3, '0'), cell: (s) => <span className="es-desk-no">{s.deskNo}</span> },
    { key: 'seat', label: 'Seat position', text: (s) => s.seatPosition, cell: (s) => <span className={`es-pos-chip ${String(s.seatPosition).split(' ')[0].toLowerCase()}`}>{s.seatPosition}</span>, filter: 'select' },
    { key: 'roll', label: 'Roll No', text: (s) => rollLabel(s), cell: (s) => <b style={{ color: gColor(s.groupOrder) }}>{rollLabel(s)}</b> },
    { key: 'name', label: 'Student name', text: (s) => s.studentName },
    { key: 'class', label: 'Class', text: (s) => s.classSectionName, filter: 'select' },
    { key: 'adm', label: 'Adm No', text: (s) => s.admissionNo ?? '' },
  ], []);
  const plan = d?.plan;
  const grid = useGrid(rows, columns, { search, id: 'exam-seating-report', title: plan ? `Seating ${plan.planName} ${fmtDate(plan.examDate)} ${plan.examSession}` : 'Seating', pageSize: 50 });
  const S = Number(plan?.seatsPerDesk ?? 1);
  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Seating Reports" text="Choose a seating plan, then print the room-wise list, door charts, desk roll-number labels or the class-wise list, or export every seat to Excel."
        art={<span className="tc-pump" aria-hidden="true">🖨️</span>} />
      <Flash error={error} />

      <section className="card es-rep-pick">
        <div className="es-rep-pick-head">
          <h3>1 · Choose the seating plan</h3>
          <div className="tc-range es-rep-dates">
            <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
            <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          </div>
        </div>
        {!plans ? <p className="muted">Loading…</p> : !plans.length ? <p className="muted">No seating plans in these dates. Make one in Seating Allocation.</p> : (
          <div className="es-rep-plans">
            {plans.map((p) => (
              <button key={p.seatingPlanId} type="button" className={`es-rep-plan ${String(planId) === String(p.seatingPlanId) ? 'on' : ''} ${p.status.toLowerCase()}`}
                onClick={() => setPlanId(String(p.seatingPlanId))} aria-pressed={String(planId) === String(p.seatingPlanId)}>
                <span className="es-rep-date"><b>{fmtDate(p.examDate).slice(0, 5)}</b><small>{SESSION_SHORT[p.examSession]}</small></span>
                <span className="es-rep-info"><b>{p.planName}</b><small>{p.seated} seated · Rooms {p.roomNos ?? '—'}</small></span>
                {statusChip(p.status)}
              </button>
            ))}
          </div>
        )}
      </section>

      {d && (
        <>
          <section className="card es-rep-plan-sum">
            <div>
              <h3>{plan.planName}</h3>
              <div className="es-plan-meta"><span>📅 {fmtDate(plan.examDate)} · {plan.examSession}</span>{plan.testName && <span>📝 {plan.testName}</span>}
                <span>🪑 {patternLabel(plan.pattern, S)}</span>{statusChip(plan.status)}</div>
              {plan.classes && <div className="muted small">Classes: {plan.classes}</div>}
            </div>
            <div className="es-rep-nums">
              {[['Seated', d.seats.length, '#16a34a'], ['Rooms', d.rooms.length, '#2563eb'], ['Classes', new Set(d.seats.map((s) => s.classSectionName)).size, '#7c3aed']]
                .map(([l, v, c]) => <div key={l} style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}
            </div>
          </section>
          {plan.status === 'Draft' && <p className="fee-warn small">✏️ This plan is still a draft: seats may change before it is published.</p>}

          <h3 className="es-rep-h">2 · Print</h3>
          <PrintButtons d={d} letterhead={letterhead} />

          <h3 className="es-rep-h">3 · Rooms <span className="muted small">tap a room to list only its students</span></h3>
          <div className="es-room-sum">
            {d.rooms.map((r) => {
              const rs = d.seats.filter((s) => s.roomId === r.roomId);
              const by = Object.entries(rs.reduce((a, s) => { a[s.classSectionName] = [(a[s.classSectionName]?.[0] ?? 0) + 1, s.groupOrder]; return a; }, {}));
              const on = String(roomId) === String(r.roomId);
              return (
                <button key={r.roomId} type="button" className={`card es-room-sum-card ${on ? 'on' : ''}`} onClick={() => setRoomId(on ? '' : r.roomId)} aria-pressed={on}>
                  <div className="es-room-sum-head"><b>Room {r.roomNo}</b><span className="muted small">{rs.length} / {roomSeats(r, S)} seats</span></div>
                  {r.invigilatorName && <span className="muted small">👤 {r.invigilatorName}</span>}
                  <div className="es-mini"><RoomGrid compact room={r} seatsPerDesk={S} seats={rs} /></div>
                  <div className="es-legend">{by.map(([k, [n, g]]) => <span key={k} style={{ '--gc': gColor(g) }}><i />{k}: {n}</span>)}</div>
                </button>
              );
            })}
          </div>

          <h3 className="es-rep-h">4 · Every seat</h3>
          <div className="page-head"><input className="search" placeholder="Search name, roll no…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {roomId && <button type="button" className="btn small" onClick={() => setRoomId('')}>✕ Show all rooms</button>}</div>
          <GridTable grid={grid} rowKey={(s) => s.seatAllocationId} total={rows.length} empty="No seats in this plan yet." />
        </>
      )}
    </div>
  );
}

/* ========================================================================================== My Exam Seat */
export function MyExamSeat() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/my-exam-seats').then((r) => setD(r.data)).catch((e) => { setError(errorText(e)); setD({ seats: [] }); }); }, []);
  if (!d) return <div className="hostel-page"><div className="card muted center">Loading…</div></div>;
  if (d.forStudents) return <div className="hostel-page"><div className="card es-empty"><div>🧑‍🎓</div><b>My Exam Seat is for the student login</b><span className="muted small">The office uses Seating Allocation.</span></div></div>;
  const today = isoDate();
  const seats = d.seats ?? [];
  const upcoming = seats.filter((s) => day(s.examDate) >= today);
  const past = seats.filter((s) => day(s.examDate) < today).reverse();
  const [next, ...later] = upcoming;
  return (
    <div className="hostel-page my-seat ms2">
      <section className="ms2-hero">
        <div>
          <span className="ms2-kicker">🪑 My Exam Seat</span>
          <h2>{next ? <>Your next exam is {whenText(next.examDate, today).toLowerCase()}</> : 'No exam seats yet'}</h2>
          <p>{next ? <>{fmtDate(next.examDate)} · {next.examSession} · <b>Room {next.roomNo}, Desk {next.deskNo}, {next.seatPosition}</b></>
            : 'Your room, desk and seat show here once the school publishes the exam seating.'}</p>
        </div>
        <ExamHallArt />
      </section>
      <Flash error={error} />
      {next && <SeatTicket s={next} today={today} />}
      {!seats.length && <div className="card es-empty"><div>📅</div><b>No seats yet</b><span className="muted small">Please check again a few days before the exams.</span></div>}
      {later.length > 0 && <>
        <h3 className="ms2-h">📅 More exams</h3>
        <div className="ms2-list">{later.map((s) => <SeatRow key={s.seatingPlanId} s={s} today={today} />)}</div>
      </>}
      {past.length > 0 && (
        <details className="ms2-past">
          <summary>Past exams ({past.length})</summary>
          <div className="ms2-list">{past.map((s) => <SeatRow key={s.seatingPlanId} s={s} today={today} past />)}</div>
        </details>
      )}
    </div>
  );
}

const dayDiff = (v, today) => Math.round((new Date(`${day(v)}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
function whenText(v, today) {
  const n = dayDiff(v, today);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 ? `In ${n} days` : n === -1 ? 'Yesterday' : `${-n} days ago`;
}
const seatHint = (p) => (p === 'Single' ? 'alone on the desk' : p === 'Middle' ? 'between two students' : p === 'Left Corner' ? 'left end of the desk' : 'right end of the desk');
const mineOf = (s) => [{ ...s, studentId: -1, studentName: 'You', groupOrder: 1 }];

/** A desk seen from above with the student's chair marked (seat 1 = Left Corner, as the student faces the board). */
function MySeatPic({ S, k }) {
  return (
    <div className="ms2-seatpic" aria-hidden="true">
      <div className="ms2-seatpic-top" />
      <div className="ms2-seatpic-chairs" style={{ gridTemplateColumns: `repeat(${S}, 1fr)` }}>
        {Array.from({ length: S }, (_, i) => <span key={i} className={i + 1 === k ? 'me' : ''}>{i + 1 === k ? 'You' : ''}</span>)}
      </div>
    </div>
  );
}

/** The next exam as a big, easy-to-read seat ticket with how to find the seat and the room map. */
function SeatTicket({ s, today }) {
  const S = Number(s.seatsPerDesk) || 1;
  const where = [s.buildingName, s.floorNo != null ? `Floor ${s.floorNo}` : null].filter(Boolean).join(', ');
  const steps = [
    where ? <>Go to <b>{where}</b>.</> : <>Go to your exam block.</>,
    <>Enter <b>Room {s.roomNo}</b>{s.roomName ? ` (${s.roomName})` : ''}.</>,
    s.deskRow ? <>Facing the board, go to <b>row {s.deskRow}</b> from the front, <b>desk {s.deskColumn}</b> from the left. Its label says <b>Desk {s.deskNo}</b>.</> : <>Find <b>Desk {s.deskNo}</b>.</>,
    <>Sit in the <b>{s.seatPosition}</b> chair ({seatHint(s.seatPosition)}). Your roll number <b>{rollLabel(s)}</b> is on the desk label.</>,
  ];
  return (
    <article className={`card ms2-ticket ${dayDiff(s.examDate, today) === 0 ? 'today' : ''}`}>
      <header className="ms2-ticket-head">
        <div className="ms2-date"><b>{fmtDate(s.examDate).slice(0, 5)}</b><small>{s.examSession}</small></div>
        <div className="ms2-ticket-title"><b>{s.testName ?? s.planName}</b><span>{s.classSectionName} · Roll No {rollLabel(s)}</span></div>
        <span className="ms2-when">{whenText(s.examDate, today)}</span>
      </header>
      <div className="ms2-facts">
        <div style={{ '--c': '#2563eb' }}><i aria-hidden="true">🚪</i><small>Room</small><b>{s.roomNo}</b><span>{s.roomName || where || ' '}</span></div>
        <div style={{ '--c': '#b45309' }}><i aria-hidden="true">🪵</i><small>Desk</small><b>{s.deskNo}</b><span>{s.deskRow ? `Row ${s.deskRow} from the front` : ' '}</span></div>
        <div style={{ '--c': '#16a34a' }}><i aria-hidden="true">🪑</i><small>Seat</small><b className="ms2-seatname">{s.seatPosition}</b><MySeatPic S={S} k={Number(s.seatNo) || 1} /></div>
      </div>
      <div className="ms2-body">
        <div className="ms2-how">
          <h4>🧭 How to find your seat</h4>
          <ol>{steps.map((t, i) => <li key={i}><span>{i + 1}</span><div>{t}</div></li>)}</ol>
          {s.invigilatorName && <p className="muted small">👤 Invigilator: {s.invigilatorName}</p>}
          <p className="ms2-tip">🎒 Come 15 minutes early with your ID card, hall ticket and pens.</p>
        </div>
        {s.deskRows && (
          <div className="ms2-map">
            <h4>🗺️ Room {s.roomNo} map <span className="muted small">your seat is marked</span></h4>
            <RoomGrid compact room={s} seatsPerDesk={S} seats={mineOf(s)} highlightId={-1} />
          </div>
        )}
      </div>
    </article>
  );
}

/** One more exam (or a past one) in a compact row; the map opens on tap. */
function SeatRow({ s, today, past }) {
  return (
    <article className={`card ms2-row ${past ? 'past' : ''}`}>
      <div className="ms2-date"><b>{fmtDate(s.examDate).slice(0, 5)}</b><small>{s.examSession}</small></div>
      <div className="ms2-row-main">
        <b>{s.testName ?? s.planName}</b>
        <div className="ms2-chips"><span>🚪 Room {s.roomNo}</span><span>🪵 Desk {s.deskNo}</span><span>🪑 {s.seatPosition}</span><span className="muted">{whenText(s.examDate, today)}</span></div>
        {s.deskRows && !past && (
          <details className="ms-map"><summary>🗺️ Show the room map</summary><RoomGrid compact room={s} seatsPerDesk={s.seatsPerDesk} seats={mineOf(s)} highlightId={-1} /></details>
        )}
      </div>
    </article>
  );
}
