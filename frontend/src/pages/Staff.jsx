import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, warn } from '../components/alerts.jsx';
import { validate } from '../components/validation.js';
import { useLookups } from '../components/MasterPage.jsx';
import { GridTable, TypeBadge, YesNo, YesNoToggle, useGrid } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import { AuthImg, PhotoBox, photoUrl } from '../components/photo.jsx';
import Drawer from '../components/Drawer.jsx';
import { fmtDate } from '../format.js';

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const STAFF_COLUMNS = [
  { key: 'photo', label: 'Photo', text: (r) => (r.photoPath ? 'Yes' : 'No'), filter: 'select', export: false,
    cell: (r) => <AuthImg url={photoUrl('staff', r.staffId, r.photoPath)} alt="" className="grid-photo"
      fallback={<span className={`grid-photo none ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.staffName)}</span>} /> },
  { key: 'staffCode', label: 'Code', text: (r) => r.staffCode },
  { key: 'staffName', label: 'Name', text: (r) => r.staffName },
  { key: 'staffType', label: 'Type', text: (r) => r.staffType, filter: 'select', cell: (r) => <TypeBadge name={r.staffType} /> },
  { key: 'designation', label: 'Designation', text: (r) => r.designation, filter: 'select' },
  { key: 'department', label: 'Department', text: (r) => r.department, filter: 'select' },
  { key: 'mobileNo', label: 'Mobile', text: (r) => r.mobileNo },
  { key: 'dateOfJoining', label: 'Joined', text: (r) => r.dateOfJoining },
  { key: 'login', label: 'Login', text: (r) => r.loginUserName ?? '',
    cell: (r) => (r.loginUserName ? <>{r.loginUserName} <span className="tag">{r.loginRoleName}</span></> : <span className="muted">—</span>) },
  { key: 'isActive', label: 'Active', text: (r) => (r.isActive ? 'Yes' : 'No'), filter: 'select', cell: (r) => <YesNo value={r.isActive} tone="active" /> },
];

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// Field names are the parameters of Staff.MergeBasicInfo in camelCase.
const empty = () => ({
  staffId: 0, firstName: '', lastName: '', gender: '', dob: '', dateOfJoining: today(), staffType: 'Teaching',
  designation: '', department: '', qualification: '', experienceYears: '', mobileNo: '', email: '',
  bloodGroup: '', emergencyContactNo: '', address: '', relievingDate: '', remarks: '', isActive: true,
  createLogin: false, loginUserName: '', password: '', loginRoleId: '',
});

export default function Staff({ rights }) {
  const [rows, setRows] = useState([]);
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get('q') ?? '');   // ?q= from a dashboard link (e.g. a birthday card)
  const [type, setType] = useState('');
  const [active, setActive] = useState('true');
  const [form, setForm] = useState(null);
  const [suggest, setSuggest] = useState({ designations: [], departments: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lookups = useLookups(['roles']);
  const [view, setView] = useState('cards');
  const list = useMemo(() => rows.filter((r) => !type || r.staffType === type), [rows, type]);
  const grid = useGrid(list, STAFF_COLUMNS, { id: 'STAFF', title: 'Staff Details' });
  const canSave = form && (form.staffId ? rights.canEdit : rights.canAdd);

  const load = useCallback(() => {
    const params = {};
    if (q.trim()) params.q = q.trim();
    if (active) params.active = active;
    api.get('/staff', { params }).then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, [q, active]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const loadSuggestions = () => api.get('/staff/suggestions').then((r) => setSuggest(r.data)).catch(() => {});
  useEffect(() => { loadSuggestions(); }, []);

  const set = (k, v) => setForm({ ...form, [k]: v });

  async function edit(row) {
    setError(''); setNotice('');
    try {
      const { data: s } = await api.get(`/staff/${row.staffId}`);
      const blank = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? '']));
      setForm({ ...empty(), ...blank, createLogin: false, loginUserName: s.loginUserName ? '' : s.staffCode.toLowerCase(), password: '' });
    } catch (err) { setError(errorText(err)); }
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    const spec = [
      { name: 'firstName', label: 'First name', required: true, maxLength: 100 },
      { name: 'lastName', label: 'Last name', maxLength: 100 },
      { name: 'gender', label: 'Gender', required: true },
      { name: 'dob', label: 'Date of birth', type: 'date' },
      { name: 'mobileNo', label: 'Mobile', maxLength: 15 },
      { name: 'email', label: 'Email', type: 'email', maxLength: 150 },
      { name: 'emergencyContactNo', label: 'Emergency contact', maxLength: 15 },
      { name: 'experienceYears', label: 'Experience (years)', type: 'number', min: 0, max: 60, step: 0.5 },
      { name: 'dateOfJoining', label: 'Date of joining', type: 'date', required: true, noFuture: true },
      { name: 'relievingDate', label: 'Relieving date', type: 'date' },
      ...(form.createLogin ? [
        { name: 'loginUserName', label: 'Login username', required: true, minLength: 3, maxLength: 50, pattern: '^[A-Za-z0-9._-]+$', patternMessage: 'Login username: letters, digits, dot, - or _ (no spaces).' },
        { name: 'password', label: 'Password', required: true, minLength: 8, pattern: '^(?=.*[A-Za-z])(?=.*\\d).+$', patternMessage: 'Password: at least 8 characters with a letter and a digit.' },
      ] : []),
    ];
    const errs = validate(spec, form, { minAge: 18, maxAge: 80 });
    if (form.dob && form.dateOfJoining && !errs.dob && !errs.dateOfJoining && form.dateOfJoining <= form.dob) errs.dateOfJoining = 'Date of joining must be after the date of birth.';
    if (Object.keys(errs).length) {
      warn(Object.values(errs).join('\n'), 'Please check the form');
      return;
    }
    try {
      const { data } = await api.post('/staff', {
        ...form,
        experienceYears: form.experienceYears === '' ? null : Number(form.experienceYears),
        loginRoleId: form.loginRoleId === '' ? null : Number(form.loginRoleId),
        password: form.createLogin ? form.password : null,
      });
      setNotice(data.message);
      setForm(null);
      load();
      loadSuggestions();
    } catch (err) { setError(errorText(err)); }
  }

  return (
    <div className="st">
      <div className="page-head">
        <h2>Staff Details</h2>
        <div className="spacer" />
        <input className="search" placeholder="Name, code, mobile, designation…" value={q} onChange={(e) => setQ(e.target.value)} />
        {rights.canAdd && <button className="btn primary" onClick={() => { setError(''); setNotice(''); setForm(empty()); }}>+ Add staff</button>}
      </div>
      <p className="muted small">Teaching and office staff. A staff member can get a login here; teachers then see their own classes and timetable.</p>
      <Flash error={error} notice={notice} />

      <div className="hw-tiles">
        {[['', 'All staff', rows.length, '#2457c5'], ['Teaching', 'Teaching', rows.filter((r) => r.staffType === 'Teaching').length, '#1f8a4c'],
          ['Non-Teaching', 'Non-teaching', rows.filter((r) => r.staffType === 'Non-Teaching').length, '#b7791f']].map(([k, label, n, c]) => (
          <button key={label} type="button" className={`hw-tile ${type === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setType(k)}><b>{n}</b><span>{label}</span></button>
        ))}
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{rows.filter((r) => r.loginUserName).length}</b><span>With a login</span></div>
        <div className="hw-tile static" style={{ '--c': '#64748b' }}><b>{rows.filter((r) => !r.photoPath).length}</b><span>Without a photo</span></div>
      </div>
      <div className="hw-toolbar">
        <div className="hw-chips">
          {[['true', 'Active'], ['false', 'Inactive / relieved'], ['', 'All']].map(([k, label]) => (
            <button key={label} type="button" className={`chip ${active === k ? 'on' : ''}`} onClick={() => setActive(k)}>{label}</button>
          ))}
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {form && (
        <Drawer wide kicker="Staff Details" title={form.staffId ? `Edit ${form.firstName} ${form.lastName}`.trim() : 'New staff member'} onClose={() => setForm(null)} onSubmit={save}
          footer={<><span className="muted small"><b className="req">*</b> required</span><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>{canSave ? 'Cancel' : 'Close'}</button>{canSave && <button className="btn primary">{form.staffId ? 'Save changes' : 'Add staff'}</button>}</>}>
          {form.staffId ? (
            <div className="record-head">
              <PhotoBox kind="staff" id={form.staffId} photoPath={form.photoPath || null} name={`${form.firstName} ${form.lastName}`.trim()} canEdit={rights.canEdit}
                onChange={(p) => { setForm({ ...form, photoPath: p ?? '' }); setRows(rows.map((r) => (r.staffId === form.staffId ? { ...r, photoPath: p } : r))); }} />
              <div>
                <h3 style={{ margin: 0 }}>{form.staffCode}</h3>
                <div className="muted small">{form.firstName} {form.lastName} · {form.designation || form.staffType}</div>
              </div>
            </div>
          ) : <h3>Add staff</h3>}
          {!form.staffId && <p className="muted small" style={{ marginTop: -8 }}>Save the staff member first, then open them again to add a photo.</p>}
          <fieldset className="plain" disabled={!canSave}>
            <div className="section-title">Personal</div>
            <div className="form-grid">
              <label>First name<input required maxLength={100} value={form.firstName} onChange={(e) => set('firstName', e.target.value)} /></label>
              <label>Last name<input maxLength={100} value={form.lastName} onChange={(e) => set('lastName', e.target.value)} /></label>
              <label>Gender
                <select required value={form.gender} onChange={(e) => set('gender', e.target.value)}>
                  <option value="">— Select —</option><option>Male</option><option>Female</option><option>Other</option>
                </select>
              </label>
              <label>Date of birth<DateInput value={form.dob} onChange={(e) => set('dob', e.target.value)} /></label>
              <label>Blood group
                <select value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)}>
                  <option value="">—</option>{BLOOD.map((b) => <option key={b}>{b}</option>)}
                </select>
              </label>
              <label>Mobile<input maxLength={15} value={form.mobileNo} onChange={(e) => set('mobileNo', e.target.value)} /></label>
              <label>Email<input type="email" maxLength={150} value={form.email} onChange={(e) => set('email', e.target.value)} /></label>
              <label>Emergency contact<input maxLength={15} value={form.emergencyContactNo} onChange={(e) => set('emergencyContactNo', e.target.value)} /></label>
              <label className="wide">Address<textarea rows={2} maxLength={500} value={form.address} onChange={(e) => set('address', e.target.value)} /></label>
            </div>

            <div className="section-title">Employment</div>
            <div className="form-grid">
              <label>Staff type
                <select required value={form.staffType} onChange={(e) => set('staffType', e.target.value)}>
                  <option>Teaching</option><option>Non-Teaching</option>
                </select>
              </label>
              <label>Designation
                <input list="designations" maxLength={100} value={form.designation} onChange={(e) => set('designation', e.target.value)} placeholder="e.g. PG Teacher, Clerk" />
              </label>
              <label>Department
                <input list="departments" maxLength={100} value={form.department} onChange={(e) => set('department', e.target.value)} placeholder="e.g. Science, Office" />
              </label>
              <label>Qualification<input maxLength={200} value={form.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="e.g. M.Sc., B.Ed." /></label>
              <label>Experience (years)<input type="number" min={0} max={60} step={0.5} value={form.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} /></label>
              <label>Date of joining<DateInput required value={form.dateOfJoining} onChange={(e) => set('dateOfJoining', e.target.value)} /></label>
              <label>Relieving date<DateInput value={form.relievingDate} onChange={(e) => set('relievingDate', e.target.value)} /></label>
              <div className="yn-field"><span className="yn-label">Active</span><YesNoToggle value={!!form.isActive} tone="active" onChange={(v) => set('isActive', v)} /></div>
              <label className="wide">Remarks<input maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
            </div>
            <datalist id="designations">{suggest.designations.map((d) => <option key={d} value={d} />)}</datalist>
            <datalist id="departments">{suggest.departments.map((d) => <option key={d} value={d} />)}</datalist>

            <div className="section-title">Login</div>
            {form.loginUserName && form.loginRoleName ? (
              <p className="muted">
                Login <b>{form.loginUserName}</b> ({form.loginRoleName}){form.loginIsActive ? '' : ', inactive'}. Its name, email, mobile
                and active status follow this record. Change the role or password in User Management.
              </p>
            ) : (
              <div className="form-grid">
                <div className="yn-field"><span className="yn-label">Create a login for this staff member</span><YesNoToggle value={!!form.createLogin} onChange={(v) => set('createLogin', v)} /></div>
                {form.createLogin && (
                  <>
                    <label>Login username<input required minLength={3} maxLength={50} value={form.loginUserName} onChange={(e) => set('loginUserName', e.target.value)} placeholder="e.g. priya.s" /></label>
                    <label>Password<input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} /></label>
                    <label>Role
                      <select value={form.loginRoleId} onChange={(e) => set('loginRoleId', e.target.value)} required={form.staffType !== 'Teaching'}>
                        <option value="">{form.staffType === 'Teaching' ? 'Teacher (default)' : '— Select —'}</option>
                        {(lookups.roles ?? []).filter((r) => r.name !== 'Student').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    </label>
                  </>
                )}
              </div>
            )}
          </fieldset>
        </Drawer>

      )}

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(r) => r.staffId} rowClass={(r) => (r.isActive ? '' : 'row-muted')} total={list.length} empty="No staff found."
          actions={(r) => <button className="btn small" onClick={() => edit(r)}>{rights.canEdit ? 'Edit' : 'View'}</button>} />
      ) : (
        <div className="sr-grid">
          {list.map((r) => (
            <button key={r.staffId} type="button" className={`sr-card ${r.isActive ? '' : 'off'}`} onClick={() => edit(r)}>
              <AuthImg url={photoUrl('staff', r.staffId, r.photoPath)} alt="" className="sr-photo"
                fallback={<span className={`sr-photo none ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.staffName)}</span>} />
              <span className="sr-name">{r.staffName}</span>
              <span className="sr-class">{r.designation || r.staffType}</span>
              <span className="muted small">{r.staffCode}{r.department ? ` · ${r.department}` : ''}</span>
              {r.mobileNo && <span className="sr-parent small">{r.mobileNo}</span>}
              <span className="st-meta">
                <TypeBadge name={r.staffType} />
                {r.loginUserName ? <span className="mp-flag">Login: {r.loginUserName}</span> : <span className="mp-flag off">No login</span>}
              </span>
              {r.dateOfJoining && <span className="muted small">Joined {fmtDate(r.dateOfJoining)}</span>}
            </button>
          ))}
          {list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">🧑‍🏫</div><b>No staff found</b></div>}
        </div>
      )}    </div>
  );
}
