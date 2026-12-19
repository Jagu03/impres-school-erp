import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, confirm, warn } from '../components/alerts.jsx';
import { EditBtn, TypeBadge, YesNoToggle, typeColours } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import { validate } from '../components/validation.js';
import Drawer from '../components/Drawer.jsx';
import MasterPage from '../components/MasterPage.jsx';
import { Fact, MoreBar, TeachHero, useMore } from '../components/TeachUI.jsx';
import { fmtDate, isoDate } from '../format.js';

const inDays = (n, from = isoDate()) => { const d = new Date(`${from}T00:00:00`); d.setDate(d.getDate() + n); return isoDate(d); };
const gap = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);
const day = (v) => String(v ?? '').slice(0, 10);

const TYPES = [['Individual', '👤', 'Each student alone'], ['Group', '👥', 'A small team'], ['Project', '🛠️', 'A model or report'], ['Presentation', '🎤', 'Speak to the class'], ['Other', '📎', 'Anything else']];
const TYPE_ICON = Object.fromEntries(TYPES.map(([k, i]) => [k, i]));
const STATUS = { open: ['Open', 's-info'], soon: ['Due soon', 's-warn'], over: ['Due date over', 's-bad'], draft: ['Draft', ''], hidden: ['Not active', ''] };

function statusOf(a) {
  if (!a.isActive) return 'hidden';
  if (!a.isPublished) return 'draft';
  const d = gap(isoDate(), day(a.dueDate));
  return d < 0 ? 'over' : d <= 3 ? 'soon' : 'open';
}
function dueText(a) {
  const d = gap(isoDate(), day(a.dueDate));
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  return d > 1 ? `${d} days left` : `Ended ${-d} day${d === -1 ? '' : 's'} ago`;
}
/** How much of the time between the given date and the due date has gone. */
const timeGone = (a) => { const all = Math.max(1, gap(day(a.assignedDate), day(a.dueDate))); return Math.min(100, Math.max(0, Math.round((gap(day(a.assignedDate), isoDate()) * 100) / all))); };
const isLink = (v) => /^https?:\/\//i.test(v ?? '');

const empty = () => ({
  assignmentId: 0, teacherSubjectAllotmentId: '', title: '', assignmentType: 'Individual', description: '',
  assignedDate: isoDate(), dueDate: inDays(7), maxMarks: '', attachmentPath: '', isPublished: true, isActive: true,
});

/** Assignment Management: cards for everyday use; "Table" is the master grid with its search, export and columns. */
export default function Assignments({ config, rights }) {
  const { session } = useAuth();
  const student = session.user.role === 'Student';
  const [view, setView] = useState(() => { try { return localStorage.getItem('erp.as.view') || 'cards'; } catch { return 'cards'; } });
  const pick = (v) => { setView(v); try { localStorage.setItem('erp.as.view', v); } catch { /* private mode */ } };
  const toggle = student ? null : (
    <div className="segmented" role="group" aria-label="View">
      <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => pick('cards')}>Cards</button>
      <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => pick('table')}>Table</button>
    </div>
  );
  if (view === 'table' && !student) return <><div className="tu-switch">{toggle}</div><MasterPage config={config} rights={rights} /></>;
  return <Cards rights={rights} student={student} toggle={toggle} />;
}

