import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, warn } from '../components/alerts.jsx';
import { focusFirstError, tidy, validate } from '../components/validation.js';
import { Field, useLookups } from '../components/MasterPage.jsx';
import { GridTable, TypeBadge, useGrid } from '../components/ui.jsx';
import { AuthImg, PhotoBox, photoUrl } from '../components/photo.jsx';
import { DocumentChecklist } from '../components/documents.jsx';
import { useAuth } from '../auth.jsx';
import { fmtDate } from '../format.js';
import { ageOn } from './ApplicationBoard.jsx';

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const STUDENT_COLUMNS = [
  { key: 'photo', label: 'Photo', text: (r) => (r.photoPath ? 'Yes' : 'No'), filter: 'select', export: false,
    cell: (r) => <AuthImg url={photoUrl('student', r.studentId, r.photoPath)} alt="" className="grid-photo"
      fallback={<span className={`grid-photo none ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.studentName)}</span>} /> },
  { key: 'admissionNo', label: 'Admission no', text: (r) => r.admissionNo },
  { key: 'studentName', label: 'Name', text: (r) => r.studentName },
  { key: 'classSectionName', label: 'Class', text: (r) => r.classSectionName, filter: 'select' },
  { key: 'rollNo', label: 'Roll', text: (r) => r.rollNo },
  { key: 'gender', label: 'Gender', text: (r) => r.gender, filter: 'select', cell: (r) => <TypeBadge name={r.gender} /> },
  { key: 'studentType', label: 'Student type', text: (r) => r.studentType ?? 'Day Scholar', filter: 'select', cell: (r) => <span className={`stype ${r.studentType === 'Hosteller' ? 'h' : 'd'}`}>{r.studentType ?? 'Day Scholar'}</span> },
  { key: 'dob', label: 'DOB', text: (r) => r.dob },
  { key: 'fatherName', label: 'Father', text: (r) => r.fatherName },
  { key: 'mobile', label: 'Mobile', text: (r) => r.mobileNo ?? r.fatherMobileNo },
  { key: 'studentStatus', label: 'Status', text: (r) => r.studentStatus, filter: 'select', cell: (r) => <TypeBadge name={r.studentStatus} /> },
];

const sections = [
  ['Student', '🎓', [
    { name: 'admissionNo', label: 'Admission no', readOnly: true },
    { name: 'admissionDate', label: 'Admission date', type: 'date', required: true },
    { name: 'firstName', label: 'First name', required: true, maxLength: 100 },
    { name: 'middleName', label: 'Middle name', maxLength: 100 },
    { name: 'lastName', label: 'Last name', maxLength: 100 },
    { name: 'dob', label: 'Date of birth', type: 'date', required: true },
    { name: 'gender', label: 'Gender', type: 'options', options: ['Male', 'Female', 'Other'], required: true },
  { name: 'studentType', label: 'Student type', type: 'options', options: ['Day Scholar', 'Hosteller'], required: true },
    { name: 'bloodGroup', label: 'Blood group', type: 'options', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
    { name: 'religionId', label: 'Religion', type: 'select', lookup: 'religions' },
    { name: 'communityId', label: 'Community', type: 'select', lookup: 'communities' },
    { name: 'motherTongue', label: 'Mother tongue', maxLength: 50 },
    { name: 'nationality', label: 'Nationality', maxLength: 50 },
    { name: 'studentAadhaarLast4', label: 'Aadhaar (last 4 digits)', maxLength: 4 },
  ]],
  ['Parents / guardian', '👨‍👩‍👧', [
    { name: 'fatherName', label: "Father's name", maxLength: 100 },
    { name: 'fatherMobileNo', label: "Father's mobile", maxLength: 15 },
    { name: 'fatherEmail', label: "Father's email", type: 'email', maxLength: 150 },
    { name: 'fatherOccupation', label: "Father's occupation", maxLength: 100 },
    { name: 'motherName', label: "Mother's name", maxLength: 100 },
    { name: 'motherMobileNo', label: "Mother's mobile", maxLength: 15 },
    { name: 'motherEmail', label: "Mother's email", type: 'email', maxLength: 150 },
    { name: 'motherOccupation', label: "Mother's occupation", maxLength: 100 },
    { name: 'guardianName', label: 'Guardian name', maxLength: 100 },
    { name: 'guardianMobileNo', label: 'Guardian mobile', maxLength: 15 },
    { name: 'guardianRelation', label: 'Guardian relation', maxLength: 50 },
  ]],
  ['Contact', '📞', [
    { name: 'mobileNo', label: 'Mobile', maxLength: 15 },
    { name: 'email', label: 'Email', type: 'email', maxLength: 150 },
    { name: 'communicationAddress', label: 'Address', type: 'textarea', maxLength: 500, wide: true },
  ]],
];

const ALL_FIELDS = sections.flatMap(([, , fields]) => fields);
const tabOf = (field) => sections.findIndex(([, , fields]) => fields.some((f) => f.name === field));

export default function StudentRecords({ rights }) {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get('q') ?? '');   // ?q= from a dashboard link (e.g. a birthday card)
  const [csa, setCsa] = useState('');
  const [status, setStatus] = useState('Active');
  const [view, setView] = useState('cards');
  const [editing, setEditing] = useState(null);
  const [tab, setTab] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lookups = useLookups(['class-sections', 'religions', 'communities']);
  const docRights = useAuth().rights('STUDENT_DOCUMENT');

  const load = useCallback(() => {
    const params = {};
    if (q.trim()) params.q = q.trim();
    if (csa) params.classSectionAllotmentId = csa;
    api.get('/students', { params }).then((r) => { setRows(r.data); setLoaded(true); }).catch((e) => setError(errorText(e)));
  }, [q, csa]);
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);

  const statuses = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => m.set(r.studentStatus, (m.get(r.studentStatus) ?? 0) + 1));
    return [...m.entries()];
  }, [rows]);
  const [only, setOnly] = useState('');   // tile filter: Male | Female | nophoto
  const base = useMemo(() => rows.filter((r) => !status || r.studentStatus === status), [rows, status]);
  const list = useMemo(() => base.filter((r) => !only || (only === 'nophoto' ? !r.photoPath : r.gender === only)), [base, only]);
  const grid = useGrid(list, STUDENT_COLUMNS, { id: 'STUDENT_RECORD', title: 'Student Records' });
  const stats = useMemo(() => ({
    total: base.length,
    boys: base.filter((r) => r.gender === 'Male').length,
    girls: base.filter((r) => r.gender === 'Female').length,
    noPhoto: base.filter((r) => !r.photoPath).length,
  }), [base]);

  async function open(row) {
    setError(''); setNotice(''); setFieldErrors({}); setTab(0); setDirty(false);
    try {
      setEditing((await api.get(`/students/${row.studentId}`)).data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { setError(errorText(err)); }
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    const errs = validate(ALL_FIELDS, editing, { minAge: 2, maxAge: 25 });
    if (editing.admissionDate && editing.dob && editing.admissionDate <= editing.dob) errs.admissionDate = 'Admission date must be after the date of birth.';
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      const first = Math.min(...Object.keys(errs).map(tabOf).filter((i) => i >= 0));
      if (Number.isFinite(first)) setTab(first);
      warn(Object.values(errs).slice(0, 6).join('\n'), 'Please check the form');
      const form = e.target;
      setTimeout(() => focusFirstError(form), 50);
      return;
    }
    try {
      const { data } = await api.put(`/students/${editing.studentId}`, tidy(editing));
      setNotice(data.message);
      setEditing(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const setField = (f, v) => {
    setEditing((x) => ({ ...x, [f.name]: v }));
    setDirty(true);
    if (fieldErrors[f.name]) setFieldErrors(({ [f.name]: _, ...rest }) => rest);
  };
  const tabErrors = (i) => Object.keys(fieldErrors).filter((k) => tabOf(k) === i).length;
  const TABS = [...sections.map(([t, ico]) => [t, ico]), ...(docRights ? [['Documents', '📄']] : [])];
  const age = editing ? ageOn(editing.dob) : null;

  return (
    <div className="sr">
      <div className="page-head">
        <h2>Student Records</h2>
        <div className="spacer" />
        <select value={csa} onChange={(e) => setCsa(e.target.value)} aria-label="Class">
          <option value="">All classes</option>
          {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <input className="search" placeholder="Name, admission no, mobile…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">New students are added through Student Application and Student Admission. Click a student to see or edit the full record, photo and documents.</p>
      <Flash error={error} notice={notice} />

      {editing && (
        <form className="card sr-edit" onSubmit={save} noValidate>
          <div className="sr-hero">
            <PhotoBox kind="student" id={editing.studentId} photoPath={editing.photoPath} name={editing.studentName} canEdit={rights.canEdit} size={104}
              onChange={(p) => { setEditing({ ...editing, photoPath: p }); setRows(rows.map((r) => (r.studentId === editing.studentId ? { ...r, photoPath: p } : r))); }} />
            <div className="sr-hero-text">
              <h3>{editing.studentName}</h3>
              <div className="pf-chips">
                <span className="pf-chip">{editing.classSectionName ?? 'No class'}</span>
                {editing.rollNo != null && <span className="pf-chip">Roll {editing.rollNo}</span>}
                <span className="pf-chip">Adm {editing.admissionNo}</span>
                <span className={`pf-chip ${editing.studentStatus === 'Active' ? 'ok' : 'warn'}`}>{editing.studentStatus}</span>
              </div>
              <div className="muted small">{editing.gender}{age != null ? ` · ${age} years` : ''}{editing.dob ? ` · born ${fmtDate(editing.dob)}` : ''}{editing.bloodGroup ? ` · ${editing.bloodGroup}` : ''}</div>
            </div>
            <div className="spacer" />
            <button type="button" className="btn" onClick={() => setEditing(null)}>Close</button>
          </div>

          <div className="sr-tabs" role="tablist">
            {TABS.map(([t, ico], i) => (
              <button key={t} type="button" role="tab" aria-selected={tab === i} className={`sr-tab ${tab === i ? 'on' : ''}`} onClick={() => setTab(i)}>
                <span aria-hidden="true">{ico}</span>{t}{tabErrors(i) > 0 && <span className="sr-err">{tabErrors(i)}</span>}
              </button>
            ))}
          </div>

          {tab < sections.length ? (
            <fieldset disabled={!rights.canEdit} className="plain">
              {sections.map(([title, , fields], i) => (
                <div key={title} className="form-grid" hidden={tab !== i}>
                  {fields.map((f) => (
                    <Field key={f.name} field={f} value={editing[f.name]} lookups={lookups} error={fieldErrors[f.name]}
                      onChange={(v) => setField(f, v)}
                      onBlur={() => { const m = validate([f], editing, { minAge: 2, maxAge: 25 })[f.name]; setFieldErrors((x) => { const n = { ...x }; if (m) n[f.name] = m; else delete n[f.name]; return n; }); }} />
                  ))}
                </div>
              ))}
            </fieldset>
          ) : (
            <DocumentChecklist studentId={editing.studentId} canEdit={docRights?.canEdit} />
          )}

          <div className="actions sr-actions">
            {rights.canEdit && <button className="btn primary" disabled={!dirty}>{dirty ? 'Save changes' : 'No changes'}</button>}
            <button type="button" className="btn" onClick={() => setEditing(null)}>Close</button>
            {dirty && <span className="tag warn">unsaved changes</span>}
          </div>
        </form>
      )}

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${!only ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setOnly('')} aria-pressed={!only}><b>{stats.total}</b><span>{status || 'All'} students</span></button>
        <button type="button" className={`hw-tile ${only === 'Male' ? 'on' : ''}`} style={{ '--c': '#1d4ed8' }} onClick={() => setOnly(only === 'Male' ? '' : 'Male')} aria-pressed={only === 'Male'}><b>{stats.boys}</b><span>Boys</span></button>
        <button type="button" className={`hw-tile ${only === 'Female' ? 'on' : ''}`} style={{ '--c': '#be185d' }} onClick={() => setOnly(only === 'Female' ? '' : 'Female')} aria-pressed={only === 'Female'}><b>{stats.girls}</b><span>Girls</span></button>
        <button type="button" className={`hw-tile ${only === 'nophoto' ? 'on' : ''}`} style={{ '--c': '#b7791f' }} onClick={() => setOnly(only === 'nophoto' ? '' : 'nophoto')} aria-pressed={only === 'nophoto'}><b>{stats.noPhoto}</b><span>Without a photo</span></button>
      </div>
      {only && <div className="tile-filter">Showing: <b>{{ Male: 'Boys', Female: 'Girls', nophoto: 'Without a photo' }[only]}</b> ({list.length}) <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></div>}

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${status === '' ? 'on' : ''}`} onClick={() => setStatus('')}>All <span className="chip-n">{rows.length}</span></button>
          {statuses.map(([s, n]) => <button key={s} type="button" className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s} <span className="chip-n">{n}</span></button>)}
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(r) => r.studentId} rowClass={(r) => (r.studentStatus === 'Active' ? '' : 'row-muted')} total={list.length} empty="No students found."
          actions={(r) => <button className="btn small" onClick={() => open(r)}>{rights.canEdit ? 'Edit' : 'View'}</button>} />
      ) : (
        <div className="sr-grid">
          {list.slice(0, 120).map((r) => {
            const a = ageOn(r.dob);
            return (
              <button key={r.studentId} type="button" className={`sr-card ${r.studentStatus === 'Active' ? '' : 'off'} ${editing?.studentId === r.studentId ? 'on' : ''}`} onClick={() => open(r)}>
                <AuthImg url={photoUrl('student', r.studentId, r.photoPath)} alt="" className="sr-photo"
                  fallback={<span className={`sr-photo none ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.studentName)}</span>} />
                <span className="sr-name">{r.studentName}</span>
                <span className="sr-class">{r.classSectionName ?? '—'}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</span>
                <span className="muted small">{r.admissionNo}{a != null ? ` · ${a} yrs` : ''}</span>
                {(r.fatherName || r.fatherMobileNo || r.mobileNo) && (
                  <span className="sr-parent small">{r.fatherName ?? 'Parent'}{(r.mobileNo ?? r.fatherMobileNo) ? ` · ${r.mobileNo ?? r.fatherMobileNo}` : ''}</span>
                )}
                {r.studentStatus !== 'Active' && <TypeBadge name={r.studentStatus} />}
              </button>
            );
          })}
          {loaded && list.length === 0 && <div className="card muted hw-empty">No students found.</div>}
          {list.length > 120 && <div className="muted small hw-empty">Showing the first 120 of {list.length}. Pick a class or search, or use the Table view.</div>}
        </div>
      )}
    </div>
  );
}
