import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, ask, warn } from '../components/alerts.jsx';
import { GridTable, TypeBadge, useGrid, EditBtn, DeleteBtn } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { MoreBar, TeachHero } from '../components/TeachUI.jsx';
import { fmtDate } from '../format.js';

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const STATUSES = ['Draft', 'Submitted', 'Approved', 'Rejected', 'Completed'];
const STEPS = ['Draft', 'Submitted', 'Approved', 'Completed'];
const METHODS = ['Lecture', 'Demonstration', 'Discussion', 'Group activity', 'Experiment', 'Story telling', 'Quiz', 'Project work', 'Smart board video'];
const COLORS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5', '#be185d'];
const colorFor = (name = '') => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const days = (a, b) => (a && b ? Math.round((new Date(b) - new Date(a)) / 86400000) + 1 : null);

const empty = () => ({
  lessonPlanId: 0, pair: '', unitName: '', topicTitle: '', objectives: '', teachingMethod: '', resourcesRequired: '',
  assessmentPlan: '', plannedStartDate: today(), plannedEndDate: today(), periodsRequired: '', remarks: '',
});

/** Draft -> Submitted -> Approved -> Completed (Rejected goes back to the teacher). */
function Stepper({ status }) {
  const at = status === 'Rejected' ? 1 : STEPS.indexOf(status);
  return (
    <ol className="lp-steps" aria-label={`Status: ${status}`}>
      {STEPS.map((s, i) => (
        <li key={s} className={`${i < at ? 'done' : ''} ${i === at ? (status === 'Rejected' ? 'rejected' : 'now') : ''}`}>
          <span />{i === at && status === 'Rejected' ? 'Rejected' : s}
        </li>
      ))}
    </ol>
  );
}

