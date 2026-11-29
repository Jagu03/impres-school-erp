import { useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import Drawer from './Drawer.jsx';
import { ScreenLinks } from './ScreenGuide.jsx';
import { fmtDate, fmtDateTime } from '../format.js';

function Step({ ok, n, title, children, screens, close }) {
  return (
    <li className={`mh-step ${ok ? 'ok' : 'bad'}`}>
      <span className="mh-n" aria-label={ok ? 'done' : 'needs attention'}>{ok ? '✓' : n}</span>
      <div><b>{title}</b><div className="small">{children}</div>{!ok && screens && <ScreenLinks codes={screens} onGo={close} />}</div>
    </li>
  );
}

/** Why a subject's marks can or cannot be entered: the chosen paper's checks in order, and every subject of the teacher. */
export default function MarkHelp({ paperId, onClose }) {
  const [c, setC] = useState(null);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    if (paperId) api.get(`/marks/${paperId}/checks`).then((r) => setC(r.data)).catch((e) => setError(errorText(e)));
    api.get('/marks/readiness').then((r) => setRows(r.data)).catch(() => setRows([]));
  }, [paperId]);
  const p = c?.paper;
  const list = (rows ?? []).filter((r) => !q.trim() || `${r.classSectionName} ${r.subjectName} ${r.teacherName}`.toLowerCase().includes(q.trim().toLowerCase()));
  const why = (r) => (r.openNow ? ['ok', `${r.openNow} paper(s) ready: choose it at the top`] : r.papers === 0 ? ['bad', 'No test date scheduled → ask for Test Date Scheduling']
    : r.upcoming ? ['warn', `Opens on the test date, ${fmtDate(r.nextDate)}`] : r.submitted ? ['warn', 'Submitted: waiting for Mark Verification'] : ['ok', 'All papers verified (locked)']);

  return (
    <Drawer wide kicker="Mark Entry" title={c ? (c.canEnter ? 'Ready: marks can be entered' : 'What is needed to enter marks') : 'Mark entry steps'} onClose={onClose} footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={onClose}>Close</button></>}>
      {error && <div className="alert error">{error}</div>}
      {p && <>
        <div className={`alert ${c.canEnter ? 'success' : 'info'}`}>{c.canEnter ? 'Everything is in place: marks can be entered for this paper.' : 'Marks cannot be entered yet. Follow the first step that is not ticked.'}</div>
        <p><b>{p.testName}{p.isRetest ? ' (Re-Test)' : ''}</b> · {p.classSectionName} · {p.subjectName}</p>
        <ol className="mh">
          <Step n={1} ok={c.canEdit} title="Your login may enter marks" screens={['SCREEN_RIGHTS']} close={onClose}>{c.canEdit ? 'Edit right on Mark Entry.' : 'No Edit right. Ask the administrator: Screen Rights → your name → Mark Entry → Edit.'}</Step>
          <Step n={2} ok={c.teacherOk && c.isMine} title="Teacher-Subject Allotment" screens={['TEACHER_SUBJECT']} close={onClose}>
            {!c.teacherOk ? `No teacher is allotted to ${p.subjectName} in ${p.classSectionName}. Office: Teacher-Subject Allotment → Add.` : c.isMine ? `Teacher: ${p.teacherName}.` : `This subject belongs to ${p.teacherName}. Only they (or the office) can enter it.`}</Step>
          <Step n={3} ok title="Test Date Scheduling: paper scheduled">Max {Number(p.maxMarks)}, pass {Number(p.passMarks)}{p.internalMax != null ? `; internal ${Number(p.internalMax)} + external ${Number(p.externalMax)}` : ''}.</Step>
          <Step n={4} ok={c.dateOk} title="The test date has come" screens={['TEST_SCHEDULE']} close={onClose}>{c.dateOk ? `Held on ${fmtDate(p.testDate)}.` : `The test is on ${fmtDate(p.testDate)}. Wait for that day; if the date is wrong, correct it in Test Date Scheduling.`}</Step>
          <Step n={5} ok={c.studentsOk} title="Students sit this paper" screens={p.isRetest ? ['MARK_VERIFY'] : ['STUDENT_ELECTIVE', 'STUDENT_RECORD']} close={onClose}>
            {c.studentsOk ? `${p.studentCount} student(s); ${p.marksEnteredCount} entered.` : 'No student: for an elective, record the students\' choice in Student Elective Subject Mapping; otherwise check the class has students admitted before the test date.'}</Step>
          <Step n={6} ok={c.statusOk} title="Verification: marks are open" screens={['MARK_VERIFY']} close={onClose}>
            {c.statusOk ? (p.verifyRemarks ? `Returned by the verifier: "${p.verifyRemarks}". Correct and submit again.` : 'Open.')
              : p.markStatus === 'Submitted' ? `Submitted by ${p.submittedByName ?? '—'} on ${fmtDateTime(p.submittedDateTime)}. Now with the verifier (Mark Verification). To correct them, ask the verifier to press "Return to teacher" with remarks.`
                : `Verified by ${p.verifiedByName ?? '—'} on ${fmtDateTime(p.verifiedDateTime)} and locked. To change them, the verifier opens Mark Verification → Verified → this paper → writes remarks → "Return to teacher". Not possible once a re-test is scheduled.`}</Step>
        </ol>
      </>}
      <div className="lp-sec">A subject is not in the list?</div>
      <p className="muted small">Every subject allotted {rows && rows.length && new Set(rows.map((r) => r.teacherName)).size === 1 ? 'to you' : 'to teachers'} this year and where it stands. If a class or subject is missing here, it has no Teacher-Subject Allotment.</p>
      {(rows ?? []).length > 8 && <input className="search" placeholder="Class, subject, teacher…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="mh-rows">
        {list.slice(0, 150).map((r) => { const [k, t] = why(r); return <li key={r.teacherSubjectAllotmentId} className={k}><b>{r.classSectionName} · {r.subjectName}</b><span className="muted small">{r.teacherName}</span><span className="small">{t}</span></li>; })}
        {rows && list.length === 0 && <li className="bad">No subject is allotted. Office: Teacher-Subject Allotment → Add.</li>}
      </ul>
    </Drawer>
  );
}
