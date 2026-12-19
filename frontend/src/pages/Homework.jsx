import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm, warn } from '../components/alerts.jsx';
import { GridTable, YesNo, YesNoToggle, typeColours, useGrid, EditBtn, DeleteBtn } from '../components/ui.jsx';
import { useAuth } from '../auth.jsx';
import StudentHomework from './StudentHomework.jsx';
import { DeleteDrawer, DeletedLog } from '../components/ClassDelete.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { MoreBar, TeachHero, useMore } from '../components/TeachUI.jsx';
import { fmtDate, isoDate } from '../format.js';
import { validate } from '../components/validation.js';

const today = () => isoDate();
const inDays = (n, from = today()) => { const d = new Date(`${from}T00:00:00`); d.setDate(d.getDate() + n); return isoDate(d); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);

const empty = () => ({
  homeworkId: 0, teacherSubjectAllotmentId: '', lessonPlanId: '', title: '', description: '',
  assignedDate: today(), dueDate: inDays(2), maxMarks: '', attachmentPath: '', isPublished: true, isActive: true,
});

/** Draft / Upcoming / Due today / Past due / Completed, from the dates and the hand-in counts. */
function statusOf(h) {
  if (!h.isPublished) return 'draft';
  if (h.totalStudents > 0 && h.checkedCount >= h.totalStudents) return 'completed';
  if (h.dueDate < today()) return 'pastdue';
  if (h.dueDate === today()) return 'today';
  return 'upcoming';
}
const STATUS = {
  upcoming: ['Upcoming', 's-info'], today: ['Due today', 's-warn'], pastdue: ['Past due', 's-bad'],
  completed: ['Completed', 's-ok'], draft: ['Draft', ''],
};
const FILTERS = [['all', 'All'], ['today', 'Due today'], ['upcoming', 'Upcoming'], ['pastdue', 'Past due'], ['tocheck', 'To check'], ['draft', 'Drafts'], ['completed', 'Completed']];

function dueText(h) {
  const d = daysBetween(today(), h.dueDate);
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  if (d > 1) return `Due in ${d} days`;
  return `Due ${-d} day${d === -1 ? '' : 's'} ago`;
}

/** Homework Management (SchoolAcad.Homework). Students opening this screen see their own homework. */
export default function Homework({ rights }) {
  const { session } = useAuth();
  if (session.user.role === 'Student') return <StudentHomework canSubmit={false} />;
  return <StaffHomework rights={rights} />;
}

