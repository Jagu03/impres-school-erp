import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { confirm, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { YesNoToggle } from '../components/ui.jsx';
import Drawer from '../components/Drawer.jsx';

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
  const group = list.find((g) => g.electiveGroupId === selected);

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
    <div className="hsa el">
      <header className="hsa-head">
        <div>
          <h2>Elective Subject Allocation</h2>
          <p>Make a group (for example Second Language) and add the subjects students can choose from.</p>
        </div>
        {rights.canAdd && <button className="btn primary" onClick={() => setGroupForm({ groupName: '', remarks: '', isActive: true })}>+ New group</button>}
      </header>

      <ol className="el-steps">
        <li className="on"><b>1</b><span>Groups and subjects<small>This screen</small></span></li>
        <li><b>2</b><span><Link to="/app/class_subject">Give the group to a class</Link><small>Class-Subject Allocation</small></span></li>
        <li><b>3</b><span><Link to="/app/student_elective">Record each student&apos;s choice</Link><small>Student Elective Mapping</small></span></li>
      </ol>

      {electives.length === 0 && groups && <div className="alert info">No elective subjects yet. Tick <b>Elective</b> on subjects in the <Link to="/app/subject">Subject</Link> master first.</div>}

      <div className="el-split">
        <section className="hsa-room el-side">
          <div className="el-sidehead">
            <b>Groups</b><span className="hsa-room-n">{shown.length}</span>
            <div className="spacer" />
            <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Which groups">
              <option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="options">With subjects</option>
            </select>
          </div>
          {list.length > 5 && <input className="search" placeholder="Search groups" value={q} onChange={(e) => setQ(e.target.value)} />}
          <div role="listbox" aria-label="Elective groups">
            {shown.map((g) => (
              <button key={g.electiveGroupId} type="button" role="option" aria-selected={g.electiveGroupId === selected}
                className={`el-group ${g.electiveGroupId === selected ? 'on' : ''}`} onClick={() => setSelected(g.electiveGroupId)}>
                <span><b>{g.groupName}</b><small>{g.options || 'No subjects yet'}</small></span>
                {g.isActive ? <i>{g.optionCount}</i> : <i>Inactive</i>}
              </button>
            ))}
          </div>
          {groups && shown.length === 0 && <div className="muted center" style={{ padding: 20 }}>{list.length ? 'No groups match.' : 'No groups yet. Press New group.'}</div>}
          {!groups && <div className="muted center" style={{ padding: 20 }}>Loading…</div>}
        </section>

        <section className="hsa-room el-main">
          {!group && <p className="muted center" style={{ padding: 24 }}>Choose a group on the left.</p>}
          {group && <>
            <div className="el-mainhead">
              <div>
                <h3>{group.groupName}{!group.isActive && <span className="tag">Inactive</span>}</h3>
                <p>{group.remarks || 'Students choose one subject from this group.'}</p>
              </div>
              {rights.canEdit && <button className="btn small" onClick={() => setGroupForm({ ...group })}>Edit group</button>}
            </div>
            <div className="el-facts">
              <div><b>{active.length}</b><span>Subjects offered</span></div>
              <div><b>{options.length - active.length}</b><span>Not offered now</span></div>
              <div><b>{students}</b><span>Students chose this year</span></div>
            </div>

            {options.map((o) => (
              <div key={o.electiveGroupSubjectId} className={`el-opt ${o.isActive ? '' : 'off'}`}>
                <div className="el-optname"><b>{o.subjectName}</b><span>{o.subjectCode}{!o.isActive && `${o.subjectCode ? ' · ' : ''}Not offered now`}</span></div>
                <div className="el-share"><div className="hsa-bar"><i style={{ width: `${((o.studentCount ?? 0) * 100) / maxCount}%` }} /></div></div>
                <span className="el-n"><b>{o.studentCount ?? 0}</b> student{o.studentCount === 1 ? '' : 's'}</span>
                {rights.canEdit && (
                  <button type="button" className="btn small"
                    onClick={() => saveOption({ electiveGroupSubjectId: o.electiveGroupSubjectId, subjectId: o.subjectId, isActive: !o.isActive },
                      o.isActive ? { title: `Stop offering ${o.subjectName}?`, text: o.studentCount ? `${o.studentCount} student(s) already chose it; their choice stays recorded.` : 'Students will not be able to choose it.', confirmText: 'Stop offering', danger: true } : null)}>
                    {o.isActive ? 'Stop offering' : 'Offer again'}
                  </button>
                )}
              </div>
            ))}
            {options.length === 0 && <div className="muted center" style={{ padding: 20 }}>No subjects in this group yet. Add the first one below.</div>}

            {rights.canAdd && (
              <form className="el-add" onSubmit={(e) => { e.preventDefault(); if (newSubject) saveOption({ electiveGroupSubjectId: 0, subjectId: Number(newSubject), isActive: true }); }}>
                <select value={newSubject} onChange={(e) => setNewSubject(e.target.value)} aria-label="Subject to add" disabled={!addable.length}>
                  <option value="">{addable.length ? 'Choose a subject to add…' : 'All elective subjects are already in this group'}</option>
                  {addable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button className="btn primary" disabled={!newSubject}>Add subject</button>
                <Link className="small" to="/app/subject">Subject missing? Tick “Elective” in the Subject master ({electives.length} now)</Link>
              </form>
            )}
          </>}
        </section>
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
