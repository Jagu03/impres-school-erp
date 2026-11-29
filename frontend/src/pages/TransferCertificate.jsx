import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { DateInput } from '../components/inputs.jsx';
import { GridTable, TypeBadge, useGrid } from '../components/ui.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { fmtDate, isoDate } from '../format.js';
import { Letterhead } from './SchoolProfile.jsx';

/* ------------------------------------------------------------------ date in words: 17/02/2020 → Seventeenth February Two Thousand Twenty */
const ORD = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth',
  'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth', 'Twenty-first', 'Twenty-second', 'Twenty-third',
  'Twenty-fourth', 'Twenty-fifth', 'Twenty-sixth', 'Twenty-seventh', 'Twenty-eighth', 'Twenty-ninth', 'Thirtieth', 'Thirty-first'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen',
  'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`);
const yearWords = (y) => {
  const th = Math.floor(y / 1000); const rest = y % 1000; const h = Math.floor(rest / 100); const r = rest % 100;
  return [th ? `${ONES[th]} Thousand` : '', h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
};
export function dateInWords(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${ORD[Number(m[3])]} ${MONTHS[Number(m[2]) - 1]} ${yearWords(Number(m[1]))}` : '';
}

const REASONS = ['Parent transferred to another place', 'Family moved to another town', 'Admission in another school', 'Completed the course (passed out)',
  'Long illness', 'Parents\' request', 'Financial reasons'];
const CONDUCT = ['Good', 'Very good', 'Excellent', 'Satisfactory'];

const REGISTER_COLUMNS = [
  { key: 'tcNo', label: 'TC no', text: (r) => r.tcNo, cell: (r) => <b>{r.tcNo}</b> },
  { key: 'issueDate', label: 'Issued on', text: (r) => r.issueDate, className: 'nowrap' },
  { key: 'studentName', label: 'Student', text: (r) => `${r.studentName} (${r.admissionNo})`,
    cell: (r) => <>{r.studentName}<div className="muted small">{r.admissionNo}</div></> },
  { key: 'classAtLeaving', label: 'Class', text: (r) => r.classAtLeaving, filter: 'select' },
  { key: 'leavingDate', label: 'Left on', text: (r) => r.leavingDate, className: 'nowrap' },
  { key: 'when', label: 'Left', text: (r) => (r.qualifiedForPromotion?.startsWith('Not applicable') ? 'During the year' : 'Year end'), filter: 'select',
    cell: (r) => <TypeBadge name={r.qualifiedForPromotion?.startsWith('Not applicable') ? 'During the year' : 'Year end'} /> },
  { key: 'reasonForLeaving', label: 'Reason', text: (r) => r.reasonForLeaving },
  { key: 'attendance', label: 'Attendance', text: (r) => (r.workingDays ? `${r.daysPresent} / ${r.workingDays}` : '') },
  { key: 'status', label: 'Status', text: (r) => (r.isCancelled ? 'Cancelled' : 'Issued'), filter: 'select',
    cell: (r) => (r.isCancelled ? <span className="status s-bad" title={r.cancelReason}>Cancelled</span>
      : <span className="status s-ok">Issued{r.printCount > 1 ? ` · printed ${r.printCount}×` : ''}</span>) },
];

/** The printable certificate. */
export function TcCertificate({ tc, profile, duplicate }) {
  const rows = [
    ['Name of the pupil', <b key="n">{tc.studentName}</b>],
    ['Name of the father / mother / guardian', [tc.fatherName, tc.motherName, tc.guardianName].filter(Boolean).join(' / ') || '—'],
    ['Nationality, religion and community', [tc.nationality, tc.religionName, tc.communityName].filter(Boolean).join(', ') || '—'],
    ['Date of birth (in figures and words)', <>{fmtDate(tc.dob)} <span className="muted">({dateInWords(tc.dob)})</span></>],
    ['Admission number and date of admission', `${tc.admissionNo}, ${fmtDate(tc.admissionDate)}${tc.admissionClassName ? ` (admitted to ${tc.admissionClassName})` : ''}`],
    ['Class in which the pupil was studying at the time of leaving', `${tc.classAtLeaving} (${tc.yearName})`],
    ['Subjects studied', tc.subjectsStudied || '—'],
    ['Medium of instruction', tc.mediumOfInstruction || '—'],
    ['Last examination taken and result', tc.lastExamTaken ? `${tc.lastExamTaken}${tc.examResult ? ` — ${tc.examResult}` : ''}` : 'No examination taken this year'],
    ['Whether qualified for promotion to a higher class', tc.qualifiedForPromotion],
    ['Total working days / days present this year', tc.workingDays != null ? `${tc.workingDays} / ${tc.daysPresent ?? 0}` : '—'],
    ['Whether all dues to the school are paid', tc.feeDuesCleared ? 'Yes' : 'No'],
    ['Conduct and character', tc.conduct],
    ['Date on which the pupil left the school', fmtDate(tc.leavingDate)],
    ['Reason for leaving', tc.reasonForLeaving],
    ['Date of issue of this certificate', fmtDate(tc.issueDate)],
    ['Remarks', tc.remarks || '—'],
  ];
  return (
    <article className={`tc-doc ${tc.isCancelled ? 'cancelled' : ''}`}>
      <Letterhead profile={profile} title="TRANSFER CERTIFICATE" subtitle={tc.tcNo} />
      <div className="tc-meta">
        <span>TC No: <b>{tc.tcNo}</b></span>
        <span>Admission No: <b>{tc.admissionNo}</b></span>
        <span>Academic year: <b>{tc.yearName}</b></span>
      </div>
      <div className="tc-body">
        <table className="tc-table">
          <tbody>
            {rows.map(([label, value], i) => (
              <tr key={label}><td className="tc-no">{i + 1}.</td><td className="tc-label">{label}</td><td className="tc-value">{value}</td></tr>
            ))}
          </tbody>
        </table>
        <AuthImg url={photoUrl('student', tc.studentId, tc.photoPath)} alt="" className="tc-photo" fallback={<span className="tc-photo blank">Photo</span>} />
      </div>
      <p className="tc-cert">Certified that the above information is in accordance with the school records.</p>
      <footer className="tc-sign">
        <div><span />Class teacher</div>
        <div><span />Checked by</div>
        <div><span />{profile.principalName ? <>{profile.principalName}<br />Principal (with seal)</> : 'Principal (with seal)'}</div>
      </footer>
      {duplicate && <div className="tc-stamp">DUPLICATE</div>}
      {tc.isCancelled && <div className="tc-stamp cancel">CANCELLED</div>}
    </article>
  );
}

function IssueForm({ studentId, onDone, onCancel, existing }) {
  const [pre, setPre] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setError('');
    if (existing) {
      setPre(existing);
      setForm({ ...existing, remarks: existing.remarks ?? '' });
      return;
    }
    api.get(`/tc/prefill/${studentId}`).then((r) => {
      const p = r.data;
      setPre(p);
      setForm({
        issueDate: isoDate(), leavingDate: p.leavingDate, reasonForLeaving: (p.reasonForLeaving ?? '').replace(/^TC issued\.?\s*/i, ''),
        classAtLeaving: p.classAtLeaving, lastExamTaken: p.lastExamTaken ?? '', examResult: p.examResult ?? '',
        qualifiedForPromotion: p.qualifiedForPromotion, subjectsStudied: p.subjectsStudied ?? '', mediumOfInstruction: 'English',
        workingDays: p.workingDays ?? '', daysPresent: p.daysPresent ?? '', conduct: 'Good', feeDuesCleared: true, remarks: '',
      });
    }).catch((e) => setError(errorText(e)));
  }, [studentId, existing]);

  if (error && !form) return <Flash error={error} />;
  if (!form) return <div className="muted">Loading the student's records…</div>;
  const set = (k, v) => setForm({ ...form, [k]: v });
  const midYear = form.qualifiedForPromotion?.startsWith('Not applicable');

  async function save(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const num = (v) => (v === '' || v == null ? null : Number(v));
      const { data } = await api.post('/tc', {
        ...form, editId: existing?.transferCertificateId ?? 0, studentId: existing?.studentId ?? studentId,
        workingDays: num(form.workingDays), daysPresent: num(form.daysPresent),
      });
      saved(data.message, existing ? 'TC updated' : 'TC issued');
      onDone(data.tcNo);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <form className="card form" onSubmit={save}>
      <div className="record-head">
        <AuthImg url={photoUrl('student', pre.studentId, pre.photoPath)} alt="" className="grid-photo lg"
          fallback={<span className="grid-photo lg none">{pre.studentName?.[0]}</span>} />
        <div>
          <h3 style={{ margin: 0 }}>{existing ? `Correct ${existing.tcNo}` : 'Issue Transfer Certificate'} — {pre.studentName}</h3>
          <div className="muted small">{pre.admissionNo} · {pre.classAtLeaving ?? form.classAtLeaving} · admitted {fmtDate(pre.admissionDate)} · DOB {fmtDate(pre.dob)}
            {pre.studentStatus && pre.studentStatus !== 'Active' && <> · <TypeBadge name={pre.studentStatus} /></>}</div>
        </div>
      </div>
      <Flash error={error} />
      {!existing && (
        <div className="alert info" style={{ marginBottom: 12 }}>
          The details below are filled in from the records{midYear ? '. The student is leaving during the year, so promotion is "not applicable" and the attendance is up to the leaving date' : ''}.
          Check them, then save. Saving marks the student as <b>TC</b> and closes their login.
        </div>
      )}
      <div className="form-grid">
        <label>Date of leaving<DateInput required value={form.leavingDate} max={isoDate()} onChange={(e) => set('leavingDate', e.target.value)} /></label>
        <label>Date of issue<DateInput required value={form.issueDate} onChange={(e) => set('issueDate', e.target.value)} /></label>
        <label>Class at leaving<input maxLength={100} value={form.classAtLeaving ?? ''} onChange={(e) => set('classAtLeaving', e.target.value)} /></label>
        <label className="wide">Reason for leaving
          <input required list="tc-reasons" maxLength={500} value={form.reasonForLeaving} onChange={(e) => set('reasonForLeaving', e.target.value)} placeholder="e.g. Parent transferred to Chennai" />
        </label>
        <label>Last exam taken<input maxLength={200} value={form.lastExamTaken ?? ''} onChange={(e) => set('lastExamTaken', e.target.value)} placeholder="e.g. Half Yearly Exam 2026-27" /></label>
        <label>Result
          <select value={form.examResult ?? ''} onChange={(e) => set('examResult', e.target.value)}>
            <option value="">—</option><option>Passed</option><option>Failed</option><option>Result pending</option>
          </select>
        </label>
        <label className="wide">Qualified for promotion
          <input required list="tc-promotion" maxLength={100} value={form.qualifiedForPromotion} onChange={(e) => set('qualifiedForPromotion', e.target.value)} />
        </label>
        <label className="wide">Subjects studied<input maxLength={500} value={form.subjectsStudied ?? ''} onChange={(e) => set('subjectsStudied', e.target.value)} /></label>
        <label>Medium of instruction<input list="tc-medium" maxLength={50} value={form.mediumOfInstruction ?? ''} onChange={(e) => set('mediumOfInstruction', e.target.value)} /></label>
        <label>Working days this year<input type="number" min={0} max={300} step={0.5} value={form.workingDays ?? ''} onChange={(e) => set('workingDays', e.target.value)} /></label>
        <label>Days present<input type="number" min={0} max={300} step={0.5} value={form.daysPresent ?? ''} onChange={(e) => set('daysPresent', e.target.value)} /></label>
        <label>Conduct and character
          <input list="tc-conduct" maxLength={50} value={form.conduct} onChange={(e) => set('conduct', e.target.value)} />
        </label>
        <label>All dues paid
          <select value={form.feeDuesCleared ? '1' : '0'} onChange={(e) => set('feeDuesCleared', e.target.value === '1')}>
            <option value="1">Yes</option><option value="0">No</option>
          </select>
        </label>
        <label className="wide">Remarks<input maxLength={500} value={form.remarks ?? ''} onChange={(e) => set('remarks', e.target.value)} /></label>
      </div>
      <datalist id="tc-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
      <datalist id="tc-conduct">{CONDUCT.map((r) => <option key={r} value={r} />)}</datalist>
      <datalist id="tc-medium"><option value="English" /><option value="Tamil" /><option value="Hindi" /></datalist>
      <datalist id="tc-promotion">
        <option value="Not applicable - left during the academic year" />
        {pre.nextClassName && <option value={`Yes, to ${pre.nextClassName}`} />}
        <option value="No" />
      </datalist>
      <div className="actions">
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Issue TC'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Transfer Certificate: issue (pre-filled), print / reprint, correct, cancel, and the TC register report. */
export default function TransferCertificate({ rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const [params, setParams] = useSearchParams();
  const lookups = useLookups(['class-sections']);
  const [tab, setTab] = useState(params.get('student') ? 'issue' : 'register');
  const [register, setRegister] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [from, setFrom] = useState(`${new Date().getMonth() < 5 ? new Date().getFullYear() - 1 : new Date().getFullYear()}-06-01`);
  const [to, setTo] = useState(isoDate());
  const [csa, setCsa] = useState('');
  const [students, setStudents] = useState([]);
  const [issuing, setIssuing] = useState(params.get('student') ? Number(params.get('student')) : null);
  const [editing, setEditing] = useState(null);
  const [view, setView] = useState(null);     // certificate shown
  const [error, setError] = useState('');
  const letterhead = { schoolName: session.school.schoolName, ...(profile ?? {}) };

  const loadRegister = useCallback(() => {
    if (!from || !to) return;
    api.get('/tc', { params: { from, to } }).then((r) => setRegister(r.data)).catch((e) => setError(errorText(e))).finally(() => setLoaded(true));
  }, [from, to]);
  useEffect(() => { loadRegister(); }, [loadRegister]);
  useEffect(() => {
    if (!csa) { setStudents([]); return; }
    api.get('/tc/students', { params: { classSectionAllotmentId: csa } }).then((r) => setStudents(r.data)).catch((e) => setError(errorText(e)));
  }, [csa]);

  const grid = useGrid(register, REGISTER_COLUMNS, { id: 'TC_REGISTER', title: 'TC Register' });
  const stats = useMemo(() => {
    const live = register.filter((r) => !r.isCancelled);
    const byClass = {};
    live.forEach((r) => { const c = r.classAtLeaving.replace(/ - .*/, ''); byClass[c] = (byClass[c] ?? 0) + 1; });
    return { total: live.length, midYear: live.filter((r) => r.qualifiedForPromotion?.startsWith('Not applicable')).length,
      cancelled: register.length - live.length, byClass: Object.entries(byClass).sort((a, b) => b[1] - a[1]) };
  }, [register]);

  async function openTc(id) {
    try { setView((await api.get(`/tc/${id}`)).data); window.scrollTo({ top: 0 }); } catch (e) { setError(errorText(e)); }
  }

  async function print() {
    const dup = view.printCount > 0;
    if (dup && !(await confirm({ title: 'Print a duplicate?', text: `${view.tcNo} was printed before. This copy will be marked DUPLICATE.`, confirmText: 'Print duplicate', icon: 'question' }))) return;
    setView({ ...view, _dup: dup });
    setTimeout(async () => {
      window.print();
      try { await api.post(`/tc/${view.transferCertificateId}/printed`); } catch { /* the count is only a record */ }
      setView((v) => ({ ...v, printCount: v.printCount + 1, _dup: dup }));
      loadRegister();
    }, 50);
  }

  async function cancelTc(r) {
    const reason = await ask({ title: `Cancel ${r.tcNo}?`, text: 'The certificate stays in the register as cancelled. Give the reason.', placeholder: 'e.g. Issued with a wrong date of birth', confirmText: 'Cancel TC', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/tc/${r.transferCertificateId}/cancel`, { cancelReason: reason }); saved(data.message, 'TC cancelled'); loadRegister(); setView(null); }
    catch (e) { setError(errorText(e)); }
  }

  function done(tcNo) {
    setIssuing(null); setEditing(null); setParams({}); setTab('register');
    api.get('/tc', { params: { from, to } }).then((r) => {
      setRegister(r.data);
      const t = r.data.find((x) => x.tcNo === tcNo);
      if (t) openTc(t.transferCertificateId);
    });
    if (csa) api.get('/tc/students', { params: { classSectionAllotmentId: csa } }).then((r) => setStudents(r.data));
  }

  return (
    <div>
      <div className="page-head no-print">
        <h2>Transfer Certificate</h2>
        <div className="spacer" />
        <div className="segmented">
          <button className={tab === 'register' ? 'on' : ''} onClick={() => { setTab('register'); setIssuing(null); setEditing(null); }}>TC register</button>
          {rights.canAdd && <button className={tab === 'issue' ? 'on' : ''} onClick={() => { setTab('issue'); setView(null); }}>Issue TC</button>}
        </div>
      </div>
      <Flash error={error} />

      {view && (
        <div className="tc-view">
          <div className="page-head no-print">
            <b>{view.tcNo}</b>{view.isCancelled && <span className="status s-bad">Cancelled: {view.cancelReason}</span>}
            <span className="muted small">printed {view.printCount}× · issued by {view.issuedBy}</span>
            <div className="spacer" />
            {!view.isCancelled && <button className="btn primary" onClick={print}>{view.printCount ? 'Print duplicate' : 'Print'}</button>}
            {!view.isCancelled && rights.canEdit && <button className="btn" onClick={() => { setEditing(view); setView(null); setTab('issue'); }}>Correct details</button>}
            {!view.isCancelled && rights.canEdit && <button className="btn danger" onClick={() => cancelTc(view)}>Cancel TC</button>}
            <button className="btn" onClick={() => setView(null)}>Close</button>
          </div>
          <TcCertificate tc={view} profile={letterhead} duplicate={view._dup} />
        </div>
      )}

      {tab === 'issue' && !view && (
        issuing || editing ? (
          <IssueForm studentId={issuing} existing={editing} onDone={done} onCancel={() => { setIssuing(null); setEditing(null); setParams({}); }} />
        ) : (
          <>
            <div className="page-head">
              <select value={csa} onChange={(e) => setCsa(e.target.value)}>
                <option value="">— Class-section —</option>
                {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <span className="muted small">Pick the class, then the student leaving. The TC is filled in from the student's records.</span>
            </div>
            {csa && (
              <div className="card table-wrap">
                <table>
                  <thead><tr><th>Roll</th><th>Student</th><th>Status</th><th>TC</th><th className="right">Action</th></tr></thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.studentId} className={s.studentStatus === 'Active' ? '' : 'row-muted'}>
                        <td>{s.rollNo}</td>
                        <td>{s.studentName}<div className="muted small">{s.admissionNo}</div></td>
                        <td><TypeBadge name={s.studentStatus} /></td>
                        <td>{s.tcNo ? <>{s.tcNo}<div className="muted small">{fmtDate(s.issueDate)}</div></> : '—'}</td>
                        <td className="right">
                          {s.transferCertificateId
                            ? <button className="btn small" onClick={() => openTc(s.transferCertificateId)}>View TC</button>
                            : s.studentStatus !== 'PassedOut' && <button className="btn small primary" onClick={() => setIssuing(s.studentId)}>Prepare TC</button>}
                        </td>
                      </tr>
                    ))}
                    {students.length === 0 && <tr><td colSpan={5} className="muted center">No students.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )
      )}

      {tab === 'register' && (
        <>
          <div className="page-head no-print">
            <label className="inline">From <DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
            <label className="inline">To <DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          </div>
          <div className="tc-stats no-print">
            <div className="tc-stat"><b>{stats.total}</b><span>TCs issued</span></div>
            <div className="tc-stat"><b>{stats.midYear}</b><span>left during the year</span></div>
            <div className="tc-stat"><b>{stats.total - stats.midYear}</b><span>left at year end</span></div>
            <div className="tc-stat"><b>{stats.cancelled}</b><span>cancelled</span></div>
            <div className="tc-stat wide"><span>By class</span>
              <div className="tc-byclass">{stats.byClass.length ? stats.byClass.map(([c, n]) => <span key={c}>{c}: <b>{n}</b></span>) : '—'}</div>
            </div>
          </div>
          <GridTable grid={grid} rowKey={(r) => r.transferCertificateId} rowClass={(r) => (r.isCancelled ? 'row-muted' : '')} loading={!loaded} total={register.length}
            empty="No TC issued in these dates." onRowClick={(r) => openTc(r.transferCertificateId)}
            actions={(r) => <button className="btn small" onClick={() => openTc(r.transferCertificateId)}>View / print</button>} actionsLabel="" />
          <p className="muted small no-print">Export the register with Excel / Word / PDF above the list. A student who left can come back with Rejoin in Student Discontinuation.</p>
        </>
      )}
    </div>
  );
}