/** Lesson Plan / Notes of Lessons (SchoolAcad.LessonPlan): Draft → Submitted → Approved / Rejected → Completed. */
export default function LessonPlan({ rights }) {
  const [opts, setOpts] = useState({ allotments: [], canApprove: false, isTeacher: false });
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState('');      // '' | a status | 'Overdue'
  const [teacher, setTeacher] = useState('');
  const [view, setView] = useState(() => { try { return localStorage.getItem('lp-view') || 'board'; } catch { return 'board'; } });
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);       // plan shown in the detail panel
  const [cls, setCls] = useState('');
  const [subject, setSubject] = useState('');
  const [q, setQ] = useState('');
  const [perCol, setPerCol] = useState(8);       // cards shown in a board column
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { api.get('/lesson-plans/options').then((r) => setOpts(r.data)).catch((e) => setError(errorText(e))); }, []);
  useEffect(() => { try { localStorage.setItem('lp-view', view); } catch { /* private mode */ } }, [view]);

  const load = useCallback(() => {
    const params = {};
    if (teacher) params.teacherStaffId = teacher;
    api.get('/lesson-plans', { params }).then((r) => { setRows(r.data); setLoaded(true); }).catch((e) => setError(errorText(e)));
  }, [teacher]);
  useEffect(load, [load]);

  // one choice per teacher + class + subject (a plan is for the class, not one section)
  const pairs = useMemo(() => {
    const m = new Map();
    for (const a of opts.allotments) {
      const key = `${a.staffId}|${a.classId}|${a.subjectId}`;
      if (!m.has(key)) m.set(key, { key, label: `${a.className} · ${a.subjectName}${opts.isTeacher ? '' : ` — ${a.staffName}`}`, subjectName: a.subjectName });
    }
    return [...m.values()];
  }, [opts]);
  const teachers = useMemo(() => [...new Map(opts.allotments.map((a) => [a.staffId, a.staffName])).entries()], [opts]);

  const classes = useMemo(() => [...new Set(rows.map((p) => p.className))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [rows]);
  const subjects = useMemo(() => [...new Set(rows.map((p) => p.subjectName))].sort(), [rows]);
  const base = useMemo(() => rows.filter((p) => (!cls || p.className === cls) && (!subject || p.subjectName === subject)
    && (!q || [p.topicTitle, p.unitName, p.teacherName].some((x) => String(x ?? '').toLowerCase().includes(q.toLowerCase())))), [rows, cls, subject, q]);
  useEffect(() => setPerCol(8), [status, cls, subject, q, teacher]);
  const counts = useMemo(() => {
    const c = { all: base.length, Overdue: base.filter((p) => p.isOverdue).length };
    STATUSES.forEach((s) => { c[s] = base.filter((p) => p.planStatus === s).length; });
    return c;
  }, [base]);
  const shown = useMemo(() => base.filter((p) => !status || (status === 'Overdue' ? p.isOverdue : p.planStatus === status)), [base, status]);

  const columns = useMemo(() => [
    { key: 'topic', label: 'Topic', text: (p) => [p.topicTitle, p.unitName].filter(Boolean).join(' · '),
      cell: (p) => <><b>{p.topicTitle}</b>{p.unitName && <div className="muted small">{p.unitName}</div>}</> },
    { key: 'className', label: 'Class', text: (p) => p.className, filter: 'select' },
    { key: 'subjectName', label: 'Subject', text: (p) => p.subjectName, filter: 'select',
      cell: (p) => <span className="lp-subj" style={{ '--lc': colorFor(p.subjectName) }}>{p.subjectName}</span> },
    ...(opts.isTeacher ? [] : [{ key: 'teacherName', label: 'Teacher', text: (p) => p.teacherName, filter: 'select' }]),
    { key: 'planned', label: 'Planned', className: 'nowrap',
      text: (p) => (p.plannedEndDate !== p.plannedStartDate ? `${fmtDate(p.plannedStartDate)} → ${fmtDate(p.plannedEndDate)}` : fmtDate(p.plannedStartDate)),
      cell: (p) => <>{fmtDate(p.plannedStartDate)}{p.plannedEndDate !== p.plannedStartDate && ` → ${fmtDate(p.plannedEndDate)}`}{p.isOverdue && <span className="tag bad">overdue</span>}</> },
    { key: 'periodsRequired', label: 'Periods', text: (p) => p.periodsRequired ?? '' },
    { key: 'planStatus', label: 'Status', text: (p) => p.planStatus, filter: 'select', cell: (p) => <TypeBadge name={p.planStatus} /> },
  ], [opts.isTeacher]);
  const grid = useGrid(shown, columns, { id: 'LESSON_PLAN', title: 'Lesson Plans' });

  const clear = () => { setError(''); setNotice(''); };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  function edit(p) {
    clear();
    setOpen(null);
    const blank = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? '']));
    setForm({ ...empty(), ...blank, pair: `${p.teacherStaffId}|${p.classId}|${p.subjectId}` });
  }

  async function save(e) {
    e.preventDefault();
    clear();
    const errs = [];
    if (!form.pair) errs.push('Choose the class and subject.');
    if (!form.topicTitle.trim()) errs.push('Topic is required.');
    if (!form.plannedStartDate || !form.plannedEndDate) errs.push('Planned start and end dates are required.');
    else if (form.plannedEndDate < form.plannedStartDate) errs.push('Planned end must be on or after the planned start.');
    if (form.periodsRequired !== '' && (Number(form.periodsRequired) < 1 || Number(form.periodsRequired) > 255)) errs.push('Periods needed: 1 to 255.');
    if (!form.objectives.trim()) errs.push('Write at least one learning objective.');
    if (errs.length) { warn(errs.join('\n'), 'Please check the plan'); return; }
    const [teacherStaffId, classId, subjectId] = form.pair.split('|').map(Number);
    try {
      const { data } = await api.post('/lesson-plans', {
        ...form, teacherStaffId, classId, subjectId,
        periodsRequired: form.periodsRequired === '' ? null : Number(form.periodsRequired),
      });
      setNotice(data.message);
      setForm(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  async function act(p, action) {
    clear();
    const body = { action };
    if (action === 'Reject') {
      const reason = await ask({ title: 'Reject lesson plan?', text: `Reason for rejecting "${p.topicTitle}"`, confirmText: 'Reject', danger: true });
      if (reason === null) return;
      body.reviewRemarks = reason;
    }
    if (action === 'Approve') {
      const note = await ask({ title: 'Approve lesson plan?', text: `"${p.topicTitle}" — optional comment for the teacher`, confirmText: 'Approve', required: false });
      if (note === null) return;
      body.reviewRemarks = note;
    }
    if (action === 'Complete') {
      const date = await ask({ title: 'Mark as completed', text: 'Date the topic was completed', input: 'date', value: today(), confirmText: 'Mark completed' });
      if (date === null) return;
      body.actualCompletionDate = date;
    }
    if (action === 'Submit' && !(await confirm({ title: 'Submit for approval?', text: `"${p.topicTitle}" can no longer be edited while it is being reviewed.`, confirmText: 'Submit', icon: 'question' }))) return;
    if (action === 'Remove' && !(await confirm({ title: 'Remove this lesson plan?', text: `"${p.topicTitle}" will be removed.`, confirmText: 'Remove', danger: true }))) return;
    try {
      const { data } = await api.post(`/lesson-plans/${p.lessonPlanId}/status`, body);
      setNotice(`${p.topicTitle}: ${data.message}`);
      setOpen(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const mine = (p) => !opts.isTeacher || opts.allotments.some((a) => a.staffId === p.teacherStaffId);

  const actions = (p) => <>
    {mine(p) && rights.canEdit && ['Draft', 'Rejected'].includes(p.planStatus) && <>
      <EditBtn onClick={() => edit(p)} />
      <button type="button" className="btn small primary" onClick={() => act(p, 'Submit')}>Submit</button>
      <DeleteBtn label="Remove" onClick={() => act(p, 'Remove')} />
    </>}
    {mine(p) && rights.canEdit && p.planStatus === 'Submitted' && !opts.canApprove &&
      <button type="button" className="btn small" onClick={() => act(p, 'Withdraw')}>Withdraw</button>}
    {opts.canApprove && p.planStatus === 'Submitted' && <>
      <button type="button" className="btn small primary" onClick={() => act(p, 'Approve')}>Approve</button>
      <button type="button" className="btn small danger" onClick={() => act(p, 'Reject')}>Reject</button>
    </>}
    {mine(p) && rights.canEdit && p.planStatus === 'Approved' &&
      <button type="button" className="btn small primary" onClick={() => act(p, 'Complete')}>Mark completed</button>}
  </>;

  const details = (p) => [['Learning objectives', p.objectives], ['Teaching method', p.teachingMethod], ['Resources', p.resourcesRequired],
    ['Assessment', p.assessmentPlan], ['Periods needed', p.periodsRequired], ['Remarks', p.remarks],
    ['Reviewed by', p.approvedByName && `${p.approvedByName} on ${fmtDate(p.approvedDateTime)}`],
    ['Review comment', p.reviewRemarks], ['Completed on', p.actualCompletionDate && fmtDate(p.actualCompletionDate)], ['Homework set', p.homeworkCount || null]]
    .filter(([, v]) => v);

  const Card = ({ p }) => (
    <article className={`lp-card ${p.isOverdue ? 'overdue' : ''} ${open?.lessonPlanId === p.lessonPlanId ? 'on' : ''}`} style={{ '--lc': colorFor(p.subjectName) }}>
      <button type="button" className="lp-card-body" onClick={() => setOpen(open?.lessonPlanId === p.lessonPlanId ? null : p)}>
        <div className="lp-card-top">
          <span className="lp-subj">{p.subjectName}</span>
          <span className="muted small">{p.className}</span>
        </div>
        <b className="lp-topic">{p.topicTitle}</b>
        {p.unitName && <span className="muted small">{p.unitName}</span>}
        <span className="lp-when">
          📅 {fmtDate(p.plannedStartDate)}{p.plannedEndDate !== p.plannedStartDate && ` → ${fmtDate(p.plannedEndDate)}`}
          {p.periodsRequired ? ` · ${p.periodsRequired} periods` : ''}
        </span>
        {!opts.isTeacher && <span className="muted small">👤 {p.teacherName}</span>}
        {p.isOverdue && <span className="tag bad lp-od">overdue</span>}
        {p.planStatus === 'Rejected' && p.reviewRemarks && <span className="lp-reject">“{p.reviewRemarks}”</span>}
      </button>
      <div className="lp-card-actions">{actions(p)}</div>
    </article>
  );

  const days_ = form ? days(form.plannedStartDate, form.plannedEndDate) : null;

  return (
    <div className="lp">
      <TeachHero code="LESSON_PLAN" tone="teal" title="Lesson Plan / Notes of Lessons"
        text={`Write the plan as a Draft, then Submit it. ${opts.canApprove ? 'You can approve or reject submitted plans.' : 'A reviewer approves or rejects it.'} After teaching the topic, mark the approved plan Completed.`}
        stats={[['plans', rows.length], ['taught', `${rows.length ? Math.round((rows.filter((p) => p.planStatus === 'Completed').length * 100) / rows.length) : 0}%`]]}>
        {rights.canAdd && !form && pairs.length > 0 && <button type="button" className="btn primary" onClick={() => { clear(); setOpen(null); setForm(empty()); }}>+ New plan</button>}
      </TeachHero>
      {opts.canApprove && counts.Submitted > 0 && status !== 'Submitted' && (
        <div className="tu-todo"><span>📋 <b>{counts.Submitted}</b> plan{counts.Submitted > 1 ? 's are' : ' is'} waiting for review.</span><button type="button" className="btn small" onClick={() => setStatus('Submitted')}>Review now</button></div>
      )}
      <div className="hw-toolbar">
        {!opts.isTeacher && (
          <select value={teacher} onChange={(e) => setTeacher(e.target.value)} aria-label="Teacher">
            <option value="">All teachers</option>
            {teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <input className="search" placeholder="Search topic, unit or teacher…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search lesson plans" />
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Board</button>
          <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
        </div>
      </div>
      {pairs.length === 0 && opts.isTeacher && (
        <div className="alert info">You have no subjects allotted this year. Ask the admin to add you in Teacher-Subject Allotment.</div>
      )}
      <Flash error={error} notice={notice} />

      <div className="hw-tiles lp-tiles">
        {[['', 'All plans', counts.all, '#2457c5'], ['Draft', 'Draft', counts.Draft, '#64748b'], ['Submitted', 'Waiting review', counts.Submitted, '#b7791f'],
          ['Approved', 'Approved', counts.Approved, '#1f8a4c'], ['Completed', 'Completed', counts.Completed, '#4f46e5'],
          ['Rejected', 'Rejected', counts.Rejected, '#c4372f'], ['Overdue', 'Overdue', counts.Overdue, '#c2410c']].map(([k, label, n, c]) => (
          <button key={label} type="button" className={`hw-tile ${status === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setStatus(status === k ? '' : k)}>
            <b>{n}</b><span>{label}</span>
          </button>
        ))}
      </div>

      {form && (
        <Drawer wide kicker="Lesson Plan" title={form.lessonPlanId ? 'Edit lesson plan' : 'New lesson plan'} onClose={() => setForm(null)} onSubmit={save}
          footer={<>
            <button className="btn primary">Save as draft</button>
            <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
            <span className="muted small">Saved plans stay as Draft until you press Submit.</span>
          </>}>
          {form.planStatus && <div className="tu-tags"><TypeBadge name={form.planStatus} /></div>}
          {form.planStatus === 'Rejected' && form.reviewRemarks && <div className="alert error">Rejected: {form.reviewRemarks}</div>}
          <div className="hw-form-grid lp-form">
            <div className="hw-form-main">
              <div className="lp-sec">1 · Topic</div>
              <div className="form-grid">
                <label>Unit<input maxLength={100} value={form.unitName} onChange={(e) => set('unitName', e.target.value)} placeholder="e.g. Unit 3 – Numbers" /></label>
                <label><span className="field-label">Topic <span className="req">*</span></span><input required maxLength={200} value={form.topicTitle} onChange={(e) => set('topicTitle', e.target.value)} placeholder="e.g. Place value of 4-digit numbers" /></label>
              </div>
              <div className="lp-sec">2 · What students will learn</div>
              <label><span className="field-label">Learning objectives <span className="req">*</span></span>
                <textarea rows={4} maxLength={2000} value={form.objectives} onChange={(e) => set('objectives', e.target.value)}
                  placeholder={'One per line, e.g.\n• Read and write 4-digit numbers\n• Find the place value of a digit'} />
                <span className="lp-count">{form.objectives.length}/2000</span>
              </label>
              <div className="lp-sec">3 · How it will be taught</div>
              <label>Teaching method
                <textarea rows={2} maxLength={1000} value={form.teachingMethod} onChange={(e) => set('teachingMethod', e.target.value)} placeholder="Pick from the list below or write your own" />
              </label>
              <div className="hw-quick">
                {METHODS.map((m) => {
                  const has = form.teachingMethod.split(/,\s*/).includes(m);
                  return (
                    <button key={m} type="button" className={`chip ${has ? 'on' : ''}`}
                      onClick={() => set('teachingMethod', has
                        ? form.teachingMethod.split(/,\s*/).filter((x) => x && x !== m).join(', ')
                        : [form.teachingMethod.trim(), m].filter(Boolean).join(', '))}>{m}</button>
                  );
                })}
              </div>
              <div className="form-grid">
                <label>Resources needed<textarea rows={2} maxLength={1000} value={form.resourcesRequired} onChange={(e) => set('resourcesRequired', e.target.value)} placeholder="Charts, models, lab items, videos…" /></label>
                <label>Assessment<textarea rows={2} maxLength={1000} value={form.assessmentPlan} onChange={(e) => set('assessmentPlan', e.target.value)} placeholder="How learning will be checked (oral questions, worksheet…)" /></label>
              </div>
            </div>
            <div className="hw-form-side">
              <label><span className="field-label">Class and subject <span className="req">*</span></span>
                <select required value={form.pair} onChange={(e) => set('pair', e.target.value)}>
                  <option value="">— Select —</option>
                  {pairs.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
              </label>
              <label><span className="field-label">Planned start <span className="req">*</span></span><DateInput required value={form.plannedStartDate} onChange={(e) => set('plannedStartDate', e.target.value)} /></label>
              <label><span className="field-label">Planned end <span className="req">*</span></span><DateInput required value={form.plannedEndDate} onChange={(e) => set('plannedEndDate', e.target.value)} /></label>
              {days_ != null && (days_ > 0
                ? <div className="lp-span">{days_} day{days_ > 1 ? 's' : ''} planned</div>
                : <div className="lp-span bad">End date is before the start date</div>)}
              <label>Periods needed<input type="number" min={1} max={255} value={form.periodsRequired} onChange={(e) => set('periodsRequired', e.target.value)} placeholder="e.g. 4" /></label>
              <label>Remarks<textarea rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
            </div>
          </div>
        </Drawer>
      )}

      {open && (
        <Drawer kicker={`${open.className} · ${open.subjectName}`} title={open.topicTitle} onClose={() => setOpen(null)}
          footer={<><div className="lp-card-actions tu-foot">{actions(open)}</div><span className="spacer" /><button type="button" className="btn" onClick={() => setOpen(null)}>Close</button></>}>
          <div className="muted small">{[open.unitName, !opts.isTeacher && open.teacherName].filter(Boolean).join(' · ')}</div>
          <Stepper status={open.planStatus} />
          <div className="lp-detail-dates">
            <span>Planned <b>{fmtDate(open.plannedStartDate)}{open.plannedEndDate !== open.plannedStartDate && ` → ${fmtDate(open.plannedEndDate)}`}</b></span>
            {open.isOverdue && <span className="tag bad">overdue</span>}
          </div>
          <dl className="lp-dl">
            {details(open).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
          </dl>
        </Drawer>
      )}

      {view === 'board' ? (
        <div className="lp-board">
          {(status && status !== 'Overdue' ? [status] : STATUSES).map((s) => {
            const list = shown.filter((p) => p.planStatus === s);
            return (
              <section key={s} className={`lp-col st-${s.toLowerCase()}`}>
                <header><TypeBadge name={s} /><span className="chip-n">{list.length}</span></header>
                {list.slice(0, perCol).map((p) => <Card key={p.lessonPlanId} p={p} />)}
                <MoreBar shown={perCol} total={list.length} onMore={() => setPerCol((n) => n + 12)} what="plans" />
                {list.length === 0 && <div className="lp-col-empty muted small">{loaded ? 'Nothing here' : 'Loading…'}</div>}
              </section>
            );
          })}
        </div>
      ) : (
        <GridTable grid={grid} rowKey={(p) => p.lessonPlanId} total={rows.length} empty="No lesson plans yet." actionsLabel="Actions"
          onRowClick={(p) => setOpen(open?.lessonPlanId === p.lessonPlanId ? null : p)} actions={actions} />
      )}
    </div>
  );
}
