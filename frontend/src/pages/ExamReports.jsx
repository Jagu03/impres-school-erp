import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { Letterhead } from './SchoolProfile.jsx';
import { fmtDate } from '../format.js';
import {
  achievers, centumExcel, centums, markSheet, markSheetExcel, markSheetPdf, rankList, rankListExcel, rankListPdf, reportCardExcel, reportCardPdf, reportCards,
  subjectListExcel, subjectListPdf, subjectMarkList, subjectsOf,
} from '../components/examReports.js';
import { drawBanners, saveBannerPdf, saveBannerPngs } from '../components/examBanner.js';

/*
 * Exam Reports (backend: Controllers/ExamReportControllers.cs; figures and files: components/examReports.js).
 *   Subject Mark List   - one subject of a class: every student's marks, %, grade, rank and result, with class figures
 *   Student Report Card - one student, all subjects: logo, exam, name, roll no, photo, max / min marks, marks, grade,
 *                         total, percentage, overall grade, rank and result
 *   Class Mark Sheet    - every student × every subject, total, %, grade, rank
 * Each report previews as an A4 page and can be printed or downloaded as PDF or Excel.
 */

const REPORTS = [
  ['subject', '📘', 'Subject Mark List', 'One subject of a class: marks, grade and result of every student'],
  ['student', '🎓', 'Student Report Card', 'One student, all subjects, with photo, total and percentage'],
  ['sheet', '📊', 'Class Mark Sheet', 'Every student and subject of a class on one sheet, with rank'],
  ['rank', '🏅', 'Rank List', 'Rank 1, 2, 3 … of a class with marks obtained / maximum'],
  ['banner', '🏆', 'Achievers Banner', 'Students above a mark you set, as a poster for the notice board and social media'],
  ['centum', '💯', 'Centum Achievers', 'Students with full marks (100/100) in any subject'],
];
const WHOLE = ['rank', 'banner', 'centum'];   // reports that can cover every section of the class
const MEDAL = { 1: ['🥇', '#f59e0b'], 2: ['🥈', '#94a3b8'], 3: ['🥉', '#c2410c'] };

/** Rank list preview: a podium for the top three, then the full table. */
function RankList({ data, test, title, profile, top }) {
  const list = top ? data.ranked.filter((c) => c.classRank <= top) : data.ranked;
  const podium = [2, 1, 3].map((r) => data.ranked.find((c) => c.classRank === r)).filter(Boolean);
  return (
    <article className="xr-paper">
      <Letterhead profile={profile} title="RANK LIST" subtitle={`${test.testName} · ${title}`} />
      {podium.length > 0 && (
        <section className="xr-podium">
          {podium.map((c) => (
            <div key={c.student.studentId} className={`xr-pod p${c.classRank}`}>
              <span className="xr-pod-medal" aria-hidden="true">{MEDAL[c.classRank][0]}</span>
              <AuthImg url={photoUrl('student', c.student.studentId, c.student.photoPath)} alt="" className="xr-pod-photo"
                fallback={<span className={`xr-pod-photo xr-noph ${c.student.gender === 'Female' ? 'f' : 'm'}`}>{c.student.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>} />
              <b>{c.student.studentName}</b><small>{c.student.classSectionName}</small>
              <span className="xr-pod-score">{c.total}<small>/{c.max}</small></span>
              <div className="xr-pod-step">Rank {c.classRank}</div>
            </div>
          ))}
        </section>
      )}
      <table className="xr-table">
        <thead><tr><th className="c">Rank</th><th>Student name</th><th>Class / section</th><th className="c">Roll</th><th className="r">Marks obtained</th><th className="r">Maximum</th><th className="r">%</th><th className="c">Grade</th><th className="c">Result</th></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.student.studentId} className={c.classRank <= 3 ? `top${c.classRank}` : ''}>
              <td className="c"><span className={`rank-badge r${c.classRank}`}>{c.classRank}</span></td><td><b>{c.student.studentName}</b></td><td>{c.student.classSectionName}</td>
              <td className="c">{c.student.rollNo ?? ''}</td><td className="r xr-mark">{c.total}</td><td className="r">{c.max}</td><td className="r">{c.pct}%</td>
              <td className="c"><Grade g={c.grade?.gradeName} /></td><td className="c"><Res s={c.result} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!top && data.unranked.length > 0 && <div className="gc2-note">Not ranked yet (marks pending): {data.unranked.map((c) => c.student.studentName).join(', ')}</div>}
      <Signs labels={['Class teacher', 'Examination in-charge', 'Principal']} />
    </article>
  );
}

