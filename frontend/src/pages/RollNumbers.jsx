import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { fmtDate } from '../format.js';
import { ROLL_TOKENS, formatRollCode, splitClassSection, useRollPattern } from '../components/rollCode.js';

/** Roll code format (e.g. 11C-001): the pattern with a live example; saved for the whole school. */
function RollCodeCard({ canEdit, sectionName }) {
  const [pattern, setPattern] = useRollPattern();
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const value = draft ?? pattern;
  const cs = splitClassSection(sectionName || 'Class 11 - C (2026-27)');
  const example = [1, 2, 3].map((n) => formatRollCode(value, { ...cs, rollNo: n })).join(', ');
  async function save() {
    setBusy(true);
    try { const { data } = await api.put('/roll-code', { pattern: value }); setPattern(value); setDraft(null); toast(data.message); }
    catch (e) { warn(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <div className="sf-format">
      <div className="sf-format-line">
        <span className="muted">Roll codes in this class look like</span> <b className="rn-code-val">{example || '—'}</b>
        {canEdit && <button type="button" className="link-btn" aria-expanded={open} onClick={() => { setOpen(!open); setDraft(null); }}>{open ? 'Close' : 'Change format'}</button>}
      </div>
      {open && <>
        <div className="rn-code-row">
          <label>Format<input value={value} maxLength={60} disabled={!canEdit} onChange={(e) => setDraft(e.target.value)} aria-label="Roll code pattern" /></label>
          <div className="rn-tokens">{ROLL_TOKENS.map(([t, l]) => <button key={t} type="button" className="chip" title={`Add ${t}`} onClick={() => setDraft(`${value}${t}`)}>+ {l}</button>)}</div>
          {draft != null && draft !== pattern && <><button type="button" className="btn" onClick={() => setDraft(null)}>Undo</button><button type="button" className="btn primary" disabled={busy} onClick={save}>Save format</button></>}
        </div>
        <p className="muted small">The format is for the whole school. Lists, ID cards and reports show the code; the roll number itself stays 1, 2, 3…</p>
      </>}
    </div>
  );
}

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
    const vals = Object.values(rolls).filter((v) => v !== '' && v != null).map(Number);
    if (vals.some((v) => !Number.isInteger(v) || v < 1)) { warn('Roll numbers start from 1 (whole numbers only).', 'Please check'); return; }
    const digits = (pattern.match(/\{roll:(0+)\}/)?.[1] ?? '').length;
    if (digits && vals.some((v) => String(v).length > digits)) { warn(`The roll code format has ${digits} digits, so roll numbers can go up to ${'9'.repeat(digits)}.`, 'Please check'); return; }
    if (!(await confirm({ title: `Save ${changed} roll number change${changed === 1 ? '' : 's'}?`, text: 'Attendance, marks and reports use these numbers from now on.', confirmText: 'Save', icon: 'question' }))) return;
    setBusy(true);
    try {
      const body = list.map((x) => ({ StudentId: x.studentId, RollNo: rolls[x.studentId] === '' ? null : Number(rolls[x.studentId]) }));
      const { data } = await api.put(`/roll-numbers/${csa}`, body); toast(data.message); load();
    } catch (e) { warn(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }

  // tile filter (only what is shown; generating and saving always use the whole class): with | without | repeated | Male | Female
  const [only, setOnly] = useState('');
  const has = (s) => rolls[s.studentId] !== '' && rolls[s.studentId] != null;
  const inTile = (s) => !only || (only === 'with' ? has(s) : only === 'without' ? !has(s) : only === 'repeated' ? has(s) && dupes.has(String(rolls[s.studentId])) : s.gender === only);
  const tile = (k) => setOnly(only === k ? '' : k);
  const sorted = [...list].filter(inTile).sort((a, b) => (Number(rolls[a.studentId]) || 9999) - (Number(rolls[b.studentId]) || 9999) || byName(a, b));
  const cls = sections.find((x) => String(x.id) === csa)?.name;
  const [pattern] = useRollPattern();
  const csParts = splitClassSection(cls ?? '');
  const codeOf = (roll) => (roll === '' || roll == null ? '' : formatRollCode(pattern, { ...csParts, rollNo: roll }));

  return (
    <div className="hsa sf rn">
      <header className="hsa-head">
        <div>
          <h2>Roll Number Generation</h2>
          <p>Choose the class, press <b>Preview numbers</b>, check the list, then <b>Save</b>. You can also type any number yourself.</p>
        </div>
        <div className="sf-pick"><label>Class<select value={csa} onChange={(e) => setCsa(e.target.value)} aria-label="Class-section">{sections.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label></div>
      </header>
      <Flash error={error} />

      <section className="hsa-summary">
        <div className="hsa-cards six">
          {[['', 'All students', list.length, 't-pri'], ['Male', 'Boys', list.filter((s) => s.gender === 'Male').length, 't-info'], ['Female', 'Girls', list.filter((s) => s.gender === 'Female').length, 't-info'],
            ['with', 'With a number', list.length - missing, 't-ok'], ['without', 'Without a number', missing, missing ? 't-warn' : 't-none'], ['repeated', 'Repeated numbers', dupes.size, dupes.size ? 't-bad' : 't-none']].map(([k, label, n, tone]) => (
            <button key={label} type="button" className={`hsa-card ${tone} ${only === k ? 'on' : ''}`} aria-pressed={only === k} onClick={() => (k ? tile(k) : setOnly(''))}><b>{n}</b><span>{label}</span></button>
          ))}
        </div>
        {rights.canEdit && (
          <div className="sf-now sf-pick">
            <label>Number them by<select value={order} onChange={(e) => setOrder(e.target.value)}>{ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="sf-short">Start from<input type="number" min={1} max={900} value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <button type="button" className="btn primary" onClick={generate} disabled={!list.length}>Preview numbers</button>
          </div>
        )}
        <RollCodeCard canEdit={!!rights.canEdit} sectionName={cls} />
      </section>
      {only && <div className="hsa-tools"><span className="muted small">Showing {sorted.length} of {list.length} students · <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></span></div>}

      <section className="hsa-room sf-cols sf-roll">
              {sorted.map((s) => {
                const v = rolls[s.studentId] ?? '';
                const isDup = v !== '' && dupes.has(String(v));
                const ch = String(s.rollNo ?? '') !== String(v);
                return (
                  <div key={s.studentId} className={`hsa-row ${isDup ? 'is-absent' : ch ? 'ticked' : ''}`}>
                    <div><input type="number" min={1} max={999} className={`me-mark ${isDup ? 'input-bad' : ''}`} value={v} disabled={!rights.canEdit}
                      aria-label={`Roll number of ${s.studentName}`} onChange={(e) => setRolls({ ...rolls, [s.studentId]: e.target.value === '' ? '' : Math.max(0, Math.trunc(Number(e.target.value))) })} />
                      {isDup && <div className="field-error small">Repeated</div>}</div>
                    <div className="sf-who"><span className={`ap-av ${s.gender === 'Female' ? 'f' : ''}`} aria-hidden="true">{initials(s.studentName)}</span>
                      <div className="hsa-who"><b>{s.studentName}</b><span>{s.admissionNo} · {s.gender}</span></div></div>
                    <b className="rn-code-val">{codeOf(v) || '—'}</b>
                    <div className="sf-cell"><span>Joined {fmtDate(s.admissionDate)}</span></div>
                    <div className="sf-cell">{ch ? <span>Was {s.rollNo ?? 'empty'}</span> : null}</div>
                  </div>
                );
              })}
        {rows && sorted.length === 0 && <p className="muted center sf-none">{list.length ? 'No student in this group.' : 'No students in this class.'}</p>}
        {!rows && <p className="muted center sf-none">Loading…</p>}
      </section>

      {rights.canEdit && changed > 0 && (
        <div className="se-savebar hsa-save">
          <span><b>{changed}</b> number{changed === 1 ? '' : 's'} changed, not saved yet{dupes.size > 0 && <span className="fee-bad"> · {dupes.size} repeated</span>}</span>
          <div className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={() => setRolls(Object.fromEntries(list.map((s) => [s.studentId, s.rollNo ?? ''])))}>Undo</button>
          <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : `Save ${changed} change${changed === 1 ? '' : 's'}`}</button>
        </div>
      )}
    </div>
  );
}
