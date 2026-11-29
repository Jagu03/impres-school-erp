import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { dayColour } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import { fmtDate, fmtTime, isoDate } from '../format.js';

const REASONS = ['On leave', 'Sick leave', 'On duty', 'Training', 'Meeting', 'Exam duty'];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const shift = (iso, days) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + days); return isoDate(d); };

/**
 * Alternative Timetable: for a date, pick the absent teacher (chips show everyone teaching that day) to see their
 * periods, then assign a substitute. The substitute list puts the teachers who are free in that period first.
 */
export default function AltTimetable({ rights }) {
  const lookups = useLookups(['teachers', 'subjects']);
  const [date, setDate] = useState(isoDate());
  const [staffId, setStaffId] = useState('');
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null); // row being edited
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // every period of the day: needed to know who is free; the teacher filter is applied here
  const load = useCallback(() => {
    api.get('/alt-timetable', { params: { date } }).then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, [date]);
  useEffect(() => { setEdit(null); load(); }, [load]);

  const teachersToday = useMemo(() => {
    const m = new Map();
    (rows ?? []).forEach((r) => {
      const t = m.get(r.staffId) ?? { id: r.staffId, name: r.staffName, n: 0, covered: 0 };
      t.n += 1; if (r.alternateTimetableId) t.covered += 1;
      m.set(r.staffId, t);
    });
    return [...m.values()].sort((a, b) => (b.covered > 0) - (a.covered > 0) || a.name.localeCompare(b.name));
  }, [rows]);

  const shown = useMemo(() => (rows ?? []).filter((r) => !staffId || String(r.staffId) === String(staffId)), [rows, staffId]);
  const byPeriod = useMemo(() => {
    const m = new Map();
    shown.forEach((r) => { if (!m.has(r.periodId)) m.set(r.periodId, { name: r.periodName, no: r.periodNo, start: r.startTime, items: [] }); m.get(r.periodId).items.push(r); });
    return [...m.values()].sort((a, b) => a.no - b.no);
  }, [shown]);

  /** Teachers busy in a period: their own class, or already substituting there. */
  const busyIn = useCallback((periodId, except) => {
    const s = new Set();
    (rows ?? []).filter((r) => r.periodId === periodId && r.classTimetableId !== except).forEach((r) => {
      if (!r.alternateTimetableId || r.substituteStaffId) s.add(r.alternateTimetableId ? r.substituteStaffId : r.staffId);
      if (r.alternateTimetableId) s.add(r.staffId);   // the absent teacher is not available either
    });
    // a teacher replaced in any period today is taken as absent today
    (rows ?? []).filter((r) => r.alternateTimetableId).forEach((r) => s.add(r.staffId));
    return s;
  }, [rows]);

  async function submit(row, values) {
    setError('');
    try {
      const { data } = await api.put('/alt-timetable', { alternateDate: date, classTimetableId: row.classTimetableId, ...values });
      setNotice(`${row.classSectionName}, ${row.periodName}: ${data.message}`);
      setEdit(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  function save(e) {
    e.preventDefault();
    submit(edit, {
      substituteStaffId: edit.sub === '' ? null : Number(edit.sub),
      substituteSubjectId: edit.subj === '' ? null : Number(edit.subj),
      reason: edit.reason,
      isActive: true,
    });
  }

  async function remove(row) {
    if (!(await confirm({ title: 'Remove this substitution?', text: `The regular teacher will take ${row.periodName} again.`, confirmText: 'Remove', danger: true }))) return;
    submit(row, { isActive: false });
  }

  const d = new Date(`${date}T00:00:00`);
  const dow = ((d.getDay() + 6) % 7) + 1;
  const isSunday = d.getDay() === 0;
  const total = shown.length;
  const covered = shown.filter((r) => r.alternateTimetableId).length;
  const sel = teachersToday.find((t) => String(t.id) === String(staffId));

  return (
    <div className="alt">
      <div className="page-head">
        <h2>Alternative Timetable</h2>
        <div className="spacer" />
        <div className="alt-date">
          <button type="button" className="btn small" onClick={() => setDate(shift(date, -1))} aria-label="Previous day">‹</button>
          <DateInput value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 'auto' }} />
          <button type="button" className="btn small" onClick={() => setDate(shift(date, 1))} aria-label="Next day">›</button>
          {date !== isoDate() && <button type="button" className="btn small" onClick={() => setDate(isoDate())}>Today</button>}
        </div>
        <span className="day-pill" style={{ '--day': dayColour(dow) }}>{d.toLocaleDateString(undefined, { weekday: 'long' })}</span>
      </div>
      <p className="muted small">Pick the absent teacher to see their periods on {fmtDate(date)}, then assign a substitute. Teachers free in that period are listed first.</p>
      <Flash error={error} notice={notice} />

      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{total}</b><span>{sel ? `${sel.name}'s periods` : 'Periods today'}</span></div>
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{covered}</b><span>Substituted</span></div>
        <div className="hw-tile static" style={{ '--c': '#c2410c' }}><b>{sel ? total - covered : teachersToday.filter((t) => t.covered > 0).length}</b><span>{sel ? 'Still to cover' : 'Teachers replaced'}</span></div>
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{teachersToday.length}</b><span>Teachers teaching</span></div>
      </div>

      {teachersToday.length > 0 && (
        <div className="alt-teachers">
          <span className="muted small">Absent teacher:</span>
          <button type="button" className={`chip ${staffId === '' ? 'on' : ''}`} onClick={() => setStaffId('')}>Everyone</button>
          {teachersToday.map((t) => (
            <button key={t.id} type="button" className={`chip ${String(staffId) === String(t.id) ? 'on' : ''} ${t.covered ? 'alt-has' : ''}`} onClick={() => setStaffId(String(t.id))}>
              {t.name} <span className="chip-n">{t.covered ? `${t.covered}/${t.n}` : t.n}</span>
            </button>
          ))}
        </div>
      )}

      {rows && byPeriod.length === 0 && (
        <div className="card muted hw-empty">{isSunday ? 'Sunday: no classes.' : 'No timetable periods on this day.'}</div>
      )}

      <div className="alt-periods">
        {byPeriod.map((p) => (
          <section key={p.name} className="alt-period">
            <header>
              <span className="alt-pno">{p.no}</span>
              <div><b>{p.name}</b><div className="muted small">{fmtTime(p.start)}</div></div>
              <span className="chip-n">{p.items.filter((r) => r.alternateTimetableId).length}/{p.items.length} substituted</span>
            </header>
            <div className="alt-slots">
              {p.items.map((r) => {
                const isEdit = edit?.classTimetableId === r.classTimetableId;
                const busy = isEdit ? busyIn(r.periodId, r.classTimetableId) : null;
                const teachers = (lookups.teachers ?? []).filter((t) => t.id !== r.staffId);
                return (
                  <div key={r.classTimetableId} className={`alt-slot ${r.alternateTimetableId ? 'covered' : ''} ${isEdit ? 'open' : ''}`}>
                    <div className="alt-slot-top">
                      <b>{r.classSectionName}</b>
                      <span className="lp-subj" style={{ '--lc': '#2457c5' }}>{r.substituteSubjectName ?? r.subjectName}</span>
                    </div>
                    <div className="alt-who">
                      <span className={`alt-t ${r.alternateTimetableId ? 'away' : ''}`}><span className="ta-av">{initials(r.staffName)}</span>{r.staffName}</span>
                      {r.alternateTimetableId && <>
                        <span aria-hidden="true">→</span>
                        <span className="alt-t sub">{r.substituteStaffName ? <><span className="ta-av">{initials(r.substituteStaffName)}</span>{r.substituteStaffName}</> : 'No substitute (free period)'}</span>
                      </>}
                    </div>
                    {r.substituteSubjectName && <div className="muted small">Subject changed from {r.subjectName}</div>}
                    {r.reason && <div className="alt-reason">{r.reason}</div>}

                    {isEdit ? (
                      <form className="alt-form" onSubmit={save}>
                        <label>Substitute teacher
                          <select value={edit.sub} onChange={(e) => setEdit({ ...edit, sub: e.target.value })}>
                            <option value="">— None (free period) —</option>
                            <optgroup label="Free in this period">
                              {teachers.filter((t) => !busy.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </optgroup>
                            <optgroup label="Busy in this period">
                              {teachers.filter((t) => busy.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name} (busy)</option>)}
                            </optgroup>
                          </select>
                        </label>
                        <label>Subject (if changed)
                          <select value={edit.subj} onChange={(e) => setEdit({ ...edit, subj: e.target.value })}>
                            <option value="">— Same subject —</option>
                            {(lookups.subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                        </label>
                        <label>Reason<input maxLength={500} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} placeholder="e.g. Teacher on leave" /></label>
                        <div className="hw-quick">
                          {REASONS.map((x) => <button key={x} type="button" className={`chip ${edit.reason === x ? 'on' : ''}`} onClick={() => setEdit({ ...edit, reason: x })}>{x}</button>)}
                        </div>
                        <div className="actions">
                          <button className="btn primary small">Save</button>
                          <button type="button" className="btn small" onClick={() => setEdit(null)}>Cancel</button>
                        </div>
                      </form>
                    ) : rights.canEdit && (
                      <div className="alt-actions">
                        <button type="button" className={`btn small ${r.alternateTimetableId ? '' : 'primary'}`} onClick={() => {
                          setNotice(''); setError('');
                          setEdit({ ...r, sub: r.substituteStaffId ?? '', subj: r.substituteSubjectId ?? '', reason: r.reason ?? '' });
                        }}>{r.alternateTimetableId ? 'Change' : 'Assign substitute'}</button>
                        {r.alternateTimetableId && <button type="button" className="btn small danger" onClick={() => remove(r)}>Remove</button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
