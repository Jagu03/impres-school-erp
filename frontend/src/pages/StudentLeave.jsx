import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, toast, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { StudentLeaveArt } from '../components/StudentArt.jsx';
import { screenArt } from '../components/HostelArt.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

const COLOR = { Pending: '#b7791f', Approved: '#1f8a4c', Rejected: '#c4372f', Cancelled: '#64748b' };
const CATS = [['Medical', '🩺', 'Medical', 'Fever, illness, hospital visit'], ['Family', '🏠', 'Family', 'Function, travel, family need'], ['Other', '📝', 'Other', 'Any other reason']];
const ICON = Object.fromEntries(CATS.map(([k, i]) => [k, i]));
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
const STATUS_ICON = { Pending: '⏳', Approved: '✅', Rejected: '❌', Cancelled: '🚫' };
const MAX = 5 * 1024 * 1024;
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const docsOf = (r) => { try { return JSON.parse(r.documentsJson ?? '[]'); } catch { return []; } };
const range = (r) => (r.fromDate === r.toDate ? fmtDate(r.fromDate) : `${fmtDate(r.fromDate)} – ${fmtDate(r.toDate)}`);

async function openDoc(id) {
  const w = window.open('', '_blank');
  try {
    const r = await api.get(`/student-leave/documents/${id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (w) w.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { w?.close(); warn(errorText(e), 'Could not open the document'); }
}

function Request({ r, staff, children }) {
  const docs = docsOf(r);
  return (
    <article className="lv-req" style={{ '--sc': COLOR[r.status] }}>
      {staff && <span className={`se-av ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.studentName)}</span>}
      <div className="lv-req-main">
        <div className="lv-req-top">
          {staff && <><b>{r.studentName}</b><span className="muted small">{r.classSectionName}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</span></>}
          <span className="sa-cat" aria-hidden="true">{ICON[r.leaveCategory]}</span><b>{range(r)}</b>
          <span className="muted small">{r.leaveCategory}{r.daySession !== 'Full' ? ` · ${r.daySession === 'FN' ? 'Forenoon' : 'Afternoon'}` : ''}</span>
          <div className="spacer" /><span className="ac-status" style={{ '--sc': COLOR[r.status] }}>{r.status}</span>
        </div>
        <div className="small">{r.reason}</div>
        {docs.length > 0 && <div className="sv-docs">{docs.map((d) => <button key={d.StudentLeaveDocumentId} type="button" className="chip" onClick={() => openDoc(d.StudentLeaveDocumentId)}>{d.ContentType === 'application/pdf' ? '📄' : '🖼️'} {d.FileName}</button>)}</div>}
        <div className="muted small">Applied {fmtDateTime(r.createdDateTime)}
          {r.status === 'Pending' && r.classTeacherName ? ` · waiting for ${r.classTeacherName}` : ''}
          {r.decidedByName ? ` · ${r.status} by ${r.decidedByName}, ${fmtDateTime(r.decidedDateTime)}` : ''}</div>
        {r.decisionRemarks && <div className="sg-reply small"><b>Remarks:</b> {r.decisionRemarks}</div>}
      </div>
      {children && <div className="lv-req-acts">{children}</div>}
    </article>
  );
}

/**
 * Student Leave. Student login: apply (with documents), follow, cancel. Class teacher: the requests of the own class only,
 * with the documents, approve / reject. Other teachers have nothing here; the admin can look but not decide.
 */
