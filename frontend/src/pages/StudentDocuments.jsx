import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { DocumentChecklist } from '../components/documents.jsx';

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** "1v,2,5v" -> Map(typeId -> verified?) */
const parseKeys = (s) => new Map((s ?? '').split(',').filter(Boolean).map((k) => [Number(k.replace('v', '')), k.endsWith('v')]));

/**
 * Student Documents: a class-section at a glance - which documents each student has given (verified / uploaded /
 * missing) - and the full checklist of one student to upload, view, verify or remove each document.
 */
export default function StudentDocuments({ rights }) {
  const lookups = useLookups(['class-sections']);
  const classes = lookups['class-sections'] ?? [];
  const [csa, setCsa] = useState('');
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [student, setStudent] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { if (!csa && classes.length) setCsa(String(classes[0].id)); }, [classes, csa]);

  const load = useCallback(() => {
    if (!csa) return;
    api.get(`/student-documents/class/${csa}`).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [csa]);
  useEffect(() => { setData(null); setStudent(null); load(); }, [load]);

  const types = data?.types ?? [];
  const students = useMemo(() => (data?.students ?? []).map((s) => ({ ...s, keys: parseKeys(s.documentKeys) })), [data]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return students.filter((s) => (!t || `${s.studentName} ${s.admissionNo} ${s.rollNo ?? ''}`.toLowerCase().includes(t))
      && (show === 'all' || (show === 'missing' && s.missingMandatory > 0) || (show === 'unverified' && s.uploadedCount > s.verifiedCount)
        || (show === 'complete' && s.missingMandatory === 0)));
  }, [students, q, show]);

  const totals = useMemo(() => ({
    students: students.length,
    complete: students.filter((s) => s.missingMandatory === 0).length,
    files: students.reduce((a, s) => a + s.uploadedCount, 0),
    verified: students.reduce((a, s) => a + s.verifiedCount, 0),
  }), [students]);

  return (
    <div>
      <div className="page-head">
        <h2>Student Documents</h2>
        <div className="spacer" />
        <select value={csa} onChange={(e) => setCsa(e.target.value)}>
          {classes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <input className="search" placeholder="Name, admission no, roll…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">
        Upload each student's Birth Certificate, Aadhaar Card, Previous School TC and other documents separately (PDF, JPG or PNG, up to 5 MB).
        The office ticks a document as verified after checking the original. The list of documents is set in Document Type Master.
      </p>
      <Flash error={error} />

      {data && (
        <div className="hw-tiles doc-tiles">
          <button type="button" className={`hw-tile ${show === 'all' ? 'on' : ''}`} onClick={() => setShow('all')}><b>{totals.students}</b><span>Students</span></button>
          <button type="button" className={`hw-tile good ${show === 'complete' ? 'on' : ''}`} onClick={() => setShow('complete')}><b>{totals.complete}</b><span>All required received</span></button>
          <button type="button" className={`hw-tile bad ${show === 'missing' ? 'on' : ''}`} onClick={() => setShow('missing')}><b>{totals.students - totals.complete}</b><span>Required missing</span></button>
          <button type="button" className={`hw-tile warn ${show === 'unverified' ? 'on' : ''}`} onClick={() => setShow('unverified')}><b>{totals.files - totals.verified}</b><span>Waiting for verification</span></button>
        </div>
      )}

      {student && (
        <div className="card doc-student">
          <div className="record-head">
            <AuthImg url={photoUrl('student', student.studentId, student.photoPath)} alt="" className="grid-photo lg"
              fallback={<span className={`grid-photo lg none ${student.gender === 'Female' ? 'f' : ''}`}>{initials(student.studentName)}</span>} />
            <div>
              <h3 style={{ margin: 0 }}>{student.studentName}</h3>
              <div className="muted small">{student.admissionNo} · roll {student.rollNo ?? '—'} · {classes.find((c) => String(c.id) === csa)?.name}</div>
            </div>
            <div className="spacer" />
            <button type="button" className="btn" onClick={() => setStudent(null)}>Close</button>
          </div>
          <DocumentChecklist studentId={student.studentId} canEdit={rights.canEdit} onChanged={load} />
        </div>
      )}

      {data && (
        <div className="card table-card">
          <div className="table-wrap">
            <table className="grid doc-matrix">
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Student</th>
                  {types.map((t) => <th key={t.documentTypeId} className="doc-col" title={t.documentTypeName}>{t.documentTypeName}{t.isMandatory && <span className="req">*</span>}</th>)}
                  <th>Progress</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((s) => {
                  const pct = types.length ? Math.round((s.uploadedCount / types.length) * 100) : 0;
                  return (
                    <tr key={s.studentId} className={student?.studentId === s.studentId ? 'row-on' : ''}>
                      <td>{s.rollNo ?? '—'}</td>
                      <td>
                        <div className="doc-who">
                          <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt="" className="grid-photo"
                            fallback={<span className={`grid-photo none ${s.gender === 'Female' ? 'f' : ''}`}>{initials(s.studentName)}</span>} />
                          <div><b>{s.studentName}</b><div className="muted small">{s.admissionNo}</div></div>
                        </div>
                      </td>
                      {types.map((t) => {
                        const has = s.keys.has(t.documentTypeId);
                        const ok = s.keys.get(t.documentTypeId);
                        const cls = ok ? 'verified' : has ? 'pending' : t.isMandatory ? 'missing' : 'none';
                        const tip = `${t.documentTypeName}: ${ok ? 'verified' : has ? 'uploaded, not verified' : 'not uploaded'}`;
                        return <td key={t.documentTypeId} className="doc-col"><span className={`doc-dot ${cls}`} title={tip} aria-label={tip}>{ok ? '✓' : has ? '•' : t.isMandatory ? '!' : ''}</span></td>;
                      })}
                      <td>
                        <div className="doc-bar" title={`${s.uploadedCount} of ${types.length} uploaded, ${s.verifiedCount} verified`}>
                          <span style={{ width: `${pct}%` }} />
                        </div>
                        <div className="muted small">{s.uploadedCount}/{types.length} · {s.verifiedCount} verified</div>
                      </td>
                      <td><button type="button" className="btn small" onClick={() => { setStudent(s); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{rights.canEdit ? 'Upload / view' : 'View'}</button></td>
                    </tr>
                  );
                })}
                {list.length === 0 && <tr><td colSpan={types.length + 4} className="muted">No students match.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="doc-legend muted small">
            <span><span className="doc-dot verified">✓</span> verified</span>
            <span><span className="doc-dot pending">•</span> uploaded, not verified</span>
            <span><span className="doc-dot missing">!</span> required, missing</span>
            <span><span className="doc-dot none" /> not given</span>
            <span><span className="req">*</span> required document</span>
          </div>
        </div>
      )}
    </div>
  );
}
