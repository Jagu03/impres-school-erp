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

function IssueForm({ studentId, onDone, onCancel, existing, letterhead }) {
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

  // fee clearance (Fees & Billing 3C): a warning only, never blocks the TC
  const [fees, setFees] = useState(null);
  const sid = existing?.studentId ?? studentId;
  useEffect(() => { setFees(null); if (sid) api.get(`/fees/billing/clearance/${sid}`).then((r) => setFees(r.data)).catch(() => setFees(null)); }, [sid]);
  const owes = Number(fees?.balance ?? 0) > 0;
  const loaded = !!form;
  useEffect(() => { if (owes && loaded && !existing) setForm((f) => ({ ...f, feeDuesCleared: false })); }, [owes, loaded, existing]);

  if (error && !form) return <Flash error={error} />;
  if (!form) return <div className="muted">Loading the student's records…</div>;
  const set = (k, v) => setForm({ ...form, [k]: v });
  const midYear = form.qualifiedForPromotion?.startsWith('Not applicable');

  async function save(e) {
    e.preventDefault();
    if (!existing && owes && !await confirm({ title: 'Fees are not fully paid', text: `${pre.studentName} still owes ₹${Number(fees.balance).toLocaleString('en-IN')}. Issue the TC anyway?`, confirmText: 'Issue anyway', icon: 'warning' })) return;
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

  const pct = Number(form.workingDays) > 0 && form.daysPresent !== '' ? Math.round((Number(form.daysPresent) / Number(form.workingDays)) * 100) : null;
  const Pick = ({ k, options }) => (
    <div className="tcf-picks">{options.map((o) => <button key={o} type="button" className={`chip ${form[k] === o ? 'on' : ''}`} onClick={() => set(k, o)}>{o}</button>)}</div>
  );
  const preview = { ...pre, ...form, tcNo: existing?.tcNo ?? 'TC (new)', yearName: pre.yearName, studentName: pre.studentName, dob: pre.dob, admissionNo: pre.admissionNo, admissionDate: pre.admissionDate,
    workingDays: form.workingDays === '' ? null : form.workingDays, daysPresent: form.daysPresent === '' ? null : form.daysPresent, isCancelled: false };

  return (
    <form className="tcf" onSubmit={save}>
      <div className="card tcf-head">
        <AuthImg url={photoUrl('student', pre.studentId, pre.photoPath)} alt="" className="grid-photo lg"
          fallback={<span className="grid-photo lg none">{pre.studentName?.[0]}</span>} />
        <div>
          <div className="drawer-kicker">{existing ? `Correct ${existing.tcNo}` : 'Issue Transfer Certificate'}</div>
          <h3 style={{ margin: '2px 0' }}>{pre.studentName}</h3>
          <div className="muted small">{pre.admissionNo} · {pre.classAtLeaving ?? form.classAtLeaving} · admitted {fmtDate(pre.admissionDate)} · DOB {fmtDate(pre.dob)}
            {pre.studentStatus && pre.studentStatus !== 'Active' && <> · <TypeBadge name={pre.studentStatus} /></>}</div>
        </div>
        <ol className="tcf-steps"><li className="done">Pick student</li><li className="now">Check details</li><li>Issue &amp; print</li></ol>
      </div>
      <Flash error={error} />
      {!existing && (
        <div className="alert info">
          Filled in from the records{midYear ? '. The student is leaving during the year, so promotion is "not applicable" and the attendance is up to the leaving date' : ''}.
          Check each section; the preview certificate shows exactly what will print. Issuing marks the student as <b>TC</b> and closes their login.
        </div>
      )}
      {fees && (owes || Number(fees.depositToRefund) > 0 || Number(fees.advanceLeft) > 0) && (
        <div className="alert warn tc-fee-warn">
          {owes && <div>⚠️ <b>Fees not paid: ₹{Number(fees.balance).toLocaleString('en-IN')}</b>{fees.unpaidFees ? ` (${fees.unpaidFees})` : ''}. Collect at Fee Collection before the TC, or issue it with "dues paid: No".</div>}
          {Number(fees.depositToRefund) > 0 && <div>↩️ Caution deposit to pay back: ₹{Number(fees.depositToRefund).toLocaleString('en-IN')} (Fees → Advance &amp; Refunds).</div>}
          {Number(fees.advanceLeft) > 0 && <div>💳 Unused advance credit: ₹{Number(fees.advanceLeft).toLocaleString('en-IN')}.</div>}
        </div>
      )}
      <div className="tcf-layout">
        <div className="tcf-form">
          <section className="card tcf-sec">
            <h4><span>1</span> Leaving</h4>
            <div className="form-grid">
              <label>Date of leaving<DateInput required value={form.leavingDate} max={isoDate()} onChange={(e) => set('leavingDate', e.target.value)} /></label>
              <label>Date of issue<DateInput required value={form.issueDate} onChange={(e) => set('issueDate', e.target.value)} /></label>
              <label>Class at leaving<input maxLength={100} value={form.classAtLeaving ?? ''} onChange={(e) => set('classAtLeaving', e.target.value)} /></label>
              <label className="wide">Reason for leaving
                <input required list="tc-reasons" maxLength={500} value={form.reasonForLeaving} onChange={(e) => set('reasonForLeaving', e.target.value)} placeholder="Type or pick below" />
              </label>
            </div>
            <Pick k="reasonForLeaving" options={REASONS} />
          </section>
          <section className="card tcf-sec">
            <h4><span>2</span> Studies and last exam</h4>
            <div className="form-grid">
              <label>Last exam taken<input maxLength={200} value={form.lastExamTaken ?? ''} onChange={(e) => set('lastExamTaken', e.target.value)} placeholder="e.g. Half Yearly Exam 2026-27" /></label>
              <div className="tcf-field"><span>Result</span><Pick k="examResult" options={['Passed', 'Failed', 'Result pending']} /></div>
              <label className="wide">Qualified for promotion
                <input required list="tc-promotion" maxLength={100} value={form.qualifiedForPromotion} onChange={(e) => set('qualifiedForPromotion', e.target.value)} />
              </label>
              <label className="wide">Subjects studied<input maxLength={500} value={form.subjectsStudied ?? ''} onChange={(e) => set('subjectsStudied', e.target.value)} /></label>
              <div className="tcf-field"><span>Medium of instruction</span><Pick k="mediumOfInstruction" options={['English', 'Tamil', 'Hindi']} /></div>
            </div>
          </section>
          <section className="card tcf-sec">
            <h4><span>3</span> Attendance, conduct and dues</h4>
            <div className="form-grid">
              <label>Working days this year<input type="number" min={0} max={300} step={0.5} value={form.workingDays ?? ''} onChange={(e) => set('workingDays', e.target.value)} /></label>
              <label>Days present<input type="number" min={0} max={300} step={0.5} value={form.daysPresent ?? ''} onChange={(e) => set('daysPresent', e.target.value)} /></label>
              <div className="tcf-field"><span>Attendance</span><b className={`tcf-pct ${pct != null && pct < 75 ? 'low' : ''}`}>{pct != null ? `${pct}%` : '—'}</b></div>
              <div className="tcf-field wide"><span>Conduct and character</span><Pick k="conduct" options={CONDUCT} /></div>
              <div className="tcf-field"><span>All dues paid</span>
                <div className="tcf-picks"><button type="button" className={`chip ${form.feeDuesCleared ? 'on' : ''}`} onClick={() => set('feeDuesCleared', true)}>Yes</button><button type="button" className={`chip ${!form.feeDuesCleared ? 'on bad' : ''}`} onClick={() => set('feeDuesCleared', false)}>No</button></div></div>
              <label className="wide">Remarks<input maxLength={500} value={form.remarks ?? ''} onChange={(e) => set('remarks', e.target.value)} /></label>
            </div>
          </section>
        </div>
        <aside className="tcf-preview">
          <div className="muted small tcf-preview-head">Preview: what will print</div>
          <div className="tcf-paper"><TcCertificate tc={preview} profile={letterhead} /></div>
        </aside>
      </div>
      <datalist id="tc-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
      <datalist id="tc-conduct">{CONDUCT.map((r) => <option key={r} value={r} />)}</datalist>
      <datalist id="tc-medium"><option value="English" /><option value="Tamil" /><option value="Hindi" /></datalist>
      <datalist id="tc-promotion">
        <option value="Not applicable - left during the academic year" />
        {pre.nextClassName && <option value={`Yes, to ${pre.nextClassName}`} />}
        <option value="No" />
      </datalist>
      <div className="se-savebar tcf-bar">
        <span>{existing ? 'Save the corrected details.' : <>Issuing marks <b>{pre.studentName}</b> as TC and closes the login.</>}</span>
        <div className="spacer" />
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Issue TC'}</button>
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

  // student picker filters (Issue TC) and register filter (tiles)
  const [pickQ, setPickQ] = useState('');
  const [pickOnly, setPickOnly] = useState('');
  const pickList = students.filter((s) => (!pickOnly || (pickOnly === 'ready' ? !s.transferCertificateId && s.studentStatus !== 'PassedOut' : pickOnly === 'issued' ? !!s.transferCertificateId : s.studentStatus !== 'Active'))
    && (!pickQ.trim() || `${s.studentName} ${s.admissionNo}`.toLowerCase().includes(pickQ.trim().toLowerCase())));
  const [regOnly, setRegOnly] = useState('');   // mid | end | cancelled
  const regRows = register.filter((r) => !regOnly || (regOnly === 'cancelled' ? r.isCancelled : !r.isCancelled && (regOnly === 'mid') === !!r.qualifiedForPromotion?.startsWith('Not applicable')));
  const grid = useGrid(regRows, REGISTER_COLUMNS, { id: 'TC_REGISTER', title: 'TC Register' });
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
          <IssueForm studentId={issuing} existing={editing} letterhead={letterhead} onDone={done} onCancel={() => { setIssuing(null); setEditing(null); setParams({}); }} />
        ) : (
          <>
            <div className="card tcf-head">
              <span className="tcf-ico" aria-hidden="true">📄</span>
              <div><b>Issue a Transfer Certificate</b><div className="muted small">Pick the class, then the student who is leaving. Everything on the TC is filled in from the student's records; you only check it.</div></div>
              <ol className="tcf-steps"><li className="now">Pick student</li><li>Check details</li><li>Issue &amp; print</li></ol>
            </div>
            <div className="page-head">
              <label className="hostel-filter">Class-section
                <select value={csa} onChange={(e) => { setCsa(e.target.value); setPickQ(''); setPickOnly(''); }}>
                  <option value="">— Choose the class —</option>
                  {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
              {csa && <input className="search" placeholder="Search name or admission no…" value={pickQ} onChange={(e) => setPickQ(e.target.value)} />}
            </div>
            {csa && (
              <>
                <div className="hw-tiles">
                  {[['', 'Students', students.length, '#2457c5'], ['ready', 'Can get a TC', students.filter((s) => !s.transferCertificateId && s.studentStatus !== 'PassedOut').length, '#1f8a4c'],
                    ['issued', 'TC already issued', students.filter((s) => s.transferCertificateId).length, '#7b4fc4'], ['left', 'Not active', students.filter((s) => s.studentStatus !== 'Active').length, '#64748b']].map(([k, l, n, c]) => (
                    <button key={l} type="button" className={`hw-tile ${pickOnly === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setPickOnly(pickOnly === k ? '' : k)} aria-pressed={pickOnly === k}><b>{n}</b><span>{l}</span></button>
                  ))}
                </div>
                <div className="tcp-grid">
                  {pickList.map((s) => (
                    <article key={s.studentId} className={`card tcp-card ${s.transferCertificateId ? 'issued' : ''} ${s.studentStatus === 'Active' ? '' : 'inactive'}`}>
                      <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt="" className="grid-photo" fallback={<span className="grid-photo none">{s.studentName?.[0]}</span>} />
                      <div className="tcp-who"><b>{s.studentName}</b><span className="muted small">{s.admissionNo}{s.rollNo != null ? ` · Roll ${s.rollNo}` : ''}</span>
                        <span><TypeBadge name={s.studentStatus} />{s.tcNo && <span className="muted small"> {s.tcNo} · {fmtDate(s.issueDate)}</span>}</span></div>
                      {s.transferCertificateId
                        ? <button className="btn small" onClick={() => openTc(s.transferCertificateId)}>View TC</button>
                        : s.studentStatus !== 'PassedOut' && rights.canAdd && <button className="btn small primary" onClick={() => setIssuing(s.studentId)}>Prepare TC</button>}
                    </article>
                  ))}
                  {pickList.length === 0 && <div className="card muted center">{students.length ? 'No student matches.' : 'No students in this class.'}</div>}
                </div>
              </>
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
          <div className="hw-tiles no-print">
            {[['', 'TCs issued', stats.total, '#2457c5'], ['mid', 'Left during the year', stats.midYear, '#b7791f'], ['end', 'Left at year end', stats.total - stats.midYear, '#1f8a4c'], ['cancelled', 'Cancelled', stats.cancelled, '#c4372f']].map(([k, l, n, c]) => (
              <button key={l} type="button" className={`hw-tile ${regOnly === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setRegOnly(regOnly === k ? '' : k)} aria-pressed={regOnly === k}><b>{n}</b><span>{l}</span></button>
            ))}
          </div>
          {stats.byClass.length > 0 && <div className="tc-byclass no-print"><span className="muted small">By class:</span> {stats.byClass.map(([c, n]) => <span key={c} className="chip">{c} <span className="chip-n">{n}</span></span>)}</div>}
          {regOnly && <div className="tile-filter no-print">Showing: <b>{{ mid: 'Left during the year', end: 'Left at year end', cancelled: 'Cancelled' }[regOnly]}</b> ({regRows.length}) <button type="button" className="link-btn" onClick={() => setRegOnly('')}>Show all</button></div>}
          <GridTable grid={grid} rowKey={(r) => r.transferCertificateId} rowClass={(r) => (r.isCancelled ? 'row-muted' : '')} loading={!loaded} total={regRows.length}
            empty="No TC issued in these dates." onRowClick={(r) => openTc(r.transferCertificateId)}
            actions={(r) => <button className="btn small" onClick={() => openTc(r.transferCertificateId)}>View / print</button>} actionsLabel="" />
          <p className="muted small no-print">Export the register with Excel / Word / PDF above the list. A student who left can come back with Rejoin in Student Discontinuation.</p>
        </>
      )}
    </div>
  );
}