function HomeworkCard({ h, rights, onEdit, onRemove, onDelete }) {
  const st = statusOf(h);
  const [bg, fg] = typeColours(h.subjectName);
  const handed = h.totalStudents ? Math.round((h.submittedCount * 100) / h.totalStudents) : 0;
  const checked = h.totalStudents ? Math.round((h.checkedCount * 100) / h.totalStudents) : 0;
  const toCheck = Math.max(0, (h.submittedCount ?? 0) - (h.checkedCount ?? 0));
  return (
    <article className={`hw-card st-${st}`} style={{ '--hw': fg, '--hwbg': bg }}>
      <header className="hw-card-head">
        <span className="hw-subject">{h.subjectName}</span>
        <span className={`status ${STATUS[st][1]}`}>{STATUS[st][0]}</span>
      </header>
      <h4 className="hw-title">{h.title}</h4>
      <div className="hw-meta">{h.classSectionName}{h.staffName ? ` · ${h.staffName}` : ''}{h.maxMarks ? ` · ${h.maxMarks} marks` : ''}</div>
      {h.lessonTopic && <div className="hw-lesson">📘 {h.lessonTopic}</div>}
      {h.description && <p className="hw-desc">{h.description}</p>}
      <div className="hw-dates">
        <span>Given {fmtDate(h.assignedDate)}</span>
        <span className={`hw-due ${st}`}>{st === 'draft' ? `Due ${fmtDate(h.dueDate)}` : dueText(h)} · {fmtDate(h.dueDate)}</span>
      </div>
      {h.isPublished ? (
        <div className="hw-progress">
          <div className="hw-bar-row"><span>Handed in</span><b>{h.submittedCount} / {h.totalStudents}</b></div>
          <div className="hw-bar"><div style={{ width: `${handed}%` }} /></div>
          <div className="hw-bar-row"><span>Checked</span><b>{h.checkedCount} / {h.totalStudents}</b></div>
          <div className="hw-bar checked"><div style={{ width: `${checked}%` }} /></div>
        </div>
      ) : <div className="hw-draft-note">Not published yet: students can't see it.</div>}
      <footer className="hw-actions">
        {h.isPublished && (
          <Link className={`btn small ${toCheck ? 'primary' : ''}`} to={`/app/homework_submission?hw=${h.homeworkId}`}>
            {toCheck ? `Check ${toCheck}` : 'Submissions'}
          </Link>
        )}
        {h.attachmentPath && <a className="btn small" href={h.attachmentPath} target="_blank" rel="noreferrer">Material</a>}
        <span className="spacer" />
        {rights.canEdit && <EditBtn onClick={() => onEdit(h)} />}
        {rights.canDelete ? <DeleteBtn onClick={() => onDelete(h)} />
          : rights.canEdit && h.submittedCount === 0 && <DeleteBtn label="Remove" onClick={() => onRemove(h)} />}
      </footer>
    </article>
  );
}

function StaffHomework({ rights }) {
  const [opts, setOpts] = useState({ allotments: [], lessonPlans: [] });
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [cls, setCls] = useState('');
  const [subject, setSubject] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState(() => { try { return localStorage.getItem('erp.hw.view') || 'cards'; } catch { return 'cards'; } });

  useEffect(() => { api.get('/homework/options').then((r) => setOpts(r.data)).catch((e) => setError(errorText(e))); }, []);
  const load = useCallback(() => {
    api.get('/homework').then((r) => setRows(r.data)).catch((e) => setError(errorText(e))).finally(() => setLoaded(true));
  }, []);
  useEffect(load, [load]);
  const pickView = (v) => { setView(v); try { localStorage.setItem('erp.hw.view', v); } catch { /* ignore */ } };

  const allotment = opts.allotments.find((a) => String(a.teacherSubjectAllotmentId) === String(form?.teacherSubjectAllotmentId));
  const plans = useMemo(() => (allotment
    ? opts.lessonPlans.filter((p) => p.classId === allotment.classId && p.subjectId === allotment.subjectId && p.teacherStaffId === allotment.staffId)
    : []), [allotment, opts.lessonPlans]);
  const showTeacher = new Set(opts.allotments.map((a) => a.staffId)).size > 1;

  const stats = useMemo(() => {
    const s = { total: rows.length, today: 0, upcoming: 0, pastdue: 0, draft: 0, completed: 0, tocheck: 0, handed: 0, given: 0 };
    rows.forEach((h) => {
      s[statusOf(h)] += 1;
      s.tocheck += Math.max(0, (h.submittedCount ?? 0) - (h.checkedCount ?? 0));
      if (h.isPublished) { s.handed += h.submittedCount ?? 0; s.given += h.totalStudents ?? 0; }
    });
    return s;
  }, [rows]);

  const more = useMore(24, [filter, cls, subject, q].join('|'));
  const classes = [...new Set(rows.map((h) => h.classSectionName))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const subjects = [...new Set(rows.map((h) => h.subjectName))].sort();
  const shown = useMemo(() => rows.filter((h) => {
    const st = statusOf(h);
    if (filter === 'tocheck' ? (h.submittedCount ?? 0) <= (h.checkedCount ?? 0) : filter !== 'all' && st !== filter) return false;
    if (cls && h.classSectionName !== cls) return false;
    if (subject && h.subjectName !== subject) return false;
    if (q && ![h.title, h.description, h.lessonTopic, h.staffName].some((x) => String(x ?? '').toLowerCase().includes(q.toLowerCase()))) return false;
    return true;
  }).sort((a, b) => {
    const order = { today: 0, pastdue: 1, upcoming: 2, draft: 3, completed: 4 };
    return order[statusOf(a)] - order[statusOf(b)] || (a.dueDate < b.dueDate ? -1 : 1);
  }), [rows, filter, cls, subject, q]);

  const columns = useMemo(() => [
    { key: 'title', label: 'Homework', text: (h) => [h.title, h.lessonTopic].filter(Boolean).join(' · '),
      cell: (h) => <><b>{h.title}</b>{h.lessonTopic && <div className="muted small">Lesson: {h.lessonTopic}</div>}</> },
    { key: 'classSectionName', label: 'Class', text: (h) => h.classSectionName, filter: 'select' },
    { key: 'subjectName', label: 'Subject', text: (h) => h.subjectName, filter: 'select' },
    ...(showTeacher ? [{ key: 'staffName', label: 'Teacher', text: (h) => h.staffName, filter: 'select' }] : []),
    { key: 'assignedDate', label: 'Assigned', text: (h) => h.assignedDate },
    { key: 'dueDate', label: 'Due', text: (h) => h.dueDate },
    { key: 'status', label: 'Status', text: (h) => STATUS[statusOf(h)][0], filter: 'select', cell: (h) => <span className={`status ${STATUS[statusOf(h)][1]}`}>{STATUS[statusOf(h)][0]}</span> },
    { key: 'isPublished', label: 'Published', text: (h) => (h.isPublished ? 'Yes' : 'No'), filter: 'select', cell: (h) => <YesNo value={h.isPublished} tone="publish" /> },
    { key: 'handed', label: 'Handed in', filter: 'none', text: (h) => (h.isPublished ? `${h.submittedCount} / ${h.totalStudents}` : '—') },
    { key: 'checked', label: 'Checked', filter: 'none', text: (h) => (h.isPublished ? String(h.checkedCount) : '—') },
  ], [showTeacher]);
  const grid = useGrid(shown, columns, { id: 'HOMEWORK', title: 'Homework' });

  const set = (k, v) => setForm({ ...form, [k]: v });
  const clear = () => { setError(''); setNotice(''); };

  async function save(e, extra = {}) {
    e?.preventDefault();
    clear();
    const values = { ...form, ...extra };
    const errs = validate([
      { name: 'teacherSubjectAllotmentId', label: 'Class-section and subject', required: true },
      { name: 'title', label: 'Title', required: true, maxLength: 200, minLength: 3 },
      { name: 'description', label: 'Instructions', maxLength: 2000 },
      { name: 'assignedDate', label: 'Assigned on', type: 'date', required: true },
      { name: 'dueDate', label: 'Due on', type: 'date', required: true },
      { name: 'maxMarks', label: 'Max marks', type: 'number', min: 1, max: 1000, step: 0.5 },
      { name: 'attachmentPath', label: 'Material link', maxLength: 500, pattern: '^https?://\\S+$', patternMessage: 'Material link: a web address starting with http:// or https://' },
    ], values);
    if (!errs.dueDate && !errs.assignedDate && values.dueDate < values.assignedDate) errs.dueDate = 'Due date must be on or after the assigned date.';
    if (!values.homeworkId && !errs.assignedDate && values.assignedDate < inDays(-7)) errs.assignedDate = 'Assigned date can be at most 7 days back.';
    if (Object.keys(errs).length) { warn(Object.values(errs).join('\n'), 'Please check the homework'); return; }
    const a = opts.allotments.find((x) => String(x.teacherSubjectAllotmentId) === String(values.teacherSubjectAllotmentId));
    try {
      const { data } = await api.post('/homework', {
        ...values, title: values.title.trim(), description: values.description?.trim() || null,
        classSectionAllotmentId: a.classSectionAllotmentId, subjectId: a.subjectId, staffId: a.staffId,
        lessonPlanId: values.lessonPlanId === '' ? null : Number(values.lessonPlanId),
        maxMarks: values.maxMarks === '' ? null : Number(values.maxMarks),
        attachmentPath: values.attachmentPath?.trim() || null,
      });
      setNotice(data.message);
      setForm(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  function edit(h) {
    clear();
    const blank = Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v ?? '']));
    setForm({ ...empty(), ...blank });
  }

  async function remove(h) {
    if (!(await confirm({ title: 'Remove this homework?', text: `"${h.title}" will be removed for every student.`, confirmText: 'Remove', danger: true }))) return;
    clear();
    try {
      const { data } = await api.post('/homework', { ...h, lessonPlanId: h.lessonPlanId ?? null, isActive: false });
      setNotice(data.message);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const tiles = [
    ['today', 'Due today', stats.today, '#a16207'], ['pastdue', 'Past due', stats.pastdue, '#b42318'],
    ['tocheck', 'To check', stats.tocheck, '#2457c5'], ['upcoming', 'Upcoming', stats.upcoming, '#0f766e'],
    ['draft', 'Drafts', stats.draft, '#667085'],
  ];

  return (
    <div>
      <TeachHero code="HOMEWORK" tone="blue" title="Homework Management" text="Give homework to a class, follow who has handed it in, and open it to check the answers."
        stats={[['homework', stats.total], ['handed in', `${stats.given ? Math.round((stats.handed * 100) / stats.given) : 0}%`]]}>
        {rights.canDelete && <DeletedLog screen="HOMEWORK" />}
        {rights.canAdd && !form && opts.allotments.length > 0 && (
          <button type="button" className="btn primary" onClick={() => { clear(); setForm(empty()); }}>+ New homework</button>
        )}
      </TeachHero>
      {stats.tocheck > 0 && filter !== 'tocheck' && (
        <div className="tu-todo"><span>✍️ <b>{stats.tocheck}</b> handed-in answer{stats.tocheck > 1 ? 's are' : ' is'} waiting to be checked.</span><button type="button" className="btn small" onClick={() => setFilter('tocheck')}>Show them</button></div>
      )}
      {opts.allotments.length === 0 && <div className="alert info">No subjects are allotted to you this year (Teacher-Subject Allotment).</div>}
      <Flash error={error} notice={notice} />
      {deleting && <DeleteDrawer screen="HOMEWORK" id={deleting.homeworkId} name={deleting.title} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); load(); }} />}

      {form && (
        <Drawer wide kicker="Homework Management" title={form.homeworkId ? 'Edit homework' : 'New homework'} onClose={() => setForm(null)} onSubmit={save}
          footer={<>
            <button className="btn primary">{form.isPublished ? 'Save and publish' : 'Save as draft'}</button>
            <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
          </>}>
          <div className="tu-tags">
            {allotment && <span className="hw-subject" style={{ '--hw': typeColours(allotment.subjectName)[1], '--hwbg': typeColours(allotment.subjectName)[0] }}>{allotment.subjectName}</span>}
          </div>
          <div className="hw-form-grid">
            <div className="hw-form-main">
              <label><span className="field-label">Class-section and subject <b className="req">*</b></span>
                <select value={form.teacherSubjectAllotmentId} onChange={(e) => setForm({ ...form, teacherSubjectAllotmentId: e.target.value, lessonPlanId: '' })}>
                  <option value="">— Select —</option>
                  {opts.allotments.map((a) => (
                    <option key={a.teacherSubjectAllotmentId} value={a.teacherSubjectAllotmentId}>
                      {a.classSectionName} · {a.subjectName}{showTeacher ? ` — ${a.staffName}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label><span className="field-label">Title <b className="req">*</b></span><input maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Exercise 4.2, questions 1–10" /></label>
              <label>Instructions
                <textarea rows={4} maxLength={2000} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="What should students do? Pages, questions, format…" />
                <span className="muted small hw-count">{(form.description ?? '').length} / 2000</span>
              </label>
              <label>Material link<input maxLength={500} value={form.attachmentPath} onChange={(e) => set('attachmentPath', e.target.value)} placeholder="optional: https://… link to a worksheet" /></label>
            </div>
            <div className="hw-form-side">
              <label><span className="field-label">Assigned on <b className="req">*</b></span><DateInput value={form.assignedDate} onChange={(e) => set('assignedDate', e.target.value)} /></label>
              <label><span className="field-label">Due on <b className="req">*</b></span><DateInput value={form.dueDate} min={form.assignedDate} onChange={(e) => set('dueDate', e.target.value)} /></label>
              <div className="hw-quick">
                {[['Tomorrow', 1], ['+2 days', 2], ['+1 week', 7]].map(([l, n]) => (
                  <button key={l} type="button" className={`chip ${form.dueDate === inDays(n, form.assignedDate) ? 'on' : ''}`} onClick={() => set('dueDate', inDays(n, form.assignedDate))}>{l}</button>
                ))}
              </div>
              <label>Max marks<input type="number" min={1} step={0.5} value={form.maxMarks} onChange={(e) => set('maxMarks', e.target.value)} placeholder="optional" /></label>
              <label>Lesson plan
                <select value={form.lessonPlanId} onChange={(e) => set('lessonPlanId', e.target.value)} disabled={!allotment}>
                  <option value="">— None —</option>
                  {plans.map((p) => <option key={p.lessonPlanId} value={p.lessonPlanId}>{p.topicTitle} ({p.planStatus})</option>)}
                </select>
              </label>
              <div className="yn-field"><span className="yn-label">Publish to students</span><YesNoToggle value={!!form.isPublished} tone="publish" onChange={(v) => set('isPublished', v)} /></div>
              <p className="muted small" style={{ margin: 0 }}>Publishing gives it to every student of the class; for an elective only to students who chose it.</p>
            </div>
          </div>
        </Drawer>
      )}

      <div className="hw-tiles">
        {tiles.map(([k, label, n, c]) => (
          <button key={k} type="button" className={`hw-tile ${filter === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setFilter(filter === k ? 'all' : k)}>
            <b>{n}</b><span>{label}</span>
          </button>
        ))}
        <div className="hw-tile static"><b>{stats.given ? Math.round((stats.handed * 100) / stats.given) : 0}%</b><span>handed in overall</span></div>
      </div>

      <div className="hw-toolbar">
        <div className="hw-chips" role="tablist">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {l}{k !== 'all' && <span className="chip-n">{k === 'tocheck' ? rows.filter((h) => (h.submittedCount ?? 0) > (h.checkedCount ?? 0)).length : stats[k]}</span>}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <input className="search" placeholder="Search homework…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="segmented">
          <button className={view === 'cards' ? 'on' : ''} onClick={() => pickView('cards')}>Cards</button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => pickView('table')}>Table</button>
        </div>
      </div>

      {view === 'cards' ? (
        <div className="hw-grid">
          {more.cut(shown).map((h) => <HomeworkCard key={h.homeworkId} h={h} rights={rights} onEdit={edit} onRemove={remove} onDelete={setDeleting} />)}
          {loaded && shown.length === 0 && (
            <div className="card hw-empty">
              <div className="hw-empty-ico">📚</div>
              <b>{rows.length ? 'No homework matches these filters.' : 'No homework yet.'}</b>
              {!rows.length && rights.canAdd && opts.allotments.length > 0 && <button className="btn primary" onClick={() => { clear(); setForm(empty()); }}>+ Give the first homework</button>}
            </div>
          )}
          {!loaded && <div className="muted">Loading…</div>}
        </div>
      ) : (
        <GridTable grid={grid} rowKey={(h) => h.homeworkId} total={rows.length} loading={!loaded} empty="No homework yet."
          actions={(h) => <>
            {h.isPublished && <Link className="btn small" to={`/app/homework_submission?hw=${h.homeworkId}`}>Check</Link>}
            {rights.canEdit && <EditBtn onClick={() => edit(h)} />}
            {rights.canDelete ? <DeleteBtn onClick={() => setDeleting(h)} />
              : rights.canEdit && h.submittedCount === 0 && <DeleteBtn label="Remove" onClick={() => remove(h)} />}
          </>} />
      )}
      {view === 'cards' && <MoreBar shown={more.n} total={shown.length} onMore={more.more} what="homework" />}
      <p className="muted small">Check and mark the work in <Link to="/app/homework_submission">Homework Submission</Link>.</p>
    </div>
  );
}
