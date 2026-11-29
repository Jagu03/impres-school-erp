import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, saved } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { DateInput } from '../components/inputs.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { fmtDate } from '../format.js';

const BOARDS = ['State Board', 'CBSE', 'ICSE', 'Matriculation', 'Other'];
const pct = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : null);
const num = (v) => (v === '' || v == null ? null : Number(v));

function Details({ studentId, onSaved, canEdit }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [marks, setMarks] = useState({});      // `${testId}|${subjectId}` -> { maxMarks, marksObtained, isAbsent }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    setError('');
    api.get(`/previous-school/${studentId}`).then((r) => {
      const d = r.data.details;
      setData(r.data);
      setForm({
        schoolName: d.schoolName ?? d.applicationPreviousSchool ?? '', schoolAddress: d.schoolAddress ?? '', board: d.board ?? '',
        mediumOfInstruction: d.mediumOfInstruction ?? '', classStudied: d.classStudied ?? '', fromDate: d.fromDate ?? d.yearFromDate ?? '',
        leavingDate: d.leavingDate ?? '', tcNo: d.tcNo ?? '', tcDate: d.tcDate ?? '', workingDays: d.workingDays ?? '',
        daysPresent: d.daysPresent ?? '', remarks: d.remarks ?? '',
      });
      setMarks(Object.fromEntries(r.data.papers.map((p) => [`${p.testId}|${p.subjectId}`, {
        maxMarks: p.maxMarks ?? p.paperMaxMarks, marksObtained: p.marksObtained ?? '', isAbsent: !!p.isAbsent,
      }])));
    }).catch((e) => setError(errorText(e)));
  }, [studentId]);
  useEffect(() => { load(); }, [load]);

  const tests = useMemo(() => {
    const m = new Map();
    (data?.papers ?? []).forEach((p) => {
      if (!m.has(p.testId)) m.set(p.testId, { testId: p.testId, testName: p.testName, testType: p.testType, papers: [] });
      m.get(p.testId).papers.push(p);
    });
    return [...m.values()];
  }, [data]);

  if (error && !data) return <Flash error={error} />;
  if (!data || !form) return <div className="muted">Loading…</div>;
  const d = data.details;
  const set = (k, v) => setForm({ ...form, [k]: v });
  const setMark = (key, patch) => setMarks({ ...marks, [key]: { ...marks[key], ...patch } });

  const prevW = num(form.workingDays) ?? 0; const prevP = num(form.daysPresent) ?? 0;
  const hereW = d.daysMarkedHere ?? 0; const hereP = d.daysPresentHere ?? 0;

  async function saveDetails(e) {
    e.preventDefault();
    setError(''); setBusy('details');
    try {
      const { data: r } = await api.put(`/previous-school/${studentId}`, { ...form, workingDays: num(form.workingDays), daysPresent: num(form.daysPresent),
        fromDate: form.fromDate || null, leavingDate: form.leavingDate || null, tcDate: form.tcDate || null });
      saved(r.message); onSaved?.(); load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(''); }
  }

  async function saveMarks() {
    setError(''); setBusy('marks');
    try {
      const body = data.papers.map((p) => {
        const m = marks[`${p.testId}|${p.subjectId}`];
        return { TestId: p.testId, SubjectId: p.subjectId, MaxMarks: num(m.maxMarks), MarksObtained: m.isAbsent ? null : num(m.marksObtained), IsAbsent: !!m.isAbsent };
      });
      const { data: r } = await api.put(`/previous-school/${studentId}/marks`, body);
      saved(r.message); onSaved?.(); load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(''); }
  }

  return (
    <div className="prev-detail">
      <Flash error={error} />
      <div className="prev-banner">
        <div><b>{d.studentName}</b> · {d.admissionNo} · {d.classSectionName}</div>
        <div className="muted small">Joined this school on <b>{fmtDate(d.admissionDate)}</b> (academic year {d.yearName} began {fmtDate(d.yearFromDate)}).
          Attendance here is taken from that date; papers written before it come from the previous school.</div>
      </div>

      <form className="card form" onSubmit={saveDetails}>
        <h3>1. Previous school this year</h3>
        <fieldset className="plain" disabled={!canEdit}>
          <div className="form-grid">
            <label className="wide">School name<input required maxLength={200} value={form.schoolName} onChange={(e) => set('schoolName', e.target.value)} placeholder="e.g. Govt. Primary School, Peelamedu" /></label>
            <label className="wide">Address<input maxLength={300} value={form.schoolAddress} onChange={(e) => set('schoolAddress', e.target.value)} /></label>
            <label>Board
              <select value={form.board} onChange={(e) => set('board', e.target.value)}><option value="">—</option>{BOARDS.map((b) => <option key={b}>{b}</option>)}</select>
            </label>
            <label>Medium<input list="prev-medium" maxLength={50} value={form.mediumOfInstruction} onChange={(e) => set('mediumOfInstruction', e.target.value)} /></label>
            <label>Class studied there<input maxLength={50} value={form.classStudied} onChange={(e) => set('classStudied', e.target.value)} placeholder="e.g. Std III" /></label>
            <label>Studied there from<DateInput value={form.fromDate} onChange={(e) => set('fromDate', e.target.value)} /></label>
            <label>Left that school on<DateInput value={form.leavingDate} max={d.admissionDate} onChange={(e) => set('leavingDate', e.target.value)} /></label>
            <label>Their TC no<input maxLength={50} value={form.tcNo} onChange={(e) => set('tcNo', e.target.value)} /></label>
            <label>TC date<DateInput value={form.tcDate} onChange={(e) => set('tcDate', e.target.value)} /></label>
          </div>
          <div className="section-title">Attendance there this year (from their TC / progress report)</div>
          <div className="form-grid">
            <label>Working days<input type="number" min={0} max={300} step={0.5} value={form.workingDays} onChange={(e) => set('workingDays', e.target.value)} /></label>
            <label>Days present<input type="number" min={0} max={300} step={0.5} value={form.daysPresent} onChange={(e) => set('daysPresent', e.target.value)} /></label>
            <div className="att-combined">
              <span>There <b>{prevP} / {prevW}</b></span><span>+ Here <b>{hereP} / {hereW}</b></span>
              <span>= Year <b>{prevP + hereP} / {prevW + hereW}</b>{prevW + hereW ? ` (${pct(prevP + hereP, prevW + hereW)}%)` : ''}</span>
            </div>
            <label className="wide">Remarks<input maxLength={500} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
          </div>
          <datalist id="prev-medium"><option value="English" /><option value="Tamil" /><option value="Hindi" /></datalist>
        </fieldset>
        {canEdit && <div className="actions"><button className="btn primary" disabled={!!busy}>{busy === 'details' ? 'Saving…' : 'Save details'}</button></div>}
      </form>

      <div className="card form">
        <h3>2. Marks from the previous school</h3>
        {tests.length === 0 ? (
          <p className="muted">No exam of this class was written before {fmtDate(d.admissionDate)}, so there are no marks to bring.</p>
        ) : (
          <>
            <p className="muted small" style={{ marginTop: -6 }}>
              Papers of {d.classSectionName} written before the student joined. Enter the marks from the previous school's report card and what each paper was out of;
              the grade card scales them to this school's paper (e.g. 42 / 50 there = 84 / 100 here).
            </p>
            {tests.map((t) => (
              <div key={t.testId} className="prev-test">
                <div className="prev-test-head"><b>{t.testName}</b> <span className="muted small">{t.testType} · {fmtDate(t.papers[0].testDate)}</span></div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Subject</th><th className="right">Out of (there)</th><th className="right">Marks</th><th className="center">Absent</th><th className="right">Equals here</th></tr></thead>
                    <tbody>
                      {t.papers.map((p) => {
                        const key = `${p.testId}|${p.subjectId}`; const m = marks[key];
                        const eq = !m.isAbsent && m.marksObtained !== '' && num(m.maxMarks) ? Math.round((num(m.marksObtained) * p.paperMaxMarks * 10) / num(m.maxMarks)) / 10 : null;
                        return (
                          <tr key={key}>
                            <td>{p.subjectName}</td>
                            <td className="right"><input className="num-input" type="number" min={1} step={0.5} value={m.maxMarks ?? ''} disabled={!canEdit} onChange={(e) => setMark(key, { maxMarks: e.target.value })} /></td>
                            <td className="right"><input className="num-input" type="number" min={0} step={0.5} max={m.maxMarks || undefined} value={m.marksObtained} disabled={!canEdit || m.isAbsent}
                              onChange={(e) => setMark(key, { marksObtained: e.target.value })} /></td>
                            <td className="center"><input type="checkbox" checked={m.isAbsent} disabled={!canEdit} onChange={(e) => setMark(key, { isAbsent: e.target.checked, marksObtained: '' })} /></td>
                            <td className="right">{m.isAbsent ? <span className="muted">AB</span> : eq != null ? <b>{eq} / {p.paperMaxMarks}</b> : <span className="muted">—</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {canEdit && <div className="actions"><button type="button" className="btn primary" disabled={!!busy} onClick={saveMarks}>{busy === 'marks' ? 'Saving…' : 'Save marks'}</button>
              <span className="muted small">Leave a paper empty to skip it.</span></div>}
          </>
        )}
      </div>
    </div>
  );
}

/** Previous School Records: students who joined during the year — previous school, its attendance and marks. */
export default function PreviousSchool({ rights }) {
  const lookups = useLookups(['class-sections']);
  const [csa, setCsa] = useState('');
  const [onlyMid, setOnlyMid] = useState(true);
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get('/previous-school/students', { params: { classSectionAllotmentId: csa || undefined } })
      .then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, [csa]);
  useEffect(() => { load(); }, [load]);
  const shown = (rows ?? []).filter((r) => !onlyMid || r.joinedMidYear || r.previousSchoolName);

  return (
    <div>
      <div className="page-head">
        <h2>Previous School Records</h2>
        <select value={csa} onChange={(e) => { setCsa(e.target.value); setSel(null); }}>
          <option value="">All classes</option>
          {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <label className="check inline-check"><input type="checkbox" checked={onlyMid} onChange={(e) => setOnlyMid(e.target.checked)} /> Only students who joined during the year</label>
      </div>
      <div className="steps-help">
        <b>A student joining in the middle of the year</b> (e.g. studied Std III elsewhere till the half-yearly exam):
        <ol>
          <li><Link to="/app/student_application">Application</Link> → <Link to="/app/student_admission">Admission</Link> into the class with the real <b>admission date</b>.</li>
          <li>Here: the previous school, its TC and the <b>attendance there</b> — added to this year's attendance on the grade card and TC.</li>
          <li>Here: the <b>marks</b> of exams written before joining — the grade card uses them (scaled to this school's paper).</li>
          <li>From the joining date on, attendance and exams work as for every other student.</li>
        </ol>
      </div>
      <Flash error={error} />

      <div className="prev-grid">
        <div className="card table-wrap prev-list">
          <table>
            <thead><tr><th>Student</th><th>Joined</th><th>Previous school</th><th>Marks</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.studentId} className={`clickable ${sel === r.studentId ? 'row-selected' : ''}`} onClick={() => setSel(r.studentId)}>
                  <td>
                    <div className="tw:flex tw:items-center tw:gap-2">
                      <AuthImg url={photoUrl('student', r.studentId, r.photoPath)} alt="" className="grid-photo" fallback={<span className="grid-photo none">{r.studentName[0]}</span>} />
                      <div>{r.studentName}<div className="muted small">{r.classSectionName}{r.rollNo ? ` · roll ${r.rollNo}` : ''}</div></div>
                    </div>
                  </td>
                  <td className="nowrap">{fmtDate(r.admissionDate)}{r.joinedMidYear && <div><span className="tag mid">mid-year</span></div>}</td>
                  <td>{r.previousSchoolName ?? <span className="muted">not entered</span>}
                    {r.previousWorkingDays != null && <div className="muted small">{r.previousDaysPresent} / {r.previousWorkingDays} days</div>}</td>
                  <td>{r.missedPapers ? <span className={`status ${r.previousMarkCount >= r.missedPapers ? 's-ok' : 's-warn'}`}>{r.previousMarkCount} / {r.missedPapers}</span> : <span className="muted small">none missed</span>}</td>
                </tr>
              ))}
              {rows && shown.length === 0 && <tr><td colSpan={4} className="muted center">No student joined during the year{csa ? ' in this class' : ''}. Untick the box to see everyone.</td></tr>}
              {!rows && <tr><td colSpan={4} className="muted center">Loading…</td></tr>}
            </tbody>
          </table>
        </div>
        <div>
          {sel ? <Details key={sel} studentId={sel} canEdit={rights.canEdit} onSaved={load} />
            : <div className="card muted center prev-empty">Pick a student to enter the previous school, its attendance and the marks of exams written before joining.</div>}
        </div>
      </div>
    </div>
  );
}
