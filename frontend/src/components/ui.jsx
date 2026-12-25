import { Fragment, useEffect, useMemo, useState } from 'react';
import { fail, toast } from './alerts.jsx';
import { fmtDate, isIsoDate } from '../format.js';
import { NUM, columnKind, inr as inrText, isRight } from './columnKind.js';
import { loadSchoolProfile } from './schoolProfile.jsx';

/* =====================================================================================================
   Colour indicators shared by every screen
   ===================================================================================================== */

/**
 * Yes / No badge. `tone` picks the colours:
 *   active  – Yes green, No red        (Active, Is Pass …)
 *   publish – Yes green, No amber      (Published)
 *   elective  – Yes purple, component – Yes teal, holiday – Yes red, break – Yes amber
 *   flag    – Yes blue,  No grey       (anything else: Compulsory, Pass grade …)
 */
/* =====================================================================================================
   Edit and Delete buttons used on every screen (one look everywhere)
   ===================================================================================================== */
const PENCIL = 'M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3zM13.5 7.5l3 3';
const BIN = 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3';
const ActIcon = ({ d }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** ✏️ Edit: pencil icon with the word. `big` drops the small size (drawers and detail panels). */
export function EditBtn({ label = 'Edit', big = false, className = '', ...rest }) {
  return <button type="button" className={`btn ${big ? '' : 'small'} act-edit ${className}`} title={label} {...rest}><ActIcon d={PENCIL} /><span>{label}</span></button>;
}

/** 🗑 Delete: a dustbin icon (the label is the tooltip and what screen readers say); `showLabel` also writes the word. */
export function DeleteBtn({ label = 'Delete', showLabel = false, big = false, className = '', ...rest }) {
  return (
    <button type="button" className={`btn ${big ? '' : 'small'} act-del ${showLabel ? '' : 'icon-only'} ${className}`} title={label} aria-label={label} {...rest}>
      <ActIcon d={BIN} />{showLabel && <span>{label}</span>}
    </button>
  );
}

export function YesNo({ value, tone = 'flag' }) {
  return <span className={`yn yn-${tone} ${value ? 'yes' : 'no'}`}>{value ? 'Yes' : 'No'}</span>;
}

/** Which Yes/No colours a boolean field gets, from its name. */
export function toneFor(name = '') {
  const n = name.toLowerCase();
  if (n === 'isactive' || n === 'ispass' || n === 'iscurrent') return 'active';
  if (n === 'ispublished') return 'publish';
  if (n === 'iselective') return 'elective';
  if (n === 'hascomponents') return 'component';
  if (n === 'isholiday') return 'holiday';
  if (n === 'isbreak') return 'break';
  return 'flag';
}

/** Form input: two buttons, Yes / No, coloured like the grid badge. */
export function YesNoToggle({ value, onChange, tone = 'flag', disabled }) {
  return (
    <span className={`yn-toggle yn-${tone}`} role="radiogroup">
      <button type="button" className={value ? 'yes on' : 'yes'} disabled={disabled} aria-pressed={!!value} onClick={() => onChange(true)}>Yes</button>
      <button type="button" className={!value ? 'no on' : 'no'} disabled={disabled} aria-pressed={!value} onClick={() => onChange(false)}>No</button>
    </span>
  );
}

/**
 * Fixed colours for the "process types" and other categories used across the ERP.
 * Anything not listed gets a stable colour from its name, so new types (the "Etc.") are coloured too.
 */
const TYPE_COLOURS = {
  // subject / component types
  'theory': ['#E8EFFF', '#1D4ED8'], 'practical': ['#E3F6EA', '#15803D'], 'project': ['#F1E8FF', '#7E22CE'],
  'viva': ['#FFF0E0', '#C2410C'], 'internal assessment': ['#E0F5F5', '#0F766E'],
  // periods
  'short break': ['#FFF6D6', '#A16207'], 'lunch break': ['#FFE8EC', '#BE123C'], 'break': ['#FFF6D6', '#A16207'],
  'assembly': ['#EEF0F4', '#475467'], 'teaching': ['#E8EFFF', '#1D4ED8'],
  // tests
  'unit test': ['#E8EFFF', '#1D4ED8'], 'monthly test': ['#E0F5F5', '#0F766E'], 'mid term': ['#FFF0E0', '#C2410C'],
  'term exam': ['#F1E8FF', '#7E22CE'], 'annual exam': ['#FFE8EC', '#BE123C'], 'other': ['#EEF0F4', '#475467'],
  // assignments
  'individual': ['#E8EFFF', '#1D4ED8'], 'group': ['#E3F6EA', '#15803D'], 'presentation': ['#FFF0E0', '#C2410C'],
  // audience
  'all': ['#E8EFFF', '#1D4ED8'], 'staff': ['#E0F5F5', '#0F766E'], 'students': ['#E3F6EA', '#15803D'], 'parents': ['#F1E8FF', '#7E22CE'],
  // priority
  'normal': ['#EEF0F4', '#475467'], 'high': ['#FFF0E0', '#C2410C'], 'urgent': ['#FDECEA', '#B42318'],
  // statuses
  'available': ['#E3F6EA', '#15803D'], 'undermaintenance': ['#FFF6D6', '#A16207'], 'closed': ['#FDECEA', '#B42318'],
  'open': ['#EEF0F4', '#475467'], 'submitted': ['#E8EFFF', '#1D4ED8'], 'verified': ['#E3F6EA', '#15803D'],
  'draft': ['#EEF0F4', '#475467'], 'approved': ['#E3F6EA', '#15803D'], 'rejected': ['#FDECEA', '#B42318'], 'completed': ['#E6E9F5', '#3B4A7A'],
  'pending': ['#FFF6D6', '#A16207'], 'active': ['#E3F6EA', '#15803D'], 'discontinued': ['#FDECEA', '#B42318'], 'tc': ['#FFF0E0', '#C2410C'],
  'non-teaching': ['#F1E8FF', '#7E22CE'], 'passedout': ['#E6E9F5', '#3B4A7A'],
  'promotion': ['#E3F6EA', '#15803D'], 'demotion': ['#FFF0E0', '#C2410C'], 'rejoined': ['#E8EFFF', '#1D4ED8'], 'admission': ['#E0F5F5', '#0F766E'],
  'admin': ['#FFE8EC', '#BE123C'], 'teacher': ['#E8EFFF', '#1D4ED8'], 'student': ['#E3F6EA', '#15803D'], 'male': ['#E8EFFF', '#1D4ED8'], 'female': ['#FFE8EC', '#BE123C'],
};
const HASH_PALETTE = [
  ['#E8EFFF', '#1D4ED8'], ['#E3F6EA', '#15803D'], ['#F1E8FF', '#7E22CE'], ['#FFF0E0', '#C2410C'], ['#E0F5F5', '#0F766E'],
  ['#FFE8EC', '#BE123C'], ['#FFF6D6', '#A16207'], ['#E6E9F5', '#3B4A7A'],
];
export function typeColours(name) {
  const key = String(name ?? '').trim().toLowerCase();
  if (TYPE_COLOURS[key]) return TYPE_COLOURS[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HASH_PALETTE[h % HASH_PALETTE.length];
}

const BADGE_TONES = {
  approved: 'ok', verified: 'ok', completed: 'ok', active: 'ok', available: 'ok', present: 'ok', paid: 'ok', promotion: 'ok', passed: 'ok',
  pending: 'warn', submitted: 'warn', undermaintenance: 'warn', high: 'warn', partial: 'warn', 'on leave': 'warn', late: 'warn',
  rejected: 'bad', closed: 'bad', urgent: 'bad', discontinued: 'bad', absent: 'bad', overdue: 'bad', failed: 'bad', cancelled: 'bad', demotion: 'bad',
};

/** Coloured pill for a type / category name. `color` (#RRGGBB, e.g. an event category) overrides the palette. */
export function TypeBadge({ name, color }) {
  if (name == null || name === '') return null;
  const [bg, fg] = color ? [`${color}22`, color] : typeColours(name);
  // Professional look: only statuses keep a colour (data-tone); everything else is a grey tag.
  const tone = color ? 'keep' : BADGE_TONES[String(name).trim().toLowerCase()];
  return <span className="type-badge" data-tone={tone} style={{ background: bg, color: fg, borderColor: `${fg}33` }}>{name}</span>;
}

/** Day of week (1 = Monday … 7 = Sunday) → colour. Used by the timetable and calendar headers. */
export const DAY_COLOURS = {
  1: '#2457C5', 2: '#0F766E', 3: '#7E22CE', 4: '#C2410C', 5: '#15803D', 6: '#BE123C', 7: '#A16207',
};
export const dayColour = (day) => DAY_COLOURS[day] ?? '#475467';

/* =====================================================================================================
   Grid tools: a filter per column + paging with page count
   ===================================================================================================== */

const readHidden = (id) => { try { return new Set(JSON.parse(localStorage.getItem(`erp.cols.${id}`) || '[]')); } catch { return new Set(); } };

/**
 * columns: [{ key, label, text(row) → string, cell?(row) → JSX, filter: 'text' | 'select' | 'none', export?: false }]
 *   money: true shows ₹ amounts; sum: true adds the column to the total row (only when adding the rows up is right)
 * options: { id (remembers the chosen columns), title (export title), meta (details on the exported report, [[label, value]]), pageSize, search }
 * Returns the filtered page of rows and the pieces to render: toolbar (Columns + Excel / Word / PDF), filter row,
 * pager, and `visible` – the columns the user chose to show.
 */
export function useGrid(rows, rawColumns, { pageSize: initialSize = 10, search = '', id = null, title = 'Report', meta = [] } = {}) {
  // dates show (and filter / export) as DD/MM/YYYY
  const columns = useMemo(() => rawColumns.map((c) => ({
    ...c, text: (r) => { const v = c.text(r); return isIsoDate(v) ? fmtDate(v) : v; },
  })), [rawColumns]);
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialSize);
  const [hidden, setHidden] = useState(() => (id ? readHidden(id) : new Set()));
  useEffect(() => { if (id) try { localStorage.setItem(`erp.cols.${id}`, JSON.stringify([...hidden])); } catch { /* ignore */ } }, [id, hidden]);
  const visible = useMemo(() => {
    const v = columns.filter((c) => !hidden.has(c.key));
    return v.length ? v : columns.slice(0, 1);
  }, [columns, hidden]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const active = columns.filter((c) => (filters[c.key] ?? '') !== '');
    return rows.filter((r) => {
      if (q && !columns.some((c) => String(c.text(r) ?? '').toLowerCase().includes(q))) return false;
      return active.every((c) => {
        const v = String(c.text(r) ?? '');
        return c.filter === 'select' ? v === filters[c.key] : v.toLowerCase().includes(filters[c.key].toLowerCase());
      });
    });
  }, [rows, columns, filters, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => { setPage(1); }, [filters, search, pageSize, rows]);
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * pageSize, current * pageSize);

  const options = useMemo(() => Object.fromEntries(columns.filter((c) => c.filter === 'select').map((c) => [
    c.key, [...new Set(rows.map((r) => String(c.text(r) ?? '')).filter((v) => v !== ''))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
  ])), [rows, columns]);

  const anyFilter = Object.values(filters).some((v) => v !== '');
  const filterRow = (extraCells = 0) => (
    <tr className="filter-row">
      {visible.map((c) => (
        <th key={c.key}>
          {c.filter === 'none' ? null : c.filter === 'select' ? (
            <select value={filters[c.key] ?? ''} onChange={(e) => setFilters({ ...filters, [c.key]: e.target.value })} aria-label={`Filter ${c.label}`}>
              <option value="">All</option>
              {options[c.key].map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input value={filters[c.key] ?? ''} placeholder="Filter…" aria-label={`Filter ${c.label}`}
              onChange={(e) => setFilters({ ...filters, [c.key]: e.target.value })} />
          )}
        </th>
      ))}
      {Array.from({ length: extraCells }, (_, i) => (
        <th key={`x${i}`} className="right">
          {anyFilter && <button type="button" className="btn small" onClick={() => setFilters({})}>Clear</button>}
        </th>
      ))}
    </tr>
  );

  const pager = (
    <Pager total={rows.length} shown={filtered.length} page={current} pageCount={pageCount} pageSize={pageSize}
      onPage={setPage} onPageSize={setPageSize} />
  );

  const toolbar = (
    <GridToolbar title={title} columns={columns} hidden={hidden} setHidden={setHidden}
      exportDoc={() => {
        const cols = visible.filter((c) => c.export !== false);
        const used = columns.filter((c) => (filters[c.key] ?? '') !== '').map((c) => `${c.label}: ${filters[c.key]}`);
        if (search.trim()) used.push(`Search: ${search.trim()}`);
        return { title, meta: [...meta, ...(used.length ? [['Filters', used.join(', ')]] : [])], columns: cols, rows: filtered.map((r) => cols.map((c) => String(c.text(r) ?? ''))) };
      }}
      count={filtered.length} />
  );

  return { pageRows, filtered, filterRow, pager, toolbar, visible, isVisible: (k) => visible.some((c) => c.key === k), clearFilters: () => setFilters({}) };
}

/** Columns chooser + Excel / Word / PDF buttons above a grid. */
function GridToolbar({ title, columns, hidden, setHidden, exportDoc, count }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const shown = columns.filter((c) => !hidden.has(c.key)).length;
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!e.target.closest?.('.popover-wrap')) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = (key) => setHidden((h) => {
    const n = new Set(h);
    if (n.has(key)) n.delete(key); else if (columns.length - n.size > 1) n.add(key);   // keep at least one column
    return n;
  });

  async function run(kind) {
    setBusy(kind);
    try {
      const [ex, profile] = await Promise.all([import('./exporters.js'), loadSchoolProfile()]);
      const letterhead = { ...(profile ?? {}), schoolName: profile?.schoolName || (document.querySelector('.school-name')?.textContent ?? '') };
      const doc = { ...exportDoc(), letterhead, fileName: `${title} ${new Date().toISOString().slice(0, 10)}` };
      await { excel: ex.exportExcel, word: ex.exportWord, pdf: ex.exportPdf }[kind](doc);
      toast(`${kind === 'excel' ? 'Excel' : kind === 'word' ? 'Word' : 'PDF'} file downloaded`);
    } catch (e) {
      fail(e?.message ?? String(e), 'Export failed');
    } finally { setBusy(''); }
  }

  const icon = (d) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
  const FILE = 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5';
  return (
    <div className="grid-toolbar">
      <span className="muted small">{count} record{count === 1 ? '' : 's'}</span>
      <div className="spacer" />
      <div className="popover-wrap">
        <button type="button" className="tb-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {icon('M4 5h4v14H4zM10 5h4v14h-4zM16 5h4v14h-4z')} Columns <span className="muted">{shown}/{columns.length}</span>
        </button>
        {open && (
          <div className="popover" role="dialog" aria-label="Choose columns">
            <div className="pop-head">
              <b className="small" style={{ flex: 1 }}>Show columns</b>
              <button type="button" className="link-btn" onClick={() => setHidden(new Set())}>All</button>
              <button type="button" className="link-btn" onClick={() => setHidden(new Set(columns.slice(1).map((c) => c.key)))}>None</button>
            </div>
            {columns.map((c) => (
              <label key={c.key} className="col-opt">
                <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggle(c.key)} /> {c.label}
              </label>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="tb-btn excel" disabled={!!busy || !count} onClick={() => run('excel')}>{icon(FILE)} {busy === 'excel' ? 'Preparing…' : 'Excel'}</button>
      <button type="button" className="tb-btn word" disabled={!!busy || !count} onClick={() => run('word')}>{icon(FILE)} {busy === 'word' ? 'Preparing…' : 'Word'}</button>
      <button type="button" className="tb-btn pdf" disabled={!!busy || !count} onClick={() => run('pdf')}>{icon(FILE)} {busy === 'pdf' ? 'Preparing…' : 'PDF'}</button>
    </div>
  );
}

/**
 * The whole grid: toolbar, header with filters, the visible columns of the current page, and the pager.
 * Each column renders `cell(row)` when given, otherwise its text.
 */
/* =====================================================================================================
   Smart table cells: a column without its own cell() gets an icon and colour from what its values are
   (money, block / floor, gender, fuel, academic year, date, time, phone, email, distance, litres, blood
   group, vehicle number, class, status words). Search, filters and exports keep the plain text.
   ===================================================================================================== */
const inr = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const STATUS_TONE = {
  active: 'ok', approved: 'ok', present: 'ok', paid: 'ok', done: 'ok', closed: 'ok', completed: 'ok', verified: 'ok', pass: 'ok', 'in force': 'ok', allocated: 'ok', yes: 'ok', 'in hostel': 'ok', in: 'ok',
  pending: 'warn', open: 'warn', 'under review': 'warn', planned: 'info', upcoming: 'info', submitted: 'info', scheduled: 'info', transferred: 'info', 'on duty': 'info', 'half day': 'warn', late: 'warn', out: 'warn',
  inactive: 'mute', cancelled: 'mute', vacated: 'mute', ended: 'mute', no: 'mute', removed: 'mute',
  rejected: 'bad', absent: 'bad', fail: 'bad', overdue: 'bad', expired: 'bad', leave: 'violet', 'on leave': 'violet',
};
const FUEL = { diesel: ['#b45309', '🛢️'], petrol: ['#16a34a', '⛽'], cng: ['#0891b2', '💨'], lpg: ['#0e7490', '💨'], electric: ['#7c3aed', '⚡'], ev: ['#7c3aed', '⚡'] };
const has = (s, re) => re.test(s);

/** The cell for one value, or the plain text when nothing special applies. */
export function SmartCell({ col, value }) {
  const t = value == null ? '' : String(value).trim();
  if (!t) return <span className="muted">—</span>;
  const k = `${col.key ?? ''} ${col.label ?? ''}`.toLowerCase();
  const low = t.toLowerCase();
  const isNum = /^-?\d+(\.\d+)?$/.test(t);
  const Ico = ({ i, tone, children }) => <span className={`sc-ico ${tone ?? ''}`}><i aria-hidden="true">{i}</i>{children}</span>;

  if (FUEL[low]) return <span className="sc-chip" style={{ '--sc': FUEL[low][0] }}><i aria-hidden="true">{FUEL[low][1]}</i>{t}</span>;
  if (low === 'male' || low === 'boy' || low === 'boys') return <span className="sc-chip" style={{ '--sc': '#2563eb' }}><i aria-hidden="true">♂</i>{t}</span>;
  if (low === 'female' || low === 'girl' || low === 'girls') return <span className="sc-chip" style={{ '--sc': '#db2777' }}><i aria-hidden="true">♀</i>{t}</span>;
  if (has(k, /gender/) && low === 'other') return <span className="sc-chip" style={{ '--sc': '#7c3aed' }}><i aria-hidden="true">⚧</i>{t}</span>;
  if (/^(19|20)\d{2}\s*[-–]\s*(\d{2}|(19|20)\d{2})$/.test(t)) return <span className="sc-chip year"><i aria-hidden="true">📅</i>{t}</span>;
  if (isNum && has(k, /amount|cost|salary|price|expense|spent|fare|paid|rupee|₹|value|budget|rate per|per km|fine/) && !has(k, /km|litre|liter|qty|count|no\b|%/))
    return <span className="sc-money"><i aria-hidden="true">💰</i>₹{inr(Number(t))}</span>;
  if (has(k, /block|floor|wing|hostel name|room no|room\b|house|building/) && !has(k, /type|capacity|facilit/)) return <Ico i={has(k, /room/) && !has(k, /block|floor/) ? '🚪' : '🏠'} tone="house">{t}</Ico>;
  if (has(k, /blood/) && /^(a|b|ab|o)[+-]/i.test(t)) return <span className="sc-chip" style={{ '--sc': '#dc2626' }}><i aria-hidden="true">🩸</i>{t}</span>;
  if (has(k, /regist|vehicle no|reg\.? no|number plate/) && /^[A-Z]{2}\s?\d{1,2}\s?[A-Z]{0,3}\s?\d{1,4}$/i.test(t)) return <span className="sc-plate">{t.toUpperCase()}</span>;
  if (has(k, /mobile|phone|contact no|contact number/) && /^[+\d][\d\s-]{6,}$/.test(t)) return <Ico i="📞" tone="phone">{t}</Ico>;
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)) return <Ico i="✉️" tone="mail">{t}</Ico>;
  if (isNum && has(k, /\bkm\b|distance|odometer|kilomet/)) return <Ico i="🛣️">{Number(t).toLocaleString('en-IN')} km</Ico>;
  if (isNum && has(k, /litre|liter/)) return <Ico i="🛢️">{Number(t).toLocaleString('en-IN')} L</Ico>;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return <Ico i="🗓️" tone="date">{t}</Ico>;
  if (/^\d{1,2}:\d{2}(:\d{2})?\s?(am|pm)?$/i.test(t) || (has(k, /time/) && /\d{1,2}:\d{2}/.test(t))) return <Ico i="🕘" tone="time">{t}</Ico>;
  if (isNum && has(k, /percent|%/)) {
    const p = Math.max(0, Math.min(100, Number(t)));
    return <span className="sc-pct"><span><i style={{ width: `${p}%`, background: p >= 75 ? '#16a34a' : p >= 50 ? '#d97706' : '#dc2626' }} /></span>{t}%</span>;
  }
  if (has(k, /class|section|standard/) && /class|std|grade|^\d{1,2}\s*-\s*[a-z]/i.test(t)) return <Ico i="🏫" tone="class">{t}</Ico>;
  if (STATUS_TONE[low] && (has(k, /status|state|active|result|now|type|approval|paid|present/) || ['active', 'inactive', 'pending', 'approved', 'rejected'].includes(low)))
    return <span className={`sc-stat ${STATUS_TONE[low]}`}>{t}</span>;
  return t;
}

/** A money column that already formats its own cell (₹ …): the table adds the 💰 icon in front. "Cost / km" etc. are rates, not amounts. */
const isMoneyCol = (c) => /\b(amount|total cost|cost|salary|price|expense|spent|fine)\b/i.test(`${c.key} ${c.label}`) && !/\/|per\b|km|litre|liter|%|count|no\b/i.test(c.label ?? '');

export function GridTable({ grid, rowKey, rowClass, actions, actionsLabel = '', empty = 'No records yet.', loading = false, total = 0,
  onRowClick, afterRow }) {
  const cols = grid.visible;
  const span = cols.length + (actions ? 1 : 0);
  // numbers line up on the right; a total row for the columns marked `sum` (every row that passes the filters)
  const kinds = useMemo(() => Object.fromEntries(cols.map((c) => [c.key, columnKind(c, grid.filtered.slice(0, 200).map((r) => String(c.text(r) ?? '').trim()))])), [cols, grid.filtered]);
  const side = (c) => c.className ?? (c.align === 'right' || (!c.align && isRight(kinds[c.key])) ? 'right' : '');
  const sums = cols.some((c) => c.sum) && grid.filtered.length > 1
    ? cols.map((c) => (c.sum ? Math.round(grid.filtered.reduce((a, r) => a + (Number(c.text(r)) || 0), 0) * 100) / 100 : null)) : null;
  const money = (n) => `₹${inrText(n, n % 1 ? 2 : 0)}`;
  return (
    <div className="card table-wrap">
      {grid.toolbar}
      <table>
        <thead>
          <tr>
            {cols.map((c) => <th key={c.key} className={side(c)}>{c.label}</th>)}
            {actions && <th className="right">{actionsLabel}</th>}
          </tr>
          {grid.filterRow(actions ? 1 : 0)}
        </thead>
        <tbody>
          {grid.pageRows.map((r) => (
            <Fragment key={rowKey(r)}>
              <tr className={`${rowClass ? rowClass(r) : ''} ${onRowClick ? 'clickable' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {cols.map((c) => <td key={c.key} className={side(c)}>{c.cell
                  ? (isMoneyCol(c) && !c.money && c.text(r) ? <span className="sc-money own"><i aria-hidden="true">💰</i>{c.cell(r)}</span> : c.cell(r))
                  : c.money && NUM.test(String(c.text(r) ?? '')) ? <span className="nums">{money(Number(c.text(r)))}</span> : c.plain ? c.text(r) : <SmartCell col={c} value={c.text(r)} />}</td>)}
                {actions && <td className="right nowrap" onClick={(e) => e.stopPropagation()}>{actions(r)}</td>}
              </tr>
              {afterRow && afterRow(r, span)}
            </Fragment>
          ))}
          {grid.filtered.length === 0 && (
            <tr><td colSpan={span} className="muted center">{loading ? 'Loading…' : total ? 'No records match the filters.' : empty}</td></tr>
          )}
        </tbody>
        {sums && (
          <tfoot><tr className="total-row">
            {cols.map((c, i) => <td key={c.key} className={side(c)}>{sums[i] != null ? (c.money ? money(sums[i]) : inrText(sums[i])) : i === 0 ? 'Total' : ''}</td>)}
            {actions && <td />}
          </tr></tfoot>
        )}
      </table>
      {grid.pager}
    </div>
  );
}

/** "Showing 11–20 of 28 records · Page 2 of 3" with first / previous / numbers / next / last and rows per page. */
export function Pager({ total, shown, page, pageCount, pageSize, onPage, onPageSize }) {
  const from = shown === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, shown);
  const nums = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pageCount, page + 2); p++) nums.push(p);
  return (
    <div className="pager">
      <span className="muted small">
        Showing <b>{from}–{to}</b> of <b>{shown}</b> {shown !== total && <>(filtered from {total}) </>}records ·
        Page <b>{page}</b> of <b>{pageCount}</b>
      </span>
      <div className="spacer" />
      <label className="inline small">Rows
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="pager-buttons">
        <button type="button" disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page">«</button>
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
        {nums.map((p) => <button type="button" key={p} className={p === page ? 'on' : ''} onClick={() => onPage(p)}>{p}</button>)}
        <button type="button" disabled={page >= pageCount} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
        <button type="button" disabled={page >= pageCount} onClick={() => onPage(pageCount)} aria-label="Last page">»</button>
      </div>
    </div>
  );
}
