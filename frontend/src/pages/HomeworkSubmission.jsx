import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { TeachHero } from '../components/TeachUI.jsx';
import { useAuth } from '../auth.jsx';
import StudentHomework, { statusLabel } from './StudentHomework.jsx';
import { fmtDate, fmtDateTime } from '../format.js';

const STATUS_CLASS = { Pending: '', Submitted: 's-info', Late: 's-warn', Checked: 's-ok', NotSubmitted: 's-bad' };

/** Homework Submission: students hand in their homework; staff check and mark it. */
export default function HomeworkSubmission({ rights }) {
  const { session } = useAuth();
  if (session.user.role === 'Student') return <StudentHomework canSubmit={rights.canAdd || rights.canEdit} />;
  return <CheckHomework rights={rights} />;
}

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const RESULT = [['Pending', 'To check'], ['Checked', 'Checked'], ['NotSubmitted', 'Not submitted']];

/** Staff side: homework header, hand-in figures, filters, one row per student with Checked / Not submitted and marks. */
function CheckHomework({ rights }) {
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState([]);
  const [data, setData] = useState(null);
  const [edits, setEdits] = useState({});     // studentId -> { submissionStatus, marksObtained, teacherRemarks }
  const [show, setShow] = useState('all');
  const [cls, setCls] = useState('');
  const [subject, setSubject] = useState('');
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const hw = params.get('hw') ?? '';

  useEffect(() => {
    api.get('/homework-submissions/homework').then((r) => {
      setList(r.data);
      if (!hw && r.data.length) setParams({ hw: String(r.data[0].homeworkId) }, { replace: true });
    }).catch((e) => setError(errorText(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = (students) => setEdits(Object.fromEntries(students.map((s) => [s.studentId, {
    submissionStatus: s.submissionStatus, marksObtained: s.marksObtained ?? '', teacherRemarks: s.teacherRemarks ?? '',
  }])));
  const load = useCallback(() => {
    if (!hw) return;
    api.get(`/homework-submissions/${hw}`).then((r) => { setData(r.data); reset(r.data.students); setShow('all'); })
      .catch((e) => { setData(null); setError(errorText(e)); });
  }, [hw]);
  const refreshList = () => api.get('/homework-submissions/homework').then((r) => setList(r.data)).catch(() => {});
  useEffect(() => { setNotice(''); setError(''); load(); }, [load]);

  const students = data?.students ?? [];
  const h = data?.homework;
  const setRow = (id, k, v) => setEdits((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  const isChanged = (s) => {
    const e = edits[s.studentId];
    return !!e && (e.submissionStatus !== s.submissionStatus || String(e.marksObtained) !== String(s.marksObtained ?? '') || e.teacherRemarks !== (s.teacherRemarks ?? ''));
  };
  const changed = students.filter(isChanged);
  const handedIn = (s) => s.submittedDateTime != null;
  const result = (s) => { const v = edits[s.studentId]?.submissionStatus; return ['Checked', 'NotSubmitted'].includes(v) ? v : 'Pending'; };

  const st = useMemo(() => ({
    total: students.length,
    handed: students.filter(handedIn).length,
    late: students.filter((s) => s.submissionStatus === 'Late').length,
    toCheck: students.filter((s) => handedIn(s) && result(s) === 'Pending').length,
    checked: students.filter((s) => result(s) === 'Checked').length,
    notSub: students.filter((s) => result(s) === 'NotSubmitted').length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [students, edits]);

  // the homework to choose from, and the one before / after the open one
  const waiting = (x) => Math.max(0, (x.submittedCount ?? 0) - (x.checkedCount ?? 0));
  const classes = [...new Set(list.map((x) => x.classSectionName))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const subjects = [...new Set(list.map((x) => x.subjectName))].sort();
  const choices = list.filter((x) => (!cls || x.classSectionName === cls) && (!subject || x.subjectName === subject) && (!onlyCheck || waiting(x) > 0));
  const at = choices.findIndex((x) => String(x.homeworkId) === String(hw));
  const inList = at >= 0;
  async function go(id) {
    if (!id || String(id) === String(hw)) return;
    if (changed.length && !(await confirm({ title: 'Leave without saving?', text: `${changed.length} change${changed.length > 1 ? 's are' : ' is'} not saved for this homework.`, confirmText: 'Leave', danger: true }))) return;
    setParams({ hw: String(id) });
  }

  const named = (s) => !find || `${s.studentName} ${s.admissionNo} ${s.rollNo}`.toLowerCase().includes(find.toLowerCase());
  const shown = students.filter(named).filter((s) => show === 'all' || (show === 'tocheck' && handedIn(s) && result(s) === 'Pending')
    || (show === 'waiting' && !handedIn(s) && result(s) === 'Pending') || (show === 'checked' && result(s) === 'Checked')
    || (show === 'late' && s.submissionStatus === 'Late') || (show === 'notsub' && result(s) === 'NotSubmitted'));

  function setResult(s, v) {
    setRow(s.studentId, 'submissionStatus', v === 'Pending' ? (handedIn(s) ? (s.submissionStatus === 'Checked' ? 'Submitted' : s.submissionStatus) : 'Pending') : v);
  }

  async function save() {
    const max = h?.maxMarks ? Number(h.maxMarks) : null;
    const bad = changed.filter((s) => { const m = edits[s.studentId].marksObtained; return m !== '' && (Number(m) < 0 || (max != null && Number(m) > max)); });
    if (bad.length) { setError(`Marks must be 0 to ${max}: roll ${bad.map((s) => s.rollNo).join(', ')}.`); return; }
    setError(''); setNotice(''); setBusy(true);
    try {
      // MergeHomeworkCheck reads this with OPENJSON, whose paths are case-sensitive
      const body = changed.map((s) => {
        const e = edits[s.studentId];
        const status = e.submissionStatus === 'Submitted' || e.submissionStatus === 'Late' ? 'Pending' : e.submissionStatus;
        return { StudentId: s.studentId, SubmissionStatus: status, MarksObtained: e.marksObtained === '' ? null : Number(e.marksObtained), TeacherRemarks: e.teacherRemarks };
      });
      const { data: res } = await api.put(`/homework-submissions/${hw}`, body);
      setNotice(res.message);
      load();
      refreshList();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  const due = h && String(h.dueDate).slice(0, 10);
  const overdue = due && due < new Date().toISOString().slice(0, 10);

  return (
    <div className="hs">
      <TeachHero code="HOMEWORK_SUBMISSION" tone="green" title="Homework Submission" text="Choose a homework, read what each student handed in, then mark it Checked with marks or Not submitted."
        stats={[['homework', list.length], ['answers to check', list.reduce((a, x) => a + waiting(x), 0)]]} />
      <div className="card tu-pick">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select>
        <button type="button" className={`chip ${onlyCheck ? 'on' : ''}`} aria-pressed={onlyCheck} onClick={() => setOnlyCheck(!onlyCheck)}>Only with answers to check</button>
        <div className="tu-pick-main">
          <button type="button" className="btn small" disabled={at <= 0} onClick={() => go(choices[at - 1]?.homeworkId)} aria-label="Previous homework">‹</button>
          <select value={inList ? hw : ''} onChange={(e) => go(e.target.value)} aria-label="Homework">
            {!inList && <option value="">{list.length === 0 ? 'No published homework' : choices.length ? `— Choose from ${choices.length} homework —` : 'No homework matches'}</option>}
            {choices.map((x) => <option key={x.homeworkId} value={x.homeworkId}>{fmtDate(x.dueDate)} · {x.classSectionName} · {x.subjectName} · {x.title}{waiting(x) ? ` (${waiting(x)} to check)` : ''}</option>)}
          </select>
          <button type="button" className="btn small" disabled={!choices.length || at >= choices.length - 1} onClick={() => go(choices[at + 1]?.homeworkId)} aria-label="Next homework">›</button>
        </div>
      </div>
      <Flash error={error} notice={notice} />
      {list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">📚</div><b>No published homework yet</b><span className="muted small">Publish homework in Homework Management; students then hand it in here.</span></div>}

      {h && (
        <div className="card me-hero">
          <div className="me-hero-main">
            <span className="lp-subj" style={{ '--lc': '#2457c5' }}>{h.subjectName}</span>
            <h3>{h.title}</h3>
            <div className="me-facts">
              <span>🏫 {h.classSectionName}</span>
              <span className={overdue ? 'hs-over' : ''}>📅 Due {fmtDate(h.dueDate)}{overdue ? ' (past due)' : ''}</span>
              {h.maxMarks ? <span>📝 {Number(h.maxMarks)} marks</span> : <span>📝 No marks</span>}
            </div>
          </div>
          <div className="hs-ring" style={{ '--p': `${st.total ? Math.round((st.handed / st.total) * 100) : 0}%` }}>
            <span><b>{st.handed}/{st.total}</b><small>handed in</small></span>
          </div>
        </div>
      )}

      {data && (
        <>
          <div className="hw-tiles me-tiles">
            {[['all', 'Students', st.total, '#2457c5'], ['tocheck', 'To check', st.toCheck, '#b7791f'], ['checked', 'Checked', st.checked, '#1f8a4c'],
              ['waiting', 'Not handed in', st.total - st.handed - st.notSub, '#64748b'], ['late', 'Handed in late', st.late, '#c2410c'],
              ['notsub', 'Marked not submitted', st.notSub, '#c4372f']].map(([k, label, n, c]) => (
              <button key={k} type="button" className={`hw-tile ${show === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setShow(show === k ? 'all' : k)} aria-pressed={show === k}><b>{n}</b><span>{label}</span></button>
            ))}
          </div>
          {show !== 'all' && <div className="tile-filter small">Showing: <b>{{ tocheck: 'To check', checked: 'Checked', waiting: 'Not handed in', late: 'Handed in late', notsub: 'Marked not submitted' }[show]}</b> <button type="button" className="link-btn" onClick={() => setShow('all')}>Show all</button></div>}

          <div className="card me-card">
            <div className="se-toolbar">
              <input className="search" placeholder="Find a student…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a student" />
              <span className="muted small">Mark each student Checked (with marks) or Not submitted.</span>
              <div className="spacer" />
              {rights.canEdit && st.toCheck > 0 && (
                <button type="button" className="chip" onClick={() => students.filter((s) => handedIn(s) && result(s) === 'Pending').forEach((s) => setResult(s, 'Checked'))}>
                  Mark all {st.toCheck} handed-in as checked
                </button>
              )}
            </div>
            <div className="table-wrap">
              <table className="me-table">
                <thead><tr><th>Roll</th><th>Student</th><th>Handed in</th><th>Answer</th><th>Result</th><th>Marks{h?.maxMarks ? ` / ${Number(h.maxMarks)}` : ''}</th><th>Remarks</th></tr></thead>
                <tbody>
                  {shown.map((s) => {
                    const e = edits[s.studentId] ?? {};
                    const r = result(s);
                    return (
                      <tr key={s.studentId} className={isChanged(s) ? 'row-highlight' : ''}>
                        <td className="me-roll">{s.rollNo}</td>
                        <td><div className="me-who"><span className={`se-av ${handedIn(s) ? '' : 'none'}`} style={{ '--sc': '#2457c5' }}>{initials(s.studentName)}</span>
                          <div><b>{s.studentName}</b><div className="muted small">{s.admissionNo}</div></div></div></td>
                        <td className="nowrap">
                          <span className={`status ${STATUS_CLASS[s.submissionStatus]}`}>{statusLabel(s.submissionStatus)}</span>
                          {handedIn(s) && <div className="muted small">{fmtDateTime(s.submittedDateTime)}</div>}
                        </td>
                        <td className="answer">{s.studentRemarks || <span className="muted">—</span>}
                          {s.submissionFilePath && <div className="small"><a href={s.submissionFilePath} target="_blank" rel="noreferrer">Open link ↗</a></div>}
                        </td>
                        <td>
                          <div className="me-pa hs-res" role="group" aria-label={`Result for ${s.studentName}`}>
                            {RESULT.map(([k, label]) => (
                              <button key={k} type="button" disabled={!rights.canEdit} className={r === k ? `on ${k === 'Checked' ? 'p' : k === 'NotSubmitted' ? 'a' : 'w'}` : ''}
                                onClick={() => setResult(s, k)}>{k === 'Pending' && !handedIn(s) ? 'Waiting' : label}</button>
                            ))}
                          </div>
                        </td>
                        <td>
                          <input type="number" min={0} max={h.maxMarks ?? undefined} step={0.5} className="me-mark"
                            disabled={!rights.canEdit || e.submissionStatus !== 'Checked'} value={e.marksObtained ?? ''}
                            onChange={(ev) => setRow(s.studentId, 'marksObtained', ev.target.value)} />
                        </td>
                        <td><input maxLength={1000} disabled={!rights.canEdit} value={e.teacherRemarks ?? ''} placeholder="Optional" onChange={(ev) => setRow(s.studentId, 'teacherRemarks', ev.target.value)} /></td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && <tr><td colSpan={7} className="muted center">{students.length ? 'No students in this filter.' : 'No students were given this homework.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {rights.canEdit && changed.length > 0 && (
            <div className="se-savebar">
              <span><b>{changed.length}</b> unsaved change{changed.length > 1 ? 's' : ''}</span>
              <div className="spacer" />
              <button type="button" className="btn" disabled={busy} onClick={() => reset(students)}>Undo</button>
              <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : `Save ${changed.length} change${changed.length > 1 ? 's' : ''}`}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}