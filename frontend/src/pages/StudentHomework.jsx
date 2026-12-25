import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, saved } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

const STATUS_CLASS = { Pending: '', Submitted: 's-info', Late: 's-warn', Checked: 's-ok', NotSubmitted: 's-bad' };
export const statusLabel = (s) => (s === 'NotSubmitted' ? 'Not submitted' : s);

const SUBJECT_COLORS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#4f46e5', '#059669'];
const subjectColor = (name = '') => SUBJECT_COLORS[[...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % SUBJECT_COLORS.length];
const SUBJECT_ICON = [[/math/i, '🔢'], [/science|evs|environment/i, '🔬'], [/english/i, '🔤'], [/tamil|hindi|telugu|malayalam|kannada|french|sanskrit/i, '🗣️'], [/social|history|geograph|civics/i, '🌍'],
  [/computer/i, '💻'], [/art|draw/i, '🎨'], [/music/i, '🎵'], [/physic/i, '⚛️'], [/chem/i, '⚗️'], [/bio/i, '🧬']];
const subjectIcon = (name = '') => SUBJECT_ICON.find(([re]) => re.test(name))?.[1] ?? '📘';

const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
/** "Due today", "Due tomorrow", "Due in 3 days", "2 days late"; tone for the colour. */
function dueInfo(r) {
  const due = String(r.dueDate).slice(0, 10);
  const d = daysBetween(isoDate(), due);
  if (r.submissionStatus !== 'Pending') return { text: `Due ${fmtDate(r.dueDate)}`, tone: '' };
  if (d < 0) return { text: `${-d} day${d === -1 ? '' : 's'} late`, tone: 'bad' };
  if (d === 0) return { text: 'Due today', tone: 'warn' };
  if (d === 1) return { text: 'Due tomorrow', tone: 'warn' };
  return { text: d <= 7 ? `Due in ${d} days` : `Due ${fmtDate(r.dueDate)}`, tone: 'ok' };
}

const TABS = [
  ['todo', '📝 To do', (r) => r.submissionStatus === 'Pending'],
  ['done', '📤 Handed in', (r) => ['Submitted', 'Late'].includes(r.submissionStatus)],
  ['checked', '✅ Checked', (r) => ['Checked', 'NotSubmitted'].includes(r.submissionStatus)],
  ['all', 'All', () => true],
];

/** A student's own homework: cards by status, and hand in an answer or a link (SchoolAcad.MergeHomeworkSubmission). */
export default function StudentHomework({ canSubmit }) {
  const [rows, setRows] = useState(null);
  const [tab, setTab] = useState(null);
  const [open, setOpen] = useState(null);     // homework being answered
  const [form, setForm] = useState({ studentRemarks: '', submissionFilePath: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [expanded, setExpanded] = useState({});

  const load = useCallback(() => {
    api.get('/homework-submissions/my').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, []);
  useEffect(load, [load]);

  const list = rows ?? [];
  const count = (k) => list.filter(TABS.find((t) => t[0] === k)[2]).length;
  const current = tab ?? (count('todo') ? 'todo' : 'all');
  const shown = useMemo(() => {
    const f = TABS.find((t) => t[0] === current)[2];
    const r = list.filter(f);
    return current === 'todo' ? r.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))) : r.sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)));
  }, [list, current]);
  const late = list.filter((r) => r.isOverdue).length;
  const missed = list.filter((r) => r.submissionStatus === 'NotSubmitted').length;   // closed by the teacher without an answer
  const done = list.length - count('todo') - missed;
  const marked = list.filter((r) => r.marksObtained != null && r.maxMarks);
  const avg = marked.length ? Math.round((marked.reduce((a, r) => a + Number(r.marksObtained) / Number(r.maxMarks), 0) / marked.length) * 100) : null;

  function start(r) {
    setFormError(''); setError('');
    setOpen(r);
    setForm({ studentRemarks: r.studentRemarks ?? '', submissionFilePath: r.submissionFilePath ?? '' });
  }
  async function submit(e) {
    e.preventDefault();
    setFormError(''); setBusy(true);
    try {
      const { data } = await api.post(`/homework-submissions/my/${open.homeworkId}`, form);
      saved(`${open.title}: ${data.message}`, 'Handed in');
      setOpen(null);
      load();
    } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  }

  if (!rows) return <div className="shw"><div className="card muted center">Loading your homework…</div></div>;
  return (
    <div className="shw">
      <section className="shw-hero">
        <div>
          <h2>My Homework</h2>
          <p>{count('todo') ? <>You have <b>{count('todo')}</b> to do{late ? <>, <b>{late}</b> past the due date</> : ''}.</> : missed ? <>Nothing left to do. <b>{missed}</b> {missed === 1 ? 'was' : 'were'} not handed in.</> : list.length ? 'All done. Well done! 🎉' : 'No homework yet.'}</p>
        </div>
        <div className="shw-ring" style={{ '--p': `${list.length ? Math.round((done / list.length) * 100) : 0}%` }} aria-label="Homework handed in">
          <span><b>{done}/{list.length}</b><small>done</small></span>
        </div>
      </section>
      {avg != null && <div className="shw-avg">⭐ Average mark so far: <b>{avg}%</b> over {marked.length} checked homework</div>}
      <Flash error={error} />

      <div className="shw-tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={current === k} className={current === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}<span>{count(k)}</span>
          </button>
        ))}
      </div>

      {!shown.length ? (
        <div className="card shw-empty"><div>{current === 'todo' ? '🎉' : '📚'}</div><b>{current === 'todo' ? 'Nothing to do' : 'Nothing here yet'}</b>
          <span className="muted small">{current === 'todo' ? missed ? 'No homework is waiting for you.' : 'All your homework is handed in.' : 'Homework from your teachers shows here.'}</span></div>
      ) : (
        <div className="shw-list">
          {shown.map((r) => {
            const c = subjectColor(r.subjectName);
            const due = dueInfo(r);
            const canHandIn = canSubmit && ['Pending', 'Submitted', 'Late'].includes(r.submissionStatus);
            const long = (r.description ?? '').length > 120;
            const isOpen = !!expanded[r.homeworkId];
            return (
              <article key={r.homeworkId} className={`card shw-card ${r.isOverdue ? 'late' : ''}`} style={{ '--sc': c }}>
                <header>
                  <span className="shw-subj"><i aria-hidden="true">{subjectIcon(r.subjectName)}</i>{r.subjectName}</span>
                  <span className={`status ${STATUS_CLASS[r.submissionStatus]}`}>{r.submissionStatus === 'Pending' ? 'To do' : statusLabel(r.submissionStatus)}</span>
                </header>
                <h3>{r.title}</h3>
                {r.description && (
                  <p className={`shw-desc ${long && !isOpen ? 'clamp' : ''}`}>{r.description}</p>
                )}
                {long && <button type="button" className="link-btn small" onClick={() => setExpanded((x) => ({ ...x, [r.homeworkId]: !isOpen }))}>{isOpen ? 'Show less' : 'Read more'}</button>}
                <div className="shw-facts">
                  <span className={`shw-due ${due.tone}`}>📅 {due.text}</span>
                  {r.staffName && <span>👩‍🏫 {r.staffName}</span>}
                  {r.maxMarks ? <span>📝 {Number(r.maxMarks)} marks</span> : null}
                  {r.attachmentPath && <a href={r.attachmentPath} target="_blank" rel="noreferrer">📎 Material ↗</a>}
                </div>

                {r.submittedDateTime && (
                  <div className="shw-mine">
                    <div className="muted small">Your answer · handed in {fmtDateTime(r.submittedDateTime)}</div>
                    {r.studentRemarks && <p>{r.studentRemarks}</p>}
                    {r.submissionFilePath && <a className="small" href={r.submissionFilePath} target="_blank" rel="noreferrer">🔗 Your link ↗</a>}
                  </div>
                )}
                {(r.marksObtained != null || r.teacherRemarks) && (
                  <div className="shw-result">
                    {r.marksObtained != null && <span className="shw-marks"><b>{Number(r.marksObtained)}</b>{r.maxMarks ? <small>/ {Number(r.maxMarks)}</small> : null}</span>}
                    {r.teacherRemarks ? <p>💬 {r.teacherRemarks}</p> : <p className="muted small">Checked by your teacher.</p>}
                  </div>
                )}
                {canHandIn && (
                  <button type="button" className={`btn ${r.submissionStatus === 'Pending' ? 'primary' : ''} shw-btn`} onClick={() => start(r)}>
                    {r.submissionStatus === 'Pending' ? '✍️ Hand in homework' : '✏️ Change my answer'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      {open && (
        <Drawer kicker={open.subjectName} title={open.title} onClose={() => !busy && setOpen(null)} onSubmit={submit}
          footer={<><button type="button" className="btn" disabled={busy} onClick={() => setOpen(null)}>Cancel</button><div className="spacer" />
            <button className="btn primary" disabled={busy}>{busy ? 'Handing in…' : open.submissionStatus === 'Pending' ? 'Hand in' : 'Save changes'}</button></>}>
          <Flash error={formError} />
          {open.description && <p className="shw-task">{open.description}</p>}
          {open.attachmentPath && <p className="small"><a href={open.attachmentPath} target="_blank" rel="noreferrer">📎 Open the material ↗</a></p>}
          <p className={`shw-due ${dueInfo(open).tone}`}>📅 {dueInfo(open).text}{open.maxMarks ? ` · ${Number(open.maxMarks)} marks` : ''}</p>
          <label className="shw-field">Your answer
            <textarea rows={7} maxLength={1000} autoFocus value={form.studentRemarks} placeholder="Type your answer here…" onChange={(e) => setForm({ ...form, studentRemarks: e.target.value })} />
            <span className="muted small shw-count">{form.studentRemarks.length}/1000</span>
          </label>
          <label className="shw-field">Link to your work <span className="muted small">(optional)</span>
            <input inputMode="url" maxLength={500} value={form.submissionFilePath} onChange={(e) => setForm({ ...form, submissionFilePath: e.target.value })} placeholder="e.g. a Google Drive link to a photo of your work" />
          </label>
          <p className="muted small">💡 Work handed in after the due date is marked Late. You can change your answer until the teacher checks it.</p>
        </Drawer>
      )}
    </div>
  );
}
