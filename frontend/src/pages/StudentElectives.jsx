import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { fmtDate } from '../format.js';

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * Student Elective Subject Mapping: for one class-section and one elective group, pick each student's subject.
 * A student has exactly one row per group per year (SchoolAcad.StudentElectiveSubjectMapping), so changing
 * Tamil to Hindi moves the student instead of adding them to a second subject.
 *
 * Layout (same as the attendance screens): class and group -> one count card per subject (click to filter) -> student list
 * with one-tap subject buttons, tick several to assign together, and a save bar that shows the unsaved changes.
 */
export default function StudentElectives({ rights }) {
  const lookups = useLookups(['class-sections']);
  const [csa, setCsa] = useState('');
  const [groups, setGroups] = useState(null);
  const [groupId, setGroupId] = useState('');
  const [rows, setRows] = useState([]);
  const [choices, setChoices] = useState({});   // studentId -> subjectId | ''
  const [picked, setPicked] = useState(new Set());
  const [filter, setFilter] = useState('all');  // all | none | changed | <subjectId>
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const can = rights.canEdit;

  useEffect(() => {
    if (!csa && lookups['class-sections']?.length) setCsa(String(lookups['class-sections'][0].id));
  }, [lookups, csa]);

  useEffect(() => {
    if (!csa) return;
    setGroups(null); setGroupId(''); setRows([]); setError(''); setNotice('');
    api.get(`/student-electives/${csa}/groups`).then((r) => {
      // a group allocated twice to the class (e.g. two Class-Subject rows) comes back twice: show it once
      const list = [...new Map(r.data.map((g) => [g.electiveGroupId, g])).values()];
      setGroups(list);
      if (list.length) setGroupId(String(list[0].electiveGroupId));
    }).catch((e) => setError(errorText(e)));
  }, [csa]);

  const load = useCallback(() => {
    if (!csa || !groupId) return;
    api.get(`/student-electives/${csa}/groups/${groupId}`).then((r) => {
      setRows(r.data);
      setChoices(Object.fromEntries(r.data.map((s) => [s.studentId, s.subjectId ?? ''])));
      setPicked(new Set());
    }).catch((e) => setError(errorText(e)));
  }, [csa, groupId]);
  useEffect(load, [load]);
  useEffect(() => { setFilter('all'); setQ(''); }, [groupId]);

  const group = groups?.find((g) => String(g.electiveGroupId) === groupId);
  const options = useMemo(() => group?.options ?? [], [group]);

  const counts = useMemo(() => {
    const c = { none: 0 };
    Object.values(choices).forEach((v) => { const k = v === '' ? 'none' : v; c[k] = (c[k] ?? 0) + 1; });
    return c;
  }, [choices]);
  const isDirty = (s) => String(s.subjectId ?? '') !== String(choices[s.studentId] ?? '');
  const changed = rows.filter(isDirty).length;

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((s) => {
      const c = choices[s.studentId] ?? '';
      if (filter === 'none' && c !== '') return false;
      if (filter === 'changed' && !isDirty(s)) return false;
      if (!['all', 'none', 'changed'].includes(filter) && String(c) !== filter) return false;
      return !t || `${s.studentName} ${s.admissionNo} ${s.rollNo ?? ''}`.toLowerCase().includes(t);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, choices, filter, q]);

  const choose = (ids, subjectId) => setChoices((c) => ({ ...c, ...Object.fromEntries(ids.map((id) => [id, subjectId])) }));

  async function save() {
    setError(''); setNotice(''); setSaving(true);
    try {
      // MergeStudentElectiveBulk reads this with OPENJSON, whose paths are case-sensitive
      const body = rows.map((s) => ({ StudentId: s.studentId, SubjectId: choices[s.studentId] === '' ? null : Number(choices[s.studentId]) }));
      const { data } = await api.put(`/student-electives/${csa}/groups/${groupId}`, body);
      setNotice(data.message);
      load();
    } catch (err) { setError(errorText(err)); } finally { setSaving(false); }
  }

  async function switchTo(fn) {
    if (changed && !(await confirm({ title: 'Discard changes?', text: `${changed} unsaved change${changed > 1 ? 's' : ''} will be lost.`, confirmText: 'Discard', danger: true }))) return;
    fn();
  }

  const allPicked = list.length > 0 && list.every((s) => picked.has(s.studentId));
  const togglePick = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const total = rows.length || 1;
  const chosen = rows.length - counts.none;
  const tile = (k) => setFilter(filter === k ? 'all' : k);
  const className = (lookups['class-sections'] ?? []).find((o) => String(o.id) === String(csa))?.name;

  return (
    <div className="hsa el">
      <header className="hsa-head">
        <div>
          <h2>Student Elective Subject Mapping</h2>
          <p>Choose the class, tap each student&apos;s subject, then press <b>Save</b>. A student takes one subject from each elective group.</p>
        </div>
      </header>
      <Flash error={error} notice={notice} />

      <section className="hsa-summary">
        <div className="el-pick">
          <label>Class
            <select value={csa} onChange={(e) => { const v = e.target.value; switchTo(() => setCsa(v)); }}>
              {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          {groups?.length > 0 && (
            <div className="el-field"><span>Elective group</span>
              <div className="segmented" role="group" aria-label="Elective group">
                {groups.map((g) => (
                  <button key={g.electiveGroupId} type="button" aria-pressed={String(g.electiveGroupId) === groupId} className={String(g.electiveGroupId) === groupId ? 'on' : ''}
                    title={(g.options ?? []).map((o) => o.subjectName).join(' / ') || 'No subjects yet'}
                    onClick={() => String(g.electiveGroupId) !== groupId && switchTo(() => setGroupId(String(g.electiveGroupId)))}>{g.groupName}</button>
                ))}
              </div>
            </div>
          )}
          {group && options.length > 0 && rows.length > 0 && (
            <div className="hsa-progress">
              <div><b>{chosen}</b> of <b>{rows.length}</b> students have a subject</div>
              <div className="hsa-bar"><i style={{ width: `${(chosen * 100) / total}%` }} /></div>
            </div>
          )}
        </div>
        {group && options.length > 0 && (
          <div className="el-cards">
            {options.map((o) => {
              const n = counts[o.subjectId] ?? 0;
              return (
                <button key={o.subjectId} type="button" className={`hsa-card t-pri ${filter === String(o.subjectId) ? 'on' : ''}`} onClick={() => tile(String(o.subjectId))}
                  aria-pressed={filter === String(o.subjectId)} title={`Show only ${o.subjectName} students (${Math.round((n / total) * 100)}% of the class)`}>
                  <b>{n}</b><span>{o.subjectName}</span>
                </button>
              );
            })}
            <button type="button" className={`hsa-card ${counts.none ? 't-warn' : 't-none'} ${filter === 'none' ? 'on' : ''}`} onClick={() => tile('none')} aria-pressed={filter === 'none'} title="Show only students without a subject">
              <b>{counts.none}</b><span>Not chosen</span>
            </button>
          </div>
        )}
      </section>

      {groups?.length === 0 && (
        <div className="alert info">{className ?? 'This class'} has no elective group. Add one in{' '}
          <Link to="/app/class_subject">Class-Subject Allocation</Link> (pick an elective group instead of a subject).</div>
      )}
      {group && options.length === 0 && (
        <div className="alert info">{group.groupName} has no subjects yet. Add them in{' '}
          <Link to="/app/elective_allocation">Elective Subject Allocation</Link>.</div>
      )}

      {group && options.length > 0 && (
        <>
          <div className="hsa-tools">
            <input className="search" placeholder="Search name, admission no or roll no" value={q} onChange={(e) => setQ(e.target.value)} />
            {(changed > 0 || filter === 'changed') && <button type="button" className={`chip ${filter === 'changed' ? 'on' : ''}`} onClick={() => tile('changed')} aria-pressed={filter === 'changed'}>Changed ({changed})</button>}
            {filter !== 'all' && <button type="button" className="btn small" onClick={() => setFilter('all')}>Show everyone</button>}
            <div className="spacer" />
            {can && counts.none > 0 && (
              <label className="dra-usual">Give the {counts.none} not chosen
                <select value="" onChange={(e) => e.target.value && choose(rows.filter((s) => (choices[s.studentId] ?? '') === '').map((s) => s.studentId), Number(e.target.value))}>
                  <option value="">Choose a subject…</option>
                  {options.map((o) => <option key={o.subjectId} value={o.subjectId}>{o.subjectName}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="hsa-room el-list">
            <div className={`el-head ${picked.size ? 'picking' : ''}`}>
              {can && <label className="el-all"><input type="checkbox" className="hsa-tick" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(list.map((s) => s.studentId)))} /> {picked.size ? `${picked.size} selected` : 'Select all'}</label>}
              {can && picked.size > 0 ? (
                <div className="el-give">
                  <span>Give them</span>
                  {options.map((o) => <button key={o.subjectId} type="button" className="btn small" onClick={() => { choose([...picked], o.subjectId); setPicked(new Set()); }}>{o.subjectName}</button>)}
                  <button type="button" className="btn small" onClick={() => { choose([...picked], ''); setPicked(new Set()); }}>No subject</button>
                  <button type="button" className="link-btn" onClick={() => setPicked(new Set())}>Cancel</button>
                </div>
              ) : <span className="muted small">{list.length} student{list.length === 1 ? '' : 's'}{can ? ' · tick several to give them the same subject' : ''}</span>}
            </div>
            {list.map((s) => {
              const c = choices[s.studentId] ?? '';
              const dirty = isDirty(s);
              return (
                <div key={s.studentId} className={`hsa-row ${c === '' ? 'is-leave' : ''} ${picked.has(s.studentId) ? 'ticked' : ''}`}>
                  {can && <input type="checkbox" className="hsa-tick" checked={picked.has(s.studentId)} onChange={() => togglePick(s.studentId)} aria-label={`Select ${s.studentName}`} />}
                  <span className="av-initials av-n dra-av" aria-hidden="true">{initials(s.studentName)}</span>
                  <div className="hsa-who"><b>{s.studentName}</b><span>Roll {s.rollNo ?? '—'} · {s.admissionNo}</span></div>
                  <div className="hsa-marks" role="group" aria-label={`${group.groupName} for ${s.studentName}`}>
                    {options.map((o) => (
                      <button key={o.subjectId} type="button" aria-pressed={c === o.subjectId} disabled={!can} title={c === o.subjectId ? `${o.subjectName} (tap again to clear)` : o.subjectName}
                        className={`hsa-mark t-pri ${c === o.subjectId ? 'on' : ''}`} onClick={() => choose([s.studentId], c === o.subjectId ? '' : o.subjectId)}>{o.subjectName}</button>
                    ))}
                  </div>
                  <span className="el-when">{dirty ? <b>Not saved</b> : c === '' ? 'Not chosen' : s.modifiedDateTime ? `Since ${fmtDate(s.modifiedDateTime)}` : ''}{!dirty && s.remarks ? ` · ${s.remarks}` : ''}</span>
                </div>
              );
            })}
            {list.length === 0 && <div className="muted center" style={{ padding: 20 }}>{rows.length ? 'No students match.' : 'No students in this class-section.'}</div>}
          </div>

          {can && rows.length > 0 && (
            <div className={`att-savebar hsa-save ${changed ? 'dirty' : ''}`}>
              <span>{changed ? <><b>{changed}</b> change{changed === 1 ? '' : 's'} not saved yet</> : 'All choices are saved'} · <b>{counts.none}</b> not chosen</span>
              <div className="spacer" />
              {changed > 0 && <button type="button" className="btn" disabled={saving} onClick={() => setChoices(Object.fromEntries(rows.map((s) => [s.studentId, s.subjectId ?? ''])))}>Undo</button>}
              <button type="button" className="btn primary" disabled={saving || !changed} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