function Cards({ rights, student, toggle }) {
  const [rows, setRows] = useState([]);
  const [allot, setAllot] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState('');
  const [cls, setCls] = useState('');
  const [subject, setSubject] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const more = useMore(24, [filter, cls, subject, type, q].join('|'));
  const canWrite = !student && (rights.canAdd || rights.canEdit);

  const load = useCallback(() => {
    api.get('/data/ASSIGNMENT').then((r) => setRows(r.data)).catch((e) => setError(errorText(e))).finally(() => setLoaded(true));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { if (canWrite) api.get('/lookups/teacher-allotments').then((r) => setAllot(r.data)).catch((e) => setError(errorText(e))); }, [canWrite]);

  const classes = useMemo(() => [...new Set(rows.map((a) => a.classSectionName))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [rows]);
  const subjects = useMemo(() => [...new Set(rows.map((a) => a.subjectName))].sort(), [rows]);
  const base = useMemo(() => rows.filter((a) => (!cls || a.classSectionName === cls) && (!subject || a.subjectName === subject) && (!type || a.assignmentType === type)
    && (!q || [a.title, a.description, a.staffName].some((x) => String(x ?? '').toLowerCase().includes(q.toLowerCase())))), [rows, cls, subject, type, q]);
  const n = useMemo(() => base.reduce((c, a) => ({ ...c, [statusOf(a)]: c[statusOf(a)] + 1 }), { open: 0, soon: 0, over: 0, draft: 0, hidden: 0 }), [base]);
  const shown = useMemo(() => {
    const order = { soon: 0, open: 1, draft: 2, over: 3, hidden: 4 };
    return base.filter((a) => !filter || statusOf(a) === filter)
      .sort((a, b) => order[statusOf(a)] - order[statusOf(b)] || (statusOf(a) === 'over' ? (day(a.dueDate) < day(b.dueDate) ? 1 : -1) : (day(a.dueDate) < day(b.dueDate) ? -1 : 1)));
  }, [base, filter]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const start = (a) => {
    setError(''); setNotice(''); setOpen(null);
    setForm(a ? { ...empty(), ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? ''])), assignedDate: day(a.assignedDate), dueDate: day(a.dueDate) } : empty());
  };

  const post = (v) => api.post('/data/ASSIGNMENT', {
    assignmentId: v.assignmentId, teacherSubjectAllotmentId: Number(v.teacherSubjectAllotmentId), title: v.title.trim(), assignmentType: v.assignmentType,
    description: v.description?.trim() || null, assignedDate: day(v.assignedDate), dueDate: day(v.dueDate),
    maxMarks: v.maxMarks === '' || v.maxMarks == null ? null : Number(v.maxMarks), attachmentPath: v.attachmentPath?.trim() || null,
    isPublished: !!v.isPublished, isActive: !!v.isActive,
  });

  async function save(e) {
    e.preventDefault();
    const errs = validate([
      { name: 'teacherSubjectAllotmentId', label: 'Class-section and subject', required: true },
      { name: 'title', label: 'Title', required: true, maxLength: 200 },
      { name: 'description', label: 'Instructions', maxLength: 2000 },
      { name: 'assignedDate', label: 'Given on', type: 'date', required: true },
      { name: 'dueDate', label: 'Due on', type: 'date', required: true },
      { name: 'maxMarks', label: 'Max marks', type: 'number', min: 1, step: 0.5 },
      { name: 'attachmentPath', label: 'Material link', maxLength: 500 },
    ], form);
    if (!errs.dueDate && !errs.assignedDate && form.dueDate < form.assignedDate) errs.dueDate = 'Due date cannot be before the given date.';
    if (Object.keys(errs).length) { warn(Object.values(errs).join('\n'), 'Please check the assignment'); return; }
    setError(''); setNotice(''); setBusy(true);
    try { const { data } = await post(form); setNotice(data.message); setForm(null); load(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function publish(a) {
    if (!(await confirm({ title: 'Publish this assignment?', text: `Every student of ${a.classSectionName} will see "${a.title}".`, confirmText: 'Publish', icon: 'question' }))) return;
    setError(''); setNotice('');
    try { const { data } = await post({ ...a, isPublished: true }); setNotice(data.message); setOpen(null); load(); } catch (err) { setError(errorText(err)); }
  }

  const tiles = [['soon', 'Due in 3 days', n.soon, '#b7791f'], ['open', 'Open', n.open, '#2457c5'], ['over', 'Due date over', n.over, '#c4372f'],
    ...(student ? [] : [['draft', 'Drafts', n.draft, '#64748b']]), ...(n.hidden ? [['hidden', 'Not active', n.hidden, '#94a3b8']] : [])];

  return (
    <div className="tu">
      <TeachHero code="ASSIGNMENT" tone="violet" title={student ? 'My Assignments' : 'Assignment Management'}
        text={student ? 'Projects and longer work given to your class, the nearest due date first.' : 'Projects, presentations and longer work for a class. Students see an assignment once it is published.'}
        stats={[['assignments', rows.length], ['open now', n.open + n.soon]]}>
        {toggle}
        {!student && rights.canAdd && <button type="button" className="btn primary" onClick={() => start(null)}>+ New assignment</button>}
      </TeachHero>
      <Flash error={error} notice={notice} />

      <div className="hw-tiles">
        {tiles.map(([k, label, v, c]) => (
          <button key={k} type="button" className={`hw-tile ${filter === k ? 'on' : ''}`} style={{ '--c': c }} aria-pressed={filter === k} onClick={() => setFilter(filter === k ? '' : k)}><b>{v}</b><span>{label}</span></button>
        ))}
      </div>

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${!type ? 'on' : ''}`} onClick={() => setType('')}>All types</button>
          {TYPES.map(([k, i]) => <button key={k} type="button" className={`chip ${type === k ? 'on' : ''}`} onClick={() => setType(type === k ? '' : k)}>{i} {k}</button>)}
        </div>
        <div className="spacer" />
        {!student && <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>}
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <input className="search" placeholder="Search assignments…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assignments" />
      </div>

      <div className="hw-grid">
        {more.cut(shown).map((a) => {
          const st = statusOf(a); const [bg, fg] = typeColours(a.subjectName);
          return (
            <article key={a.assignmentId} className={`hw-card st-${st === 'over' ? 'pastdue' : st}`} style={{ '--hw': fg, '--hwbg': bg }}>
              <header className="hw-card-head"><span className="hw-subject">{a.subjectName}</span><span className={`status ${STATUS[st][1]}`}>{STATUS[st][0]}</span></header>
              <button type="button" className="tu-open" onClick={() => setOpen(a)}>
                <span className="tu-type" aria-hidden="true">{TYPE_ICON[a.assignmentType] ?? '📎'}</span>
                <span><b>{a.title}</b><small>{a.assignmentType}{a.maxMarks ? ` · ${Number(a.maxMarks)} marks` : ''}</small></span>
              </button>
              <div className="hw-meta">{a.classSectionName} · {a.staffName}</div>
              {a.description && <p className="hw-desc">{a.description}</p>}
              {st === 'draft' ? <div className="hw-draft-note">Not published yet: students can't see it.</div> : (
                <div className="tu-time">
                  <div className="hw-bar-row"><span>{fmtDate(a.assignedDate)}</span><b className={`hw-due ${st === 'over' ? 'pastdue' : st === 'soon' ? 'today' : ''}`}>{dueText(a)}</b><span>{fmtDate(a.dueDate)}</span></div>
                  <div className="hw-bar"><div style={{ width: `${timeGone(a)}%`, background: st === 'over' ? '#c4372f' : st === 'soon' ? '#b7791f' : undefined }} /></div>
                </div>
              )}
              <footer className="hw-actions">
                <button type="button" className="btn small" onClick={() => setOpen(a)}>View</button>
                {isLink(a.attachmentPath) && <a className="btn small" href={a.attachmentPath} target="_blank" rel="noreferrer">Material</a>}
                <span className="spacer" />
                {!student && rights.canEdit && st === 'draft' && <button type="button" className="btn small primary" onClick={() => publish(a)}>Publish</button>}
                {!student && rights.canEdit && <EditBtn onClick={() => start(a)} />}
              </footer>
            </article>
          );
        })}
        {loaded && shown.length === 0 && (
          <div className="card hw-empty"><div className="hw-empty-ico">🗂️</div><b>{rows.length ? 'No assignment matches these filters.' : 'No assignments yet.'}</b>
            {!rows.length && !student && rights.canAdd && <button type="button" className="btn primary" onClick={() => start(null)}>+ Give the first assignment</button>}</div>
        )}
        {!loaded && <div className="muted">Loading…</div>}
      </div>
      <MoreBar shown={more.n} total={shown.length} onMore={more.more} what="assignments" />

      {open && (
        <Drawer kicker={`${open.classSectionName} · ${open.subjectName}`} title={open.title} onClose={() => setOpen(null)}
          footer={<>{!student && rights.canEdit && statusOf(open) === 'draft' && <button type="button" className="btn primary" onClick={() => publish(open)}>Publish</button>}
            {!student && rights.canEdit && <button type="button" className="btn" onClick={() => start(open)}>Edit</button>}
            <span className="spacer" /><button type="button" className="btn" onClick={() => setOpen(null)}>Close</button></>}>
          <div className="tu-tags"><TypeBadge name={open.assignmentType} /><span className={`status ${STATUS[statusOf(open)][1]}`}>{STATUS[statusOf(open)][0]}</span></div>
          <div className="tu-facts">
            <Fact label="Given on">{fmtDate(open.assignedDate)}</Fact><Fact label="Due on">{fmtDate(open.dueDate)}</Fact>
            <Fact label="Time">{dueText(open)}</Fact><Fact label="Max marks">{open.maxMarks ? Number(open.maxMarks) : 'Not marked'}</Fact>
            <Fact label="Teacher">{open.staffName}</Fact>
          </div>
          <section><div className="lp-sec">Instructions</div><p className="tu-text">{open.description || 'No instructions were written.'}</p></section>
          {open.attachmentPath && <section><div className="lp-sec">Material</div>{isLink(open.attachmentPath) ? <a href={open.attachmentPath} target="_blank" rel="noreferrer">Open the material ↗</a> : <span>{open.attachmentPath}</span>}</section>}
        </Drawer>
      )}

      {form && (
        <Drawer wide kicker="Assignment Management" title={form.assignmentId ? 'Edit assignment' : 'New assignment'} onClose={() => setForm(null)} onSubmit={save}
          footer={<><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : form.isPublished ? 'Save and publish' : 'Save as draft'}</button><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button></>}>
          <div className="lp-sec">1 · Who is it for</div>
          <label><span className="field-label">Class-section and subject <b className="req">*</b></span>
            <select value={form.teacherSubjectAllotmentId} onChange={(e) => set('teacherSubjectAllotmentId', e.target.value)}>
              <option value="">— Select —</option>{allot.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <div className="lp-sec">2 · What kind of work</div>
          <div className="tu-kinds" role="group" aria-label="Type">
            {TYPES.map(([k, i, hint]) => <button key={k} type="button" aria-pressed={form.assignmentType === k} className={form.assignmentType === k ? 'on' : ''} onClick={() => set('assignmentType', k)}><span>{i}</span><b>{k}</b><small>{hint}</small></button>)}
          </div>
          <label><span className="field-label">Title <b className="req">*</b></span><input maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Model of the solar system" /></label>
          <label>Instructions<textarea rows={4} maxLength={2000} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="What to do, how long it should be, what to bring…" />
            <span className="muted small hw-count">{(form.description ?? '').length} / 2000</span></label>
          <label>Material link<input maxLength={500} value={form.attachmentPath} onChange={(e) => set('attachmentPath', e.target.value)} placeholder="optional: https://…" /></label>
          <div className="lp-sec">3 · Dates and marks</div>
          <div className="form-grid">
            <label><span className="field-label">Given on <b className="req">*</b></span><DateInput value={form.assignedDate} onChange={(e) => set('assignedDate', e.target.value)} /></label>
            <label><span className="field-label">Due on <b className="req">*</b></span><DateInput value={form.dueDate} min={form.assignedDate} onChange={(e) => set('dueDate', e.target.value)} /></label>
            <label>Max marks<input type="number" min={1} step={0.5} value={form.maxMarks} onChange={(e) => set('maxMarks', e.target.value)} placeholder="optional" /></label>
          </div>
          <div className="hw-quick">{[['1 week', 7], ['2 weeks', 14], ['1 month', 30]].map(([l, d]) => <button key={l} type="button" className={`chip ${form.dueDate === inDays(d, form.assignedDate || isoDate()) ? 'on' : ''}`} onClick={() => set('dueDate', inDays(d, form.assignedDate || isoDate()))}>{l}</button>)}</div>
          <div className="drawer-toggles">
            <div className="yn-field"><span className="yn-label">Publish to students</span><YesNoToggle value={!!form.isPublished} tone="publish" onChange={(v) => set('isPublished', v)} /></div>
            <div className="yn-field"><span className="yn-label">Active</span><YesNoToggle value={!!form.isActive} onChange={(v) => set('isActive', v)} /></div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
