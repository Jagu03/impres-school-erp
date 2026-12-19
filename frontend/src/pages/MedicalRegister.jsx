import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { HostelBanner, StudentAvatar } from '../components/HostelArt.jsx';
import { fmtDate, isoDate } from '../format.js';

/*
 * Medical Register (MEDICAL_REGISTER; API Controllers/MedicalControllers.cs; database/School/42_MedicalRegister.sql).
 * Record an injury (e.g. a fall in the PT period) or an illness (fever, stomach pain…) during school hours: the
 * student, when and where, what happened, how serious, first aid given, what happened next (back to class, rested,
 * sent home, hospital), whether the parent was told, and follow-up. Open a student to see their medical history.
 */

const ISSUES = {
  Injury: ['Fall', 'Cut / wound', 'Sprain', 'Bruise', 'Suspected fracture', 'Nose bleed', 'Eye injury', 'Head injury', 'Insect bite'],
  Illness: ['Fever', 'Headache', 'Stomach pain', 'Vomiting', 'Cold / cough', 'Dizziness / fainting', 'Asthma', 'Allergy', 'Body pain'],
  Other: ['Anxiety / crying', 'Menstrual pain', 'Dehydration', 'Other'],
};
const PLACES = ['PT period', 'Playground', 'Sports / games', 'Classroom', 'Laboratory', 'Corridor / stairs', 'School bus', 'Hostel', 'Other'];
const OUTCOMES = [['Back to class', '🏫', '#16a34a'], ['Rested', '🛏️', '#0891b2'], ['Sent home', '🏠', '#d97706'], ['Hospital', '🏥', '#dc2626']];
const SEVERITY = [['Minor', '#16a34a'], ['Moderate', '#d97706'], ['Serious', '#dc2626']];
const CAT = { Injury: ['🩹', '#ea580c'], Illness: ['🤒', '#7c3aed'], Other: ['🩺', '#0f766e'] };
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };
const dt = (v) => (v ? `${fmtDate(v)} ${new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : '');
const needsCare = (r) => r.status === 'Open' && (r.severity === 'Serious' || r.outcome === 'Hospital' || !r.parentInformed);

function StudentFind({ value, onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 3) { setRows([]); return undefined; }
    let live = true;
    const t = setTimeout(() => api.get('/medical/students', { params: { q: q.trim() } }).then((r) => live && setRows(r.data)).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  if (value) return <div className="cf-picked"><b>{value.personName}</b><span className="muted small">{value.personInfo}</span><button type="button" className="btn small" onClick={() => onPick(null)}>Change</button></div>;
  return (
    <div>
      <input value={q} autoFocus placeholder="Type 3 letters of the name, or the admission number…" aria-label="Find the student" onChange={(e) => setQ(e.target.value)} />
      <div className="cf-list">{rows.map((s) => <button key={s.personId} type="button" onClick={() => { onPick(s); setQ(''); }}><b>{s.personName}</b><span className="muted small">{s.personInfo}</span></button>)}
        {q.trim().length >= 3 && rows.length === 0 && <span className="muted small">No student found.</span>}</div>
    </div>
  );
}

const Chips = ({ list, value, onChange, color }) => (
  <div className="md-chips">{list.map((x) => <button key={x} type="button" className={`md-chip ${value === x ? 'on' : ''}`} style={color ? { '--mc': color } : undefined} aria-pressed={value === x} onClick={() => onChange(value === x ? '' : x)}>{x}</button>)}</div>
);

function RecordDrawer({ row, onClose, onDone }) {
  const [f, setF] = useState(() => (row ? {
    ...row, incidentDateTime: String(row.incidentDateTime).slice(0, 16), parentInformedAt: row.parentInformedAt ? String(row.parentInformedAt).slice(0, 16) : '',
    temperature: row.temperature ?? '',
  } : {
    medicalIncidentId: 0, incidentDateTime: nowLocal(), category: 'Illness', issue: '', place: '', description: '', severity: 'Minor', temperature: '',
    treatment: '', treatedBy: '', outcome: 'Back to class', hospitalName: '', parentInformed: false, parentInformedAt: '', informedHow: 'Phone', parentRemarks: '', followUp: '', status: 'Open',
  }));
  const [who, setWho] = useState(row ? { personId: row.studentId, personName: row.studentName, personInfo: `${row.classSectionName ?? ''} · ${row.admissionNo ?? ''}` } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? (v.target.type === 'checkbox' ? v.target.checked : v.target.value) : v }));
  const custom = f.issue && !(ISSUES[f.category] ?? []).includes(f.issue);
  async function submit(e) {
    e.preventDefault();
    if (!who) { setError('Choose the student.'); return; }
    if (!f.issue.trim()) { setError('Say what the problem was (choose one or type it).'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/medical', {
        ...f, studentId: who.personId, temperature: f.temperature === '' ? null : Number(f.temperature),
        parentInformedAt: f.parentInformed ? (f.parentInformedAt || null) : null, hospitalName: f.outcome === 'Hospital' ? f.hospitalName : null,
      });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Medical Register" title={row ? 'Edit medical record' : 'New medical record'} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button></>}>
      <Flash error={error} />
      <section className="drawer-sec" style={{ '--sec': '#2457c5' }}>
        <h4><span aria-hidden="true">🧒</span>Student and time</h4>
        <div className="form-grid drawer-grid">
          <div className="wide"><div className="lbl">Student <span className="req">*</span></div><StudentFind value={who} onPick={setWho} /></div>
          <label>When <span className="req">*</span><input type="datetime-local" value={f.incidentDateTime} max={nowLocal()} onChange={set('incidentDateTime')} /></label>
          <div className="wide"><div className="lbl">Where</div><Chips list={PLACES} value={f.place} onChange={set('place')} /></div>
        </div>
      </section>
      <section className="drawer-sec" style={{ '--sec': '#ea580c' }}>
        <h4><span aria-hidden="true">🩹</span>What happened</h4>
        <div className="form-grid drawer-grid">
          <div className="wide"><div className="segmented">{Object.keys(ISSUES).map((c) => <button key={c} type="button" className={f.category === c ? 'on' : ''} onClick={() => setF((x) => ({ ...x, category: c, issue: (ISSUES[c] ?? []).includes(x.issue) ? '' : x.issue }))}>{CAT[c][0]} {c}</button>)}</div></div>
          <div className="wide"><div className="lbl">Problem <span className="req">*</span></div><Chips list={ISSUES[f.category]} value={custom ? '' : f.issue} onChange={set('issue')} color={CAT[f.category][1]} />
            <input className="md-other" maxLength={60} value={custom ? f.issue : ''} placeholder="…or type it" onChange={set('issue')} /></div>
          <div className="wide"><div className="lbl">How serious</div><div className="md-chips">{SEVERITY.map(([s, c]) => <button key={s} type="button" className={`md-chip ${f.severity === s ? 'on' : ''}`} style={{ '--mc': c }} aria-pressed={f.severity === s} onClick={() => set('severity')(s)}>{s}</button>)}</div></div>
          {f.category !== 'Injury' && <label>Temperature (°F)<input type="number" step="0.1" min={90} max={110} value={f.temperature} onChange={set('temperature')} placeholder="e.g. 100.4" /></label>}
          <label className="wide">Details<textarea rows={2} maxLength={1000} value={f.description ?? ''} onChange={set('description')} placeholder="e.g. Slipped while running in the PT period and hurt the left knee." /></label>
        </div>
      </section>
      <section className="drawer-sec" style={{ '--sec': '#16a34a' }}>
        <h4><span aria-hidden="true">🩺</span>Care given and next step</h4>
        <div className="form-grid drawer-grid">
          <label className="wide">First aid / treatment<textarea rows={2} maxLength={1000} value={f.treatment ?? ''} onChange={set('treatment')} placeholder="e.g. Wound cleaned, bandage applied, ice pack." /></label>
          <label>Given by<input maxLength={100} value={f.treatedBy ?? ''} onChange={set('treatedBy')} placeholder="e.g. School nurse" /></label>
          <div className="wide"><div className="lbl">What happened next <span className="req">*</span></div>
            <div className="md-outcomes">{OUTCOMES.map(([o, ico, c]) => <button key={o} type="button" className={`md-out ${f.outcome === o ? 'on' : ''}`} style={{ '--mc': c }} aria-pressed={f.outcome === o} onClick={() => set('outcome')(o)}><span aria-hidden="true">{ico}</span>{o}</button>)}</div></div>
          {f.outcome === 'Hospital' && <label className="wide">Hospital <span className="req">*</span><input maxLength={150} value={f.hospitalName ?? ''} onChange={set('hospitalName')} placeholder="Hospital name" /></label>}
        </div>
      </section>
      <section className="drawer-sec" style={{ '--sec': '#7c3aed' }}>
        <h4><span aria-hidden="true">📞</span>Parent and follow-up</h4>
        <div className="form-grid drawer-grid">
          <label className="check wide"><input type="checkbox" checked={!!f.parentInformed} onChange={set('parentInformed')} /> Parent informed</label>
          {f.parentInformed && <>
            <div><div className="lbl">How</div><Chips list={['Phone', 'In person', 'Message']} value={f.informedHow} onChange={set('informedHow')} /></div>
            <label>When<input type="datetime-local" value={f.parentInformedAt} max={nowLocal()} onChange={set('parentInformedAt')} /></label>
            <label className="wide">What the parent said<input maxLength={300} value={f.parentRemarks ?? ''} onChange={set('parentRemarks')} placeholder="e.g. Mother will pick up at 12:30" /></label>
          </>}
          <label className="wide">Follow-up<input maxLength={500} value={f.followUp ?? ''} onChange={set('followUp')} placeholder="e.g. Check the dressing tomorrow; doctor's note expected" /></label>
          <div><div className="lbl">Status</div><div className="segmented">{['Open', 'Closed'].map((s) => <button key={s} type="button" className={f.status === s ? 'on' : ''} onClick={() => set('status')(s)}>{s}</button>)}</div></div>
        </div>
      </section>
    </Drawer>
  );
}

function RecordCard({ r, rights, onEdit, onHistory, onClose, onRemove }) {
  const [ico, col] = CAT[r.category] ?? CAT.Other;
  const out = OUTCOMES.find(([o]) => o === r.outcome) ?? OUTCOMES[0];
  const sev = SEVERITY.find(([s]) => s === r.severity) ?? SEVERITY[0];
  return (
    <article className={`card md-card ${r.status === 'Closed' ? 'closed' : ''} ${needsCare(r) ? 'care' : ''}`} style={{ '--mc': col }}>
      <header>
        <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={46} />
        <div className="md-who"><b>{r.studentName}</b><span className="muted small">{r.classSectionName}{r.rollNo ? ` · Roll ${r.rollNo}` : ''} · {r.admissionNo}{r.bloodGroup ? ` · 🩸 ${r.bloodGroup}` : ''}</span></div>
        <span className={`md-status ${r.status === 'Open' ? 'open' : ''}`}>{r.status}</span>
      </header>
      <div className="md-issue"><span className="md-cat" aria-hidden="true">{ico}</span><b>{r.issue}</b>{r.place && <span className="muted"> · {r.place}</span>}{r.temperature && <span className="md-temp">🌡 {Number(r.temperature)}°F</span>}</div>
      <div className="md-tags">
        <span className="md-tag" style={{ '--mc': sev[1] }}>{r.severity}</span>
        <span className="md-tag" style={{ '--mc': out[2] }}>{out[1]} {r.outcome}{r.hospitalName ? `: ${r.hospitalName}` : ''}</span>
        {r.parentInformed ? <span className="md-tag" style={{ '--mc': '#16a34a' }}>📞 Parent told{r.informedHow ? ` (${r.informedHow})` : ''}</span> : <span className="md-tag warn">⚠ Parent not told yet</span>}
      </div>
      {r.description && <p className="md-text">{r.description}</p>}
      {r.treatment && <p className="md-text"><b>Care:</b> {r.treatment}{r.treatedBy ? ` — ${r.treatedBy}` : ''}</p>}
      {r.followUp && <p className="md-text"><b>Follow-up:</b> {r.followUp}</p>}
      <footer>
        <span className="muted small">🕒 {dt(r.incidentDateTime)} · by {r.createdByName ?? '—'}</span>
        <div className="spacer" />
        {Number(r.studentRecords) > 1 && <button type="button" className="btn small" onClick={() => onHistory(r)}>📋 History ({r.studentRecords})</button>}
        {rights?.canEdit && r.status === 'Open' && <button type="button" className="btn small" onClick={() => onClose(r)}>✓ Close</button>}
        {rights?.canEdit && <button type="button" className="btn small" onClick={() => onEdit(r)}>Edit</button>}
        {rights?.canDelete && <button type="button" className="btn small danger" onClick={() => onRemove(r)}>Remove</button>}
      </footer>
    </article>
  );
}

export default function MedicalRegister({ rights }) {
  const [range, setRange] = useState('30');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const load = useCallback(() => {
    setError('');
    const params = history ? { studentId: history.studentId } : range === 'open' ? { openOnly: true } : { from: daysAgo(Number(range)), to: isoDate() };
    return api.get('/medical', { params }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [range, history]);
  useEffect(() => { setRows(null); load(); }, [load]);
  async function closeRec(r) {
    if (!(await confirm({ title: `Close ${r.studentName}'s record?`, text: `${r.issue} on ${fmtDate(r.incidentDateTime)}. Close it when nothing more is needed.`, confirmText: 'Close record', icon: 'question' }))) return;
    try {
      const { data } = await api.post('/medical', { ...r, incidentDateTime: String(r.incidentDateTime).slice(0, 19), parentInformedAt: r.parentInformedAt ? String(r.parentInformedAt).slice(0, 19) : null, status: 'Closed' });
      saved(data.message); load();
    } catch (e) { warn(errorText(e), 'Could not close'); }
  }
  async function remove(r) {
    if (!(await confirm({ title: `Remove this record of ${r.studentName}?`, text: `${r.issue} on ${fmtDate(r.incidentDateTime)}. It is kept in the database but no longer listed.`, confirmText: 'Remove', danger: true }))) return;
    try { const { data } = await api.delete(`/medical/${r.medicalIncidentId}`); saved(data.message); load(); } catch (e) { warn(errorText(e), 'Could not remove'); }
  }
  const all = rows ?? [];
  const today = isoDate();
  const TILES = [
    ['', 'All shown', '#2457c5', () => true],
    ['today', 'Today', '#0891b2', (r) => String(r.incidentDateTime).slice(0, 10) === today],
    ['care', 'Needs attention', '#dc2626', needsCare],
    ['home', 'Sent home / hospital', '#d97706', (r) => r.outcome === 'Sent home' || r.outcome === 'Hospital'],
    ['parent', 'Parent not told', '#7c3aed', (r) => !r.parentInformed],
    ['Injury', '🩹 Injuries', '#ea580c', (r) => r.category === 'Injury'],
    ['Illness', '🤒 Illness', '#7c3aed', (r) => r.category === 'Illness'],
  ];
  const test = TILES.find(([k]) => k === only)?.[3] ?? (() => true);
  const list = useMemo(() => all.filter(test).filter((r) => !q.trim() || `${r.studentName} ${r.admissionNo} ${r.classSectionName} ${r.issue} ${r.place ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (needsCare(b) - needsCare(a)) || (new Date(b.incidentDateTime) - new Date(a.incidentDateTime))), [all, test, q]);
  return (
    <div className="hostel-page">
      <HostelBanner tone="rose" title="Medical Register"
        text="Record injuries and illness of students during school hours — a fall in the PT period, fever, stomach pain — with the first aid given, what happened next and whether the parent was told."
        art={<span className="tc-pump" aria-hidden="true">🩺</span>}>
        <div className="hb-stats"><span><b>{all.filter(TILES[1][3]).length}</b> today</span><span className="hb-bad"><b>{all.filter(needsCare).length}</b> need attention</span><span><b>{all.filter((r) => r.status === 'Open').length}</b> open</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ New record</button>}
      </HostelBanner>
      <Flash error={error} />
      {history ? (
        <div className="card md-hist">
          <StudentAvatar id={history.studentId} name={history.studentName} gender={history.gender} photoPath={history.photoPath} size={52} />
          <div><b>Medical history: {history.studentName}</b><div className="muted small">{history.classSectionName} · {history.admissionNo}{history.bloodGroup ? ` · Blood group ${history.bloodGroup}` : ''} · {all.length} record{all.length === 1 ? '' : 's'}</div></div>
          <div className="spacer" />
          <button type="button" className="btn" onClick={() => setHistory(null)}>← All students</button>
        </div>
      ) : (
        <div className="page-head">
          <div className="segmented">{[['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '3 months'], ['open', 'All open']].map(([k, l]) => <button key={k} type="button" className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{l}</button>)}</div>
          <div className="spacer" />
          <input className="search" placeholder="Student, class, problem…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      <div className="hw-tiles">{TILES.map(([k, l, c, fn]) => <button key={l} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setOnly(k)}><b>{all.filter(fn).length}</b><span>{l}</span></button>)}</div>
      {!rows ? <div className="card muted center">Loading…</div> : list.length ? (
        <div className="md-grid">{list.map((r) => <RecordCard key={r.medicalIncidentId} r={r} rights={rights} onEdit={setEditing} onHistory={(x) => { setOnly(''); setHistory(x); }} onClose={closeRec} onRemove={remove} />)}</div>
      ) : (
        <div className="card mp-empty"><div className="mp-empty-ico">🩺</div><b>No medical records here</b><span className="muted">{rights?.canAdd ? 'Press + New record when a student is hurt or unwell.' : 'Nothing was recorded for these dates.'}</span></div>
      )}
      {editing && <RecordDrawer row={editing.medicalIncidentId ? editing : null} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}
