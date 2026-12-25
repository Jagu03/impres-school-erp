import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { fmtDate, isoDate } from '../format.js';

/*
 * Special classes and urgent class arrangements (backend: Controllers/SpecialClassControllers.cs, database/School/28_SpecialClass.sql).
 * Plan an extra / special / remedial / revision class or an urgent change for one or more class-sections; parents get a notice
 * in the student login (My Alerts and the bell), again when it changes and when it is cancelled. Urgent changes made in the
 * Alternative Timetable also send a notice. Clashes (teacher, room, class) and holidays are checked when saving.
 */

export const CLASS_TYPES = [
  ['Special class', '⭐', '#7c3aed'], ['Extra class', '➕', '#2563eb'], ['Remedial', '🩹', '#db2777'], ['Revision', '📝', '#0d9488'], ['Urgent change', '⚡', '#dc2626'],
];
const TYPE = Object.fromEntries(CLASS_TYPES.map(([k, i, c]) => [k, { icon: i, color: c }]));
const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
const t12 = (v) => { if (!v) return ''; const [h, m] = String(v).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const dayName = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });

function ClassDrawer({ row, lookups, periods, onClose, onDone }) {
  const [f, setF] = useState(() => (row ? { ...row, classDate: String(row.classDate).slice(0, 10), sections: [row.classSectionAllotmentId], subjectId: row.subjectId ?? '', staffId: row.staffId ?? '', roomId: row.roomId ?? '', notes: row.notes ?? '' }
    : { specialClassId: 0, classType: 'Special class', title: '', sections: [], classDate: plus(1), startTime: '15:30', endTime: '16:30', subjectId: '', staffId: '', roomId: '', notes: '', onHoliday: false, notifyParents: true }));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const sections = lookups['class-sections'] ?? [];
  const shown = sections.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id) => put({ sections: f.specialClassId ? [id] : f.sections.includes(id) ? f.sections.filter((x) => x !== id) : [...f.sections, id] });
  async function submit(e) {
    e.preventDefault();
    if (!f.sections.length) { setError('Choose the class-section(s).'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/special-classes', { ...f, sections: f.sections.map(Number), subjectId: f.subjectId ? Number(f.subjectId) : null, staffId: f.staffId ? Number(f.staffId) : null, roomId: f.roomId ? Number(f.roomId) : null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Special Classes" title={f.specialClassId ? 'Change the class' : 'Plan a special class'} onClose={onClose} onSubmit={submit} wide
      footer={<><span className="muted small">{f.notifyParents ? '👪 Parents get a notice in the student login' : 'No notice to parents'}</span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : f.specialClassId ? 'Save changes' : 'Schedule'}</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> What kind of class?</h4>
        <div className="sc-types">{CLASS_TYPES.map(([k, i, c]) => <button key={k} type="button" className={`sc-type ${f.classType === k ? 'on' : ''}`} style={{ '--sc': c }} onClick={() => put({ classType: k })} aria-pressed={f.classType === k}><span aria-hidden="true">{i}</span>{k}</button>)}</div>
        <label className="sc-title">Title *<input maxLength={120} value={f.title} onChange={(e) => put({ title: e.target.value })} required placeholder="e.g. Physics revision for the model exam" /></label>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> For which class-section{f.specialClassId ? '' : 's'}? <small className="muted" style={{ fontWeight: 400 }}>{f.specialClassId ? '' : `(tick one or more · ${f.sections.length} chosen)`}</small></h4>
        <input className="search" placeholder="Search class…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="sc-secs">{shown.map((s) => <button key={s.id} type="button" className={`chip ${f.sections.includes(s.id) ? 'on' : ''}`} onClick={() => toggle(s.id)} aria-pressed={f.sections.includes(s.id)}>{f.sections.includes(s.id) ? '✓ ' : ''}{s.name}</button>)}</div>
      </section>
      <section className="vis-sec">
        <h4><span>3</span> When and with whom</h4>
        <div className="form-grid drawer-grid">
          <label>Date *<DateInput value={f.classDate} min={isoDate()} max={plus(120)} onChange={(e) => put({ classDate: e.target.value })} required /></label>
          <div className="sc-times"><label>From *<input type="time" value={f.startTime} onChange={(e) => put({ startTime: e.target.value })} required /></label><label>To *<input type="time" value={f.endTime} onChange={(e) => put({ endTime: e.target.value })} required /></label></div>
          {periods.length > 0 && <div className="wide sc-periods"><span className="muted small">Same time as a period:</span>{periods.map((p) => <button key={p.periodId} type="button" className="chip" onClick={() => put({ startTime: String(p.startTime).slice(0, 5), endTime: String(p.endTime).slice(0, 5) })}>{p.periodName} · {t12(p.startTime)}</button>)}</div>}
          <label>Subject<select value={f.subjectId} onChange={(e) => put({ subjectId: e.target.value })}><option value="">— None —</option>{(lookups.subjects ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>Teacher<select value={f.staffId} onChange={(e) => put({ staffId: e.target.value })}><option value="">— None —</option>{(lookups.teachers ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>Room<select value={f.roomId} onChange={(e) => put({ roomId: e.target.value })}><option value="">— Usual class room —</option>{(lookups.rooms ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label className="wide">Notes for parents<textarea rows={2} maxLength={500} value={f.notes} onChange={(e) => put({ notes: e.target.value })} placeholder="e.g. Bring the record note book. School bus leaves at 5 PM." /></label>
          <label className="ab-check"><input type="checkbox" checked={!!f.notifyParents} onChange={(e) => put({ notifyParents: e.target.checked })} /> Send a notice to parents</label>
          <label className="ab-check"><input type="checkbox" checked={!!f.onHoliday} onChange={(e) => put({ onHoliday: e.target.checked })} /> Class on a holiday</label>
        </div>
        <p className="muted small">Saving checks that the teacher is not in another class (their timetable or another special class), the room is free and the class has nothing else then.</p>
      </section>
    </Drawer>
  );
}

const SCHOOL_NOTICES = [['dayAbsentOn', 'Absent from school (10 minutes after the attendance is saved)'], ['busOn', 'School bus: on, off, not picked up'], ['homeworkOn', 'Homework (one summary a day, 5 PM)'],
  ['circularOn', 'New circulars and announcements'], ['leaveReplyOn', 'Leave approved or not approved'], ['feesOn', 'Fees due in 3 days, or overdue']];

function NoticeSettings({ canEdit }) {
  const [s, setS] = useState(null);
  const [school, setSchool] = useState(null);
  useEffect(() => { api.get('/special-classes/school-notice-settings').then((r) => setSchool(r.data)).catch(() => {}); }, []);
  async function saveSchool(p) {
    const old = school; const n = { ...school, ...p }; setSchool(n);
    try { const { data } = await api.put('/special-classes/school-notice-settings', Object.fromEntries(SCHOOL_NOTICES.map(([k]) => [k, !!n[k]]))); saved(data.message); } catch (e) { setSchool(old); warn(errorText(e), 'Could not save'); }
  }
  useEffect(() => { api.get('/special-classes/notice-settings').then((r) => setS(r.data)).catch(() => {}); }, []);
  async function save(p) {
    const n = { ...s, ...p }; setS(n);
    try { const { data } = await api.put('/special-classes/notice-settings', { classOn: !!n.classOn, changeOn: !!n.changeOn }); saved(data.message); } catch (e) { warn(errorText(e), 'Could not save'); }
  }
  if (!s) return null;
  return (
    <div className="card sc-notice">
      <b>👪 Notices to parents</b>
      <label className="ab-check"><input type="checkbox" checked={!!s.classOn} disabled={!canEdit} onChange={(e) => save({ classOn: e.target.checked })} /> Special classes (scheduled, changed, cancelled)</label>
      <label className="ab-check"><input type="checkbox" checked={!!s.changeOn} disabled={!canEdit} onChange={(e) => save({ changeOn: e.target.checked })} /> Urgent timetable changes (Alternative Timetable)</label>
      {school && SCHOOL_NOTICES.map(([k, l]) => <label key={k} className="ab-check"><input type="checkbox" checked={!!school[k]} disabled={!canEdit} onChange={(e) => saveSchool({ [k]: e.target.checked })} /> {l}</label>)}
      <span className="muted small">Shown in the student login (My Alerts and the 🔔 bell).</span>
    </div>
  );
}

export default function SpecialClasses({ rights }) {
  const lookups = useLookups(['class-sections', 'subjects', 'teachers', 'rooms']);
  const [periods, setPeriods] = useState([]);
  const [from, setFrom] = useState(plus(-7));
  const [to, setTo] = useState(plus(60));
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [only, setOnly] = useState('upcoming');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => api.get('/special-classes', { params: { from, to } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/data/PERIOD').then((r) => setPeriods(r.data.filter((p) => p.isActive && !p.isBreak))).catch(() => {}); }, []);
  const today = isoDate();
  const all = rows ?? [];
  const TILES = [
    ['upcoming', 'Coming up', '#7c3aed', (r) => r.status === 'Scheduled' && String(r.classDate).slice(0, 10) >= today],
    ['today', 'Today', '#ea580c', (r) => r.status === 'Scheduled' && String(r.classDate).slice(0, 10) === today],
    ['week', 'Next 7 days', '#2563eb', (r) => r.status === 'Scheduled' && String(r.classDate).slice(0, 10) >= today && String(r.classDate).slice(0, 10) <= plus(7)],
    ['done', 'Held', '#1f8a4c', (r) => r.status === 'Scheduled' && String(r.classDate).slice(0, 10) < today],
    ['cancelled', 'Cancelled', '#64748b', (r) => r.status === 'Cancelled'],
    ['', 'All in these dates', '#2457c5', () => true],
  ];
  const test = TILES.find(([k]) => k === only)?.[3] ?? (() => true);
  const list = all.filter(test).filter((r) => !q || `${r.title} ${r.classSectionName} ${r.subjectName ?? ''} ${r.staffName ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const byDay = useMemo(() => { const m = new Map(); list.forEach((r) => { const k = String(r.classDate).slice(0, 10); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return [...m.entries()]; }, [list]);
  async function cancel(r) {
    const reason = await ask({ title: `Cancel "${r.title}"?`, text: `${r.classSectionName}, ${fmtDate(r.classDate)} ${t12(r.startTime)}. Parents who were told get a "cancelled" notice.`, placeholder: 'Reason, e.g. the teacher is on leave', confirmText: 'Cancel the class', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/special-classes/${r.specialClassId}/cancel`, { reason }); saved(data.message); load(); } catch (e) { warn(errorText(e), 'Could not cancel'); }
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Special Classes" text="Plan extra, special, remedial and revision classes or an urgent change for one or many class-sections. Parents are told in the student login, again if it changes or is cancelled."
        art={<span className="tc-pump" aria-hidden="true">⭐</span>}>
        <div className="hb-stats"><span><b>{all.filter(TILES[0][3]).length}</b> coming up</span><span><b>{all.filter(TILES[1][3]).length}</b> today</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Plan a class</button>}
      </HostelBanner>
      <NoticeSettings canEdit={!!rights?.canEdit} />
      <div className="hw-tiles">{TILES.map(([k, l, c, fn]) => <button key={l} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setOnly(k)} aria-pressed={only === k}><b>{all.filter(fn).length}</b><span>{l}</span></button>)}</div>
      <div className="page-head tc-range">
        <div className="bed-legend">{[['Next 30 days', 0, 30], ['Next 60 days', -7, 60], ['Past 30 days', -30, 0]].map(([l, a, b]) => <button key={l} type="button" className={`chip ${from === plus(a) && to === plus(b) ? 'on' : ''}`} onClick={() => { setFrom(plus(a)); setTo(plus(b)); }}>{l}</button>)}</div>
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <input className="search" placeholder="Search title, class, teacher…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : !byDay.length ? <div className="card muted center">{only === 'upcoming' ? 'No special classes coming up. Press + Plan a class.' : 'No special classes here.'}</div> : byDay.map(([day, items]) => (
        <section key={day} className="sc-day">
          <h3 className={`sc-day-h ${day === today ? 'today' : ''}`}>{day === today ? 'Today · ' : ''}{dayName(day)}</h3>
          <div className="sc-grid">
            {items.map((r) => (
              <article key={r.specialClassId} className={`card sc-card ${r.status === 'Cancelled' ? 'off' : ''}`} style={{ '--sc': TYPE[r.classType]?.color ?? '#64748b' }}>
                <header><span className="sc-time">{t12(r.startTime)} – {t12(r.endTime)}</span><span className="sc-tag">{TYPE[r.classType]?.icon} {r.classType}</span>{r.status === 'Cancelled' && <span className="status s-done">Cancelled</span>}</header>
                <b className="sc-title-v">{r.title}</b>
                <div className="small"><b>{r.classSectionName}</b>{r.subjectName ? ` · ${r.subjectName}` : ''}{r.staffName ? ` · 👩‍🏫 ${r.staffName}` : ''}{r.roomNo ? ` · 🚪 ${r.roomNo}` : ''}</div>
                {r.notes && <p className="muted small sc-notes">{r.notes}</p>}
                {r.status === 'Cancelled' && <div className="small">Reason: {r.cancelReason}</div>}
                <div className="sc-foot">
                  <span className="muted small">{r.notifyParents ? `👪 ${r.noticesSent} of ${r.students} parents told · ${r.noticesSeen} seen` : 'No notice to parents'}{r.version > 1 ? ` · changed ${r.version - 1}×` : ''}</span>
                  {r.status === 'Scheduled' && String(r.classDate).slice(0, 10) >= today && <span className="sc-acts">
                    {rights?.canEdit && <button type="button" className="btn small" onClick={() => setEditing(r)}>Change</button>}
                    {rights?.canEdit && <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel</button>}
                  </span>}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {editing && <ClassDrawer row={editing.specialClassId ? editing : null} lookups={lookups} periods={periods} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}
