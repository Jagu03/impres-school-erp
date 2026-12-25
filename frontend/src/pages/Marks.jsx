import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { fmtDate, fmtTimeRange, isoDate } from '../format.js';
import MarkHelp from '../components/MarkHelp.jsx';

const STATUS_CLASS = { Open: '', Submitted: 's-info', Verified: 's-ok' };
const MARK_TEXT = { Open: 'to enter', Submitted: 'submitted', Verified: 'verified' };
const paperLabel = (p) => `${fmtDate(p.testDate)} · ${p.testName}${p.isRetest ? ' (Re-Test)' : ''} · ${p.classSectionName} · ${p.subjectName}`;

/** Loads the papers list and one paper with its students. */
function usePaper(markStatus) {
  const [params, setParams] = useSearchParams();
  const [papers, setPapers] = useState([]);
  const [meta, setMeta] = useState({ canVerify: false, isTeacher: false });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);   // the papers list has answered
  const id = params.get('paper') ?? '';

  const loadList = useCallback(() => api.get('/marks/papers', { params: { markStatus } }).then((r) => {
    setPapers(r.data.papers);
    setMeta({ canVerify: r.data.canVerify, isTeacher: r.data.isTeacher });
    // start on a paper whose marks can be entered now (open, test already held); else the first one
    const first = r.data.papers.find((p) => p.markStatus === 'Open' && String(p.testDate).slice(0, 10) <= isoDate()) ?? r.data.papers[0];
    if (!id && first) setParams({ paper: String(first.testScheduleId) }, { replace: true });
  }).catch((e) => setError(errorText(e))).finally(() => setLoaded(true)), [markStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadList(); }, [loadList]);

  const load = useCallback(() => {
    if (!id) { setData(null); return; }
    api.get(`/marks/${id}`).then((r) => setData(r.data)).catch((e) => { setData(null); setError(errorText(e)); });
  }, [id]);
  useEffect(() => { setError(''); load(); }, [load]);

  return { papers, meta, data, error, setError, id, loading: !error && (!loaded || (!!id && !data)), select: (v) => setParams({ paper: v }), reload: () => { load(); loadList(); } };
}