/** Banner preview: the poster images exactly as they download. */
function Banners({ images, busy, empty }) {
  if (busy) return <div className="card muted center">Drawing the banner…</div>;
  if (!images.length) return <div className="card mp-empty"><div className="mp-empty-ico">🏆</div><b>{empty}</b></div>;
  return <div className="xr-banners">{images.map((src, i) => <img key={i} src={src} alt={`Banner ${i + 1}`} />)}</div>;
}
const tone = (g) => { const k = String(g ?? '').toUpperCase(); return !k ? 'none' : k.startsWith('A') ? 'a' : k.startsWith('B') ? 'b' : k.startsWith('C') ? 'c' : k.startsWith('D') ? 'd' : 'e'; };
const Grade = ({ g }) => (g ? <span className={`grade-chip g-${tone(g)}`}>{g}</span> : <span className="muted">—</span>);
const Res = ({ s }) => <span className={`res ${String(s).toLowerCase()}`}>{s}</span>;

/** A data URL of a student's photo (signed-in request), for the PDF / Excel. */
const photoCache = new Map();   // url -> Promise<data URL | null> (banners redraw when the threshold changes)
function photoData(card) {
  const url = photoUrl('student', card.student.studentId, card.student.photoPath);
  if (!url) return Promise.resolve(null);
  if (!photoCache.has(url)) {
    photoCache.set(url, api.get(url, { responseType: 'blob' })
      .then(({ data }) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(data); }))
      .catch(() => { photoCache.delete(url); return null; }));
  }
  return photoCache.get(url);
}

function Meta({ items }) {
  return <dl className="xr-meta">{items.filter(Boolean).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v ?? '—'}</dd></div>)}</dl>;
}
function Signs({ labels }) {
  return <footer className="xr-signs">{labels.map((l) => <div key={l}><span />{l}</div>)}</footer>;
}

