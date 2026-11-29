import { useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fail, saved, toast } from '../components/alerts.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import {
  APP_FIELDS, downloadApplicationExcel, downloadApplicationPdf, readApplicationExcel, readApplicationPdf, toApplication,
} from '../components/applicationForms.js';
import { fmtDate } from '../format.js';

/**
 * Student Application Form → "Application forms": download the fillable PDF / Excel template for parents, then import
 * the filled files. Every row is checked and shown before anything is saved.
 */
export default function ApplicationImport({ rows: existing, lookups, reload, rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const fileRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);     // { source, values, body, problems, status, message }
  const [busy, setBusy] = useState('');

  const classes = (lookups.classes ?? []).map((c) => c.name);
  const years = (lookups['academic-years'] ?? []).map((y) => y.name);
  const meta = { schoolName: session.school.schoolName, schoolCode: session.school.schoolCode, profile, classes, years, defaultYear: years[0] };
  const canAdd = rights?.canAdd;

  async function getPdf() {
    setBusy('pdf');
    try { await downloadApplicationPdf(meta); toast('Application form downloaded'); } catch (e) { fail(e.message, 'Could not create the form'); } finally { setBusy(''); }
  }
  async function getExcel() {
    setBusy('xlsx');
    try { await downloadApplicationExcel(meta); toast('Excel template downloaded'); } catch (e) { fail(e.message, 'Could not create the template'); } finally { setBusy(''); }
  }

  const dupKey = (b) => `${String(b.firstName ?? '').trim().toLowerCase()}|${b.dob}`;
  const known = new Set((existing ?? []).filter((r) => r.applicationStatus !== 'Rejected').map((r) => `${String(r.firstName ?? '').trim().toLowerCase()}|${r.dob}`));

  async function readFiles(files) {
    setBusy('read');
    const out = [];
    for (const file of files) {
      try {
        if (/\.pdf$/i.test(file.name)) {
          const { values, ours, schoolCode } = await readApplicationPdf(file);
          const filled = Object.keys(values).length > 0;
          const { body, problems } = toApplication(values, lookups);
          if (!filled) problems.unshift('no form fields: was it printed and scanned? Type it in with Add instead');
          else if (!ours) problems.push('not the school\'s application form (fields may not match)');
          if (schoolCode && schoolCode !== session.school.schoolCode) problems.push(`form is for school ${schoolCode}`);
          out.push({ source: file.name, values, body, problems });
        } else if (/\.xlsx$/i.test(file.name)) {
          const rows = await readApplicationExcel(file);
          if (rows.length === 0) out.push({ source: file.name, values: {}, body: {}, problems: ['no rows found on the Applications sheet'] });
          rows.filter((r) => r.firstName !== 'Example').forEach((r) => {
            const { body, problems } = toApplication(r, lookups);
            out.push({ source: `${file.name} · row ${r._row}`, values: r, body, problems });
          });
        } else {
          out.push({ source: file.name, values: {}, body: {}, problems: ['use the PDF form or the Excel template (.pdf / .xlsx)'] });
        }
      } catch (e) {
        out.push({ source: file.name, values: {}, body: {}, problems: [`could not read the file (${e.message})`] });
      }
    }
    // duplicates: already applied, or twice in this import
    const seen = new Set();
    out.forEach((it) => {
      if (it.problems.length) return;
      const k = dupKey(it.body);
      if (known.has(k)) it.problems.push('an application with this name and date of birth already exists');
      else if (seen.has(k)) it.problems.push('appears twice in this import');
      seen.add(k);
    });
    setItems((prev) => [...prev, ...out]);
    setBusy('');
  }

  async function saveAll() {
    setBusy('save');
    let ok = 0;
    const next = [...items];
    for (let i = 0; i < next.length; i++) {
      const it = next[i];
      if (it.problems.length || it.status === 'saved') continue;
      try {
        const { data } = await api.post('/data/STUDENT_APPLICATION', it.body);
        next[i] = { ...it, status: 'saved', message: data.message };
        ok++;
      } catch (e) {
        next[i] = { ...it, status: 'failed', message: errorText(e) };
      }
      setItems([...next]);
    }
    setBusy('');
    if (ok) { saved(`${ok} application${ok === 1 ? '' : 's'} saved as Pending. Approve them in Student Admission.`, 'Applications imported'); reload?.(); }
  }

  const ready = items.filter((i) => !i.problems.length && i.status !== 'saved').length;

  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: -2, marginRight: 5 }}>
          <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M12 18v-6M9 15l3 3 3-3" />
        </svg>
        Application forms
      </button>
      {open && (
        <div className="card form app-import" style={{ flexBasis: '100%' }}>
          <h3>Application forms for parents</h3>
          <div className="app-steps">
            <div className="app-step">
              <span className="app-step-no">1</span>
              <div>
                <b>Give parents the form</b>
                <p className="muted small">A fillable PDF (one student): parents type into it on a phone or computer and send the saved file back by email / WhatsApp. It can also be printed.
                  Or the Excel template for many students at once.</p>
                <div className="tw:flex tw:gap-2 tw:flex-wrap">
                  <button type="button" className="btn" disabled={!!busy || !classes.length} onClick={getPdf}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF form'}</button>
                  <button type="button" className="btn" disabled={!!busy || !classes.length} onClick={getExcel}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel template'}</button>
                </div>
              </div>
            </div>
            <div className="app-step">
              <span className="app-step-no">2</span>
              <div>
                <b>Import the filled forms</b>
                <p className="muted small">Choose one or more filled PDF forms and / or Excel files. Nothing is saved until you check the list and press Save.</p>
                <div className={`app-drop ${busy === 'read' ? 'busy' : ''}`}
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (canAdd) readFiles([...e.dataTransfer.files]); }}>
                  <button type="button" className="btn primary" disabled={!canAdd || !!busy} onClick={() => fileRef.current?.click()}>
                    {busy === 'read' ? 'Reading…' : 'Choose files'}
                  </button>
                  <span className="muted small">or drop .pdf / .xlsx files here</span>
                  <input ref={fileRef} type="file" multiple hidden accept=".pdf,.xlsx,application/pdf"
                    onChange={(e) => { readFiles([...e.target.files]); e.target.value = ''; }} />
                </div>
              </div>
            </div>
          </div>

          {items.length > 0 && (
            <>
              <div className="table-wrap app-preview">
                <table>
                  <thead>
                    <tr><th>From</th><th>Student</th><th>Class</th><th>DOB</th><th>Gender</th><th>Father / mobile</th><th>Check</th></tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => (
                      <tr key={i} className={it.status === 'saved' ? 'row-ok' : it.problems.length || it.status === 'failed' ? 'row-bad' : ''}>
                        <td className="small">{it.source}</td>
                        <td><b>{[it.values.firstName, it.values.middleName, it.values.lastName].filter(Boolean).join(' ') || '—'}</b>
                          {it.values.previousSchool && <div className="muted small">from {it.values.previousSchool}</div>}</td>
                        <td>{it.values.className}<div className="muted small">{it.values.acadYear}</div></td>
                        <td className="nowrap">{it.body.dob ? fmtDate(it.body.dob) : it.values.dob}</td>
                        <td>{it.values.gender}</td>
                        <td>{it.values.fatherName}<div className="muted small">{it.values.fatherMobileNo}</div></td>
                        <td className="small">
                          {it.status === 'saved' ? <span className="status s-ok">{it.message}</span>
                            : it.status === 'failed' ? <span className="status s-bad">{it.message}</span>
                              : it.problems.length ? <span className="status s-bad">{it.problems.join('; ')}</span>
                                : <span className="status s-info">ready</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="actions">
                <button type="button" className="btn primary" disabled={!ready || !!busy} onClick={saveAll}>
                  {busy === 'save' ? 'Saving…' : `Save ${ready} application${ready === 1 ? '' : 's'}`}
                </button>
                <button type="button" className="btn" disabled={!!busy} onClick={() => setItems([])}>Clear list</button>
                <span className="muted small">{items.length - ready - items.filter((i) => i.status === 'saved').length} with problems are skipped — fix the file and import it again, or type them in with Add.</span>
              </div>
            </>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>Fields read: {APP_FIELDS.map((f) => f.label.replace(/ \(.*\)/, '')).join(', ')}.</p>
        </div>
      )}
    </>
  );
}
