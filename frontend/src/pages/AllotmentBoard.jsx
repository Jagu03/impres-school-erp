import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

/*
 * Teacher-Subject Allotment list (the MasterPage form adds / edits a pair). The tiles work as views and filters:
 *   Allotments    -> everything (clears the filters)
 *   Class-sections-> By class: a card per class-section, each subject with its teacher, and its subjects with no teacher yet
 *   Teachers      -> By teacher: a card per teacher with their classes and subjects and a load bar
 *   Subjects      -> By subject: a card per subject with who teaches it where
 *   No teacher yet-> subjects a class studies (Class-Subject Allocation, current year) that nobody teaches in a section; "+ Give a teacher"
 *   Inactive      -> only inactive allotments
 * Search and the class / teacher / subject filters apply to every view.
 */
const COLORS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5', '#be185d'];
const colorFor = (name = '') => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const byName = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const shortClass = (n = '') => n.replace(/\s*\(.*\)$/, '');

/** Class-sections and their compulsory subjects for the current year (for "No teacher yet"); empty when not allowed to read them. */
function useRequired() {
  const [d, setD] = useState(null);
  useEffect(() => {
    Promise.all(['/data/ACADEMIC_YEAR', '/data/CLASS_SECTION', '/data/CLASS_SUBJECT'].map((u) => api.get(u).then((r) => r.data).catch(() => null)))
      .then(([years, sections, subjects]) => setD({ years: years ?? [], sections: sections ?? [], subjects: subjects ?? [], ok: !!(years && sections && subjects) }));
  }, []);
  return d;
}

