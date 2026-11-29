import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { fmtDate } from '../format.js';

const ORDERS = [
  ['name', 'Name (A–Z)'], ['admissionNo', 'Admission number'], ['admissionDate', 'Admission date (earliest first)'],
  ['girlsFirst', 'Girls first, then boys (A–Z)'], ['boysFirst', 'Boys first, then girls (A–Z)'], ['keep', 'Keep current, number the rest'],
];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const byName = (a, b) => a.studentName.localeCompare(b.studentName);

/**
 * Roll Number Generation for a class-section: generate in the chosen order from a start number (preview first),
 * or type / change any roll number. Numbers must be unique in the section; nothing changes until Save.
 */
export default function RollNumbers({ rights }) {
  const lookups = useLookups(['class-sections']);
  const sections = lookups['class-sections'] ?? [];
  const [csa, setCsa] = useState('');
  const [rows, setRows] = useState(null);
  const [rolls, setRolls] = useState({});       // studentId -> roll (string)
  const [order, setOrder] = useState('name');
  const [start, setStart] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (!csa && sections.length) setCsa(String(sections[0].id)); }, [sections, csa]);
  const load = () => { if (!csa) return; setRows(null); api.get(`/roll-numbers/${csa}`).then((r) => { setRows(r.data); setRolls(Object.fromEntries(r.data.map((s) => [s.studentId, s.rollNo ?? '']))); }).catch((e) => setError(errorText(e))); };
  useEffect(load, [csa]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = rows ?? [];
  const changed = list.filter((s) => String(s.rollNo ?? '') !== String(rolls[s.studentId] ?? '')).length;
  const dupes = useMemo(() => {
    const seen = {}; const d = new Set();
    Object.values(rolls).forEach((v) => { if (v !== '' && v != null) { seen[v] = (seen[v] ?? 0) + 1; if (seen[v] > 1) d.add(String(v)); } });
    return d;
  }, [rolls]);
  const missing = list.filter((s) => rolls[s.studentId] === '' || rolls[s.studentId] == null).length;

  function generate() {
    const s = Math.max(1, Number(start) || 1);
    let ordered = [...list];
    const g = (x, sex) => (x.gender === sex ? 0 : 1);
    if (order === 'name') ordered.sort(byName);
    if (order === 'admissionNo') ordered.sort((a, b) => String(a.admissionNo).localeCompare(String(b.admissionNo), undefined, { numeric: true }));
    if (order === 'admissionDate') ordered.sort((a, b) => String(a.admissionDate).localeCompare(String(b.admissionDate)) || byName(a, b));
    if (order === 'girlsFirst') ordered.sort((a, b) => g(a, 'Female') - g(b, 'Female') || byName(a, b));
    if (order === 'boysFirst') ordered.sort((a, b) => g(a, 'Male') - g(b, 'Male') || byName(a, b));
    if (order === 'keep') {
      const used = new Set(Object.values(rolls).filter((v) => v !== '').map(Number));
      let n = s; const next = { ...rolls };
      ordered.filter((x) => rolls[x.studentId] === '').sort(byName).forEach((x) => { while (used.has(n)) n += 1; next[x.studentId] = n; used.add(n); });
      setRolls(next); toast('Students without a roll number got the next free numbers. Check and Save.'); return;
    }
    setRolls(Object.fromEntries(ordered.map((x, i) => [x.studentId, s + i])));
    toast('Roll numbers generated (not saved yet). Check the list and press Save.');
  }

  async function save() {
    if (dupes.size) { warn(`Roll number ${[...dupes].join(', ')} is given to more than one student.`, 'Please check'); return; }
    if (!(await confirm({ title: `Save ${changed} roll number change${changed === 1 ? '' : 's'}?`, text: 'Attendance, marks and reports use these numbers from now on.', confirmText: 'Save', icon: 'question' }))) return;
    setBusy(true);
    try {
      const body = list.map((x) => ({ StudentId: x.studentId, RollNo: rolls[x.studentId] === '' ? null : Number(rolls[x.studentId]) }));
      const { data } = await api.put(`/roll-numbers/${csa}`, body); toast(data.message); load();
    } catch (e) { warn(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }

  const sorted = [...list].sort((a, b) => (Number(rolls[a.studentId]) || 9999) - (Number(rolls[b.studentId]) || 9999) || byName(a, b));
  const cls = sections.find((x) => String(x.id) === csa)?.name;

  return (
    <div className="rn">
      <div className="page-head">
        <h2>Roll Number Generation</h2>
        <div className="spacer" />
        <select value={csa} onChange={(e) => setCsa(e.target.value)} aria-label="Class-section">{sections.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      </div>
      <p className="muted small">Generate roll numbers for a class-section in the order you choose, or type them yourself. A new student gets the next number automatically at admission (Student Admission suggests it). Numbers are unique within a section.</p>
      <Flash error={error} />

      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{list.length}</b><span>Students in {cls ?? 'the class'}</span></div>
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{list.length - missing}</b><span>With a roll number</span></div>
        <div className="hw-tile static" style={{ '--c': missing ? '#c2410c' : '#64748b' }}><b>{missing}</b><span>Without a roll number</span></div>
        <div className="hw-tile static" style={{ '--c': dupes.size ? '#c4372f' : '#64748b' }}><b>{dupes.size}</b><span>Repeated numbers</span></div>
      </div>

      {rights.canEdit && (
        <div className="card rn-gen">
          <div className="lp-sec">Generate automatically</div>
          <div className="rn-gen-row">
            <label>Order<select value={order} onChange={(e) => setOrder(e.target.value)}>{ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Start from<input type="number" min={1} max={900} value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <button type="button" className="btn" onClick={generate} disabled={!list.length}>Preview numbers</button>
            <div className="spacer" />
            <button type="button" className="btn" disabled={!changed || busy} onClick={() => setRolls(Object.fromEntries(list.map((s) => [s.studentId, s.rollNo ?? ''])))}>Undo</button>
            <button type="button" className="btn primary" disabled={!changed || busy} onClick={save}>{busy ? 'Saving…' : `Save ${changed || ''} change${changed === 1 ? '' : 's'}`}</button>
          </div>
        </div>
      )}

      <div className="card me-card">
        <div className="table-wrap">
          <table className="me-table">
            <thead><tr><th>Roll no</th><th>Student</th><th>Admission no</th><th>Admitted</th><th>Gender</th><th>Was</th></tr></thead>
            <tbody>
              {sorted.map((s) => {
                const v = rolls[s.studentId] ?? '';
                const isDup = v !== '' && dupes.has(String(v));
                const ch = String(s.rollNo ?? '') !== String(v);
                return (
                  <tr key={s.studentId} className={ch ? 'row-highlight' : ''}>
                    <td><input type="number" min={1} max={999} className={`me-mark ${isDup ? 'input-bad' : ''}`} value={v} disabled={!rights.canEdit}
                      aria-label={`Roll number of ${s.studentName}`} onChange={(e) => setRolls({ ...rolls, [s.studentId]: e.target.value === '' ? '' : Math.max(0, Math.trunc(Number(e.target.value))) })} />
                      {isDup && <div className="field-error small">repeated</div>}</td>
                    <td><div className="me-who"><span className={`se-av ${s.gender === 'Female' ? 'f' : ''}`}>{initials(s.studentName)}</span><b>{s.studentName}</b></div></td>
                    <td>{s.admissionNo}</td><td>{fmtDate(s.admissionDate)}</td><td>{s.gender}</td>
                    <td className="muted">{s.rollNo ?? '—'}</td>
                  </tr>
                );
              })}
              {rows && list.length === 0 && <tr><td colSpan={6} className="muted center">No students in this class-section.</td></tr>}
              {!rows && <tr><td colSpan={6} className="muted center">Loading…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
