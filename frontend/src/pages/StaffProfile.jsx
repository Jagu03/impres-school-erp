import { useCallback, useEffect, useState } from 'react';
import { EditBtn, DeleteBtn } from '../components/ui.jsx';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { AuthImg, PhotoBox, photoUrl } from '../components/photo.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { buildJoiningLetterPdf, downloadBytes, fill, letterValues } from '../components/letterPdf.js';
import { BalanceTiles } from './Leave.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

const DOC_TYPES = [['Resume', 'Resume / CV'], ['JoiningLetter', 'Joining letter'], ['Qualification', 'Qualification certificate'], ['Experience', 'Experience certificate'], ['IdProof', 'ID proof'], ['Other', 'Other']];
const DOC_LABEL = Object.fromEntries(DOC_TYPES);
const SOCIAL = [['linkedInUrl', 'LinkedIn'], ['facebookUrl', 'Facebook'], ['instagramUrl', 'Instagram'], ['otherProfileUrl', 'Website / other']];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const hm = (m) => `${Math.floor((m ?? 0) / 60)}h ${String((m ?? 0) % 60).padStart(2, '0')}m`;
const mask = (v) => (v ? `•••• ${String(v).slice(-4)}` : '—');
const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : u ? `https://${u}` : null);
const kb = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
const years = (from) => { if (!from) return null; const d = (Date.now() - new Date(from)) / (365.25 * 864e5); return d < 0 ? 0 : Math.floor(d * 10) / 10; };

function Info({ label, children }) {
  return <div className="spf-info"><span className="muted small">{label}</span><b>{children || '—'}</b></div>;
}

