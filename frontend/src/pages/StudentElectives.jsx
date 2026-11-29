import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash, confirm } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { fmtDate } from '../format.js';

const COLORS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5'];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * Student Elective Subject Mapping: for one class-section and one elective group, pick each student's subject.
 * A student has exactly one row per group per year (SchoolAcad.StudentElectiveSubjectMapping), so changing
 * Tamil to Hindi moves the student instead of adding them to a second subject.
 *
 * Layout: group tabs -> one card per option subject (count + share, click to filter) -> student list with one-click
 * subject buttons, multi-select for bulk assignment, and a save bar that shows the unsaved changes.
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
  const options = useMemo(() => (group?.options ?? []).map((o, i) => ({ ...o, color: COLORS[i % COLORS.length] })), [group]);
  const colorOf = (id) => options.find((o) => o.subjectId === id)?.color;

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

  return (
    <div className="se">
      <div className="page-head">
        <h2>Student Elective Subject Mapping</h2>
        <div className="spacer" />
        <select value={csa} onChange={(e) => { const v = e.target.value; switchTo(() => setCsa(v)); }} aria-label="Class-section">
          {(lookups['class-sections'] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <p className="muted small">Each student takes one subject from every elective group of the class. Click a subject next to the student, or tick several students and assign them together.</p>
      <Flash error={error} notice={notice} />

      {groups?.length === 0 && (
        <div className="alert info">This class has no elective group. Add one in{' '}
          <Link to="/app/class_subject">Class-Subject Allocation</Link> (pick an elective group instead of a subject).</div>
      )}

      {groups?.length > 0 && (
        <div className="se-tabs" role="tablist">
          {groups.map((g) => (
            <button key={g.electiveGroupId} type="button" role="tab" aria-selected={String(g.electiveGroupId) === groupId}
              className={`se-tab ${String(g.electiveGroupId) === groupId ? 'on' : ''}`}
              onClick={() => switchTo(() => setGroupId(String(g.electiveGroupId)))}>
              <b>{g.groupName}</b><span>{(g.options ?? []).map((o) => o.subjectName).join(' / ') || 'no subjects'}</span>
            </button>
          ))}
        </div>
      )}

      {group && options.length === 0 && (
        <div className="alert info">{group.groupName} has no option subjects yet. Add them in{' '}
          <Link to="/app/elective_allocation">Elective Subject Allocation</Link>.</div>
      )}

      {group && options.length > 0 && (
        <>
          <div className="se-lanes">
            {options.map((o) => {
              const n = counts[o.subjectId] ?? 0;
              const on = filter === String(o.subjectId);
              return (
                <button key={o.subjectId} type="button" className={`se-lane ${on ? 'on' : ''}`} style={{ '--sc': o.color }}
                  onClick={() => setFilter(on ? 'all' : String(o.subjectId))} title={`Show only ${o.subjectName} students`}>
                  <span className="se-lane-name">{o.subjectName}</span>
                  <span className="se-lane-n">{n}<small> student{n === 1 ? '' : 's'}</small></span>
                  <span className="se-lane-bar"><span style={{ width: `${(n / total) * 100}%` }} /></span>
                  <span className="se-lane-pct">{Math.round((n / total) * 100)}% of the class</span>
                </button>
              );
            })}
            <button type="button" className={`se-lane none ${filter === 'none' ? 'on' : ''}`} onClick={() => setFilter(filter === 'none' ? 'all' : 'none')}>
              <span className="se-lane-name">Not chosen</span>
              <span className="se-lane-n">{counts.none}<small> student{counts.none === 1 ? '' : 's'}</small></span>
              <span className="se-lane-bar"><span style={{ width: `${(counts.none / total) * 100}%` }} /></span>
              <span className="se-lane-pct">{counts.none ? 'still to be mapped' : 'everyone is mapped'}</span>
            </button>
          </div>

          <div className="card se-card">
            <div className="se-toolbar">
              <input className="search" placeholder="Search name, admission no, roll…" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="hw-chips">
                {[['all', `All ${rows.length}`], ['none', `Not chosen ${counts.none}`], ['changed', `Changed ${changed}`]].map(([k, label]) => (
                  <button key={k} type="button" className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{label}</button>
                ))}
              </div>
              <div className="spacer" />
              {can && counts.none > 0 && (
                <div className="se-fill">
                  <span className="muted small">Fill not chosen with</span>
                  {options.map((o) => (
                    <button key={o.subjectId} type="button" className="btn small" style={{ '--sc': o.color }}
                      onClick={() => choose(rows.filter((s) => (choices[s.studentId] ?? '') === '').map((s) => s.studentId), o.subjectId)}>
                      <span className="se-dot" />{o.subjectName}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {can && picked.size > 0 && (
              <div className="se-bulk">
                <b>{picked.size} selected</b>
                <span className="muted small">assign to</span>
                {options.map((o) => (
                  <button key={o.subjectId} type="button" className="btn small" style={{ '--sc': o.color }} onClick={() => { choose([...picked], o.subjectId); setPicked(new Set()); }}>
                    <span className="se-dot" />{o.subjectName}
                  </button>
                ))}
                <button type="button" className="btn small" onClick={() => { choose([...picked], ''); setPicked(new Set()); }}>Clear choice</button>
                <button type="button" className="btn small link" onClick={() => setPicked(new Set())}>Unselect</button>
              </div>
            )}

            <div className="se-list">
              <div className="se-row se-row-head">
                {can && <input type="checkbox" checked={allPicked} aria-label="Select all shown"
                  onChange={() => setPicked(allPicked ? new Set() : new Set(list.map((s) => s.studentId)))} />}
                <span>Student</span>
                <span>{group.groupName}</span>
                <span className="se-when">Last changed</span>
              </div>
              {list.map((s) => {
                const c = choices[s.studentId] ?? '';
                const dirty = isDirty(s);
                const col = c === '' ? undefined : colorOf(c);
                return (
                  <div key={s.studentId} className={`se-row ${dirty ? 'dirty' : ''} ${picked.has(s.studentId) ? 'picked' : ''}`} style={{ '--sc': col }}>
                    {can && <input type="checkbox" checked={picked.has(s.studentId)} onChange={() => togglePick(s.studentId)} aria-label={`Select ${s.studentName}`} />}
                    <div className="se-who">
                      <span className={`se-av ${c === '' ? 'none' : ''}`}>{initials(s.studentName)}</span>
                      <div>
                        <b>{s.studentName}</b>
                        <div className="muted small">Roll {s.rollNo ?? '—'} · {s.admissionNo}</div>
                      </div>
                    </div>
                    <div className="se-seg" role="radiogroup" aria-label={`${group.groupName} for ${s.studentName}`}>
                      {options.map((o) => (
                        <button key={o.subjectId} type="button" role="radio" aria-checked={c === o.subjectId} disabled={!can}
                          className={c === o.subjectId ? 'on' : ''} style={{ '--sc': o.color }} onClick={() => choose([s.studentId], o.subjectId)}>
                          {o.subjectName}
                        </button>
                      ))}
                      {can && c !== '' && <button type="button" className="se-clear" title="Clear the choice" aria-label="Clear the choice" onClick={() => choose([s.studentId], '')}>×</button>}
                      {c === '' && !can && <span className="muted small">Not chosen</span>}
                    </div>
                    <div className="se-when muted small">
                      {dirty ? <span className="tag warn">unsaved</span> : <>{s.modifiedDateTime ? fmtDate(s.modifiedDateTime) : '—'}{s.remarks ? ` · ${s.remarks}` : ''}</>}
                    </div>
                  </div>
                );
              })}
              {list.length === 0 && <div className="muted se-empty">{rows.length ? 'No students match this filter.' : 'No students in this class-section.'}</div>}
            </div>
          </div>

          {can && changed > 0 && (
            <div className="se-savebar">
              <span><b>{changed}</b> unsaved change{changed > 1 ? 's' : ''} · {counts.none} not chosen</span>
              <div className="spacer" />
              <button type="button" className="btn" disabled={saving}
                onClick={() => setChoices(Object.fromEntries(rows.map((s) => [s.studentId, s.subjectId ?? ''])))}>Undo all</button>
              <button type="button" className="btn primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : `Save ${changed} change${changed > 1 ? 's' : ''}`}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