export function AllotmentBoard({ rows, allRows, loaded, rights, onEdit }) {
  const [view, setView] = useState('class');           // class | teacher | subject | missing
  const [current, setCurrent] = useState(true);
  const [inactive, setInactive] = useState('hide');      // hide | show | only
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [teacher, setTeacher] = useState('');
  const [subject, setSubject] = useState('');
  const req = useRequired();

  const yearRows = useMemo(() => allRows.filter((r) => !current || r.isCurrentYear), [allRows, current]);
  const match = (r) => {
    const t = q.trim().toLowerCase();
    return (!cls || String(r.classSectionAllotmentId) === cls) && (!teacher || String(r.staffId) === teacher) && (!subject || String(r.subjectId) === subject)
      && (!t || `${r.classSectionName} ${r.subjectName} ${r.staffName} ${r.staffCode ?? ''}`.toLowerCase().includes(t));
  };
  const list = useMemo(() => rows.filter((r) => (!current || r.isCurrentYear)
    && (inactive === 'only' ? r.isActive === false : inactive === 'show' || r.isActive !== false) && match(r)), [rows, current, inactive, q, cls, teacher, subject]); // eslint-disable-line react-hooks/exhaustive-deps

  const group = (key, name, extra = () => ({})) => {
    const m = new Map();
    list.forEach((r) => { const k = r[key]; if (!m.has(k)) m.set(k, { id: k, name: name(r), ...extra(r), items: [] }); m.get(k).items.push(r); });
    return [...m.values()];
  };
  const byClass = useMemo(() => group('classSectionAllotmentId', (r) => r.classSectionName, (r) => ({ classId: r.classId })).sort((a, b) => byName(a.name, b.name)), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const byTeacher = useMemo(() => group('staffId', (r) => r.staffName, (r) => ({ code: r.staffCode })).sort((a, b) => b.items.length - a.items.length || byName(a.name, b.name)), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const bySubject = useMemo(() => group('subjectId', (r) => r.subjectName).sort((a, b) => byName(a.name, b.name)), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxLoad = Math.max(1, ...byTeacher.map((t) => t.items.length));

  // subjects a class studies this year that have no active teacher in a section
  const missing = useMemo(() => {
    if (!req?.ok) return [];
    const yearId = req.years.find((y) => y.isActive)?.acadYearId;
    const taught = new Set(allRows.filter((r) => r.isActive !== false).map((r) => `${r.classSectionAllotmentId}|${r.subjectId}`));
    const out = [];
    req.sections.filter((s) => s.isActive !== false && (!yearId || s.acadYearId === yearId)).forEach((s) => {
      req.subjects.filter((c) => c.isActive !== false && c.subjectId && c.classId === s.classId && c.acadYearId === s.acadYearId).forEach((c) => {
        if (!taught.has(`${s.classSectionAllotmentId}|${c.subjectId}`)) out.push({ classSectionAllotmentId: s.classSectionAllotmentId, className: `${s.className} - ${s.sectionName}`, subjectId: c.subjectId, subjectName: c.subjectOrGroup ?? c.subjectName });
      });
    });
    return out.sort((a, b) => byName(a.className, b.className) || byName(a.subjectName, b.subjectName));
  }, [req, allRows]);
  const missingShown = missing.filter((m) => (!cls || String(m.classSectionAllotmentId) === cls) && (!subject || String(m.subjectId) === subject)
    && (!q.trim() || `${m.className} ${m.subjectName}`.toLowerCase().includes(q.trim().toLowerCase())));
  const missingOf = (csaId) => missing.filter((m) => m.classSectionAllotmentId === csaId);

  const opts = (key, name) => [...new Map(yearRows.map((r) => [r[key], name(r)])).entries()].sort((a, b) => byName(a[1], b[1]));
  const filtered = q || cls || teacher || subject || inactive === 'only';
  const clearAll = () => { setQ(''); setCls(''); setTeacher(''); setSubject(''); setInactive('hide'); };
  const give = (m) => onEdit({ classSectionAllotmentId: m.classSectionAllotmentId, subjectId: m.subjectId, isActive: true });

  if (!loaded) return <div className="card muted">Loading…</div>;

  const Edit = ({ r }) => rights.canEdit && (
    <button type="button" className="ta-edit" title="Edit" aria-label={`Edit ${r.subjectName} ${r.classSectionName}`} onClick={() => onEdit(r)}>✎</button>
  );
  const Tile = ({ k, n, label, color, onClick, on }) => (
    <button type="button" className={`hw-tile ${on ? 'on' : ''}`} style={{ '--c': color }} onClick={onClick} aria-pressed={on} key={k}><b>{n}</b><span>{label}</span></button>
  );

  return (
    <div className="ta">
      <div className="hw-tiles">
        <Tile k="all" n={list.length} label="Allotments" color="#2457c5" on={!filtered && view === 'class'} onClick={() => { clearAll(); setView('class'); }} />
        <Tile k="class" n={byClass.length} label="Class-sections" color="#0f8b8d" on={view === 'class' && filtered} onClick={() => setView('class')} />
        <Tile k="teacher" n={byTeacher.length} label="Teachers" color="#7b4fc4" on={view === 'teacher'} onClick={() => setView('teacher')} />
        <Tile k="subject" n={bySubject.length} label="Subjects" color="#b7791f" on={view === 'subject'} onClick={() => setView('subject')} />
        {req?.ok && <Tile k="missing" n={missing.length} label="Subjects with no teacher" color={missing.length ? '#c4372f' : '#1f8a4c'} on={view === 'missing'} onClick={() => setView(view === 'missing' ? 'class' : 'missing')} />}
        <Tile k="inactive" n={yearRows.filter((r) => r.isActive === false).length} label="Inactive" color="#64748b" on={inactive === 'only'} onClick={() => setInactive(inactive === 'only' ? 'hide' : 'only')} />
      </div>

      <div className="card ta-filters">
        <input className="search" placeholder="Search class, subject or teacher…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class-section"><option value="">All classes</option>{opts('classSectionAllotmentId', (r) => shortClass(r.classSectionName)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={teacher} onChange={(e) => setTeacher(e.target.value)} aria-label="Teacher"><option value="">All teachers</option>{opts('staffId', (r) => r.staffName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{opts('subjectId', (r) => r.subjectName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="ta-check"><input type="checkbox" checked={current} onChange={(e) => setCurrent(e.target.checked)} /> Current year only</label>
        <label className="ta-check"><input type="checkbox" checked={inactive !== 'hide'} onChange={(e) => setInactive(e.target.checked ? 'show' : 'hide')} /> Show inactive</label>
        {filtered && <button type="button" className="link-btn" onClick={clearAll}>Clear filters</button>}
      </div>

      <div className="hw-toolbar">
        <div className="segmented" role="group" aria-label="View">
          {[['class', 'By class'], ['teacher', 'By teacher'], ['subject', 'By subject'], ...(req?.ok ? [['missing', `No teacher yet${missing.length ? ` (${missing.length})` : ''}`]] : [])].map(([k, l]) => (
            <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>
          ))}
        </div>
        <span className="muted small">{view === 'missing' ? `${missingShown.length} subject${missingShown.length === 1 ? '' : 's'} to give a teacher` : `${list.length} allotment${list.length === 1 ? '' : 's'}`}</span>
      </div>

      {view !== 'missing' && list.length === 0 && <div className="card muted">{filtered ? 'Nothing matches these filters.' : 'No allotments yet. Press Add to give a teacher a subject in a class-section.'}</div>}

      {view === 'missing' && (
        missingShown.length === 0 ? <div className="card ta-ok">✅ Every subject of every class-section has a teacher.</div> : (
          <div className="ta-grid">
            {[...new Map(missingShown.map((m) => [m.classSectionAllotmentId, m.className])).entries()].map(([id, name]) => (
              <section key={id} className="ta-card ta-missing">
                <header><b>{name}</b><span className="chip-n bad">{missingShown.filter((m) => m.classSectionAllotmentId === id).length} without a teacher</span></header>
                <ul>
                  {missingShown.filter((m) => m.classSectionAllotmentId === id).map((m) => (
                    <li key={m.subjectId}>
                      <span className="lp-subj" style={{ '--lc': colorFor(m.subjectName) }}>{m.subjectName}</span>
                      <span className="ta-arrow" aria-hidden="true">→</span>
                      {rights.canAdd ? <button type="button" className="btn small primary" onClick={() => give(m)}>+ Give a teacher</button> : <span className="muted small">No teacher</span>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      )}

      {view === 'class' && (
        <div className="ta-grid">
          {byClass.map((c) => {
            const miss = missingOf(c.id).filter((m) => !subject || String(m.subjectId) === subject);
            return (
              <section key={c.id} className="ta-card">
                <header><b>{c.name}</b><span className="chip-n">{c.items.length} subject{c.items.length === 1 ? '' : 's'}</span>{miss.length > 0 && <span className="chip-n bad" title="Subjects of this class with no teacher">{miss.length} no teacher</span>}</header>
                <ul>
                  {c.items.sort((a, b) => byName(a.subjectName, b.subjectName)).map((r) => (
                    <li key={r.teacherSubjectAllotmentId} className={r.isActive === false ? 'off' : ''}>
                      <span className="lp-subj" style={{ '--lc': colorFor(r.subjectName) }}>{r.subjectName}</span>
                      <span className="ta-arrow" aria-hidden="true">→</span>
                      <span className="ta-teacher"><span className="ta-av">{initials(r.staffName)}</span>{r.staffName}</span>
                      {r.isActive === false && <span className="tag">inactive</span>}
                      <Edit r={r} />
                    </li>
                  ))}
                  {!teacher && miss.map((m) => (
                    <li key={`m${m.subjectId}`} className="ta-gap">
                      <span className="lp-subj" style={{ '--lc': colorFor(m.subjectName) }}>{m.subjectName}</span>
                      <span className="ta-arrow" aria-hidden="true">→</span>
                      {rights.canAdd ? <button type="button" className="btn small" onClick={() => give(m)}>+ Give a teacher</button> : <span className="tag bad">no teacher</span>}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {view === 'teacher' && (
        <div className="ta-grid">
          {byTeacher.map((t) => {
            const classes = new Set(t.items.map((r) => r.classSectionAllotmentId)).size;
            const subjects = [...new Set(t.items.map((r) => r.subjectName))];
            return (
              <section key={t.id} className="ta-card">
                <header>
                  <span className="ta-av lg">{initials(t.name)}</span>
                  <div><b>{t.name}</b><div className="muted small">{t.code ?? ''}{t.code ? ' · ' : ''}{classes} class{classes === 1 ? '' : 'es'} · {subjects.length} subject{subjects.length === 1 ? '' : 's'}</div></div>
                </header>
                <div className="ta-load" title={`${t.items.length} allotments`}><span style={{ width: `${(t.items.length / maxLoad) * 100}%` }} /></div>
                <ul>
                  {[...t.items].sort((a, b) => byName(a.classSectionName, b.classSectionName)).map((r) => (
                    <li key={r.teacherSubjectAllotmentId} className={r.isActive === false ? 'off' : ''}>
                      <span className="ta-class">{shortClass(r.classSectionName)}</span>
                      <span className="lp-subj" style={{ '--lc': colorFor(r.subjectName) }}>{r.subjectName}</span>
                      {r.isActive === false && <span className="tag">inactive</span>}
                      <Edit r={r} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {view === 'subject' && (
        <div className="ta-grid">
          {bySubject.map((s) => (
            <section key={s.id} className="ta-card" style={{ borderTop: `4px solid ${colorFor(s.name)}` }}>
              <header><span className="lp-subj" style={{ '--lc': colorFor(s.name) }}>{s.name}</span><span className="chip-n">{s.items.length} class{s.items.length === 1 ? '' : 'es'}</span></header>
              <ul>
                {[...s.items].sort((a, b) => byName(a.classSectionName, b.classSectionName)).map((r) => (
                  <li key={r.teacherSubjectAllotmentId} className={r.isActive === false ? 'off' : ''}>
                    <span className="ta-class">{shortClass(r.classSectionName)}</span>
                    <span className="ta-teacher"><span className="ta-av">{initials(r.staffName)}</span>{r.staffName}</span>
                    {r.isActive === false && <span className="tag">inactive</span>}
                    <Edit r={r} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