function SubjectList({ data, test, cls, profile }) {
  const { subject, list, stats } = data;
  return (
    <article className="xr-paper">
      <Letterhead profile={profile} title={`${subject.subjectName.toUpperCase()} - MARK LIST`} subtitle={`${test.testName} · ${list[0]?.yearName ?? ''}`} />
      <Meta items={[['Exam', test.testName], ['Class', cls], ['Subject', subject.subjectName], ['Maximum marks', subject.maxMarks], ['Minimum (pass) marks', subject.passMarks], ['Students', stats.students]]} />
      <table className="xr-table">
        <thead><tr><th className="c">S.No</th><th className="c">Roll</th><th>Student name</th><th>Admission no</th><th className="r">Max</th><th className="r">Min</th><th className="r">Marks</th><th className="r">%</th><th className="c">Grade</th><th className="c">Rank</th><th className="c">Result</th></tr></thead>
        <tbody>
          {list.map((s, i) => (
            <tr key={s.studentId} className={s.status === 'Fail' ? 'fail' : ''}>
              <td className="c">{i + 1}</td><td className="c">{s.rollNo ?? ''}</td><td><b>{s.studentName}</b></td><td className="muted">{s.admissionNo}</td>
              <td className="r">{s.maxMarks}</td><td className="r muted">{s.passMarks}</td>
              <td className="r xr-mark">{s.mark ?? (s.isAbsent ? <span className="ab">AB</span> : '—')}</td><td className="r">{s.pct ?? ''}</td>
              <td className="c"><Grade g={s.grade} /></td><td className="c">{s.rank ?? ''}</td><td className="c"><Res s={s.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="xr-stats">
        {[['Appeared', `${stats.appeared} / ${stats.students}`], ['Absent', stats.absent], ['Passed', stats.pass], ['Failed', stats.fail], ['Pass %', stats.passPct != null ? `${stats.passPct}%` : '—'],
          ['Class average', stats.average ?? '—'], ['Highest', stats.highest ? `${stats.highest.mark}` : '—', stats.highest?.name], ['Lowest', stats.lowest ? `${stats.lowest.mark}` : '—', stats.lowest?.name]].map(([l, v, sub]) => (
          <div key={l}><span>{l}</span><b>{v}</b>{sub && <small>{sub}</small>}</div>
        ))}
      </section>
      {Object.keys(stats.grades).length > 0 && <div className="xr-dist"><b>Grade distribution:</b> {Object.entries(stats.grades).map(([g, n]) => <span key={g}><Grade g={g} /> {n}</span>)}</div>}
      {stats.provisional && <div className="gc2-note">Provisional — some marks are not verified yet.</div>}
      <Signs labels={['Subject teacher', 'Class teacher', 'Principal']} />
    </article>
  );
}

function StudentCard({ card, test, profile, grades, showRank }) {
  const st = card.student;
  const initials = st.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <article className="xr-paper">
      <Letterhead profile={profile} title="STUDENT REPORT CARD" subtitle={`${test.testName} · ${st.yearName}`} />
      <section className="xr-student">
        <div>
          <h3>{st.studentName}</h3>
          <dl className="xr-meta inline">
            {[['Class', st.classSectionName], ['Roll no', st.rollNo ?? '—'], ['Admission no', st.admissionNo], ['Date of birth', fmtDate(st.dob) || '—'],
              ['Attendance', st.attendancePercent != null ? `${st.attendancePercent}%` : '—'], showRank && ['Class rank', card.rank ? `${card.rank} of ${card.rankOf}` : '—']].filter(Boolean)
              .map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
        <AuthImg url={photoUrl('student', st.studentId, st.photoPath)} alt={st.studentName} className="xr-photo"
          fallback={<span className={`xr-photo xr-noph ${st.gender === 'Female' ? 'f' : 'm'}`} aria-hidden="true">{initials}</span>} />
      </section>
      <table className="xr-table">
        <thead><tr><th className="c">#</th><th>Subject</th><th className="r">Max marks</th><th className="r">Min marks</th><th className="r">Marks obtained</th><th className="r">%</th><th className="c">Grade</th><th className="c">Result</th></tr></thead>
        <tbody>
          {card.subjects.map((s, i) => (
            <tr key={s.subjectId} className={s.status === 'Fail' ? 'fail' : ''}>
              <td className="c">{i + 1}</td><td><b>{s.subjectName}</b></td><td className="r">{s.maxMarks}</td><td className="r muted">{s.passMarks}</td>
              <td className="r xr-mark">{s.text === 'AB' ? <span className="ab">AB</span> : s.text}</td><td className="r">{s.pct ?? ''}</td>
              <td className="c"><Grade g={s.grade} /></td><td className="c">{s.missing ? '—' : <Res s={s.status} />}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td /><td>Total</td><td className="r">{card.max}</td><td /><td className="r xr-mark">{card.total}</td><td className="r">{card.pct ?? ''}</td><td className="c"><Grade g={card.grade?.gradeName} /></td><td className="c"><Res s={card.result} /></td></tr></tfoot>
      </table>
      <section className="xr-tiles">
        <div><span>Total marks</span><b>{card.total}<small> / {card.max}</small></b></div>
        <div><span>Overall percentage</span><b>{card.pct ?? '—'}{card.pct != null && <small>%</small>}</b></div>
        <div><span>Overall grade</span><b><Grade g={card.grade?.gradeName} /></b><small>{card.grade?.description ?? ''}</small></div>
        <div className={`res-tile ${card.result.toLowerCase()}`}><span>Result</span><b>{card.result}</b></div>
      </section>
      {grades.length > 0 && <div className="xr-scale"><b>Grading scale:</b> {[...grades].sort((a, b) => b.minPercentage - a.minPercentage).map((g) => <span key={g.gradeId}><Grade g={g.gradeName} /> {Number(g.minPercentage)}–{Number(g.maxPercentage)}%</span>)}</div>}
      {card.provisional && <div className="gc2-note">Provisional — some marks are not verified yet.</div>}
      <Signs labels={['Class teacher', profile.principalName ? `${profile.principalName} (Principal)` : 'Principal', 'Parent / guardian']} />
    </article>
  );
}

function MarkSheet({ sheet, test, cls, profile }) {
  const { subjects, cards } = sheet;
  return (
    <article className="xr-paper wide">
      <Letterhead profile={profile} title="CLASS MARK SHEET" subtitle={`${test.testName} · ${cls}`} />
      <div className="table-wrap">
        <table className="xr-table sheet">
          <thead><tr><th className="c">Roll</th><th>Student name</th>{subjects.map((s) => <th key={s.subjectId} className="c">{s.subjectName}<small>({s.maxMarks})</small></th>)}<th className="c">Total</th><th className="c">%</th><th className="c">Grade</th><th className="c">Rank</th><th className="c">Result</th></tr></thead>
          <tbody>
            {cards.map((c) => (
              <tr key={c.student.studentId}>
                <td className="c">{c.student.rollNo ?? ''}</td><td><b>{c.student.studentName}</b></td>
                {c.subjects.map((s) => <td key={s.subjectId} className={`c ${s.status === 'Fail' ? 'bad' : ''}`}>{s.text}</td>)}
                <td className="c xr-mark">{c.total}<small>/{c.max}</small></td><td className="c">{c.pct ?? ''}</td><td className="c"><Grade g={c.grade?.gradeName} /></td>
                <td className="c">{c.rank ? <span className={`rank-badge r${c.rank}`}>{c.rank}</span> : ''}</td><td className="c"><Res s={c.result} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Signs labels={['Class teacher', 'Examination in-charge', 'Principal']} />
    </article>
  );
}

export default function ExamReports() {
  const { session, rights } = useAuth();
  const profile = useSchoolProfile();
  const letterhead = useMemo(() => ({ schoolName: session.school.schoolName, ...(profile ?? {}) }), [session, profile]);
  const lookups = useLookups(['class-sections']);
  const [kind, setKind] = useState('subject');
  const [tests, setTests] = useState([]);
  const [grades, setGrades] = useState([]);
  const [testId, setTestId] = useState('');
  const [csa, setCsa] = useState('');
  const [rows, setRows] = useState(null);
  const [subjectId, setSubjectId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [showRank, setShowRank] = useState(true);
  const [whole, setWhole] = useState(true);          // rank / banner / centum: every section of the class
  const [top, setTop] = useState('');                // rank list: only the top N
  const [by, setBy] = useState('marks');             // banner threshold in marks or percent
  const [threshold, setThreshold] = useState('');
  const [images, setImages] = useState([]);          // banner / centum posters (data URLs)
  const [drawing, setDrawing] = useState(false);
  const canvases = useRef([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/exam-reports/tests').then((r) => { setTests(r.data); if (r.data.length) setTestId(String(r.data[0].testId)); }).catch((e) => setError(errorText(e)));
    api.get('/exam-reports/grades').then((r) => setGrades(r.data)).catch(() => {});
  }, []);
  useEffect(() => { if (!csa && lookups['class-sections']?.length) setCsa(String(lookups['class-sections'][0].id)); }, [lookups, csa]);
  const wholeClass = WHOLE.includes(kind) && whole;
  useEffect(() => {
    setRows(null); setError('');
    if (!testId || !csa) return;
    api.get('/exam-reports/marks', { params: { testId, classSectionAllotmentId: csa, wholeClass } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [testId, csa, wholeClass]);

  const subjects = useMemo(() => subjectsOf(rows ?? []), [rows]);
  const cards = useMemo(() => reportCards(rows ?? [], grades), [rows, grades]);
  useEffect(() => { if (subjects.length && !subjects.some((s) => String(s.subjectId) === subjectId)) setSubjectId(String(subjects[0].subjectId)); }, [subjects, subjectId]);
  useEffect(() => { if (cards.length && !cards.some((c) => String(c.student.studentId) === studentId)) setStudentId(String(cards[0].student.studentId)); }, [cards, studentId]);

  const test = tests.find((t) => String(t.testId) === testId);
  const cls = (lookups['class-sections'] ?? []).find((o) => String(o.id) === csa)?.name ?? rows?.[0]?.classSectionName ?? '';
  const list = useMemo(() => (subjectId && rows?.length ? subjectMarkList(rows, subjectId, grades) : null), [rows, subjectId, grades]);
  const card = cards.find((c) => String(c.student.studentId) === studentId);
  const sheet = useMemo(() => markSheet(rows ?? [], grades), [rows, grades]);
  // "Class 1" for the whole class, else the class-section
  const scopeTitle = wholeClass ? (cls.split(' - ')[0] || cls) + (/\(([^)]+)\)$/.test(cls) ? ` (${cls.match(/\(([^)]+)\)$/)[1]})` : '') + ' - all sections' : cls;
  const ranks = useMemo(() => rankList(rows ?? [], grades), [rows, grades]);
  const maxTotal = ranks.ranked[0]?.max ?? cards[0]?.max ?? 0;
  // a new exam or class starts again at 80% of its maximum
  useEffect(() => { setThreshold(''); }, [testId, csa, wholeClass]);
  useEffect(() => { if (maxTotal && threshold === '') setThreshold(String(by === 'percent' ? 80 : Math.round(maxTotal * 0.8))); }, [maxTotal, threshold, by]);
  const winners = useMemo(() => (kind === 'banner' ? achievers(rows ?? [], grades, { by, value: threshold || 0 }) : kind === 'centum' ? centums(rows ?? [], grades) : []), [kind, rows, grades, by, threshold]);
  const ready = !!test && !!rows?.length && (kind === 'subject' ? !!list?.subject : kind === 'student' ? !!card : kind === 'banner' || kind === 'centum' ? winners.length > 0 : true);

  // banners: draw the posters (with photos) whenever the list changes
  useEffect(() => {
    if (!['banner', 'centum'].includes(kind) || !test || !winners.length) { setImages([]); canvases.current = []; return undefined; }
    let live = true;
    setDrawing(true);
    (async () => {
      const people = await Promise.all(winners.map(async (c) => ({
        name: c.student.studentName, cls: c.student.classSectionName, gender: c.student.gender, photo: await photoData(c),
        badge: kind === 'centum' ? '💯' : String(c.classRank), badgeColor: kind === 'centum' ? '#f59e0b' : MEDAL[c.classRank]?.[1] ?? '#60a5fa',
        score: kind === 'centum' ? `${c.full.length} centum${c.full.length > 1 ? 's' : ''}` : `${c.total} / ${c.max}`,
        scoreNote: kind === 'centum' ? c.full.map((s) => s.subjectName).join(' · ') : `${c.pct}%${c.grade ? ` · Grade ${c.grade.gradeName}` : ''}`,
        subjects: c.subjects.filter((s) => !s.missing).map((s) => ({ name: s.subjectName, mark: s.text, full: s.mark != null && s.mark >= s.maxMarks })),
      })));
      const made = await drawBanners({
        theme: kind === 'centum' ? 'centum' : 'achievers', people, letterhead,
        heading: kind === 'centum' ? 'CENTUM ACHIEVERS' : 'CONGRATULATIONS',
        sub: kind === 'centum' ? `${test.testName} · ${scopeTitle} · Full marks` : `${test.testName} · ${scopeTitle} · ${by === 'percent' ? `${threshold}% and above` : `${threshold} / ${maxTotal} marks and above`}`,
        footer: kind === 'centum' ? 'Perfect scores! We are proud of you.' : 'Well done! We are proud of you.',
      });
      if (!live) return;
      canvases.current = made; setImages(made.map((c) => c.toDataURL('image/png')));
    })().catch((e) => live && setError(errorText(e))).finally(() => live && setDrawing(false));
    return () => { live = false; };
  }, [kind, winners, test, letterhead, scopeTitle, by, threshold, maxTotal]);

  async function download(format) {
    setBusy(format);
    try {
      const base = `${scopeTitle} ${kind === 'centum' ? 'centum achievers' : 'achievers'} - ${test.testName}`.replace(/[\\/:*?"<>|]+/g, '-');
      if (kind === 'subject') await (format === 'pdf' ? subjectListPdf : subjectListExcel)({ data: list, test, cls, letterhead });
      else if (kind === 'student') { const photo = await photoData(card); await (format === 'pdf' ? reportCardPdf : reportCardExcel)({ card, test, letterhead, photo, grades, showRank }); }
      else if (kind === 'sheet') await (format === 'pdf' ? markSheetPdf : markSheetExcel)({ sheet, test, cls, letterhead });
      else if (kind === 'rank') await (format === 'pdf' ? rankListPdf : rankListExcel)({ data: ranks, test, title: scopeTitle, letterhead, top: Number(top) || 0 });
      else if (format === 'png') await saveBannerPngs(canvases.current, base);
      else if (format === 'pdf') await saveBannerPdf(canvases.current, base);
      else if (kind === 'centum') await centumExcel({ list: winners, test, title: scopeTitle, letterhead });
      else await rankListExcel({ data: { ranked: winners, unranked: [], subjects: ranks.subjects }, test, title: `${scopeTitle} achievers`, letterhead });
    } catch (e) { warn(errorText(e), 'Could not create the file'); } finally { setBusy(''); }
  }

  return (
    <div className="xr">
      <div className="page-head no-print"><h2>📑 Exam Reports</h2><div className="spacer" />
        <span className="muted small">The same marks as the Grade Card: re-tests, absent and previous-school marks included.</span></div>
      <div className="xr-kinds no-print">
        {REPORTS.map(([k, ico, label, text]) => (
          <button key={k} type="button" className={`xr-kind ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)} aria-pressed={kind === k}>
            <span aria-hidden="true">{ico}</span><b>{label}</b><small>{text}</small>
          </button>
        ))}
      </div>
      <div className="card xr-bar no-print">
        <label>Exam<select value={testId} onChange={(e) => setTestId(e.target.value)}>
          {tests.length === 0 && <option value="">No exams yet</option>}
          {tests.map((t) => <option key={t.testId} value={t.testId}>{t.testDisplayName ?? t.testName}</option>)}
        </select></label>
        <label>Class<select value={csa} onChange={(e) => setCsa(e.target.value)}>
          {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select></label>
        {kind === 'subject' && <label>Subject<select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={!subjects.length}>
          {!subjects.length && <option value="">—</option>}
          {subjects.map((s) => <option key={s.subjectId} value={s.subjectId}>{s.subjectName}</option>)}
        </select></label>}
        {kind === 'student' && <label>Student<select value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={!cards.length}>
          {!cards.length && <option value="">—</option>}
          {cards.map((c) => <option key={c.student.studentId} value={c.student.studentId}>{c.student.rollNo ? `${c.student.rollNo}. ` : ''}{c.student.studentName}</option>)}
        </select></label>}
        {kind === 'student' && <label className="check"><input type="checkbox" checked={showRank} onChange={(e) => setShowRank(e.target.checked)} /> Show class rank</label>}
        {WHOLE.includes(kind) && <label className="check" title="Rank and select across every section (A, B, C …) of the class"><input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> All sections of the class</label>}
        {kind === 'rank' && <label>Show<select value={top} onChange={(e) => setTop(e.target.value)}><option value="">All ranks</option>{[3, 5, 10, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}</select></label>}
        {kind === 'banner' && <>
          <label>Threshold<span className="xr-thr">
            <input type="number" min={0} max={by === 'percent' ? 100 : maxTotal || undefined} value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-label="Threshold" />
            <select value={by} onChange={(e) => { setBy(e.target.value); setThreshold(e.target.value === 'percent' ? '80' : String(Math.round(maxTotal * 0.8))); }} aria-label="Threshold in">
              <option value="marks">marks{maxTotal ? ` / ${maxTotal}` : ''}</option><option value="percent">% and above</option>
            </select></span></label>
          <span className="muted small xr-thr-note">{winners.length} student{winners.length === 1 ? '' : 's'} qualify</span>
        </>}
        <div className="spacer" />
        <div className="xr-acts">
          <button type="button" className="btn" disabled={!ready || drawing} onClick={() => window.print()}>🖨️ Print</button>
          {['banner', 'centum'].includes(kind) && <button type="button" className="btn xr-png" disabled={!ready || drawing || !!busy} onClick={() => download('png')}>{busy === 'png' ? 'Preparing…' : '🖼️ Image (PNG)'}</button>}
          <button type="button" className="btn xr-pdf" disabled={!ready || drawing || !!busy} onClick={() => download('pdf')}>{busy === 'pdf' ? 'Preparing…' : '⬇ PDF'}</button>
          <button type="button" className="btn xr-xls" disabled={!ready || drawing || !!busy} onClick={() => download('excel')}>{busy === 'excel' ? 'Preparing…' : '⬇ Excel'}</button>
        </div>
      </div>
      <Flash error={error} />
      {profile && !profile.logoData && rights('SCHOOL_PROFILE') && <div className="alert info no-print">Add the school logo and address in <Link to="/app/school_profile">School Profile &amp; Logo</Link>: they print on every report.</div>}
      {rows && rows.length === 0 && !error && <div className="card mp-empty no-print"><div className="mp-empty-ico">📑</div><b>No marks for this exam in {cls}</b><span className="muted small">Enter them in Mark Entry; they show here as soon as they are saved.</span></div>}
      {!rows && testId && csa && <div className="card muted center no-print">Loading…</div>}
      {ready && kind === 'subject' && <SubjectList data={list} test={test} cls={cls} profile={letterhead} />}
      {ready && kind === 'student' && <StudentCard card={card} test={test} profile={letterhead} grades={grades} showRank={showRank} />}
      {ready && kind === 'sheet' && <MarkSheet sheet={sheet} test={test} cls={cls} profile={letterhead} />}
      {ready && kind === 'rank' && <RankList data={ranks} test={test} title={scopeTitle} profile={letterhead} top={Number(top) || 0} />}
      {test && rows?.length > 0 && kind === 'banner' && <Banners images={images} busy={drawing} empty={`No student has ${by === 'percent' ? `${threshold}%` : `${threshold} marks`} or more. Lower the threshold.`} />}
      {test && rows?.length > 0 && kind === 'centum' && <Banners images={images} busy={drawing} empty="No student has full marks in a subject in this exam." />}
    </div>
  );
}
