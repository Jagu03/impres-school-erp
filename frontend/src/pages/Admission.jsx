import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, ask, warn } from '../components/alerts.jsx';
import { GridTable, TypeBadge, YesNoToggle, useGrid } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate } from '../format.js';
import { ageOn, initials } from './ApplicationBoard.jsx';

const APP_COLUMNS = [
  { key: 'applicationNo', label: 'Application no', text: (a) => a.applicationNo },
  { key: 'studentName', label: 'Student', text: (a) => a.studentName },
  { key: 'className', label: 'Class', text: (a) => a.className, filter: 'select' },
  { key: 'yearName', label: 'Year', text: (a) => a.yearName, filter: 'select' },
  { key: 'dob', label: 'DOB', text: (a) => a.dob },
  { key: 'fatherMobileNo', label: "Father's mobile", text: (a) => a.fatherMobileNo },
];

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/**
 * Student Admission: the pending applications as cards (or a table). Admit opens a panel with the applicant on the
 * left and the class-sections as cards with their strength, then admission date, roll no and an optional login.
 */
export default function Admission({ rights }) {
  const [pending, setPending] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [admitting, setAdmitting] = useState(null);
  const [sections, setSections] = useState([]);
  const [form, setForm] = useState({});
  const [cls, setCls] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');   // tile filter: Female | Male | other (from another school)
  const [view, setView] = useState('cards');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api.get('/admissions/pending').then((r) => { setPending(r.data); setLoaded(true); }).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  const classes = useMemo(() => {
    const m = new Map();
    pending.forEach((a) => m.set(a.className, (m.get(a.className) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [pending]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return pending.filter((a) => (!cls || a.className === cls) && (!only || (only === 'other' ? !!a.previousSchool : a.gender === only))
      && (!t || `${a.studentName} ${a.applicationNo} ${a.fatherName ?? ''} ${a.fatherMobileNo ?? ''}`.toLowerCase().includes(t)));
  }, [pending, cls, q, only]);
  const grid = useGrid(list, APP_COLUMNS, { id: 'STUDENT_ADMISSION', title: 'Pending Applications' });
  const full = (s) => s.maxStrength != null && s.strength >= s.maxStrength;

  async function start(app) {
    setError(''); setNotice('');
    try {
      const { data } = await api.get(`/admissions/${app.applicationId}/sections`);
      setSections(data);
      setAdmitting(app);
      // the section with the most free seats first
      const best = [...data].filter((s) => !full(s)).sort((a, b) => (a.strength - (a.maxStrength ?? 999)) - (b.strength - (b.maxStrength ?? 999)))[0];
      setForm({ classSectionAllotmentId: best?.classSectionAllotmentId ?? '', rollNo: best?.nextRollNo ?? '', createLogin: false, password: '', admissionDate: today(), studentType: 'Day Scholar' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { setError(errorText(err)); }
  }

  async function admit(e) {
    e.preventDefault();
    const errs = [];
    if (!form.classSectionAllotmentId) errs.push('Choose the class-section.');
    if (!form.admissionDate) errs.push('Admission date is required.');
    else if (form.admissionDate > today()) errs.push('Admission date cannot be in the future.');
    else if (admitting.dob && form.admissionDate <= String(admitting.dob).slice(0, 10)) errs.push('Admission date must be after the date of birth.');
    if (form.rollNo !== '' && (!Number.isInteger(Number(form.rollNo)) || Number(form.rollNo) < 1)) errs.push('Roll no must be a whole number from 1.');
    if (form.createLogin && (form.password ?? '').length < 6) errs.push('Student password: at least 6 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setError(''); setBusy(true);
    try {
      const { data } = await api.post(`/admissions/${admitting.applicationId}/admit`, {
        classSectionAllotmentId: Number(form.classSectionAllotmentId),
        rollNo: form.rollNo === '' ? null : Number(form.rollNo),
        admissionDate: form.admissionDate || null,
        createLogin: form.createLogin,
        studentType: form.studentType ?? 'Day Scholar',
        password: form.createLogin ? form.password : null,
      });
      setNotice(`${admitting.studentName}: ${data.message}`);
      setAdmitting(null);
      load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function reject(app) {
    const remarks = await ask({ title: `Reject ${app.applicationNo}?`, text: `${app.studentName} — the reason is kept with the application.`, confirmText: 'Reject', danger: true });
    if (remarks === null) return;
    setError(''); setNotice('');
    try {
      const { data } = await api.post(`/admissions/${app.applicationId}/reject`, { statusRemarks: remarks });
      setNotice(`${app.applicationNo}: ${data.message}`);
      if (admitting?.applicationId === app.applicationId) setAdmitting(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const actions = (a) => <>
    {rights.canAdd && <button type="button" className="btn small primary" onClick={() => start(a)}>Admit</button>}
    {rights.canEdit && <button type="button" className="btn small danger" onClick={() => reject(a)}>Reject</button>}
  </>;

  return (
    <div className="adm">
      <div className="page-head">
        <h2>Student Admission</h2>
        <div className="spacer" />
        <input className="search" placeholder="Name, application no, mobile…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">
        Applications entered in <Link to="/app/student_application">Student Application Form</Link> wait here. Admit gives the student an
        admission number, a class-section and (optionally) a login; Reject keeps the reason with the application.
      </p>
      <Flash error={error} notice={notice} />

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${!only && !cls ? 'on' : ''}`} style={{ '--c': '#b7791f' }} onClick={() => { setOnly(''); setCls(''); }} aria-pressed={!only && !cls}><b>{pending.length}</b><span>Waiting for admission</span></button>
        <button type="button" className={`hw-tile ${cls ? 'on' : ''}`} style={{ '--c': '#2457c5' }} title="Pick a class below" onClick={() => document.querySelector('.adm .hw-chips')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><b>{classes.length}</b><span>Classes applied for{cls ? ` · ${cls}` : ''}</span></button>
        <button type="button" className={`hw-tile ${only === 'Female' ? 'on' : ''}`} style={{ '--c': '#be185d' }} onClick={() => setOnly(only === 'Female' ? '' : 'Female')} aria-pressed={only === 'Female'}><b>{pending.filter((a) => a.gender === 'Female').length}</b><span>Girls</span></button>
        <button type="button" className={`hw-tile ${only === 'Male' ? 'on' : ''}`} style={{ '--c': '#1d4ed8' }} onClick={() => setOnly(only === 'Male' ? '' : 'Male')} aria-pressed={only === 'Male'}><b>{pending.filter((a) => a.gender === 'Male').length}</b><span>Boys</span></button>
        <button type="button" className={`hw-tile ${only === 'other' ? 'on' : ''}`} style={{ '--c': '#7b4fc4' }} onClick={() => setOnly(only === 'other' ? '' : 'other')} aria-pressed={only === 'other'}><b>{pending.filter((a) => a.previousSchool).length}</b><span>From another school</span></button>
      </div>
      {(only || cls) && <div className="tile-filter">Showing: <b>{[cls, { Female: 'Girls', Male: 'Boys', other: 'From another school' }[only]].filter(Boolean).join(' · ')}</b> ({list.length}) <button type="button" className="link-btn" onClick={() => { setOnly(''); setCls(''); }}>Show all</button></div>}

      {admitting && (
        <form className="card adm-panel" onSubmit={admit} noValidate>
          <div className="adm-applicant">
            <span className={`ap-av lg ${admitting.gender === 'Female' ? 'f' : ''}`}>{initials(admitting.studentName)}</span>
            <h3>{admitting.studentName}</h3>
            <span className="muted small">{admitting.applicationNo}</span>
            <dl className="ap-facts">
              <dt>Class</dt><dd>{admitting.className} · {admitting.yearName}</dd>
              <dt>Born</dt><dd>{fmtDate(admitting.dob)}{ageOn(admitting.dob) != null && ` · ${ageOn(admitting.dob)} yrs`}</dd>
              <dt>Gender</dt><dd>{admitting.gender}</dd>
              {admitting.fatherName && <><dt>Father</dt><dd>{admitting.fatherName}</dd></>}
              {admitting.motherName && <><dt>Mother</dt><dd>{admitting.motherName}</dd></>}
              {(admitting.fatherMobileNo || admitting.motherMobileNo) && <><dt>Mobile</dt><dd>{admitting.fatherMobileNo || admitting.motherMobileNo}</dd></>}
              {admitting.previousSchool && <><dt>From</dt><dd>{admitting.previousSchool}</dd></>}
            </dl>
          </div>
          <div className="adm-main">
            <div className="lp-sec">1 · Class-section</div>
            {sections.length === 0 ? (
              <div className="alert error">No section is allotted for {admitting.className} in {admitting.yearName}. Add one in Class-Section Allotment first.</div>
            ) : (
              <div className="adm-sections" role="radiogroup" aria-label="Class-section">
                {sections.map((s) => {
                  const on = String(form.classSectionAllotmentId) === String(s.classSectionAllotmentId);
                  const pct = s.maxStrength ? Math.min(100, Math.round((s.strength / s.maxStrength) * 100)) : null;
                  return (
                    <button key={s.classSectionAllotmentId} type="button" role="radio" aria-checked={on} disabled={full(s)}
                      className={`adm-sec ${on ? 'on' : ''} ${full(s) ? 'full' : ''}`} onClick={() => setForm({ ...form, classSectionAllotmentId: s.classSectionAllotmentId, rollNo: s.nextRollNo ?? form.rollNo })}>
                      <b>{s.classSectionName}</b>
                      <span>{s.strength}{s.maxStrength != null ? ` / ${s.maxStrength}` : ''} students</span>
                      {pct != null && <span className="adm-bar"><span style={{ width: `${pct}%` }} /></span>}
                      <span className="small">{full(s) ? 'Full' : s.maxStrength != null ? `${s.maxStrength - s.strength} seats free` : 'No limit set'}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="lp-sec">2 · Admission details</div>
            <div className="form-grid">
              <label>Admission date <span className="req">*</span><DateInput value={form.admissionDate} onChange={(e) => setForm({ ...form, admissionDate: e.target.value })} /></label>
              <label>Student type <span className="req">*</span><select value={form.studentType ?? 'Day Scholar'} onChange={(e) => setForm({ ...form, studentType: e.target.value })}><option>Day Scholar</option><option>Hosteller</option></select><span className="muted small">Hosteller: give the bed later in Student Room Allocation.</span></label>
              <label>Roll no<input type="number" min={1} value={form.rollNo} onChange={(e) => setForm({ ...form, rollNo: e.target.value })} placeholder="Optional — can be set later" /><span className="muted small">Next free number in the section is suggested; change it if needed.</span></label>
            </div>
            <div className="lp-sec">3 · Student login (optional)</div>
            <div className="form-grid">
              <div className="yn-field"><span className="yn-label">Create a username login</span><YesNoToggle value={!!form.createLogin} onChange={(v) => setForm({ ...form, createLogin: v })} /></div>
              {form.createLogin && (
                <label>Student password<input type="password" minLength={6} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
              )}
            </div>
            <p className="muted small" style={{ margin: 0 }}>With a roll number, students and parents can also sign in with the roll number and date of birth.</p>
            {admitting.previousSchool && (
              <div className="alert info" style={{ margin: 0 }}>
                Coming from <b>{admitting.previousSchool}</b>. Use the real joining date as the admission date. If the student studied part of this year there,
                after admitting add that school's attendance and marks in <b>Previous School Records</b>, and upload the TC in <b>Student Documents</b>.
              </div>
            )}
            <div className="actions">
              <button className="btn primary" disabled={sections.length === 0 || busy}>{busy ? 'Admitting…' : `Admit ${admitting.studentName.split(' ')[0]}`}</button>
              <button type="button" className="btn" onClick={() => setAdmitting(null)}>Cancel</button>
            </div>
          </div>
        </form>
      )}

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${cls === '' ? 'on' : ''}`} onClick={() => setCls('')}>All classes <span className="chip-n">{pending.length}</span></button>
          {classes.map(([c, n]) => <button key={c} type="button" className={`chip ${cls === c ? 'on' : ''}`} onClick={() => setCls(c)}>{c} <span className="chip-n">{n}</span></button>)}
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(a) => a.applicationId} total={list.length} empty="No pending applications." actionsLabel="Actions" actions={actions} />
      ) : (
        <div className="ap-grid">
          {list.map((a) => (
            <article key={a.applicationId} className={`ap-card st-pending ${admitting?.applicationId === a.applicationId ? 'on' : ''}`}>
              <div className="ap-head">
                <span className={`ap-av ${a.gender === 'Female' ? 'f' : ''}`}>{initials(a.studentName)}</span>
                <div className="ap-who"><b>{a.studentName}</b><span className="muted small">{a.applicationNo}</span></div>
                <TypeBadge name={a.gender} />
              </div>
              <div className="ap-class"><span>Applying for</span><b>{a.className}</b><span className="muted small">{a.yearName}</span></div>
              <dl className="ap-facts">
                <dt>Born</dt><dd>{fmtDate(a.dob)}{ageOn(a.dob) != null ? ` · ${ageOn(a.dob)} yrs` : ''}</dd>
                {a.fatherName && <><dt>Father</dt><dd>{a.fatherName}</dd></>}
                {(a.fatherMobileNo || a.motherMobileNo) && <><dt>Mobile</dt><dd>{a.fatherMobileNo || a.motherMobileNo}</dd></>}
                {a.previousSchool && <><dt>From</dt><dd title={a.previousSchool}>{a.previousSchool}</dd></>}
              </dl>
              <div className="ap-actions">{actions(a)}</div>
            </article>
          ))}
          {loaded && list.length === 0 && (
            <div className="card muted hw-empty">{pending.length ? 'No application matches.' : 'No pending applications. New ones are added in Student Application Form.'}</div>
          )}
        </div>
      )}
    </div>
  );
}
