import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, ask, toast, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { buildCertificatePdf, downloadBytes } from '../components/letterPdf.js';
import { fmtDate, isoDate } from '../format.js';
import { useMore } from './ApplicationBoard.jsx';

const TYPES = { Bonafide: ['📃', 'Bonafide', 'Proof that the student studies here (bank, passport, scholarship, bus pass)'], Conduct: ['🌟', 'Conduct', 'Character and conduct of the student'], Study: ['📖', 'Study', 'The class and year the student studies / studied'] };

/** Student picker: type 2 letters of the name, admission number or class. */
function StudentPick({ value, onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return undefined; }
    let live = true;
    const t = setTimeout(() => api.get('/pick/students', { params: { q } }).then((r) => live && setRows(r.data)).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  if (value) return <div className="cf-picked"><b>{value.studentName}</b><span className="muted small">{value.classSectionName} · {value.admissionNo}</span><button type="button" className="btn small" onClick={() => onPick(null)}>Change</button></div>;
  return (
    <div><input value={q} autoFocus placeholder="Name, admission number or class…" aria-label="Find the student" onChange={(e) => setQ(e.target.value)} />
      <div className="cf-list">{rows.map((s) => <button key={s.studentId} type="button" onClick={() => onPick(s)}><b>{s.studentName}</b><span className="muted small">{s.classSectionName}{s.rollNo != null ? ` · Roll ${s.rollNo}` : ''} · {s.admissionNo}</span></button>)}
        {q.trim().length >= 2 && rows.length === 0 && <span className="muted small">No student found.</span>}</div></div>
  );
}

/** Certificates: issue bonafide, conduct and study certificates with a number and register; print as PDF; cancel with a reason. */
export default function Certificates({ rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const [rows, setRows] = useState(null);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/certificates').then((r) => { setRows(r.data); return r.data; }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const all = rows ?? [];
  const list = useMemo(() => (rows ?? []).filter((r) => (!type || r.certificateType === type) && (!q.trim() || `${r.studentName} ${r.certificateNo} ${r.admissionNo} ${r.className}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, type, q]);
  const [shown, more] = useMore(list);

  async function print(r) {
    try { downloadBytes(await buildCertificatePdf({ c: r, letterhead: { schoolName: session.school.schoolName, ...(profile ?? {}) } }), `${r.certificateType}-${r.studentName.replace(/\W+/g, '-')}.pdf`); }
    catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }
  async function issue(e) {
    e.preventDefault();
    const errs = [];
    if (!form.student) errs.push('Choose the student.');
    if (form.purpose.trim().length < 3) errs.push('Give the purpose.');
    if (form.type === 'Conduct' && !form.conduct.trim()) errs.push('Enter the conduct.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/certificates', { studentId: form.student.studentId, certificateType: form.type, purpose: form.purpose, conduct: form.type === 'Conduct' ? form.conduct : null, issueDate: form.issueDate });
      toast(data.message); setForm(null);
      const fresh = await load(); const c = fresh?.find((x) => x.certificateIssueId === data.certificateIssueId);
      if (c) print(c);
    } catch (err) { warn(errorText(err), 'Could not issue'); } finally { setBusy(false); }
  }
  async function cancel(r) {
    const reason = await ask({ title: `Cancel ${r.certificateNo}?`, text: r.studentName, placeholder: 'Reason', confirmText: 'Cancel certificate', danger: true });
    if (reason == null) return;
    try { const { data } = await api.post(`/certificates/${r.certificateIssueId}/cancel`, { reason }); toast(data.message); load(); } catch (e) { warn(errorText(e), 'Could not cancel'); }
  }

  return (
    <div className="hsa sf">
      <header className="hsa-head">
        <div><h2>Certificates</h2><p>Press <b>Issue certificate</b>, choose the student and the purpose. The PDF is ready at once.</p></div>
        {rights.canAdd && <button type="button" className="btn primary" onClick={() => setForm({ type: 'Bonafide', student: null, purpose: '', conduct: 'Good', issueDate: isoDate() })}>+ Issue certificate</button>}
      </header>
      <Flash error={error} />
      <section className="hsa-summary">
        <div className="hsa-cards sf-four">
          <button type="button" className={`hsa-card t-pri ${type === '' ? 'on' : ''}`} aria-pressed={type === ''} onClick={() => setType('')}><b>{all.length}</b><span>All certificates</span></button>
          {Object.entries(TYPES).map(([k, [i, l]], n) => <button key={k} type="button" className={`hsa-card ${['t-info', 't-warn', 't-ok'][n]} ${type === k ? 'on' : ''}`} aria-pressed={type === k} onClick={() => setType(type === k ? '' : k)}><b>{all.filter((r) => r.certificateType === k).length}</b><span>{i} {l}</span></button>)}
        </div>
      </section>
      <div className="hsa-tools">
        <input className="search" placeholder="Student, number, class…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a certificate" />
        {(type || q) && <span className="muted small">{list.length} shown · <button type="button" className="link-btn" onClick={() => { setType(''); setQ(''); }}>Show all</button></span>}
      </div>
      <section className="hsa-room sf-cols sf-cert">
        {shown.map((r) => (
          <div key={r.certificateIssueId} className={`hsa-row ${r.isActive ? '' : 'is-absent'}`}>
            <div className="sf-who"><span className="sf-ico" aria-hidden="true">{TYPES[r.certificateType][0]}</span><div className="hsa-who"><b>{r.studentName}</b><span>{r.className} · {r.admissionNo}</span></div></div>
            <div className="sf-cell"><b>{TYPES[r.certificateType][1]}</b><span>{r.certificateNo}</span></div>
            <div className="sf-cell"><span>{r.purpose}</span>{!r.isActive && <span className="fee-bad">Cancelled: {r.cancelReason}</span>}</div>
            <div className="sf-cell"><span>{fmtDate(r.issueDate)}</span><span>by {r.issuedByName}</span></div>
            <div className="sf-acts">{r.isActive && <><button type="button" className="btn small primary" onClick={() => print(r)}>PDF</button>{rights.canDelete && <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel</button>}</>}</div>
          </div>
        ))}
        {!rows && !error && <p className="muted center sf-none">Loading…</p>}
        {rows && list.length === 0 && <p className="muted center sf-none">{all.length ? 'No certificate matches.' : 'No certificates issued yet.'}</p>}
      </section>
      {more}
      {form && <Drawer kicker="Certificates" title="Issue certificate" onClose={() => setForm(null)} onSubmit={issue}
        footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Issue and download PDF'}</button></>}>
        <div className="lv-pick">{Object.entries(TYPES).map(([k, [i, l, d]]) => <button key={k} type="button" className={`lv-pick-btn ${form.type === k ? 'on' : ''}`} onClick={() => setForm({ ...form, type: k })}><span aria-hidden="true">{i}</span><b>{l}</b><span className="muted small">{d}</span></button>)}</div>
        <div className="lp-sec">Student</div>
        <StudentPick value={form.student} onPick={(s) => setForm({ ...form, student: s })} />
        <div className="form-grid drawer-grid">
          <label className="wide">Purpose <span className="req">*</span><input maxLength={200} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="e.g. Bank account opening" /></label>
          {form.type === 'Conduct' && <label>Conduct <span className="req">*</span><input maxLength={50} value={form.conduct} onChange={(e) => setForm({ ...form, conduct: e.target.value })} /></label>}
          <label>Date<DateInput value={form.issueDate} max={isoDate()} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} /></label>
        </div>
      </Drawer>}
    </div>
  );
}
