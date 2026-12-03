import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { confirm, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { YesNoToggle } from '../components/ui.jsx';
import Drawer from '../components/Drawer.jsx';

const ACCENTS = ['#2457c5', '#1f8a4c', '#7b4fc4', '#b7791f', '#0f8b8d', '#c2410c', '#be185d', '#4f46e5'];

/**
 * Elective Subject Allocation: elective groups (SchoolAcad.ElectiveGroupMaster) and the subjects offered
 * inside each group (SchoolAcad.ElectiveGroupSubject). A class gets a group in Class-Subject Allocation,
 * and each student's choice is made in Student Elective Subject Mapping.
 * Layout: group cards on the left; the chosen group's option subjects on the right, with how many students took each.
 */
export default function ElectiveAllocation({ rights }) {
  const [groups, setGroups] = useState(null);
  const [selected, setSelected] = useState(null);       // group id
  const [options, setOptions] = useState([]);
  const [groupForm, setGroupForm] = useState(null);
  const [newSubject, setNewSubject] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const lookups = useLookups(['elective-subjects']);
  const electives = lookups['elective-subjects'] ?? [];

  const loadGroups = useCallback(() => api.get('/data/ELECTIVE_ALLOCATION').then((r) => {
    setGroups(r.data);
    setSelected((cur) => cur ?? r.data[0]?.electiveGroupId ?? null);
  }).catch((e) => warn(errorText(e), 'Could not load')), []);
  useEffect(() => { loadGroups(); }, [loadGroups]);

  const loadOptions = useCallback(() => {
    if (!selected) { setOptions([]); return; }
    api.get(`/elective-groups/${selected}/subjects`).then((r) => setOptions(r.data)).catch((e) => warn(errorText(e), 'Could not load'));
  }, [selected]);
  useEffect(loadOptions, [loadOptions]);

  const list = groups ?? [];
  const [only, setOnly] = useState('');   // tile filter: active | inactive | options | empty
  const inTile = (g) => !only || (only === 'active' ? g.isActive : only === 'inactive' ? !g.isActive : only === 'options' ? (g.optionCount ?? 0) > 0 : (g.optionCount ?? 0) === 0);
  const shown = list.filter((g) => inTile(g) && (!q.trim() || `${g.groupName} ${g.options ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const tile = (k) => setOnly(only === k ? '' : k);
  const group = list.find((g) => g.electiveGroupId === selected);
  const accent = (id) => ACCENTS[Math.max(0, list.findIndex((g) => g.electiveGroupId === id)) % ACCENTS.length];

  async function saveGroup(e) {
    e.preventDefault();
    if ((groupForm.groupName ?? '').trim().length < 2) { warn('Enter the group name, e.g. Second Language.', 'Please check'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/data/ELECTIVE_ALLOCATION', { ...groupForm, electiveGroupId: groupForm.electiveGroupId ?? 0 });
      toast(data.message); setGroupForm(null); await loadGroups();
    } catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }

  async function saveOption(body, ask) {
    if (ask && !(await confirm(ask))) return;
    try {
      const { data } = await api.post(`/elective-groups/${selected}/subjects`, body);
      toast(data.message); setNewSubject(''); loadOptions(); loadGroups();
    } catch (err) { warn(errorText(err), 'Could not save'); }
  }

  const offered = new Set(options.map((o) => o.subjectId));
  const addable = electives.filter((s) => !offered.has(s.id));
  const active = options.filter((o) => o.isActive);
  const students = active.reduce((a, o) => a + (o.studentCount ?? 0), 0);
  const maxCount = Math.max(1, ...options.map((o) => o.studentCount ?? 0));

  return (
    <div className="ea">
      <div className="page-head">
        <h2>Elective Subject Allocation</h2>
        <div className="spacer" />
        <input className="search" placeholder="Search groups…" value={q} onChange={(e) => setQ(e.target.value)} />
        {rights.canAdd && <button className="btn primary" onClick={() => setGroupForm({ groupName: '', remarks: '', isActive: true })}>+ New group</button>}
      </div>

      <ol className="ea-steps small">
        <li><b>1</b><span>Create a group (e.g. "Second Language") and add the subjects students choose from.</span></li>
        <li><b>2</b><span>Give a class the group in <Link to="/app/class_subject">Class-Subject Allocation</Link>.</span></li>
        <li><b>3</b><span>Record each student's choice in <Link to="/app/student_elective">Student Elective Mapping</Link>.</span></li>
      </ol>

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${only === '' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setOnly('')} aria-pressed={only === ''}><b>{list.length}</b><span>Elective groups</span></button>
        <button type="button" className={`hw-tile ${only === 'active' ? 'on' : ''}`} style={{ '--c': '#1f8a4c' }} onClick={() => tile('active')} aria-pressed={only === 'active'}><b>{list.filter((g) => g.isActive).length}</b><span>Active groups</span></button>
        <button type="button" className={`hw-tile ${only === 'inactive' ? 'on' : ''}`} style={{ '--c': '#64748b' }} onClick={() => tile('inactive')} aria-pressed={only === 'inactive'}><b>{list.filter((g) => !g.isActive).length}</b><span>Inactive groups</span></button>
        <button type="button" className={`hw-tile ${only === 'options' ? 'on' : ''}`} style={{ '--c': '#7b4fc4' }} onClick={() => tile('options')} aria-pressed={only === 'options'} title="Groups that have option subjects"><b>{list.reduce((a, g) => a + (g.optionCount ?? 0), 0)}</b><span>Option subjects</span></button>
        <Link className="hw-tile" style={{ '--c': '#b7791f', textDecoration: 'none' }} to="/app/subject" title="Open the Subject master"><b>{electives.length}</b><span>Elective subjects in master ›</span></Link>
      </div>
      {only && <div className="tile-filter">Showing: <b>{{ active: 'Active groups', inactive: 'Inactive groups', options: 'Groups with option subjects' }[only]}</b> ({shown.length}) <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></div>}

      {electives.length === 0 && <div className="alert info">No elective subjects yet. Tick <b>Elective</b> on subjects in <Link to="/app/subject">Subject</Link> master first.</div>}

      <div className="ea-layout">
        <div className="ea-groups" role="listbox" aria-label="Elective groups">
          {shown.map((g) => (
            <button key={g.electiveGroupId} type="button" role="option" aria-selected={g.electiveGroupId === selected}
              className={`ea-group ${g.electiveGroupId === selected ? 'on' : ''} ${g.isActive ? '' : 'off'}`} style={{ '--ec': accent(g.electiveGroupId) }}
              onClick={() => setSelected(g.electiveGroupId)}>
              <span className="ea-gico" aria-hidden="true">{(g.groupName ?? '?').charAt(0).toUpperCase()}</span>
              <span className="ea-gtext"><b>{g.groupName}</b><span className="muted small">{g.options || 'No options yet'}</span></span>
              <span className="ea-gcount">{g.optionCount}<small>options</small></span>
            </button>
          ))}
          {groups && shown.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">📚</div><b>No elective groups</b><span className="muted small">Press “New group” to create one.</span></div>}
          {!groups && <div className="muted">Loading…</div>}
        </div>

        <div className="card ea-detail" style={{ '--ec': group ? accent(group.electiveGroupId) : '#64748b' }}>
          {!group && <p className="muted">Select or add an elective group.</p>}
          {group && <>
            <div className="ea-dhead">
              <div>
                <div className="drawer-kicker">Elective group</div>
                <h3>{group.groupName} {!group.isActive && <span className="tag">inactive</span>}</h3>
                {group.remarks && <p className="muted small">{group.remarks}</p>}
              </div>
              <div className="spacer" />
              {rights.canEdit && <button className="btn small" onClick={() => setGroupForm({ ...group })}>Edit group</button>}
            </div>
            <div className="ea-sum small"><span><b>{active.length}</b> offered</span><span><b>{options.length - active.length}</b> stopped</span><span><b>{students}</b> students chose this year</span></div>

            {rights.canAdd && (
              <form className="ea-add" onSubmit={(e) => { e.preventDefault(); if (newSubject) saveOption({ electiveGroupSubjectId: 0, subjectId: Number(newSubject), isActive: true }); }}>
                <select value={newSubject} onChange={(e) => setNewSubject(e.target.value)} aria-label="Subject to add">
                  <option value="">{addable.length ? '— Choose a subject to add —' : 'All elective subjects are already in this group'}</option>
                  {addable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button className="btn primary" disabled={!newSubject}>+ Add option</button>
              </form>
            )}

            <div className="ea-options">
              {options.map((o) => (
                <div key={o.electiveGroupSubjectId} className={`ea-opt ${o.isActive ? '' : 'off'}`}>
                  <div className="ea-opt-top">
                    <b>{o.subjectName}</b>{o.subjectCode && <span className="muted small">{o.subjectCode}</span>}
                    <div className="spacer" />
                    <span className={`tag ${o.isActive ? 'ok' : ''}`}>{o.isActive ? 'Offered' : 'Not offered'}</span>
                  </div>
                  <div className="ea-opt-bar"><div style={{ width: `${((o.studentCount ?? 0) * 100) / maxCount}%` }} /></div>
                  <div className="ea-opt-foot small">
                    <span><b>{o.studentCount ?? 0}</b> student{o.studentCount === 1 ? '' : 's'} this year</span>
                    <div className="spacer" />
                    {rights.canEdit && (
                      <button type="button" className={`btn small ${o.isActive ? 'danger' : ''}`}
                        onClick={() => saveOption({ electiveGroupSubjectId: o.electiveGroupSubjectId, subjectId: o.subjectId, isActive: !o.isActive },
                          o.isActive ? { title: `Stop offering ${o.subjectName}?`, text: o.studentCount ? `${o.studentCount} student(s) already chose it; their choice stays recorded.` : 'Students will not be able to choose it.', confirmText: 'Stop offering', danger: true } : null)}>
                        {o.isActive ? 'Stop offering' : 'Offer again'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {options.length === 0 && <div className="muted ea-none">No option subjects in this group yet. Add the subjects students choose between.</div>}
            </div>
          </>}
        </div>
      </div>

      {groupForm && (
        <Drawer kicker="Elective Subject Allocation" title={groupForm.electiveGroupId ? 'Edit group' : 'New elective group'} onClose={() => setGroupForm(null)} onSubmit={saveGroup}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setGroupForm(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
          <div className="form-grid drawer-grid">
            <label className="wide">Group name <span className="req">*</span><input maxLength={100} value={groupForm.groupName}
              onChange={(e) => setGroupForm({ ...groupForm, groupName: e.target.value })} placeholder="e.g. Second Language" autoFocus /></label>
            <label className="wide">Remarks<textarea rows={3} maxLength={1000} value={groupForm.remarks ?? ''}
              onChange={(e) => setGroupForm({ ...groupForm, remarks: e.target.value })} placeholder="e.g. Choose one language for Classes VI–X" /></label>
            <div className="yn-field"><span className="yn-label">Active</span>
              <YesNoToggle value={!!groupForm.isActive} tone="active" onChange={(v) => setGroupForm({ ...groupForm, isActive: v })} /></div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