export default function StudentLeave({ rights }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/student-leave').then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);

  const staff = data?.mode === 'staff';
  const rows = data?.rows ?? [];
  const list = rows.filter((r) => !status || r.status === status);

  async function apply(e) {
    e.preventDefault();
    const errs = [];
    if (!form.fromDate || !form.toDate) errs.push('Enter the dates.');
    else if (form.daySession === 'Full' && form.toDate < form.fromDate) errs.push('"To" date cannot be before "From" date.');
    if (form.reason.trim().length < 5) errs.push('Reason: at least 5 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    const f = new FormData();
    f.append('category', form.category); f.append('fromDate', form.fromDate); f.append('toDate', form.daySession === 'Full' ? form.toDate : form.fromDate);
    f.append('daySession', form.daySession); f.append('reason', form.reason.trim());
    form.files.forEach((x) => f.append('files', x));
    setBusy(true);
    try { const { data: r } = await api.post('/student-leave', f, { headers: { 'Content-Type': 'multipart/form-data' } }); toast(r.message); setForm(null); load(); }
    catch (err) { warn(errorText(err), 'Could not send'); } finally { setBusy(false); }
  }
  function addFiles(e) {
    const picked = [...e.target.files]; e.target.value = '';
    const bad = picked.find((x) => x.size > MAX || !/\.(pdf|jpe?g|png)$/i.test(x.name));
    if (bad) { warn(`${bad.name}: only PDF, JPG or PNG up to 5 MB.`, 'Please check'); return; }
    if (form.files.length + picked.length > 3) { warn('At most 3 documents.', 'Please check'); return; }
    setForm({ ...form, files: [...form.files, ...picked] });
  }
  async function cancel(r) {
    if (!(await confirm({ title: 'Cancel this leave request?', text: range(r), confirmText: 'Cancel request', danger: true }))) return;
    try { const { data: x } = await api.post(`/student-leave/${r.studentLeaveRequestId}/cancel`); toast(x.message); load(); } catch (err) { warn(errorText(err), 'Could not cancel'); }
  }
  async function decide(r, action) {
    const reject = action === 'Reject';
    const remarks = await ask({ title: `${action} ${r.studentName}'s leave?`, text: range(r), input: 'textarea', required: reject, danger: reject, placeholder: reject ? 'Reason (shown to the student)' : 'Remarks (optional)', confirmText: action });
    if (remarks == null) return;
    try { const { data: x } = await api.post(`/student-leave/${r.studentLeaveRequestId}/decision`, { action, remarks }); toast(x.message); load(); } catch (err) { warn(errorText(err), 'Could not save'); }
  }

  return (
    <div className="lv">
      <section className="sa-hero leave">
        <div className="sa-hero-text">
          <span className="sa-kicker">{screenArt('STUDENT_LEAVE', 20)} Student Leave</span>
          <h2>Student Leave</h2>
          <p>{staff ? 'Leave requests from students, with their medical certificates and letters.' : 'Not well, or a family function? Ask your class teacher for leave here and follow the reply.'}</p>
          <ol className="sa-steps">
            <li><i aria-hidden="true">✍️</i>Apply with the dates and reason</li>
            <li><i aria-hidden="true">👩‍🏫</i>Class teacher checks</li>
            <li><i aria-hidden="true">✅</i>Approved or rejected here</li>
          </ol>
          {data?.mode === 'student' && rights.canAdd && data.teacher?.classTeacherName && <button className="btn primary" onClick={() => setForm({ category: 'Medical', fromDate: isoDate(), toDate: isoDate(), daySession: 'Full', reason: '', files: [] })}>+ Apply for leave</button>}
        </div>
        <StudentLeaveArt />
      </section>
      <Flash error={error} />
      {!data && !error && <div className="muted">Loading…</div>}
      {data?.mode === 'student' && (data.teacher?.classTeacherName
        ? <p className="muted small">{data.teacher.classSectionName}: your request goes to your class teacher, <b>{data.teacher.classTeacherName}</b>.</p>
        : <div className="alert info">{data.teacher?.classSectionName ?? 'Your class'} has no class teacher yet, so leave cannot be applied for here. Please contact the school office.</div>)}
      {staff && <p className="muted small">{data.readOnly ? 'All classes, view only: only the class teacher approves or rejects.' : 'Requests of the students you are class teacher of. Subject teachers do not see or decide them.'}</p>}
      {data && <div className="hw-tiles">
        <button type="button" className={`hw-tile ${!status ? 'on' : ''}`} style={{ '--c': '#0f172a' }} onClick={() => setStatus('')}><b>{rows.length}</b><span>📋 All requests</span></button>
        {STATUSES.map((s) => <button key={s} type="button" className={`hw-tile ${status === s ? 'on' : ''}`} style={{ '--c': COLOR[s] }} onClick={() => setStatus(s)}><b>{rows.filter((r) => r.status === s).length}</b><span>{STATUS_ICON[s]} {s}</span></button>)}
      </div>}
      <div className="lv-list">
        {list.map((r) => (
          <Request key={r.studentLeaveRequestId} r={r} staff={staff}>
            {r.status === 'Pending' && (!staff ? <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel</button>
              : rights.canEdit && data.staffId != null && data.staffId === r.classTeacherStaffId && <>
                <button type="button" className="btn small danger" onClick={() => decide(r, 'Reject')}>Reject</button>
                <button type="button" className="btn small primary" onClick={() => decide(r, 'Approve')}>Approve</button></>)}
          </Request>
        ))}
        {data && list.length === 0 && <div className="card mp-empty sa-empty"><StudentLeaveArt size={120} /><b>No leave requests here</b>{data.mode === 'student' && <span className="muted small">Press “+ Apply for leave” when you need a day off.</span>}</div>}
      </div>

      {form && (
        <Drawer kicker="Student Leave" title="Apply for leave" onClose={() => setForm(null)} onSubmit={apply}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send to class teacher'}</button></>}>
          <div className="lv-pick">{CATS.map(([k, i, l, hint]) => <button key={k} type="button" className={`lv-pick-btn sa-pick ${form.category === k ? 'on' : ''}`} onClick={() => setForm({ ...form, category: k })}><span className="sa-pick-ico" aria-hidden="true">{i}</span><b>{l}</b><small className="muted">{hint}</small></button>)}</div>
          <div className="form-grid drawer-grid">
            <label className="wide">Day<select value={form.daySession} onChange={(e) => setForm({ ...form, daySession: e.target.value })}><option value="Full">Full day(s)</option><option value="FN">Forenoon only</option><option value="AN">Afternoon only</option></select></label>
            <label>From <span className="req">*</span><DateInput value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value, toDate: form.toDate < e.target.value ? e.target.value : form.toDate })} /></label>
            {form.daySession === 'Full' && <label>To <span className="req">*</span><DateInput value={form.toDate} min={form.fromDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></label>}
            <label className="wide">Reason <span className="req">*</span><textarea rows={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
            <label className="wide">Medical certificate or other documents (optional; up to 3, PDF / JPG / PNG, 5 MB each)
              <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={addFiles} /></label>
          </div>
          <div className="sv-docs">{form.files.map((x, i) => <button key={`${x.name}${i}`} type="button" className="chip" title="Remove" onClick={() => setForm({ ...form, files: form.files.filter((_, j) => j !== i) })}>📎 {x.name} ✕</button>)}</div>
        </Drawer>
      )}
    </div>
  );
}
