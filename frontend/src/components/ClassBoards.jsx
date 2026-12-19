import { useMemo, useState } from 'react';
import { DeleteBtn, EditBtn } from './ui.jsx';

/*
 * Shared look for the class screens: each class gets its own colour, and its sections are shown together
 * under one class header. Used by Class-Section Allotment (as MasterPage `renderList`, so Add / Edit / Delete /
 * search stay the same) and by Class Teacher Assignment (pages/StaffAdmin.jsx).
 */
const TONES = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#ea580c', '#4f46e5', '#059669', '#b91c1c', '#0d9488', '#9333ea', '#ca8a04', '#2563eb'];
export const byName = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
/** The class's colour: by the number in its name (Class 4 → tone 4), so it is the same on every screen. */
export function classTone(className = '') {
  const m = String(className).match(/\d+/);
  const i = m ? Number(m[0]) : [...String(className)].reduce((a, c) => a + c.charCodeAt(0), 0);
  return TONES[i % TONES.length];
}
export const initials = (n = '') => String(n).replace(/\(.*?\)/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** Rows grouped by class, classes and sections in natural order (Class 2 before Class 10). */
export function groupByClass(rows, nameOf = (r) => r.className) {
  const m = new Map();
  for (const r of rows) { const k = nameOf(r) ?? '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m.entries()].sort((a, b) => byName(a[0], b[0])).map(([name, items]) => ({ name, items: items.sort((a, b) => byName(a.sectionName, b.sectionName)) }));
}

/** The year a list opens on: the one that has started in the current school year (June – May), else the latest. */
function defaultYear(years) {
  const now = new Date();
  const start = String(now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1);
  return years.find((y) => String(y).startsWith(start)) ?? years[0] ?? '';
}

function fillOf(r) {
  const max = Number(r.maxStrength) || 0;
  const n = Number(r.strength) || 0;
  const pct = max ? Math.round((n * 100) / max) : 0;
  const level = !max ? 'none' : n > max ? 'over' : pct >= 90 ? 'full' : pct >= 60 ? 'good' : 'low';
  return { max, n, pct, level, free: Math.max(0, max - n) };
}

/** Class-Section Allotment: year switch, summary, then class rows with a card per section. */
export function ClassSectionBoard({ rows, allRows, loaded, rights, onEdit, onDelete, toolbar }) {
  const years = useMemo(() => [...new Set(allRows.map((r) => r.yearName).filter(Boolean))].sort((a, b) => byName(b, a)), [allRows]);
  const [year, setYear] = useState(null);
  const shownYear = year ?? defaultYear(years);
  const list = rows.filter((r) => !shownYear || r.yearName === shownYear);
  const classes = groupByClass(list);
  const active = list.filter((r) => r.isActive !== false);
  const students = active.reduce((s, r) => s + (Number(r.strength) || 0), 0);
  const seats = active.reduce((s, r) => s + (Number(r.maxStrength) || 0), 0);
  const noTeacher = active.filter((r) => !r.classTeacherStaffId).length;
  const full = active.filter((r) => ['full', 'over'].includes(fillOf(r).level)).length;
  const pct = seats ? Math.round((students * 100) / seats) : 0;

  return (
    <div className="cb">
      {years.length > 0 && (
        <div className="cb-years" role="group" aria-label="Academic year">
          {years.map((y) => <button key={y} type="button" className={`chip ${y === shownYear ? 'on' : ''}`} onClick={() => setYear(y)}>{y}</button>)}
        </div>
      )}
      <div className="cb-sum">
        <div className="cb-stat" style={{ '--t': '#2563eb' }}><span aria-hidden="true">🏫</span><b>{classes.length}</b><small>Classes</small></div>
        <div className="cb-stat" style={{ '--t': '#7c3aed' }}><span aria-hidden="true">🧩</span><b>{active.length}</b><small>Sections</small></div>
        <div className="cb-stat" style={{ '--t': '#16a34a' }}><span aria-hidden="true">🎒</span><b>{students.toLocaleString('en-IN')}</b><small>Students of {seats.toLocaleString('en-IN')} seats</small></div>
        <div className="cb-stat cb-meter" style={{ '--t': pct > 100 ? '#dc2626' : pct >= 90 ? '#d97706' : '#16a34a' }}>
          <span aria-hidden="true">📊</span><b>{pct}%</b><small>Filled</small><i style={{ '--w': `${Math.min(pct, 100)}%` }} />
        </div>
        <div className={`cb-stat ${noTeacher ? 'warn' : ''}`} style={{ '--t': noTeacher ? '#dc2626' : '#64748b' }}><span aria-hidden="true">🧑‍🏫</span><b>{noTeacher}</b><small>Without class teacher</small></div>
        <div className="cb-stat" style={{ '--t': full ? '#d97706' : '#64748b' }}><span aria-hidden="true">🚦</span><b>{full}</b><small>Nearly full</small></div>
      </div>
      {toolbar}
      {!loaded && <div className="card muted">Loading…</div>}
      {classes.map((g) => {
        const tone = classTone(g.name);
        const n = g.items.reduce((s, r) => s + (Number(r.strength) || 0), 0);
        const cap = g.items.reduce((s, r) => s + (Number(r.maxStrength) || 0), 0);
        return (
          <section key={g.name} className="cb-class" style={{ '--ct': tone }}>
            <header className="cb-class-head">
              <span className="cb-class-dot" aria-hidden="true" />
              <b>{g.name}</b>
              <span className="muted small">{g.items.length} section{g.items.length === 1 ? '' : 's'} · {n} / {cap} students</span>
            </header>
            <div className="cb-grid">
              {g.items.map((r) => {
                const f = fillOf(r);
                return (
                  <article key={r.classSectionAllotmentId} className={`cb-card ${r.isActive === false ? 'off' : ''}`}>
                    <div className="cb-card-top">
                      <span className="cb-sec" aria-hidden="true">{r.sectionName}</span>
                      <div className="cb-card-title">
                        <b>{r.className} - {r.sectionName}</b>
                        <span className="muted small">{r.yearName}{r.isActive === false ? ' · Inactive' : ''}</span>
                      </div>
                      {r.homeRoomNo && <span className="cb-room" title="Home room">🚪 {r.homeRoomNo}</span>}
                    </div>
                    <div className={`cb-teacher ${r.classTeacherStaffId ? '' : 'none'}`}>
                      {r.classTeacherStaffId
                        ? <><span className="cb-av" aria-hidden="true">{initials(r.staffName)}</span><span><small>Class teacher</small><b>{r.staffName}</b></span></>
                        : <><span className="cb-av" aria-hidden="true">!</span><span><small>Class teacher</small><b>Not assigned</b></span></>}
                    </div>
                    <div className={`cb-fill ${f.level}`}>
                      <div className="cb-fill-top"><span><b>{f.n}</b> / {f.max || '—'} students</span><span>{f.level === 'over' ? `${f.n - f.max} over` : f.max ? `${f.free} seat${f.free === 1 ? '' : 's'} free` : ''}</span></div>
                      <div className="cb-bar"><i style={{ width: `${Math.min(f.pct, 100)}%` }} /></div>
                    </div>
                    {(rights?.canEdit || onDelete) && (
                      <div className="cb-card-foot">
                        {rights?.canEdit && <EditBtn onClick={() => onEdit(r)} />}
                        {onDelete && <DeleteBtn onClick={() => onDelete(r)} />}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      {loaded && classes.length === 0 && (
        <div className="card mp-empty"><div className="mp-empty-ico" aria-hidden="true">🗂️</div><b>{allRows.length ? 'Nothing matches' : 'No class-sections yet'}</b>
          <span className="muted small">{allRows.length ? 'Try another search or year.' : 'Press “Add allotment” to create the first one.'}</span></div>
      )}
    </div>
  );
}
