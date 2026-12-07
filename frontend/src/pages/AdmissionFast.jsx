import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { GridTable, YesNoToggle, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { admissionSlipsPdf } from '../components/feeReceipt.js';
import { fmtDate, isoDate } from '../format.js';

/*
 * Admission fast-track (phase 3A; backend Controllers/AdmissionFastTrackControllers.cs, database/School/35_AdmissionFastTrack.sql).
 *   Bulk Admit          : tick many pending applications and admit them in one click (sections filled evenly, roll numbers,
 *                         logins with a one-time password and the class fees made on the way), then print the slips.
 *   Quick Admission     : a walk-in's application and admission in one form, with the sibling look-up.
 *   Admission Checklist : what each new student still needs, with a link to the screen that does it.
 * The one-by-one Student Admission screen is unchanged.
 */

const rs = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const byName = (a, b) => String(a.studentName).localeCompare(String(b.studentName));

function useAdmissionSetup() {
  const [d, setD] = useState(null);
  const reload = useCallback(() => api.get('/admission-fast/setup').then((r) => setD(r.data)).catch(() => setD({ settings: null, stops: [] })), []);
  useEffect(() => { reload(); }, [reload]);
  return [d, reload];
}

/** Prints admission slips: details from the checklist, with the one-time passwords (only known right after admitting). */
async function printSlips(studentIds, letterhead, passwords = {}) {
  if (!studentIds.length) return;
  try {
    const { data } = await api.get('/admission-fast/checklist', { params: { studentIds: studentIds.join(',') } });
    const order = new Map(studentIds.map((id, i) => [id, i]));
    const rows = [...data].sort((a, b) => (order.get(a.studentId) ?? 0) - (order.get(b.studentId) ?? 0))
      .map((r) => ({ ...r, feeTotal: r.feeBalance, password: passwords[r.studentId] ?? null }));
    await admissionSlipsPdf({ students: rows, letterhead });
    api.post('/admission-fast/printed', { studentIds, what: 'Slip' }).catch(() => {});
  } catch (e) { warn(errorText(e), 'Could not print the slips'); }
}

function StopSelect({ stops, value, onChange, label = 'Bus stop', small }) {
  const routes = useMemo(() => {
    const m = new Map();
    (stops ?? []).forEach((s) => { if (!m.has(s.routeName)) m.set(s.routeName, []); m.get(s.routeName).push(s); });
    return [...m.entries()];
  }, [stops]);
  const sel = (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-label={label} className={small ? 'small' : ''}>
      <option value="">{small ? 'No bus' : '— No school bus —'}</option>
      {routes.map(([r, list]) => <optgroup key={r} label={r}>{list.map((s) => <option key={s.stopId} value={s.stopId}>{s.stopName}</option>)}</optgroup>)}
    </select>
  );
  return small ? sel : <label>{label}{sel}</label>;
}

/** Where each ticked application will go when its section is left on Auto (same rule as the server). */
function project(rows, seats, mode) {
  const left = new Map(); // classSectionAllotmentId -> current strength
  seats.forEach((s) => left.set(s.classSectionAllotmentId, Number(s.strength)));
  const nextRoll = new Map(seats.map((s) => [s.classSectionAllotmentId, Number(s.nextRollNo)]));
  const out = {};
  const sorted = [...rows].sort((a, b) => (a.classOrder ?? 0) - (b.classOrder ?? 0) || byName(a, b));
  for (const r of sorted) {
    let csa = r.section ? Number(r.section) : null;
    if (!csa) {
      const opts = seats.filter((s) => s.classId === r.applyingClassId && s.acadYearId === r.acadYearId && (s.maxStrength == null || left.get(s.classSectionAllotmentId) < s.maxStrength));
      opts.sort((a, b) => (mode === 'Fill' ? 0 : left.get(a.classSectionAllotmentId) - left.get(b.classSectionAllotmentId)) || String(a.sectionName).localeCompare(String(b.sectionName)));
      csa = opts[0]?.classSectionAllotmentId ?? null;
    }
    if (!csa) { out[r.applicationId] = null; continue; }
    left.set(csa, (left.get(csa) ?? 0) + 1);
    const roll = nextRoll.get(csa) ?? 1; nextRoll.set(csa, roll + 1);
    out[r.applicationId] = { csa, name: seats.find((s) => s.classSectionAllotmentId === csa)?.classSectionName ?? '', roll };
  }
  return out;
}

function Settings({ setup, f, put }) {
  return (
    <section className="card af-settings">
      <label>Admission date *<DateInput value={f.admissionDate} onChange={(e) => put({ admissionDate: e.target.value })} /></label>
      <div className="af-set"><span className="muted small">Sections</span>
        <div className="segmented" role="group" aria-label="How sections are filled">
          <button type="button" className={f.sectionMode === 'Even' ? 'on' : ''} onClick={() => put({ sectionMode: 'Even' })}>Fill evenly</button>
          <button type="button" className={f.sectionMode === 'Fill' ? 'on' : ''} onClick={() => put({ sectionMode: 'Fill' })}>One after another</button>
        </div>
      </div>
      <div className="af-set"><span className="muted small">Roll numbers (A–Z)</span><YesNoToggle value={f.autoRollNo} onChange={(v) => put({ autoRollNo: v })} /></div>
      <div className="af-set"><span className="muted small">Student logins</span><YesNoToggle value={f.autoLogin} onChange={(v) => put({ autoLogin: v })} /></div>
      <div className="af-set"><span className="muted small">Raise class fees{setup?.settings?.feeYearName ? ` (${setup.settings.feeYearName})` : ''}</span><YesNoToggle value={f.autoFeeDemand} onChange={(v) => put({ autoFeeDemand: v })} /></div>
    </section>
  );
}

function Results({ rows, letterhead, onMore, more = 'Admit more' }) {
  const [show, setShow] = useState(false);
  const ok = rows.filter((r) => r.ok);
  const bad = rows.filter((r) => !r.ok);
  const pw = Object.fromEntries(ok.filter((r) => r.password).map((r) => [r.studentId, r.password]));
  const batch = ok[0]?.batchNo;
  return (
    <section className="card af-results">
      <div className="af-res-head">
        <div className="fee-done-tick" aria-hidden="true">✓</div>
        <div><h3>{ok.length} admitted{bad.length ? `, ${bad.length} not admitted` : ''}</h3>
          <p className="muted small">{ok.reduce((a, r) => a + Number(r.feeLines ?? 0), 0)} fee lines raised · {ok.filter((r) => r.hasLogin).length} logins made{batch ? ` · batch ${batch}` : ''}</p></div>
        <div className="spacer" />
        {ok.length > 0 && <button type="button" className="btn primary" onClick={() => printSlips(ok.map((r) => r.studentId), letterhead, pw)}>🖨️ Print {ok.length} admission slip{ok.length === 1 ? '' : 's'}</button>}
        {batch && <Link className="btn" to={`/app/student_admission_checklist?batch=${encodeURIComponent(batch)}`}>✅ Open checklist</Link>}
        <button type="button" className="btn" onClick={onMore}>{more}</button>
      </div>
      {ok.some((r) => r.password) && (
        <p className="af-pw-note">🔑 The first passwords are shown only now. Print the slips before leaving this page.{' '}
          <button type="button" className="link-btn" onClick={() => setShow(!show)}>{show ? 'Hide passwords' : 'Show passwords'}</button></p>
      )}
      <div className="table-wrap"><table className="fee-table">
        <thead><tr><th>Student</th><th>Admission no</th><th>Class</th><th>Roll</th><th>Login</th><th className="right">Fees due</th><th>Result</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.applicationId ?? r.studentName} className={r.ok ? '' : 'late'}>
            <td><b>{r.studentName}</b><div className="muted small">{r.applicationNo} · {r.studentType}</div></td>
            <td>{r.admissionNo ?? '—'}</td><td>{r.classSectionName ?? '—'}</td><td>{r.rollNo ?? '—'}</td>
            <td>{r.hasLogin ? (show && r.password ? <code>{r.password}</code> : '✓ made') : '—'}</td>
            <td className="right">{r.ok ? rs(r.feeTotal) : ''}{r.feeNote && <div className="muted small">{r.feeNote}</div>}</td>
            <td>{r.ok ? <span className="status s-ok">Admitted</span> : <span className="status s-bad" title={r.message}>{r.message}</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

/* ================================================================================================= bulk admit */
export function BulkAdmit({ rights }) {
  const letterhead = useSchoolProfile();
  const [setup, reloadSetup] = useAdmissionSetup();
  const [pending, setPending] = useState(null);
  const [seats, setSeats] = useState([]);
  const [rows, setRows] = useState({}); // applicationId -> { on, type, section, stopId }
  const [cls, setCls] = useState('');
  const [q, setQ] = useState('');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const put = (p) => setF((x) => ({ ...x, ...p }));

  const load = useCallback(() => {
    setPending(null);
    Promise.all([api.get('/admission-fast/pending'), api.get('/admission-fast/seats')])
      .then(([p, s]) => { setPending(p.data); setSeats(s.data); setRows({}); })
      .catch((e) => { setError(errorText(e)); setPending([]); });
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (setup?.settings && !f) {
      const s = setup.settings;
      setF({ admissionDate: isoDate(), sectionMode: s.sectionMode ?? 'Even', autoRollNo: s.autoRollNo !== false, autoLogin: s.autoLogin !== false, autoFeeDemand: s.autoFeeDemand !== false });
    }
  }, [setup, f]);

  const classOrder = useMemo(() => new Map(seats.map((s) => [s.classId, s.classOrder])), [seats]);
  const apps = useMemo(() => (pending ?? []).map((a) => ({ ...a, classOrder: classOrder.get(a.applyingClassId) ?? 999 })), [pending, classOrder]);
  const classes = useMemo(() => {
    const m = new Map();
    apps.forEach((a) => m.set(a.className, { n: (m.get(a.className)?.n ?? 0) + 1, o: a.classOrder }));
    return [...m.entries()].sort((a, b) => a[1].o - b[1].o);
  }, [apps]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return apps.filter((a) => (!cls || a.className === cls) && (!t || `${a.studentName} ${a.applicationNo} ${a.fatherName ?? ''} ${a.fatherMobileNo ?? ''}`.toLowerCase().includes(t)))
      .sort((a, b) => a.classOrder - b.classOrder || byName(a, b));
  }, [apps, cls, q]);
  const row = (id) => rows[id] ?? { on: false, type: 'Day Scholar', section: '', stopId: null };
  const setRow = (id, p) => setRows((r) => ({ ...r, [id]: { ...row(id), ...p } }));
  const ticked = apps.filter((a) => row(a.applicationId).on).map((a) => ({ ...a, section: row(a.applicationId).section }));
  const plan = project(ticked, seats, f?.sectionMode ?? 'Even');
  const noSeat = ticked.filter((a) => !plan[a.applicationId]);
  const allOn = list.length > 0 && list.every((a) => row(a.applicationId).on);
  const tickAll = (on) => setRows((r) => { const n = { ...r }; list.forEach((a) => { n[a.applicationId] = { ...row(a.applicationId), on }; }); return n; });
  const classSeats = useMemo(() => {
    const ids = new Set(ticked.map((a) => `${a.applyingClassId}-${a.acadYearId}`));
    if (cls) list.forEach((a) => ids.add(`${a.applyingClassId}-${a.acadYearId}`));
    return seats.filter((s) => ids.has(`${s.classId}-${s.acadYearId}`)).map((s) => ({ ...s, adding: ticked.filter((a) => plan[a.applicationId]?.csa === s.classSectionAllotmentId).length }));
  }, [seats, ticked, plan, cls, list]);

  async function admit() {
    if (!f.admissionDate) { warn('Choose the admission date.'); return; }
    if (f.admissionDate > isoDate()) { warn('The admission date cannot be in the future.'); return; }
    const n = ticked.length;
    if (!await confirm({ title: `Admit ${n} student${n === 1 ? '' : 's'}?`, icon: 'question', confirmText: `Admit ${n}`,
      text: `Admission date ${fmtDate(f.admissionDate)}. ${f.autoLogin ? 'Each gets a login with a first password for the slip. ' : ''}${f.autoFeeDemand ? 'The class fees are raised. ' : ''}${noSeat.length ? `${noSeat.length} have no free seat and will be refused.` : ''}` })) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/admission-fast/bulk-admit', {
        ...f, rows: ticked.map((a) => ({ applicationId: a.applicationId, classSectionAllotmentId: row(a.applicationId).section ? Number(row(a.applicationId).section) : null,
          studentType: row(a.applicationId).type, needsTransport: !!row(a.applicationId).stopId, transportStopId: row(a.applicationId).stopId })),
      });
      setResult(data);
      const ok = data.filter((r) => r.ok).length;
      if (ok) saved(`${ok} student${ok === 1 ? '' : 's'} admitted.`); else warn('No student was admitted. See the reasons in the list.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function saveDefaults() {
    try { const { data } = await api.post('/admission-fast/settings', f); saved(data.message); reloadSetup(); } catch (e) { warn(errorText(e)); }
  }

  if (result) {
    return (
      <div className="hostel-page af">
        <HostelBanner tone="green" title="Bulk Admit" text="The batch is done. Print the admission slips now: the first login passwords are shown only once." art={<span className="tc-pump">🎓</span>} />
        <Results rows={result} letterhead={letterhead} onMore={() => { setResult(null); load(); }} />
      </div>
    );
  }
  return (
    <div className="hostel-page af">
      <HostelBanner tone="blue" title="Bulk Admit" art={<span className="tc-pump">🎓</span>}
        text="Tick the applications and admit them together. Sections are filled up to their strength, roll numbers follow the names, and each student gets a login and the class fees in the same click.">
        <div className="hb-stats"><span><b>{apps.length}</b> waiting</span><span><b>{ticked.length}</b> ticked</span>{noSeat.length > 0 && <span><b>{noSeat.length}</b> without a seat</span>}</div>
      </HostelBanner>
      <Flash error={error} />
      {f && <Settings setup={setup} f={f} put={put} />}
      {setup?.canEditSettings && f && <p className="muted small af-defaults">These choices can be kept for next time: <button type="button" className="link-btn" onClick={saveDefaults}>Save as default</button></p>}

      {classSeats.length > 0 && (
        <section className="card af-seats"><h4>Seats {ticked.length ? 'after this batch' : ''}</h4>
          <div className="af-seat-list">{classSeats.map((s) => {
            const after = Number(s.strength) + s.adding; const max = s.maxStrength;
            return (
              <div key={s.classSectionAllotmentId} className={`af-seat ${max != null && after >= max ? 'full' : ''}`}>
                <b>{s.classSectionName}</b>
                <span>{s.strength}{s.adding ? <em> +{s.adding}</em> : ''}{max != null ? ` / ${max}` : ''}</span>
                {max != null && <span className="adm-bar"><span style={{ width: `${Math.min(100, Math.round((after / max) * 100))}%` }} /></span>}
              </div>
            );
          })}</div>
        </section>
      )}

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${!cls ? 'on' : ''}`} onClick={() => setCls('')}>All classes <span className="chip-n">{apps.length}</span></button>
          {classes.map(([c, v]) => <button key={c} type="button" className={`chip ${cls === c ? 'on' : ''}`} onClick={() => setCls(c)}>{c} <span className="chip-n">{v.n}</span></button>)}
        </div>
        <div className="spacer" />
        <input className="search" placeholder="Name, application no, mobile…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!pending ? <div className="card muted center">Loading…</div> : !apps.length ? (
        <div className="card fee-empty"><span>📭</span><b>No pending applications</b><p className="muted">Enter or import the filled forms in <Link to="/app/student_application">Student Application Form</Link> (Excel / PDF import), or use <Link to="/app/student_quick_admission">Quick Admission</Link> for a walk-in.</p></div>
      ) : (
        <div className="card table-wrap"><table className="fee-table af-table">
          <thead><tr>
            <th style={{ width: 34 }}><input type="checkbox" checked={allOn} onChange={(e) => tickAll(e.target.checked)} aria-label="Tick all shown" /></th>
            <th>Student</th><th>Class</th><th>Born</th><th>Parent</th><th>Type</th><th>Section</th><th>School bus</th>
          </tr></thead>
          <tbody>{list.map((a) => {
            const r = row(a.applicationId); const p = plan[a.applicationId];
            const opts = seats.filter((s) => s.classId === a.applyingClassId && s.acadYearId === a.acadYearId);
            return (
              <tr key={a.applicationId} className={r.on ? 'on' : ''}>
                <td><input type="checkbox" checked={r.on} onChange={(e) => setRow(a.applicationId, { on: e.target.checked })} aria-label={`Admit ${a.studentName}`} /></td>
                <td><b>{a.studentName}</b><div className="muted small">{a.applicationNo} · {a.gender}{a.previousSchool ? ` · from ${a.previousSchool}` : ''}</div></td>
                <td>{a.className}<div className="muted small">{a.yearName}</div></td>
                <td>{fmtDate(a.dob)}</td>
                <td>{a.fatherName ?? a.motherName ?? '—'}<div className="muted small">{a.fatherMobileNo ?? a.motherMobileNo ?? ''}</div></td>
                <td><select value={r.type} onChange={(e) => setRow(a.applicationId, { type: e.target.value })} aria-label="Student type"><option>Day Scholar</option><option>Hosteller</option></select></td>
                <td>
                  <select value={r.section} onChange={(e) => setRow(a.applicationId, { section: e.target.value })} aria-label="Section">
                    <option value="">Auto</option>
                    {opts.map((s) => <option key={s.classSectionAllotmentId} value={s.classSectionAllotmentId}>{s.sectionName}</option>)}
                  </select>
                  {r.on && <div className={`small ${p ? 'muted' : 'fee-bad'}`}>{p ? `→ ${p.name}${f?.autoRollNo ? `, roll ${p.roll}` : ''}` : 'No free seat'}</div>}
                </td>
                <td><StopSelect small stops={setup?.stops} value={r.stopId} onChange={(v) => setRow(a.applicationId, { stopId: v })} /></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {ticked.length > 0 && (
        <div className="af-bar">
          <span><b>{ticked.length}</b> ticked{noSeat.length ? <span className="fee-bad"> · {noSeat.length} without a seat</span> : ''}</span>
          <div className="spacer" />
          <button type="button" className="btn" onClick={() => tickAll(false)}>Clear</button>
          <button type="button" className="btn primary big" disabled={busy || !rights?.canAdd} onClick={admit}>{busy ? 'Admitting…' : `✓ Admit ${ticked.length} student${ticked.length === 1 ? '' : 's'}`}</button>
        </div>
      )}
    </div>
  );
}

/* ============================================================================================ quick admission */
const blank = () => ({
  acadYearId: '', applyingClassId: '', firstName: '', middleName: '', lastName: '', dob: '', gender: 'Male', fatherName: '', fatherMobileNo: '',
  motherName: '', motherMobileNo: '', email: '', address: '', previousSchool: '', classSectionAllotmentId: '', studentType: 'Day Scholar',
  admissionDate: isoDate(), autoLogin: true, transportStopId: null,
});

export function QuickAdmission({ rights }) {
  const letterhead = useSchoolProfile();
  const [setup] = useAdmissionSetup();
  const [years, setYears] = useState([]);
  const [classes, setClasses] = useState([]);
  const [seats, setSeats] = useState([]);
  const [f, setF] = useState(blank);
  const [sib, setSib] = useState('');
  const [sibs, setSibs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const put = (p) => setF((x) => ({ ...x, ...p }));

  useEffect(() => {
    Promise.all([api.get('/lookups/academic-years'), api.get('/lookups/classes')]).then(([y, c]) => {
      setYears(y.data); setClasses(c.data);
      setF((x) => ({ ...x, acadYearId: x.acadYearId || y.data[y.data.length - 1]?.id || '' }));
    }).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => { if (setup?.settings) setF((x) => ({ ...x, autoLogin: setup.settings.autoLogin !== false })); }, [setup]);
  useEffect(() => {
    if (!f.acadYearId || !f.applyingClassId) { setSeats([]); return; }
    api.get('/admission-fast/seats', { params: { acadYearId: f.acadYearId, classId: f.applyingClassId } }).then((r) => setSeats(r.data)).catch(() => setSeats([]));
  }, [f.acadYearId, f.applyingClassId]);
  useEffect(() => {
    if (sib.trim().length < 2) { setSibs([]); return undefined; }
    const t = setTimeout(() => api.get('/admission-fast/siblings', { params: { q: sib.trim() } }).then((r) => setSibs(r.data)).catch(() => setSibs([])), 250);
    return () => clearTimeout(t);
  }, [sib]);
  const copySibling = (s) => {
    put({ lastName: f.lastName || s.lastName || '', fatherName: s.fatherName ?? '', fatherMobileNo: s.fatherMobileNo ?? '', motherName: s.motherName ?? '',
      motherMobileNo: s.motherMobileNo ?? '', email: s.email ?? '', address: s.address ?? '' });
    setSib(''); setSibs([]); saved(`Parent details copied from ${s.studentName}.`);
  };

  async function submit(e) {
    e.preventDefault();
    const errs = [];
    if (!f.acadYearId || !f.applyingClassId) errs.push('Choose the academic year and class.');
    if (!f.firstName.trim()) errs.push('First name is required.');
    if (!f.dob) errs.push('Date of birth is required.');
    else if (f.dob >= isoDate()) errs.push('Date of birth must be in the past.');
    if (!f.fatherMobileNo && !f.motherMobileNo) errs.push('Enter a parent mobile number.');
    if ([f.fatherMobileNo, f.motherMobileNo].some((m) => m && !/^[6-9]\d{9}$/.test(m))) errs.push('Mobile numbers: 10 digits starting with 6-9.');
    if (f.admissionDate > isoDate()) errs.push('The admission date cannot be in the future.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/admission-fast/quick-admit', {
        ...f, acadYearId: Number(f.acadYearId), applyingClassId: Number(f.applyingClassId), classSectionAllotmentId: f.classSectionAllotmentId ? Number(f.classSectionAllotmentId) : null,
        needsTransport: !!f.transportStopId,
      });
      setDone(data); saved(`${data.studentName} admitted: ${data.admissionNo}.`);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  const next = () => { setDone(null); setF((x) => ({ ...blank(), acadYearId: x.acadYearId, applyingClassId: x.applyingClassId, autoLogin: x.autoLogin })); };

  if (done) {
    return (
      <div className="hostel-page af">
        <HostelBanner tone="green" title="Quick Admission" text="Admitted. Print the slip for the parent, then take the fees at the counter." art={<span className="tc-pump">🚪</span>} />
        <section className="card fee-done">
          <div className="fee-done-tick" aria-hidden="true">✓</div>
          <h2>{done.studentName}</h2>
          <p>Admission no <b>{done.admissionNo}</b> · {done.classSectionName}{done.rollNo ? ` · Roll ${done.rollNo}` : ''}</p>
          {done.password && <p className="af-pw-note">🔑 Login {done.admissionNo} · first password <code>{done.password}</code> (shown only now; it is on the slip)</p>}
          <p className="muted">{Number(done.feeTotal) > 0 ? `Fees due now: ${rs(done.feeTotal)}` : done.feeNote ?? 'No fees raised.'}</p>
          <div className="fee-done-acts">
            <button type="button" className="btn" onClick={() => printSlips([done.studentId], letterhead, done.password ? { [done.studentId]: done.password } : {})}>🖨️ Print admission slip</button>
            {Number(done.feeTotal) > 0 && <Link className="btn" to="/app/fee_collection">💵 Collect fees</Link>}
            <button type="button" className="btn primary" autoFocus onClick={next}>Next walk-in ›</button>
          </div>
        </section>
      </div>
    );
  }
  const free = (s) => s.maxStrength == null || Number(s.strength) < s.maxStrength;
  return (
    <div className="hostel-page af">
      <HostelBanner tone="teal" title="Quick Admission" art={<span className="tc-pump">🚪</span>}
        text="For a family at the desk: the application and the admission in one form. A brother or sister already here fills the parents' details for you." />
      <form className="card af-quick" onSubmit={submit} noValidate>
        <div className="af-sib">
          <label>Brother or sister already in the school?<input className="search" value={sib} onChange={(e) => setSib(e.target.value)} placeholder="Admission no, name or father's name" /></label>
          {sibs.length > 0 && <div className="fee-results">{sibs.map((s) => (
            <button key={s.studentId} type="button" className="fee-result" onClick={() => copySibling(s)}>
              <span><b>{s.studentName}</b><span className="muted small">{s.classSectionName ?? '—'} · Adm {s.admissionNo} · Father {s.fatherName ?? '—'}</span></span><span className="small">Copy parents ›</span>
            </button>
          ))}</div>}
        </div>
        <Flash error={error} />
        <div className="lp-sec">1 · Class</div>
        <div className="form-grid">
          <label>Academic year *<select value={f.acadYearId} onChange={(e) => put({ acadYearId: e.target.value, classSectionAllotmentId: '' })}>{years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
          <label>Class *<select value={f.applyingClassId} onChange={(e) => put({ applyingClassId: e.target.value, classSectionAllotmentId: '' })}><option value="">— Choose —</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Section<select value={f.classSectionAllotmentId} onChange={(e) => put({ classSectionAllotmentId: e.target.value })}>
            <option value="">Auto (most free seats)</option>
            {seats.map((s) => <option key={s.classSectionAllotmentId} value={s.classSectionAllotmentId} disabled={!free(s)}>{s.sectionName} · {s.strength}{s.maxStrength != null ? `/${s.maxStrength}` : ''}{free(s) ? '' : ' (full)'}</option>)}
          </select>{f.applyingClassId && !seats.length && <span className="fee-bad small">No section is allotted for this class and year.</span>}</label>
        </div>
        <div className="lp-sec">2 · Student</div>
        <div className="form-grid">
          <label>First name *<input maxLength={100} value={f.firstName} onChange={(e) => put({ firstName: e.target.value })} autoFocus /></label>
          <label>Middle name<input maxLength={100} value={f.middleName} onChange={(e) => put({ middleName: e.target.value })} /></label>
          <label>Last name / initial<input maxLength={100} value={f.lastName} onChange={(e) => put({ lastName: e.target.value })} /></label>
          <label>Date of birth *<DateInput value={f.dob} onChange={(e) => put({ dob: e.target.value })} /></label>
          <label>Gender *<select value={f.gender} onChange={(e) => put({ gender: e.target.value })}><option>Male</option><option>Female</option><option>Other</option></select></label>
          <label>Previous school<input maxLength={200} value={f.previousSchool} onChange={(e) => put({ previousSchool: e.target.value })} placeholder="If coming from another school" /></label>
        </div>
        <div className="lp-sec">3 · Parents</div>
        <div className="form-grid">
          <label>Father's name<input maxLength={100} value={f.fatherName} onChange={(e) => put({ fatherName: e.target.value })} /></label>
          <label>Father's mobile<input inputMode="numeric" maxLength={10} value={f.fatherMobileNo} onChange={(e) => put({ fatherMobileNo: e.target.value.replace(/\D/g, '') })} /></label>
          <label>Mother's name<input maxLength={100} value={f.motherName} onChange={(e) => put({ motherName: e.target.value })} /></label>
          <label>Mother's mobile<input inputMode="numeric" maxLength={10} value={f.motherMobileNo} onChange={(e) => put({ motherMobileNo: e.target.value.replace(/\D/g, '') })} /></label>
          <label>Email<input type="email" maxLength={150} value={f.email} onChange={(e) => put({ email: e.target.value })} /></label>
          <label className="wide">Address<input maxLength={500} value={f.address} onChange={(e) => put({ address: e.target.value })} /></label>
        </div>
        <div className="lp-sec">4 · Admission</div>
        <div className="form-grid">
          <label>Admission date *<DateInput value={f.admissionDate} onChange={(e) => put({ admissionDate: e.target.value })} /></label>
          <label>Student type<select value={f.studentType} onChange={(e) => put({ studentType: e.target.value })}><option>Day Scholar</option><option>Hosteller</option></select></label>
          <StopSelect stops={setup?.stops} value={f.transportStopId} onChange={(v) => put({ transportStopId: v })} label="School bus stop" />
          <div className="yn-field"><span className="yn-label">Make a student login</span><YesNoToggle value={f.autoLogin} onChange={(v) => put({ autoLogin: v })} /></div>
        </div>
        <p className="muted small">Same name, date of birth and parent mobile as an earlier application is refused. {setup?.settings?.autoFeeDemand !== false ? 'The class fees are raised on admission.' : ''}</p>
        <div className="actions"><button className="btn primary big" disabled={busy || !rights?.canAdd}>{busy ? 'Admitting…' : '✓ Save & admit'}</button></div>
      </form>
    </div>
  );
}

/* ======================================================================================== admission checklist */
const tick = (ok, text, to) => (ok ? <span className="af-ok" title={text}>✓</span> : to ? <Link className="af-todo" to={to} title={text}>{text}</Link> : <span className="af-todo">{text}</span>);

export function AdmissionChecklist({ rights }) {
  const letterhead = useSchoolProfile();
  const params = new URLSearchParams(window.location.search);
  const [batch, setBatch] = useState(params.get('batch') ?? '');
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return isoDate(d); });
  const [to, setTo] = useState(isoDate());
  const [batches, setBatches] = useState([]);
  const [rows, setRows] = useState(null);
  const [only, setOnly] = useState('');
  const [sel, setSel] = useState(new Set());
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setRows(null);
    api.get('/admission-fast/checklist', { params: batch ? { batchNo: batch } : { from, to } }).then((r) => { setRows(r.data); setSel(new Set()); }).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [batch, from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/admission-fast/batches').then((r) => setBatches(r.data)).catch(() => {}); }, []);

  const need = useMemo(() => ({
    docs: (r) => r.docsRequired > r.docsGiven, photo: (r) => !r.hasPhoto, prev: (r) => !!r.previousSchool && !r.hasPreviousRecord,
    bed: (r) => r.studentType === 'Hosteller' && !r.hasBed, bus: (r) => r.needsTransport && !r.hasBus, fee: (r) => Number(r.feeBalance) > 0 && Number(r.feePaid) === 0,
    slip: (r) => !r.slipPrintedOn, card: (r) => !r.idCardPrintedOn,
  }), []);
  const all = rows ?? [];
  const count = (k) => all.filter(need[k]).length;
  const incomplete = (r) => Object.values(need).some((fn) => fn(r));
  const list = only === 'incomplete' ? all.filter(incomplete) : only ? all.filter(need[only]) : all;
  const columns = useMemo(() => [
    { key: 'pick', label: '', text: () => '', cell: (r) => <input type="checkbox" checked={sel.has(r.studentId)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(r.studentId); else n.delete(r.studentId); return n; })} aria-label={`Choose ${r.studentName}`} /> },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">{r.admissionNo} · {fmtDate(r.admissionDate)}{r.studentType === 'Hosteller' ? ' · Hosteller' : ''}</div></> },
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select', cell: (r) => <>{r.classSectionName}{r.rollNo ? <div className="muted small">Roll {r.rollNo}</div> : null}</> },
    { key: 'docs', label: 'Documents', text: (r) => (need.docs(r) ? `Missing: ${r.docsMissing}` : 'Done'), cell: (r) => tick(!need.docs(r), r.docsMissing ? `Missing ${r.docsMissing}` : 'Upload', '/app/student_document') },
    { key: 'photo', label: 'Photo', text: (r) => (r.hasPhoto ? 'Yes' : 'No'), cell: (r) => tick(r.hasPhoto, 'Add photo', '/app/student_record') },
    { key: 'prev', label: 'Previous school', text: (r) => (r.previousSchool ? (r.hasPreviousRecord ? 'Done' : 'To enter') : '—'), cell: (r) => (r.previousSchool ? tick(r.hasPreviousRecord, 'Enter record', '/app/previous_school') : <span className="muted">—</span>) },
    { key: 'bed', label: 'Hostel bed', text: (r) => (r.studentType !== 'Hosteller' ? '—' : r.hasBed ? 'Given' : 'To give'), cell: (r) => (r.studentType !== 'Hosteller' ? <span className="muted">—</span> : tick(r.hasBed, 'Give a bed', '/app/hostel_allocation')) },
    { key: 'bus', label: 'School bus', text: (r) => (!r.needsTransport ? '—' : r.hasBus ? 'Assigned' : `To assign: ${r.transportStopName ?? ''}`), cell: (r) => (!r.needsTransport ? (r.hasBus ? <span className="af-ok">✓</span> : <span className="muted">—</span>) : tick(r.hasBus, `Assign ${r.transportStopName ?? 'a stop'}`, '/app/transport_student')) },
    { key: 'fee', label: 'Fees', text: (r) => `${r.feePaid} paid of ${r.feeRaised}`, cell: (r) => (Number(r.feeRaised) === 0 ? <span className="muted">Not raised</span> : Number(r.feeBalance) === 0 ? <span className="status s-ok">Paid</span> : Number(r.feePaid) > 0 ? <span className="status s-warn">{rs(r.feeBalance)} left</span> : <Link className="status s-bad" to="/app/fee_collection">{rs(r.feeBalance)} unpaid</Link>) },
    { key: 'login', label: 'Login', text: (r) => (r.hasLogin ? 'Yes' : 'No'), cell: (r) => (r.hasLogin ? <span className="af-ok">✓</span> : <span className="muted small">Roll + DOB</span>) },
    { key: 'slip', label: 'Slip', text: (r) => (r.slipPrintedOn ? fmtDate(r.slipPrintedOn) : 'Not printed'), cell: (r) => tick(!!r.slipPrintedOn, 'Print') },
    { key: 'card', label: 'ID card', text: (r) => (r.idCardPrintedOn ? fmtDate(r.idCardPrintedOn) : 'Not printed'), cell: (r) => tick(!!r.idCardPrintedOn, 'Print', '/app/id_card') },
  ], [sel, need]);
  const grid = useGrid(list, columns, { id: 'admission-checklist', title: 'Admission checklist', pageSize: 50 });
  const chosen = [...sel];
  async function markCards() {
    try { const { data } = await api.post('/admission-fast/printed', { studentIds: chosen, what: 'IdCard' }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  const T = ([k, label, c]) => (
    <button key={k} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setOnly(only === k ? '' : k)} aria-pressed={only === k}>
      <b>{k === 'incomplete' ? all.filter(incomplete).length : count(k)}</b><span>{label}</span>
    </button>
  );
  return (
    <div className="hostel-page af">
      <HostelBanner tone="violet" title="Admission Checklist" art={<span className="tc-pump">✅</span>}
        text="Every newly admitted student with what is still missing. Click a red item to open the screen that does it; print slips for the chosen students.">
        <div className="hb-stats"><span><b>{all.length}</b> admitted</span><span><b>{all.filter(incomplete).length}</b> still incomplete</span></div>
      </HostelBanner>
      <Flash error={error} />
      <div className="hostel-filters card">
        <label className="hostel-filter">Batch<select value={batch} onChange={(e) => setBatch(e.target.value)}>
          <option value="">— By admission date —</option>
          {batches.map((b) => <option key={b.batchNo} value={b.batchNo}>{b.batchNo} ({b.students})</option>)}
        </select></label>
        {!batch && <><label className="hostel-filter">From<DateInput value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="hostel-filter">To<DateInput value={to} onChange={(e) => setTo(e.target.value)} /></label></>}
      </div>
      <div className="hw-tiles">
        {[['incomplete', 'Still incomplete', '#b91c1c'], ['docs', 'Documents missing', '#b7791f'], ['photo', 'No photo', '#7b4fc4'], ['prev', 'Previous school record', '#2457c5'],
          ['bed', 'Hostellers without a bed', '#0d9488'], ['bus', 'Bus not assigned', '#ea580c'], ['fee', 'No fee paid yet', '#be185d'], ['slip', 'Slip not printed', '#475569']].map(T)}
      </div>
      {chosen.length > 0 && (
        <div className="af-bar"><span><b>{chosen.length}</b> chosen</span><div className="spacer" />
          <button type="button" className="btn" onClick={() => printSlips(chosen, letterhead).then(load)}>🖨️ Print admission slips</button>
          {rights?.canEdit && <button type="button" className="btn" onClick={markCards}>🪪 Mark ID cards printed</button>}
          <button type="button" className="btn ghost" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}
      <div className="af-pickall"><button type="button" className="link-btn" onClick={() => setSel(new Set(list.map((r) => r.studentId)))}>Choose all {list.length} shown</button></div>
      <GridTable grid={grid} rowKey={(r) => r.studentId} total={list.length} loading={!rows} empty="No student admitted in this period." rowClass={(r) => (incomplete(r) ? '' : 'af-done')} />
    </div>
  );
}