function PaperPicker({ papers, id, select, empty }) {
  return (
    <select value={id} onChange={(e) => select(e.target.value)} className="paper-pick" aria-label="Test paper">
      {papers.length === 0 && <option value="">{empty}</option>}
      {id && !papers.some((p) => String(p.testScheduleId) === id) && <option value={id}>Paper #{id}</option>}
      {[...new Set(papers.map((p) => `${p.testName}${p.isRetest ? ' (Re-Test)' : ''}`))].map((t) => (
        <optgroup key={t} label={t}>
          {papers.filter((p) => `${p.testName}${p.isRetest ? ' (Re-Test)' : ''}` === t).map((p) => (
            <option key={p.testScheduleId} value={p.testScheduleId}>{fmtDate(p.testDate)} · {p.classSectionName} · {p.subjectName} — {MARK_TEXT[p.markStatus] ?? p.markStatus}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function PaperSummary({ paper, students }) {
  const entered = students.filter((s) => s.hasMark);
  const scored = entered.filter((s) => s.marksObtained != null);
  const passed = scored.filter((s) => s.isPass).length;
  const avg = scored.length ? (scored.reduce((a, s) => a + s.marksObtained, 0) / scored.length).toFixed(1) : '—';
  return (
    <p className="muted small">
      <span className={`status ${STATUS_CLASS[paper.markStatus]}`}>{paper.markStatus}</span>{' '}
      <b>{paper.testName}{paper.isRetest ? ' (Re-Test)' : ''}</b> — {paper.classSectionName}, {paper.subjectName}, {fmtDate(paper.testDate)}
      {' '}{fmtTimeRange(paper.startTime, paper.endTime)}. Max {paper.maxMarks}, pass {paper.passMarks}.
      {' '}Teacher: {paper.teacherName ?? '—'}. Entered {entered.length} of {students.length}; passed {passed}; class average {avg}.
      {paper.verifyRemarks && <><br /><b>Verifier's remarks:</b> {paper.verifyRemarks}</>}
    </p>
  );
}

const STEPS = ['Open', 'Submitted', 'Verified'];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** The paper as a header card: test, class, subject, date, marks and where it is (Open → Submitted → Verified). */
function PaperHero({ paper }) {
  const at = STEPS.indexOf(paper.markStatus);
  return (
    <div className="card me-hero">
      <div className="me-hero-main">
        <span className="lp-subj" style={{ '--lc': '#2457c5' }}>{paper.subjectName}</span>
        <h3>{paper.testName}{paper.isRetest ? ' (Re-Test)' : ''}</h3>
        <div className="me-facts">
          <span>🏫 {paper.classSectionName}</span>
          <span>📅 {fmtDate(paper.testDate)} · {fmtTimeRange(paper.startTime, paper.endTime)}</span>
          <span>📝 Max {Number(paper.maxMarks)} · pass {Number(paper.passMarks)}</span>
          {paper.internalMax != null && <span>⚖️ Internal {Number(paper.internalMax)} + External {Number(paper.externalMax)}</span>}
          <span>👤 {paper.teacherName ?? '—'}</span>
        </div>
      </div>
      <ol className="lp-steps me-steps" aria-label={`Marks: ${paper.markStatus}`}>
        {STEPS.map((s, i) => <li key={s} className={`${i < at ? 'done' : ''} ${i === at ? 'now' : ''}`}><span />{s === 'Open' ? 'Entering' : s}</li>)}
      </ol>
      {paper.verifyRemarks && <div className="alert error me-remark"><b>Returned by the verifier:</b> {paper.verifyRemarks}</div>}
    </div>
  );
}

/** Mark Entry: the subject teacher enters marks (or Absent) for every student, then submits for verification. */
export function MarkEntry({ rights }) {
  const { papers, data, error, setError, id, select, reload, loading } = usePaper(null);
  const [edits, setEdits] = useState({});
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState('all');
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const split = data?.paper?.internalMax != null;
  const iMax = split ? Number(data.paper.internalMax) : 0;
  const eMax = split ? Number(data.paper.externalMax) : 0;
  const fresh = (s) => ({ marksObtained: s.marksObtained ?? '', isAbsent: !!s.isAbsent, remarks: s.remarks ?? '',
    internalMarks: s.internalMarks ?? (s.hasMark ? '' : s.parentInternalMarks ?? ''), externalMarks: s.externalMarks ?? '' });

  useEffect(() => {
    if (!data) return;
    setEdits(Object.fromEntries(data.students.map((s) => [s.studentId, fresh(s)])));
    setNotice('');
    setShow('all');
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const paper = data?.paper;
  const students = data?.students ?? [];
  const open = paper?.markStatus === 'Open';
  const future = paper && paper.testDate.slice(0, 10) > isoDate();
  const canEdit = rights.canEdit && open && !future;
  const blocked = loading ? null : error && !data ? error : papers.length === 0 && !id ? 'No test paper is ready for you.' : !paper ? null
    : !rights.canEdit ? 'Your login can view marks but not enter them.'
      : !open ? `These marks are ${paper.markStatus.toLowerCase()} and locked${paper.markStatus === 'Submitted' ? ` (by ${paper.submittedByName ?? 'the teacher'})` : ''}.`
        : future ? `The test is on ${fmtDate(paper.testDate)}; marks open on that day.`
          : data && students.length === 0 ? 'No student sits this paper.' : null;
  const blockedFix = !paper || !blocked ? 'See what is missing for each of your subjects.' : !rights.canEdit ? 'Ask the administrator (Screen Rights).' : !open ? 'To change them, the verifier presses “Return to teacher” in Mark Verification.' : future ? 'If the date is wrong, correct it in Test Date Scheduling.' : 'Check the students and their elective choices.';
  const max = paper ? Number(paper.maxMarks) : 0;
  const pass = paper ? Number(paper.passMarks) : 0;
  const total = (e) => (e.internalMarks === '' || e.externalMarks === '' ? '' : Number(e.internalMarks) + Number(e.externalMarks));
  const setRow = (sid, k, v) => setEdits((x) => {
    const e = { ...x[sid], [k]: v };
    if (split) e.marksObtained = total(e);
    return { ...x, [sid]: e };
  });
  const isChanged = (s) => {
    const e = edits[s.studentId];
    return !!e && (String(e.marksObtained) !== String(s.marksObtained ?? '') || e.isAbsent !== !!s.isAbsent || e.remarks !== (s.remarks ?? '')
      || (split && (String(e.internalMarks) !== String(s.internalMarks ?? '') || String(e.externalMarks) !== String(s.externalMarks ?? ''))));
  };
  const changed = students.filter(isChanged);
  const badPart = (v, m) => v !== '' && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > m || Math.round(Number(v) * 2) !== Number(v) * 2);
  const bad = (e) => (split ? badPart(e.internalMarks, iMax) || (!e.isAbsent && badPart(e.externalMarks, eMax)) : badWhole(e));
  const badWhole = (e) => !e.isAbsent && e.marksObtained !== '' && (Number.isNaN(Number(e.marksObtained)) || Number(e.marksObtained) < 0 || Number(e.marksObtained) > max
    || Math.round(Number(e.marksObtained) * 2) !== Number(e.marksObtained) * 2);
  const invalid = students.filter((s) => edits[s.studentId] && bad(edits[s.studentId]));

  // live figures from what is on screen (saved or not)
  const st = useMemo(() => {
    const vals = students.map((s) => edits[s.studentId]).filter(Boolean);
    const absent = vals.filter((e) => e.isAbsent).length;
    const marks = vals.filter((e) => !e.isAbsent && e.marksObtained !== '' && !bad(e)).map((e) => Number(e.marksObtained));
    return {
      entered: absent + marks.length, absent, passed: marks.filter((m) => m >= pass).length, failed: marks.filter((m) => m < pass).length,
      avg: marks.length ? (marks.reduce((a, b) => a + b, 0) / marks.length).toFixed(1) : '—', high: marks.length ? Math.max(...marks) : '—',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, edits, pass, max]);

  const list = students.filter((s) => {
    const e = edits[s.studentId] ?? {};
    if (show === 'pending') return !e.isAbsent && e.marksObtained === '';
    if (show === 'fail') return !e.isAbsent && e.marksObtained !== '' && Number(e.marksObtained) < pass;
    if (show === 'absent') return e.isAbsent;
    return true;
  });

  async function save() {
    if (invalid.length) { setError(`Check the marks of roll ${invalid.map((s) => s.rollNo).join(', ')}: ${split ? `internal 0 to ${iMax}, external 0 to ${eMax}` : `0 to ${max}`}, in steps of 0.5.`); return; }
    setError(''); setNotice(''); setBusy(true);
    try {
      // MergeStudentMark reads this with OPENJSON, whose paths are case-sensitive
      const body = changed.map((s) => {
        const e = edits[s.studentId];
        return { StudentId: s.studentId, IsAbsent: e.isAbsent, MarksObtained: e.isAbsent || e.marksObtained === '' ? null : Number(e.marksObtained), Remarks: e.remarks,
          InternalMarks: !split || e.internalMarks === '' ? null : Number(e.internalMarks), ExternalMarks: !split || e.isAbsent || e.externalMarks === '' ? null : Number(e.externalMarks) };
      });
      const { data: res } = await api.put(`/marks/${id}`, body);
      setNotice(res.message);
      reload();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function submit() {
    if (changed.length && !(await confirm({ title: 'Unsaved changes', text: 'Some marks are not saved yet. Submit without them?', confirmText: 'Submit anyway', danger: true }))) return;
    const missing = students.length - students.filter((s) => s.hasMark).length;
    if (!changed.length && !(await confirm({ title: 'Submit marks for verification?',
      text: `${missing ? `${missing} student${missing > 1 ? 's have' : ' has'} no mark yet. ` : ''}After submitting, the marks are locked until a verifier returns them.`,
      confirmText: 'Submit', icon: 'question' }))) return;
    setError(''); setNotice('');
    try {
      const { data: res } = await api.post(`/marks/${id}/status`, { action: 'Submit' });
      setNotice(res.message);
      reload();
    } catch (err) { setError(errorText(err)); }
  }

  /** Enter / ↓ moves to the next student's marks box, ↑ to the previous one. */
  function onKey(ev) {
    if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(ev.key)) return;
    ev.preventDefault();
    const boxes = [...document.querySelectorAll(`.me-table input.me-mark[data-col="${ev.target.dataset.col}"]:not(:disabled)`)];
    const i = boxes.indexOf(ev.target);
    const next = boxes[i + (ev.key === 'ArrowUp' ? -1 : 1)];
    if (next) { next.focus(); next.select(); }
  }

  const pct = students.length ? Math.round((st.entered / students.length) * 100) : 0;

  return (
    <div className="me">
      <div className="page-head">
        <h2>Mark Entry</h2>
        <button type="button" className="sg-info" title="Steps and checks" aria-label="Steps and checks for mark entry" onClick={() => setHelp(true)}>i</button>
        <div className="spacer" />
        <PaperPicker papers={papers} id={id} select={select} empty={loading ? 'Loading…' : 'No test papers for you yet'} />
      </div>
      <Flash error={error} notice={notice} />
      {help && <MarkHelp paperId={id} onClose={() => setHelp(false)} />}

      {loading && <div className="card muted center" role="status">Loading…</div>}
      {paper && <PaperHero paper={paper} />}
      {blocked && <div className="mh-block" role="status"><span aria-hidden="true">🔒</span><div><b>{blocked}</b><span className="small">{blockedFix}</span></div><button type="button" className="btn small" onClick={() => setHelp(true)}>Show the steps</button></div>}

      {data && (
        <>
          <div className="hw-tiles me-tiles">
            <div className="hw-tile static" style={{ '--c': '#2457c5' }}>
              <b>{st.entered}<small>/{students.length}</small></b><span>Entered</span>
              <span className="hw-bar"><div style={{ width: `${pct}%` }} /></span>
            </div>
            <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{st.passed}</b><span>Passed</span></div>
            <div className="hw-tile static" style={{ '--c': '#c4372f' }}><b>{st.failed}</b><span>Below pass ({pass})</span></div>
            <div className="hw-tile static" style={{ '--c': '#64748b' }}><b>{st.absent}</b><span>Absent</span></div>
            <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{st.avg}</b><span>Class average</span></div>
            <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{st.high}</b><span>Highest</span></div>
          </div>

          <div className="card me-card">
            <div className="se-toolbar">
              <div className="hw-chips">
                {[['all', `All ${students.length}`], ['pending', `Not entered ${students.length - st.entered}`], ['fail', `Below pass ${st.failed}`], ['absent', `Absent ${st.absent}`]].map(([k, label]) => (
                  <button key={k} type="button" className={`chip ${show === k ? 'on' : ''}`} onClick={() => setShow(k)}>{label}</button>
                ))}
              </div>
              <div className="spacer" />
              {canEdit && <span className="muted small">Tip: press Enter or ↓ to move to the next student.</span>}
            </div>
            <div className="table-wrap">
              <table className="me-table">
                <thead><tr><th>Roll</th><th>Student</th><th>Attendance</th>{split && <><th>Internal / {iMax}</th><th>External / {eMax}</th></>}<th>{split ? 'Total' : 'Marks'} / {max}</th><th>Result</th><th>Remarks</th></tr></thead>
                <tbody>
                  {list.map((s) => {
                    const e = edits[s.studentId] ?? {};
                    const has = !e.isAbsent && e.marksObtained !== '' && !bad(e);
                    const m = Number(e.marksObtained);
                    const fail = has && m < pass;
                    const p = has && max ? Math.round((m / max) * 100) : null;
                    return (
                      <tr key={s.studentId} className={`${isChanged(s) ? 'row-highlight' : ''} ${e.isAbsent ? 'me-ab' : ''}`}>
                        <td className="me-roll">{s.rollNo}</td>
                        <td>
                          <div className="me-who"><span className={`se-av ${has ? '' : 'none'}`} style={{ '--sc': fail ? '#c4372f' : '#1f8a4c' }}>{initials(s.studentName)}</span>
                            <div><b>{s.studentName}</b><div className="muted small">{s.admissionNo}</div></div></div>
                        </td>
                        <td className="me-c-pa">
                          <div className="me-pa" role="group" aria-label={`Attendance of ${s.studentName}`}>
                            <button type="button" disabled={!canEdit} className={!e.isAbsent ? 'on p' : ''} onClick={() => setRow(s.studentId, 'isAbsent', false)}>Present</button>
                            <button type="button" disabled={!canEdit} className={e.isAbsent ? 'on a' : ''} onClick={() => setRow(s.studentId, 'isAbsent', true)}>Absent</button>
                          </div>
                        </td>
                        {split && [['internalMarks', iMax, 'Internal'], ['externalMarks', eMax, 'External']].map(([k, m, l]) => (
                          <td key={k} className="me-c-mark" data-l={`${l} / ${m}`}><input type="number" min={0} max={m} step={0.5} inputMode="decimal" data-col={k} aria-label={`${l} marks of ${s.studentName}`}
                            className={`me-mark ${badPart(e[k] ?? '', m) ? 'input-bad' : ''}`} disabled={!canEdit || (k === 'externalMarks' && e.isAbsent)} value={k === 'externalMarks' && e.isAbsent ? '' : e[k] ?? ''}
                            placeholder={k === 'externalMarks' && e.isAbsent ? 'AB' : '—'} onKeyDown={onKey} onFocus={(ev) => ev.target.select()} onChange={(ev) => setRow(s.studentId, k, ev.target.value)} />
                            {badPart(e[k] ?? '', m) && <div className="field-error small">0 – {m}</div>}</td>))}
                        <td className="me-c-mark" data-l={`${split ? 'Total' : 'Marks'} / ${max}`}>
                          <div className="me-mark-wrap">
                            {split ? <b className={`me-val ${fail ? 'bad' : ''}`}>{e.isAbsent ? 'AB' : e.marksObtained === '' ? '—' : e.marksObtained}</b> : <input data-col="m" type="number" min={0} max={max} step={0.5} inputMode="decimal" aria-label={`Marks of ${s.studentName}`}
                              className={`me-mark ${bad(e) ? 'input-bad' : fail ? 'me-fail' : ''}`}
                              disabled={!canEdit || e.isAbsent} value={e.isAbsent ? '' : e.marksObtained} placeholder={e.isAbsent ? 'AB' : '—'}
                              onKeyDown={onKey} onFocus={(ev) => ev.target.select()}
                              onChange={(ev) => setRow(s.studentId, 'marksObtained', ev.target.value)} />}
                            {p != null && <span className="me-pct"><span style={{ width: `${p}%`, background: fail ? '#c4372f' : '#1f8a4c' }} /></span>}
                          </div>
                          {!split && bad(e) && <div className="field-error small">0 – {max}, steps of 0.5</div>}
                        </td>
                        <td className="me-c-res">
                          {e.isAbsent ? <span className="status s-bad">AB</span>
                            : has ? <span className={`status ${fail ? 's-bad' : 's-ok'}`}>{p}% · {fail ? 'Fail' : 'Pass'}{!isChanged(s) && s.gradeName ? ` · ${s.gradeName}` : ''}</span>
                              : <span className="muted small">not entered</span>}
                        </td>
                        <td className="me-c-rem"><input maxLength={500} aria-label={`Remarks for ${s.studentName}`} disabled={!canEdit} value={e.remarks ?? ''} placeholder="Optional" onChange={(ev) => setRow(s.studentId, 'remarks', ev.target.value)} /></td>
                      </tr>
                    );
                  })}
                  {list.length === 0 && <tr><td colSpan={split ? 8 : 6} className="muted center">{students.length ? 'No students in this filter.' : 'No students sit this paper.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {canEdit && (
            <div className="se-savebar">
              <span>{changed.length ? <><b>{changed.length}</b> unsaved change{changed.length > 1 ? 's' : ''}</> : 'All marks saved'} · {st.entered} of {students.length} entered</span>
              <div className="spacer" />
              {changed.length > 0 && <button type="button" className="btn" disabled={busy} onClick={() => setEdits(Object.fromEntries(students.map((s) => [s.studentId, fresh(s)])))}>Undo</button>}
              <button type="button" className="btn primary" onClick={save} disabled={changed.length === 0 || busy}>{busy ? 'Saving…' : 'Save marks'}</button>
              <button type="button" className="btn" onClick={submit}>Submit for verification</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Mark Verification: check submitted marks, then Verify (lock) or Return them to the teacher with a reason. */
export function MarkVerify({ rights }) {
  const [status, setStatus] = useState('Submitted');
  const { papers, meta, data, error, setError, id, select, reload } = usePaper(status || null);
  const [remarks, setRemarks] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function act(action) {
    if (action === 'Return' && !remarks.trim()) { setError('Write what the teacher should correct before returning the marks.'); return; }
    if (action === 'Verify' && !(await confirm({ title: 'Verify and lock these marks?', text: 'They will be used in the grade card. Only a verifier can return them later.', confirmText: 'Verify & lock', icon: 'question' }))) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const { data: res } = await api.post(`/marks/${id}/status`, { action, remarks });
      setNotice(res.message);
      setRemarks('');
      reload();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  const paper = data?.paper;
  const students = data?.students ?? [];
  const canAct = rights.canEdit && meta.canVerify;
  const pass = paper ? Number(paper.passMarks) : 0;
  const max = paper ? Number(paper.maxMarks) : 0;
  const scored = students.filter((s) => !s.isAbsent && s.marksObtained != null);
  const st = {
    missing: students.filter((s) => !s.isAbsent && s.marksObtained == null).length,
    absent: students.filter((s) => s.isAbsent).length,
    passed: scored.filter((s) => Number(s.marksObtained) >= pass).length,
    failed: scored.filter((s) => Number(s.marksObtained) < pass).length,
    avg: scored.length ? (scored.reduce((a, s) => a + Number(s.marksObtained), 0) / scored.length).toFixed(1) : '—',
    high: scored.length ? Math.max(...scored.map((s) => Number(s.marksObtained))) : '—',
  };

  return (
    <div className="me">
      <div className="page-head">
        <h2>Mark Verification</h2>
        <div className="spacer" />
        <PaperPicker papers={papers} id={id} select={select} empty="No papers in this list" />
      </div>
      <div className="hw-toolbar">
        <div className="hw-chips">
          {[['Submitted', 'Waiting for verification'], ['Verified', 'Verified'], ['Open', 'With the teacher'], ['', 'All papers']].map(([k, label]) => (
            <button key={label} type="button" className={`chip ${status === k ? 'on' : ''}`} onClick={() => { setStatus(k); select(''); }}>
              {label}{status === k ? <span className="chip-n">{papers.length}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <Flash error={error} notice={notice} />
      {!paper && papers.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">✅</div><b>Nothing waiting here</b><span className="muted small">Papers appear when a teacher submits the marks.</span></div>}

      {paper && <PaperHero paper={paper} />}

      {data && (
        <div className="hw-tiles me-tiles">
          <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{students.length - st.missing}<small>/{students.length}</small></b><span>Marked</span></div>
          <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{st.passed}</b><span>Passed</span></div>
          <div className="hw-tile static" style={{ '--c': '#c4372f' }}><b>{st.failed}</b><span>Below pass ({pass})</span></div>
          <div className="hw-tile static" style={{ '--c': '#64748b' }}><b>{st.absent}</b><span>Absent</span></div>
          <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{st.avg}</b><span>Class average</span></div>
          <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{st.high}</b><span>Highest</span></div>
        </div>
      )}

      {paper && canAct && paper.markStatus !== 'Open' && (
        <div className="card mv-verify">
          {st.missing > 0 && <div className="alert error small">{st.missing} student{st.missing > 1 ? 's have' : ' has'} no mark and is not marked absent.</div>}
          <label>Remarks for the teacher (needed to return)
            <input maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Roll 4 marks look wrong" />
          </label>
          <div className="actions">
            {paper.markStatus === 'Submitted' && <button type="button" className="btn primary" disabled={busy} onClick={() => act('Verify')}>✓ Verify &amp; lock</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => act('Return')}>↩ Return to teacher</button>
          </div>
        </div>
      )}

      {data && (
        <div className="card me-card">
          <div className="table-wrap">
            <table className="me-table">
              <thead><tr><th>Roll</th><th>Student</th><th>Marks / {max}</th><th>Result</th><th>Grade</th><th>Remarks</th></tr></thead>
              <tbody>
                {students.map((s) => {
                  const has = !s.isAbsent && s.marksObtained != null;
                  const fail = has && Number(s.marksObtained) < pass;
                  const p = has && max ? Math.round((Number(s.marksObtained) / max) * 100) : null;
                  return (
                    <tr key={s.studentId} className={s.isAbsent ? 'me-ab' : ''}>
                      <td className="me-roll">{s.rollNo}</td>
                      <td><div className="me-who"><span className={`se-av ${has ? '' : 'none'}`} style={{ '--sc': fail ? '#c4372f' : '#1f8a4c' }}>{initials(s.studentName)}</span>
                        <div><b>{s.studentName}</b><div className="muted small">{s.admissionNo}</div></div></div></td>
                      <td>
                        {s.isAbsent ? <span className="status s-bad">Absent</span> : has ? (
                          <div className="me-mark-wrap"><b className={`me-val ${fail ? 'bad' : ''}`}>{Number(s.marksObtained)}</b>
                            <span className="me-pct"><span style={{ width: `${p}%`, background: fail ? '#c4372f' : '#1f8a4c' }} /></span>{s.internalMarks != null && <span className="muted small nowrap">Int {Number(s.internalMarks)} + Ext {Number(s.externalMarks)}</span>}</div>
                        ) : <span className="status s-warn">not entered</span>}
                      </td>
                      <td>{p != null && <span className={`status ${fail ? 's-bad' : 's-ok'}`}>{p}% · {fail ? 'Fail' : 'Pass'}</span>}</td>
                      <td>{s.gradeName && <span className={`status ${s.isPass ? 's-ok' : 's-bad'}`}>{s.gradeName}</span>}</td>
                      <td className="muted small">{s.remarks}</td>
                    </tr>
                  );
                })}
                {students.length === 0 && <tr><td colSpan={6} className="muted center">No students sit this paper.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
