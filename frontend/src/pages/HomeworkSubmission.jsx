import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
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

/** Staff side: choose a homework, see how many handed it in, then one row per student with the result, marks and remarks. */
function CheckHomework({ rights }) {
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState(null);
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
  const all = list ?? [];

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
  const classes = [...new Set(all.map((x) => x.classSectionName))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const subjects = [...new Set(all.map((x) => x.subjectName))].sort();
  const choices = all.filter((x) => (!cls || x.classSectionName === cls) && (!subject || x.subjectName === subject) && (!onlyCheck || waiting(x) > 0));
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

  const max = h?.maxMarks ? Number(h.maxMarks) : null;
  async function save() {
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
  const percent = st.total ? Math.round((st.handed / st.total) * 100) : 0;
  const CARDS = [['all', 'All students', st.total, 't-pri'], ['tocheck', 'To check', st.toCheck, 't-warn'], ['checked', 'Checked', st.checked, 't-ok'],
    ['waiting', 'Not handed in', st.total - st.handed - st.notSub, 't-none'], ['late', 'Handed in late', st.late, 't-info'], ['notsub', 'Not submitted', st.notSub, 't-bad']];

  return (
    <div className="hsa sf">
      <header className="hsa-head">
        <div>
          <h2>Homework Submission</h2>
          <p>Choose a homework, read each answer, then tap <b>Checked</b> or <b>Not submitted</b> and press <b>Save</b>.</p>
        </div>
        {all.length > 0 && <div className="sf-count"><b>{all.reduce((a, x) => a + waiting(x), 0)}</b> answers to check, <b>{all.length}</b> homework in all</div>}
      </header>

      <Flash error={error} notice={notice} />
      {list && !list.length && <div className="card mp-empty"><div className="mp-empty-ico">📚</div><b>No published homework yet</b><span className="muted small">Publish homework in Homework Management; students then hand it in here.</span></div>}

      {all.length > 0 && (
        <section className="hsa-summary">
          <div className="sf-pick">
            <label>Class<select value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Subject<select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</select></label>
            <div className="sf-pick-main">
              <label htmlFor="hw-pick">Homework</label>
              <div>
                <button type="button" className="btn" disabled={at <= 0} onClick={() => go(choices[at - 1]?.homeworkId)} aria-label="Previous homework" title="Previous homework">‹</button>
                <select id="hw-pick" value={inList ? hw : ''} onChange={(e) => go(e.target.value)}>
                  {!inList && <option value="">{choices.length ? `— Choose from ${choices.length} homework —` : 'No homework matches'}</option>}
                  {choices.map((x) => <option key={x.homeworkId} value={x.homeworkId}>{fmtDate(x.dueDate)} · {x.classSectionName} · {x.subjectName} · {x.title}{waiting(x) ? ` (${waiting(x)} to check)` : ''}</option>)}
                </select>
                <button type="button" className="btn" disabled={!choices.length || at >= choices.length - 1} onClick={() => go(choices[at + 1]?.homeworkId)} aria-label="Next homework" title="Next homework">›</button>
              </div>
            </div>
            <label className="sf-check"><input type="checkbox" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} />Only with answers to check</label>
          </div>

          {h && (
            <div className="sf-now">
              <div className="sf-now-title">
                <h3>{h.title}</h3>
                <div className="sf-facts">
                  <span>📘 {h.subjectName}</span>
                  <span>🏫 {h.classSectionName}</span>
                  <span className={overdue ? 'sf-over' : ''}>📅 Due {fmtDate(h.dueDate)}{overdue ? ' (past due)' : ''}</span>
                  <span>📝 {max ? `${max} marks` : 'No marks'}</span>
                </div>
              </div>
              <div className="hsa-progress"><span><b>{st.handed} of {st.total}</b> handed in</span><div className="hsa-bar" role="img" aria-label={`${percent}% handed in`}><i style={{ width: `${percent}%` }} /></div></div>
            </div>
          )}

          {data && (
            <div className="hsa-cards six">
              {CARDS.map(([k, label, n, tone]) => (
                <button key={k} type="button" className={`hsa-card ${tone} ${show === k ? 'on' : ''}`} aria-pressed={show === k} onClick={() => setShow(show === k ? 'all' : k)}><b>{n}</b><span>{label}</span></button>
              ))}
            </div>
          )}
        </section>
      )}

      {data && (
        <>
          <div className="hsa-tools">
            <input className="search" placeholder="Find a student…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a student" />
            {show !== 'all' && <span className="muted small">Showing <b>{CARDS.find(([k]) => k === show)[1]}</b> · <button type="button" className="link-btn" onClick={() => setShow('all')}>Show all</button></span>}
            <div className="spacer" />
            {rights.canEdit && st.toCheck > 0 && (
              <button type="button" className="btn small" onClick={() => students.filter((s) => handedIn(s) && result(s) === 'Pending').forEach((s) => setResult(s, 'Checked'))}>
                ✅ Mark all {st.toCheck} handed-in as checked
              </button>
            )}
          </div>

          <section className="hsa-room sf-hw">
            {shown.map((s) => {
              const e = edits[s.studentId] ?? {};
              const r = result(s);
              const tone = r === 'Checked' ? 'is-present' : r === 'NotSubmitted' ? 'is-absent' : handedIn(s) ? 'is-leave' : '';
              return (
                <div key={s.studentId} className={`hsa-row ${tone} ${isChanged(s) ? 'ticked' : ''}`}>
                  <div className="sf-who">
                    <span className={`se-av ${handedIn(s) ? '' : 'none'}`} style={{ '--sc': '#2457c5' }} aria-hidden="true">{initials(s.studentName)}</span>
                    <div className="hsa-who"><b>{s.studentName}</b><span>Roll {s.rollNo} · {s.admissionNo}</span></div>
                  </div>
                  <div className="sf-answer">
                    <div><span className={`status ${STATUS_CLASS[s.submissionStatus]}`}>{statusLabel(s.submissionStatus)}</span>{handedIn(s) && <span className="muted small"> {fmtDateTime(s.submittedDateTime)}</span>}</div>
                    {s.studentRemarks && <p>{s.studentRemarks}</p>}
                    {s.submissionFilePath && <a className="small" href={s.submissionFilePath} target="_blank" rel="noreferrer">📎 Open the answer ↗</a>}
                  </div>
                  <div className="hsa-marks" role="group" aria-label={`Result for ${s.studentName}`}>
                    {RESULT.map(([k, label]) => (
                      <button key={k} type="button" disabled={!rights.canEdit} aria-pressed={r === k} className={`hsa-mark ${k === 'Checked' ? 't-ok' : k === 'NotSubmitted' ? 't-bad' : handedIn(s) ? 't-warn' : 't-none'} ${r === k ? 'on' : ''}`}
                        onClick={() => setResult(s, k)}>{k === 'Pending' && !handedIn(s) ? 'Waiting' : label}</button>
                    ))}
                  </div>
                  <label className="sf-field">Marks{max ? ` / ${max}` : ''}
                    <input type="number" min={0} max={h?.maxMarks ?? undefined} step={0.5} disabled={!rights.canEdit || e.submissionStatus !== 'Checked'} value={e.marksObtained ?? ''}
                      onChange={(ev) => setRow(s.studentId, 'marksObtained', ev.target.value)} />
                  </label>
                  <label className="sf-field">Remarks
                    <input maxLength={1000} disabled={!rights.canEdit} value={e.teacherRemarks ?? ''} placeholder="Optional" onChange={(ev) => setRow(s.studentId, 'teacherRemarks', ev.target.value)} />
                  </label>
                </div>
              );
            })}
            {shown.length === 0 && <p className="muted center sf-none">{students.length ? 'No students match this.' : 'No students were given this homework.'}</p>}
          </section>

          {rights.canEdit && changed.length > 0 && (
            <div className="se-savebar hsa-save">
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