async function openFile(id) {
  const w = window.open('', '_blank');
  try {
    const r = await api.get(`/staff-profile/documents/${id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (w) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { w?.close(); warn(errorText(e), 'Could not open'); }
}

/**
 * Staff Profile: personal and job details, a dashboard (subjects, classes, weekly teaching hours, last login), assigned
 * classes and subjects, documents, bank / address / social details, previous institutions, leave and attendance, and
 * the joining letter (PDF from a template). Teachers see their own profile only.
 */
export default function StaffProfile({ rights }) {
  const { session, rights: rightsOf } = useAuth();
  const canPhoto = !!rightsOf?.('STAFF')?.canEdit;   // the photo upload needs Staff Details edit right
  const isTeacher = session.user.role === 'Teacher';
  const staffList = useLookups(isTeacher ? [] : ['staff'])['staff'] ?? [];
  const school = useSchoolProfile();
  const [staffId, setStaffId] = useState('');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [edit, setEdit] = useState(null);
  const [prev, setPrev] = useState(null);
  const [upload, setUpload] = useState(null);
  const [letter, setLetter] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isTeacher) api.get('/staff-profile/me').then((r) => setStaffId(r.data.staffId ? String(r.data.staffId) : '-'));
  }, [isTeacher]);
  useEffect(() => { if (!isTeacher && !staffId && staffList.length) setStaffId(String(staffList[0].id)); }, [isTeacher, staffId, staffList]);

  const load = useCallback(() => {
    if (!staffId || staffId === '-') return;
    setError('');
    api.get(`/staff-profile/${staffId}`).then((r) => setData(r.data)).catch((e) => { setData(null); setError(errorText(e)); });
  }, [staffId]);
  useEffect(load, [load]);

  const p = data?.profile;
  const canEdit = rights.canEdit;
  const letterhead = { schoolName: session.school?.schoolName, ...(school ?? {}) };

  async function saveDetails(e) {
    e.preventDefault(); setBusy(true);
    try { const { data: r } = await api.put(`/staff-profile/${staffId}`, { ...edit, monthlySalary: edit.monthlySalary === '' ? null : edit.monthlySalary }); toast(r.message); setEdit(null); load(); }
    catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }
  async function savePrev(e, remove) {
    e?.preventDefault?.();
    const body = remove ? { ...remove, isActive: false } : prev;
    if (!remove && (body.institutionName ?? '').trim().length < 3) { warn('Enter the school / institution name.', 'Please check'); return; }
    if (remove && !(await confirm({ title: `Remove ${remove.institutionName}?`, confirmText: 'Remove', danger: true }))) return;
    try {
      const { data: r } = await api.post(`/staff-profile/${staffId}/previous`, { ...body, previousEmploymentId: body.previousEmploymentId ?? 0, fromDate: body.fromDate ? String(body.fromDate).slice(0, 10) : null, toDate: body.toDate ? String(body.toDate).slice(0, 10) : null, isActive: body.isActive ?? true });
      toast(r.message); setPrev(null); load();
    } catch (err) { warn(errorText(err), 'Could not save'); }
  }
  async function sendFile(file, documentType, remarks) {
    const f = new FormData(); f.append('file', file); f.append('documentType', documentType); if (remarks) f.append('remarks', remarks);
    const { data: r } = await api.post(`/staff-profile/${staffId}/documents`, f, { headers: { 'Content-Type': 'multipart/form-data' } });
    return r.message;
  }
  async function saveUpload(e) {
    e.preventDefault();
    if (!upload.file) { warn('Choose the file (PDF, JPG or PNG, up to 5 MB).', 'Please check'); return; }
    if (upload.file.size > 5 * 1048576) { warn('The file must be 5 MB or smaller.', 'Please check'); return; }
    setBusy(true);
    try { toast(await sendFile(upload.file, upload.documentType, upload.remarks)); setUpload(null); load(); } catch (err) { warn(errorText(err), 'Could not upload'); } finally { setBusy(false); }
  }
  async function removeDoc(d) {
    if (!(await confirm({ title: `Remove ${d.fileName}?`, text: DOC_LABEL[d.documentType], confirmText: 'Remove', danger: true }))) return;
    try { const { data: r } = await api.delete(`/staff-profile/documents/${d.staffDocumentId}`); toast(r.message); load(); } catch (err) { warn(errorText(err), 'Could not remove'); }
  }

  async function openLetter() {
    try {
      const { data: t } = await api.get('/data/LETTER_TEMPLATE');
      const list = t.filter((x) => x.isActive);
      if (!list.length) { warn('Create a joining letter template first (Staff → Joining Letter Templates).', 'No template'); return; }
      const def = list.find((x) => x.isDefault) ?? list[0];
      setLetter({ templates: list, templateId: def.letterTemplateId, letterDate: isoDate(), refNo: `${(p.staffCode ?? 'STF')}/JL/${new Date().getFullYear()}`,
        monthlySalary: p.monthlySalary ?? '', payScale: p.payScale ?? '', probationMonths: 6, reportingTo: p.reportingTo ?? '' });
    } catch (err) { warn(errorText(err), 'Could not load templates'); }
  }
  async function makeLetter(save) {
    const template = letter.templates.find((x) => x.letterTemplateId === Number(letter.templateId));
    setBusy(true);
    try {
      const values = letterValues(p, letterhead.schoolName, letter);
      const bytes = await buildJoiningLetterPdf({ template, values, letterhead, refNo: letter.refNo });
      const name = `Joining-Letter-${(p.staffCode || p.staffName).replace(/\W+/g, '-')}.pdf`;
      if (save) { toast(await sendFile(new File([bytes], name, { type: 'application/pdf' }), 'JoiningLetter', `Generated ${fmtDate(letter.letterDate)} (${template.templateName})`)); load(); }
      else downloadBytes(bytes, name);
    } catch (err) { warn(errorText(err), 'Could not create the letter'); } finally { setBusy(false); }
  }

  if (isTeacher && staffId === '-') return <div className="alert info">Your login is not linked to a staff record. Ask the admin to link it in Staff Details.</div>;

  const present = (data?.attendance ?? []).reduce((a, r) => a + (r.status === 'Present' || r.status === 'On Duty' ? 1 : r.status === 'Half Day' ? 0.5 : 0), 0);
  const tpl = letter ? letter.templates.find((x) => x.letterTemplateId === Number(letter.templateId)) : null;

  return (
    <div className="spf">
      <div className="page-head">
        <h2>Staff Profile</h2>
        <div className="spacer" />
        {!isTeacher && <select value={staffId} onChange={(e) => { setStaffId(e.target.value); setTab('overview'); }} aria-label="Staff member">{staffList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
      </div>
      <Flash error={error} />
      {!p && !error && <div className="muted">Loading…</div>}
      {p && <>
        <section className="card spf-hero">
          {canPhoto ? <div className="spf-photo-edit"><PhotoBox kind="staff" id={p.staffId} photoPath={p.photoPath} name={p.staffName} canEdit onChange={() => load()} size={96} /></div> : <AuthImg url={photoUrl('staff', p.staffId, p.photoPath)} alt={p.staffName} className="spf-photo" fallback={<span className={`spf-photo av ${p.gender === 'Female' ? 'f' : ''}`}>{initials(p.staffName)}</span>} />}
          <div className="spf-id">
            <h3>{p.staffName} {!p.isActive && <span className="tag bad">relieved</span>}</h3>
            <div className="muted">{[p.designation, p.department, p.staffType].filter(Boolean).join(' · ')}</div>
            <div className="spf-chips small">
              <span className="chip">{p.staffCode}</span>
              {p.qualification && <span className="chip">🎓 {p.qualification}</span>}
              <span className="chip">📅 Joined {fmtDate(p.dateOfJoining)}</span>
              {p.email && <a className="chip" href={`mailto:${p.email}`}>✉ {p.email}</a>}
              {p.mobileNo && <a className="chip" href={`tel:${p.mobileNo}`}>☎ {p.mobileNo}</a>}
              {SOCIAL.map(([k, l]) => p[k] && <a key={k} className="chip" href={safeUrl(p[k])} target="_blank" rel="noopener noreferrer">🔗 {l}</a>)}
            </div>
          </div>
          {canEdit && <div className="spf-hero-acts">
            <button type="button" className="btn" onClick={() => setEdit(Object.fromEntries(['permanentAddress', 'city', 'stateName', 'pincode', 'alternateMobile', 'panNo', 'bankName', 'bankAccountName', 'bankAccountNo', 'bankIfsc', 'bankBranch', 'linkedInUrl', 'facebookUrl', 'instagramUrl', 'otherProfileUrl', 'monthlySalary', 'payScale', 'reportingTo'].map((k) => [k, p[k] ?? ''])))}>Edit details</button>
            <button type="button" className="btn primary" onClick={openLetter}>Joining letter</button>
          </div>}
        </section>

        <div className="hw-tiles">
          <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{p.subjectCount}</b><span>Subjects assigned</span></div>
          <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{p.classCount}</b><span>Classes assigned{p.classTeacherOf ? ` · class teacher of ${p.classTeacherOf}` : ''}</span></div>
          <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{hm(p.weeklyMinutes)}</b><span>Weekly teaching ({p.weeklyPeriods} periods)</span></div>
          <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{years(p.dateOfJoining) ?? '—'}{p.experienceYears ? ` + ${p.experienceYears}` : ''}</b><span>Years here{p.experienceYears ? ' + earlier experience' : ''}</span></div>
          <div className="hw-tile static" style={{ '--c': '#0f172a' }}><b style={{ fontSize: 15 }}>{p.lastLoginDateTime ? fmtDateTime(p.lastLoginDateTime) : 'Never'}</b><span>Last login{p.loginsLast30Days ? ` · ${p.loginsLast30Days} in 30 days` : ''}</span></div>
        </div>

        <div className="sr-tabs" role="tablist">
          {[['overview', 'Overview'], ['assign', `Classes & subjects (${data.allotments.length})`], ['docs', `Documents (${data.documents.length})`], ['previous', `Previous institutions (${data.previous.length})`], ['leave', 'Leave & attendance']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`sr-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="spf-grid">
            <section className="card"><div className="lp-sec">Personal &amp; job</div><div className="spf-infos">
              <Info label="Staff code">{p.staffCode}</Info><Info label="Gender">{p.gender}</Info><Info label="Date of birth">{fmtDate(p.dob)}</Info><Info label="Blood group">{p.bloodGroup}</Info>
              <Info label="Qualification">{p.qualification}</Info><Info label="Experience before joining">{p.experienceYears != null ? `${p.experienceYears} years` : ''}</Info>
              <Info label="Date of joining">{fmtDate(p.dateOfJoining)}</Info><Info label="Reporting to">{p.reportingTo}</Info>
              <Info label="Login">{p.loginUserName}</Info><Info label="Last login from">{p.lastLoginIp}</Info>
            </div></section>
            <section className="card"><div className="lp-sec">Contact &amp; address</div><div className="spf-infos">
              <Info label="Mobile">{p.mobileNo}</Info><Info label="Alternate mobile">{p.alternateMobile}</Info><Info label="Email">{p.email}</Info><Info label="Emergency contact">{p.emergencyContactNo}</Info>
              <div className="spf-info wide"><span className="muted small">Present address</span><b>{p.address || '—'}</b></div>
              <div className="spf-info wide"><span className="muted small">Permanent address</span><b>{[p.permanentAddress, p.city, p.stateName, p.pincode].filter(Boolean).join(', ') || '—'}</b></div>
            </div></section>
            {canEdit && <section className="card"><div className="lp-sec">Bank &amp; salary <span className="muted small">(office only)</span></div><div className="spf-infos">
              <Info label="Bank">{p.bankName}</Info><Info label="Branch">{p.bankBranch}</Info><Info label="Account name">{p.bankAccountName}</Info>
              <Info label="Account number">{mask(p.bankAccountNo)}</Info><Info label="IFSC">{p.bankIfsc}</Info><Info label="PAN">{mask(p.panNo)}</Info>
              <Info label="Monthly salary">{p.monthlySalary != null ? `₹ ${Number(p.monthlySalary).toLocaleString('en-IN')}` : ''}</Info><Info label="Pay scale">{p.payScale}</Info>
            </div></section>}
          </div>
        )}

        {tab === 'assign' && (
          <div className="card table-wrap">
            <table>
              <thead><tr><th>Class-section</th><th>Subject</th></tr></thead>
              <tbody>
                {data.allotments.map((a) => <tr key={a.teacherSubjectAllotmentId}><td><b>{a.classSectionName}</b></td><td>{a.subjectName}</td></tr>)}
                {data.allotments.length === 0 && <tr><td colSpan={2} className="muted center">No subjects allotted (Timetable → Teacher-Subject Allotment).</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'docs' && <>
          {canEdit && <div className="hw-toolbar"><div className="spacer" /><button type="button" className="btn primary" onClick={() => setUpload({ documentType: 'Resume', remarks: '', file: null })}>+ Upload document</button></div>}
          <div className="spf-docs">
            {DOC_TYPES.map(([k, l]) => {
              const items = data.documents.filter((d) => d.documentType === k);
              return (
                <section key={k} className={`card spf-doc ${items.length ? 'has' : ''}`}>
                  <div className="spf-doc-head"><b>{l}</b><span className={`tag ${items.length ? 'ok' : ''}`}>{items.length ? `${items.length} file${items.length > 1 ? 's' : ''}` : 'missing'}</span></div>
                  {items.map((d) => (
                    <div key={d.staffDocumentId} className="spf-file small">
                      <button type="button" className="btn small link" onClick={() => openFile(d.staffDocumentId)}>{d.contentType === 'application/pdf' ? '📄' : '🖼️'} {d.fileName}</button>
                      <span className="muted">{kb(d.sizeBytes)} · {fmtDate(d.createdDateTime)}{d.remarks ? ` · ${d.remarks}` : ''}</span>
                      {canEdit && <button type="button" className="btn small danger" onClick={() => removeDoc(d)} aria-label={`Remove ${d.fileName}`}>✕</button>}
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
        </>}

        {tab === 'previous' && <>
          {canEdit && <div className="hw-toolbar"><div className="spacer" /><button type="button" className="btn primary" onClick={() => setPrev({ institutionName: '', designation: '', subjectsTaught: '', fromDate: '', toDate: '', reasonForLeaving: '' })}>+ Add previous institution</button></div>}
          <div className="spf-timeline">
            {data.previous.map((x) => (
              <div key={x.previousEmploymentId} className="card spf-prev">
                <div><b>{x.institutionName}</b><div className="muted small">{[x.designation, x.subjectsTaught].filter(Boolean).join(' · ')}</div>
                  <div className="small">{fmtDate(x.fromDate) || '?'} – {fmtDate(x.toDate) || '?'}{x.reasonForLeaving ? ` · Left: ${x.reasonForLeaving}` : ''}</div></div>
                <div className="spacer" />
                {canEdit && <><EditBtn onClick={() => setPrev({ ...x, fromDate: String(x.fromDate ?? '').slice(0, 10), toDate: String(x.toDate ?? '').slice(0, 10) })} />
                  <DeleteBtn label="Remove" onClick={() => savePrev(null, x)} /></>}
              </div>
            ))}
            {data.previous.length === 0 && <div className="muted">No previous schools / institutions recorded.</div>}
          </div>
        </>}

        {tab === 'leave' && <>
          <BalanceTiles balance={data.leave} />
          <div className="spf-grid">
            <section className="card"><div className="lp-sec">Recent leave requests</div>
              {data.leaveRequests.map((r) => <div key={r.leaveRequestId} className="spf-file small"><span className="lv-code">{r.shortCode}</span><b>{fmtDate(r.fromDate)}{String(r.toDate).slice(0, 10) !== String(r.fromDate).slice(0, 10) ? ` – ${fmtDate(r.toDate)}` : ''}</b><span>{r.totalDays} d</span><div className="spacer" /><span className="tag">{r.status}</span></div>)}
              {data.leaveRequests.length === 0 && <div className="muted small">No leave requests.</div>}
            </section>
            <section className="card"><div className="lp-sec">This month's attendance</div>
              <div className="spf-infos">
                <Info label="Days present">{String(present)}</Info>
                <Info label="Worked">{hm(data.attendance.reduce((a, r) => a + (r.workedMinutes ?? 0), 0))}</Info>
                <Info label="Late arrivals">{String(data.attendance.filter((r) => r.lateMinutes > 0).length)}</Info>
                <Info label="Early departures">{String(data.attendance.filter((r) => r.earlyMinutes > 0).length)}</Info>
              </div>
            </section>
          </div>
        </>}
      </>}

      {edit && (
        <Drawer wide kicker={p.staffName} title="Address, bank, salary and social profiles" onClose={() => setEdit(null)} onSubmit={saveDetails}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
          <div className="lp-sec">Address</div>
          <div className="form-grid drawer-grid">
            <label className="wide">Permanent address<textarea rows={2} maxLength={500} value={edit.permanentAddress} onChange={(e) => setEdit({ ...edit, permanentAddress: e.target.value })} /></label>
            <label>City<input maxLength={100} value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></label>
            <label>State<input maxLength={60} value={edit.stateName} onChange={(e) => setEdit({ ...edit, stateName: e.target.value })} /></label>
            <label>Pincode<input maxLength={6} inputMode="numeric" value={edit.pincode} onChange={(e) => setEdit({ ...edit, pincode: e.target.value.replace(/\D/g, '') })} /></label>
            <label>Alternate mobile<input maxLength={15} value={edit.alternateMobile} onChange={(e) => setEdit({ ...edit, alternateMobile: e.target.value })} /></label>
          </div>
          <div className="lp-sec">Bank &amp; salary</div>
          <div className="form-grid drawer-grid">
            <label>Bank name<input maxLength={100} value={edit.bankName} onChange={(e) => setEdit({ ...edit, bankName: e.target.value })} /></label>
            <label>Branch<input maxLength={100} value={edit.bankBranch} onChange={(e) => setEdit({ ...edit, bankBranch: e.target.value })} /></label>
            <label>Account holder name<input maxLength={150} value={edit.bankAccountName} onChange={(e) => setEdit({ ...edit, bankAccountName: e.target.value })} /></label>
            <label>Account number<input maxLength={18} inputMode="numeric" autoComplete="off" value={edit.bankAccountNo} onChange={(e) => setEdit({ ...edit, bankAccountNo: e.target.value.replace(/\D/g, '') })} /></label>
            <label>IFSC<input maxLength={11} value={edit.bankIfsc} onChange={(e) => setEdit({ ...edit, bankIfsc: e.target.value.toUpperCase() })} placeholder="e.g. SBIN0001234" /></label>
            <label>PAN<input maxLength={10} autoComplete="off" value={edit.panNo} onChange={(e) => setEdit({ ...edit, panNo: e.target.value.toUpperCase() })} placeholder="e.g. ABCDE1234F" /></label>
            <label>Monthly salary (₹)<input type="number" min={0} step="0.01" value={edit.monthlySalary} onChange={(e) => setEdit({ ...edit, monthlySalary: e.target.value })} /></label>
            <label>Pay scale<input maxLength={100} value={edit.payScale} onChange={(e) => setEdit({ ...edit, payScale: e.target.value })} /></label>
            <label className="wide">Reporting to<input maxLength={150} value={edit.reportingTo} onChange={(e) => setEdit({ ...edit, reportingTo: e.target.value })} placeholder="e.g. The Principal" /></label>
          </div>
          <div className="lp-sec">Social media profiles</div>
          <div className="form-grid drawer-grid">
            {SOCIAL.map(([k, l]) => <label key={k}>{l}<input maxLength={300} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} placeholder="https://…" /></label>)}
          </div>
        </Drawer>
      )}

      {prev && (
        <Drawer kicker={p.staffName} title={prev.previousEmploymentId ? 'Edit previous institution' : 'Previous school / institution'} onClose={() => setPrev(null)} onSubmit={savePrev}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setPrev(null)}>Cancel</button><button className="btn primary">Save</button></>}>
          <div className="form-grid drawer-grid">
            <label className="wide">School / institution <span className="req">*</span><input maxLength={200} value={prev.institutionName} onChange={(e) => setPrev({ ...prev, institutionName: e.target.value })} /></label>
            <label>Designation<input maxLength={100} value={prev.designation ?? ''} onChange={(e) => setPrev({ ...prev, designation: e.target.value })} /></label>
            <label>Subjects taught<input maxLength={200} value={prev.subjectsTaught ?? ''} onChange={(e) => setPrev({ ...prev, subjectsTaught: e.target.value })} /></label>
            <label>From<DateInput value={prev.fromDate ?? ''} onChange={(e) => setPrev({ ...prev, fromDate: e.target.value })} /></label>
            <label>To<DateInput value={prev.toDate ?? ''} onChange={(e) => setPrev({ ...prev, toDate: e.target.value })} /></label>
            <label className="wide">Reason for leaving<input maxLength={300} value={prev.reasonForLeaving ?? ''} onChange={(e) => setPrev({ ...prev, reasonForLeaving: e.target.value })} /></label>
          </div>
        </Drawer>
      )}

      {upload && (
        <Drawer kicker={p.staffName} title="Upload document" onClose={() => setUpload(null)} onSubmit={saveUpload}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setUpload(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button></>}>
          <div className="form-grid drawer-grid">
            <label className="wide">Document<select value={upload.documentType} onChange={(e) => setUpload({ ...upload, documentType: e.target.value })}>{DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="wide">File (PDF, JPG or PNG, up to 5 MB)<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => setUpload({ ...upload, file: e.target.files?.[0] ?? null })} /></label>
            <label className="wide">Remarks<input maxLength={200} value={upload.remarks} onChange={(e) => setUpload({ ...upload, remarks: e.target.value })} /></label>
          </div>
        </Drawer>
      )}

      {letter && tpl && (
        <Drawer wide kicker={`Joining letter · ${p.staffName}`} title="Generate joining letter" onClose={() => setLetter(null)} onSubmit={(e) => { e.preventDefault(); makeLetter(false); }}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setLetter(null)}>Close</button>
            <button type="button" className="btn" disabled={busy} onClick={() => makeLetter(true)}>Save to documents</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Download PDF'}</button></>}>
          <div className="form-grid drawer-grid">
            <label className="wide">Template<select value={letter.templateId} onChange={(e) => setLetter({ ...letter, templateId: Number(e.target.value) })}>{letter.templates.map((t) => <option key={t.letterTemplateId} value={t.letterTemplateId}>{t.templateName}{t.isDefault ? ' (default)' : ''}</option>)}</select></label>
            <label>Letter date<DateInput value={letter.letterDate} onChange={(e) => setLetter({ ...letter, letterDate: e.target.value })} /></label>
            <label>Reference no<input maxLength={60} value={letter.refNo} onChange={(e) => setLetter({ ...letter, refNo: e.target.value })} /></label>
            <label>Monthly salary (₹)<input type="number" min={0} value={letter.monthlySalary} onChange={(e) => setLetter({ ...letter, monthlySalary: e.target.value })} /></label>
            <label>Pay scale<input maxLength={100} value={letter.payScale} onChange={(e) => setLetter({ ...letter, payScale: e.target.value })} /></label>
            <label>Probation (months)<input type="number" min={0} max={36} value={letter.probationMonths} onChange={(e) => setLetter({ ...letter, probationMonths: e.target.value })} /></label>
            <label>Reporting to<input maxLength={150} value={letter.reportingTo} onChange={(e) => setLetter({ ...letter, reportingTo: e.target.value })} /></label>
          </div>
          <div className="lp-sec">Preview</div>
          <div className="spf-letter">
            {(() => {
              const v = letterValues(p, letterhead.schoolName, letter);
              const b = (s) => fill(s, v).split('**').map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));
              return <>
                <div className="spf-letter-head"><b>{letterhead.schoolName}</b><span className="muted small">{letterhead.address}</span></div>
                <div className="spf-letter-ref small"><span>Ref: {letter.refNo}</span><span>Date: {v.LetterDate}</span></div>
                <p><b>Subject: {fill(tpl.subject, v)}</b></p>
                {String(tpl.body).split(/\r?\n/).filter((l) => l.trim()).map((l, i) => <p key={i}>{b(l)}</p>)}
                {tpl.terms && <><b>Terms and conditions</b><ol>{String(tpl.terms).split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean).map((l, i) => <li key={i}>{b(l)}</li>)}</ol></>}
                <p className="spf-letter-sign">For <b>{v.SchoolName}</b><br /><br />{tpl.signatoryName && <><b>{tpl.signatoryName}</b><br /></>}{tpl.signatoryTitle}</p>
              </>;
            })()}
          </div>
        </Drawer>
      )}
    </div>
  );
}
