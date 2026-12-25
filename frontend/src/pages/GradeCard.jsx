import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { fmtDate } from '../format.js';
import { Letterhead } from './SchoolProfile.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { GradeScaleTable } from './GradeScale.jsx';

const round = (n) => Math.round(n * 100) / 100;
const gradeFor = (pct, grades) => (pct == null ? null : grades.find((g) => pct >= g.minPercentage) ?? null);
const GRADE_TONE = (g) => {
  if (!g) return 'none';
  const k = g.toUpperCase();
  if (k.startsWith('A')) return 'a'; if (k.startsWith('B')) return 'b'; if (k.startsWith('C')) return 'c'; if (k.startsWith('D')) return 'd';
  return 'e';
};

/** Groups FetchGradeCard rows (student × subject) into one card per student with totals. */
function buildCards(rows, grades) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.studentId)) map.set(r.studentId, { ...r, subjects: [] });
    map.get(r.studentId).subjects.push(r);
  }
  return [...map.values()].map((c) => {
    const marked = c.subjects.filter((s) => s.finalMarks != null || s.isAbsent);
    const total = round(marked.reduce((a, s) => a + (s.finalMarks ?? 0), 0));
    const max = marked.reduce((a, s) => a + s.maxMarks, 0);
    const pct = max ? round((total * 100) / max) : null;
    const pending = c.subjects.length - marked.length;
    const failed = c.subjects.filter((s) => (s.finalMarks != null || s.isAbsent) && !s.isPass).length;
    const provisional = c.subjects.some((s) => s.markStatus !== 'Verified');
    return { ...c, total, max, pct, grade: gradeFor(pct, grades), pending, failed, provisional,
      result: pending ? 'Pending' : failed ? 'Fail' : 'Pass' };
  });
}

function GradeChip({ name }) {
  return name ? <span className={`grade-chip g-${GRADE_TONE(name)}`}>{name}</span> : <span className="muted">—</span>;
}

