import { useMemo, useState } from 'react';

/*
 * Teacher-Subject Allotment list (the MasterPage form adds / edits a pair):
 *   By class   -> a card per class-section: each subject with its teacher
 *   By teacher -> a card per teacher: their classes and subjects, with a load bar
 */
const COLORS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5', '#be185d'];
const colorFor = (name = '') => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const byName = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

export function AllotmentBoard({ rows, allRows, loaded, rights, onEdit }) {
  const [view, setView] = useState('class');
  const [current, setCurrent] = useState(true);
  const [showInactive, setShowInactive] = useState(false);

  const list = useMemo(() => rows.filter((r) => (!current || r.isCurrentYear) && (showInactive || r.isActive !== false)), [rows, current, showInactive]);

  const byClass = useMemo(() => {
    const m = new Map();
    list.forEach((r) => { if (!m.has(r.classSectionAllotmentId)) m.set(r.classSectionAllotmentId, { name: r.classSectionName, items: [] }); m.get(r.classSectionAllotmentId).items.push(r); });
    return [...m.values()].sort((a, b) => byName(a.name, b.name));
  }, [list]);
  const byTeacher = useMemo(() => {
    const m = new Map();
    list.forEach((r) => { if (!m.has(r.staffId)) m.set(r.staffId, { name: r.staffName, code: r.staffCode, items: [] }); m.get(r.staffId).items.push(r); });
    return [...m.values()].sort((a, b) => b.items.length - a.items.length || byName(a.name, b.name));
  }, [list]);
  const maxLoad = Math.max(1, ...byTeacher.map((t) => t.items.length));
  const base = allRows.filter((r) => !current || r.isCurrentYear);

  if (!loaded) return <div className="card muted">Loading…</div>;

  const Edit = ({ r }) => rights.canEdit && (
    <button type="button" className="ta-edit" title="Edit" aria-label={`Edit ${r.subjectName} ${r.classSectionName}`} onClick={() => onEdit(r)}>✎</button>
  );

  return (
    <div className="ta">
      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{list.length}</b><span>Allotments</span></div>
        <div className="hw-tile static" style={{ '--c': '#0f8b8d' }}><b>{byClass.length}</b><span>Class-sections</span></div>
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{byTeacher.length}</b><span>Teachers</span></div>
        <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{new Set(list.map((r) => r.subjectId)).size}</b><span>Subjects</span></div>
        <div className="hw-tile static" style={{ '--c': '#64748b' }}><b>{base.filter((r) => r.isActive === false).length}</b><span>Inactive</span></div>
      </div>

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${current ? 'on' : ''}`} onClick={() => setCurrent(!current)}>Current year only</button>
          <button type="button" className={`chip ${showInactive ? 'on' : ''}`} onClick={() => setShowInactive(!showInactive)}>Show inactive</button>
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'class' ? 'on' : ''} onClick={() => setView('class')}>By class</button>
          <button type="button" className={view === 'teacher' ? 'on' : ''} onClick={() => setView('teacher')}>By teacher</button>
        </div>
      </div>

      {list.length === 0 && <div className="card muted">No allotments match. Press Add to give a teacher a subject in a class-section.</div>}

      {view === 'class' ? (
        <div className="ta-grid">
          {byClass.map((c) => (
            <section key={c.name} className="ta-card">
              <header><b>{c.name}</b><span className="chip-n">{c.items.length} subjects</span></header>
              <ul>
                {c.items.map((r) => (
                  <li key={r.teacherSubjectAllotmentId} className={r.isActive === false ? 'off' : ''}>
                    <span className="lp-subj" style={{ '--lc': colorFor(r.subjectName) }}>{r.subjectName}</span>
                    <span className="ta-arrow" aria-hidden="true">→</span>
                    <span className="ta-teacher"><span className="ta-av">{initials(r.staffName)}</span>{r.staffName}</span>
                    <Edit r={r} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="ta-grid">
          {byTeacher.map((t) => {
            const classes = new Set(t.items.map((r) => r.classSectionAllotmentId)).size;
            const subjects = [...new Set(t.items.map((r) => r.subjectName))];
            return (
              <section key={t.name + t.code} className="ta-card">
                <header>
                  <span className="ta-av lg">{initials(t.name)}</span>
                  <div><b>{t.name}</b><div className="muted small">{t.code ?? ''}{t.code ? ' · ' : ''}{classes} class{classes === 1 ? '' : 'es'} · {subjects.length} subject{subjects.length === 1 ? '' : 's'}</div></div>
                </header>
                <div className="ta-load" title={`${t.items.length} allotments`}><span style={{ width: `${(t.items.length / maxLoad) * 100}%` }} /></div>
                <ul>
                  {[...t.items].sort((a, b) => byName(a.classSectionName, b.classSectionName)).map((r) => (
                    <li key={r.teacherSubjectAllotmentId} className={r.isActive === false ? 'off' : ''}>
                      <span className="ta-class">{r.classSectionName.replace(/\s*\(.*\)$/, '')}</span>
                      <span className="lp-subj" style={{ '--lc': colorFor(r.subjectName) }}>{r.subjectName}</span>
                      <Edit r={r} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