/** One printable grade card (A4 portrait). */
function Card({ c, profile, rank, rankOf, grades, isStudent }) {
  const initials = c.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <article className="grade-card-v2">
      <Letterhead profile={profile} title="GRADE CARD" subtitle={`${c.testName} · ${c.yearName}`} />

      <section className="gc2-student">
        <AuthImg url={photoUrl('student', c.studentId, c.photoPath)} alt={c.studentName} className="gc2-photo"
          fallback={<span className={`gc2-avatar ${c.gender === 'Female' ? 'f' : 'm'}`} aria-hidden="true">{initials}</span>} />
        <dl>
          <div className="wide"><dt>Student name</dt><dd className="gc2-name">{c.studentName}</dd></div>
          <div><dt>Class</dt><dd>{c.classSectionName}</dd></div>
          <div><dt>Roll no</dt><dd>{c.rollNo ?? '—'}</dd></div>
          <div><dt>Admission no</dt><dd>{c.admissionNo}</dd></div>
          <div><dt>Date of birth</dt><dd>{fmtDate(c.dob) || '—'}</dd></div>
          {c.fatherName && <div><dt>Father</dt><dd>{c.fatherName}</dd></div>}
          {c.motherName && <div><dt>Mother</dt><dd>{c.motherName}</dd></div>}
        </dl>
      </section>

      <table className="gc2-marks">
        <thead>
          <tr><th className="num">#</th><th>Subject</th><th className="right">Max</th><th className="right">Pass</th><th className="right">Marks</th><th className="right">%</th><th className="center">Grade</th><th className="center">Result</th></tr>
        </thead>
        <tbody>
          {c.subjects.map((s, i) => {
            const pending = s.finalMarks == null && !s.isAbsent;
            return (
              <tr key={s.testScheduleId} className={!pending && !s.isPass ? 'fail' : ''}>
                <td className="num">{i + 1}</td>
                <td><b>{s.subjectName}</b></td>
                <td className="right">{s.maxMarks}</td>
                <td className="right muted">{s.passMarks}</td>
                <td className="right gc2-score">
                  {s.finalMarks ?? (s.isAbsent ? <span className="ab">AB</span> : '—')}
                  {s.internalMarks != null && s.externalMarks != null && <div className="muted small">Int {Number(s.internalMarks)}/{Number(s.internalMax)} · Ext {Number(s.externalMarks)}/{Number(s.externalMax)}</div>}
                  {s.retestMarks != null && <div className="muted small">re-test · was {s.originalMarks ?? 'AB'}</div>}
                  {s.fromPreviousSchool && <div className="muted small" title={c.previousSchoolName ?? ''}>previous school{s.previousMarks != null ? ` · ${s.previousMarks}/${s.previousMaxMarks}` : ''}</div>}
                </td>
                <td className="right">{s.percentage ?? ''}</td>
                <td className="center"><GradeChip name={s.gradeName} /></td>
                <td className="center">{pending ? <span className="res pending">Pending</span> : s.isPass ? <span className="res pass">Pass</span> : <span className="res fail">Fail</span>}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><td /><td>Total</td><td className="right">{c.max}</td><td /><td className="right gc2-score">{c.total}</td><td className="right">{c.pct ?? ''}</td>
            <td className="center"><GradeChip name={c.grade?.gradeName} /></td><td className="center">{c.result}</td></tr>
        </tfoot>
      </table>

      <section className="gc2-summary">
        <div className="gc2-tile"><span>Total</span><b>{c.total}<small> / {c.max}</small></b></div>
        <div className="gc2-tile"><span>Percentage</span><b>{c.pct ?? '—'}{c.pct != null && <small>%</small>}</b></div>
        <div className="gc2-tile"><span>Overall grade</span><b><GradeChip name={c.grade?.gradeName} /></b><small>{c.grade?.gradePoint != null ? `GP ${Number(c.grade.gradePoint).toFixed(1)} · ` : ''}{c.grade?.description}</small></div>
        {!isStudent && rank ? <div className="gc2-tile"><span>Class rank</span><b>{rank}<small> of {rankOf}</small></b></div> : null}
        <div className="gc2-tile"><span>Attendance</span><b>{c.attendancePercent ?? '—'}{c.attendancePercent != null && <small>%</small>}</b>
          {c.daysMarked ? <small>{c.presentDays} of {c.daysMarked} days</small> : null}</div>
        <div className={`gc2-tile result ${c.result.toLowerCase()}`}><span>Result</span><b>{c.result}</b></div>
      </section>

      {c.provisional && <div className="gc2-note">Provisional — some marks are not verified yet.</div>}
      {c.previousSchoolName && (
        <div className="gc2-note info">Joined on {fmtDate(c.admissionDate)} from {c.previousSchoolName}. Marks of papers written before joining and the
          attendance there are taken from the previous school.</div>
      )}

      {grades.length > 0 && (
        <div className="gc2-scale-table">
          <b>Grading scale</b>
          <GradeScaleTable grades={grades} compact />
        </div>
      )}

      <footer className="gc2-sign">
        <div><span />Class teacher</div>
        <div><span />{profile.principalName ? <>{profile.principalName}<br />Principal</> : 'Principal'}</div>
        <div><span />Parent / guardian</div>
      </footer>
      <div className="gc2-issued">Issued on {fmtDate(new Date())}</div>
    </article>
  );
}

/** Grade Card Generation: staff pick a test + class-section; a student sees their own card. */
export default function GradeCard() {
  const { session, rights } = useAuth();
  const isStudent = session.user.role === 'Student';
  const profile = useSchoolProfile();
  const [tests, setTests] = useState([]);
  const [grades, setGrades] = useState([]);
  const [testId, setTestId] = useState('');
  const [csa, setCsa] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(null);     // studentId of the card shown, or 'all'
  const [error, setError] = useState('');
  const lookups = useLookups(isStudent ? [] : ['class-sections']);

  useEffect(() => {
    api.get('/grade-card/tests').then((r) => { setTests(r.data); if (r.data.length) setTestId(String(r.data[0].testId)); })
      .catch((e) => setError(errorText(e)));
    api.get('/grade-card/grades').then((r) => setGrades(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    setRows([]); setOpen(null); setError('');
    if (!testId || (!isStudent && !csa)) return;
    api.get('/grade-card', { params: { testId, classSectionAllotmentId: csa || undefined } })
      .then((r) => { setRows(r.data); if (isStudent) setOpen('all'); })
      .catch((e) => setError(errorText(e)));
  }, [testId, csa, isStudent]);

  const cards = useMemo(() => buildCards(rows, grades), [rows, grades]);
  const ranked = useMemo(() => {
    const done = cards.filter((c) => c.pct != null && !c.pending).sort((a, b) => b.pct - a.pct);
    return new Map(done.map((c, i) => [c.studentId, i + 1]));
  }, [cards]);
  const shown = open === 'all' ? cards : cards.filter((c) => c.studentId === open);
  const letterhead = { schoolName: session.school.schoolName, ...(profile ?? {}) };

  return (
    <div>
      <div className="page-head no-print">
        <h2>Grade Card</h2>
      </div>
      <p className="muted small no-print">{isStudent ? 'Your marks, grade and result for each test.' : 'Pick a test and a class to see and print the grade cards.'}</p>
      <div className="page-head no-print">
        <label className="hostel-filter">Test<select value={testId} onChange={(e) => setTestId(e.target.value)}>
          {tests.length === 0 && <option value="">No tests yet</option>}
          {tests.map((t) => <option key={t.testId} value={t.testId}>{t.testDisplayName}</option>)}
        </select></label>
        {!isStudent && (
          <label className="hostel-filter">Class<select value={csa} onChange={(e) => setCsa(e.target.value)}>
            <option value="">— Class-section —</option>
            {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></label>
        )}
        <div className="spacer" />
        {!isStudent && cards.length > 0 && <button className="btn" onClick={() => setOpen(open === 'all' ? null : 'all')}>{open === 'all' ? 'Hide cards' : 'Show all cards'}</button>}
        {shown.length > 0 && <button className="btn primary" onClick={() => window.print()}>Print</button>}
      </div>
      <Flash error={error} />
      {!isStudent && profile && !profile.logoData && rights('SCHOOL_PROFILE') && (
        <div className="alert info no-print">Add your school logo and address in <Link to="/app/school_profile">School Profile &amp; Logo</Link> — they print on every grade card.</div>
      )}
      {!isStudent && !csa && <div className="card mp-empty no-print"><div className="mp-empty-ico" aria-hidden="true">🎓</div><b>Pick a class to start</b><span className="muted small">Every student's marks, rank and result show here, with a card to print for each one.</span></div>}
      {testId && (isStudent || csa) && rows.length === 0 && !error && (
        <div className="card mp-empty"><div className="mp-empty-ico" aria-hidden="true">📑</div><b>No marks for this test yet{isStudent ? '' : ' in this class'}</b></div>
      )}

      {!isStudent && cards.length > 0 && (
        <div className="card table-wrap no-print">
          <table>
            <thead><tr><th>Rank</th><th>Roll</th><th>Student</th><th>Total</th><th>%</th><th>Grade</th><th>Attendance</th><th>Result</th><th /></tr></thead>
            <tbody>
              {cards.map((c) => (
                <tr key={c.studentId} className={open === c.studentId ? 'row-highlight' : ''}>
                  <td>{ranked.get(c.studentId) ? <span className={`rank-badge r${ranked.get(c.studentId)}`}>{ranked.get(c.studentId)}</span> : '—'}</td>
                  <td>{c.rollNo}</td>
                  <td>{c.studentName}<div className="muted small">{c.admissionNo}</div></td>
                  <td>{c.total} / {c.max}</td>
                  <td>{c.pct ?? ''}</td>
                  <td><GradeChip name={c.grade?.gradeName} /></td>
                  <td>{c.attendancePercent != null ? `${c.attendancePercent}%` : '—'}</td>
                  <td>
                    <span className={`status ${c.result === 'Pass' ? 's-ok' : c.result === 'Fail' ? 's-bad' : ''}`}>{c.result}</span>
                    {c.provisional && <div className="muted small">provisional</div>}
                  </td>
                  <td className="right"><button className="btn small" onClick={() => setOpen(c.studentId)}>View card</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="gc2-list">
        {shown.map((c) => (
          <Card key={c.studentId} c={c} profile={letterhead} rank={ranked.get(c.studentId)} rankOf={ranked.size} grades={grades} isStudent={isStudent} />
        ))}
      </div>
    </div>
  );
}
