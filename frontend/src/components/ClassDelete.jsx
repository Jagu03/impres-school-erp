import { useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { confirm, toast, warn } from './alerts.jsx';
import Drawer from './Drawer.jsx';
import { fmtDateTime } from '../format.js';

const base = (screen) => (['CLASS', 'SECTION', 'CLASS_SECTION'].includes(screen) ? '/class-delete' : screen.startsWith('HOSTEL') ? '/hostel-delete'
  : screen.startsWith('TRANSPORT') ? '/transport-delete' : '/record-delete');

/** Delete a class / section / class-section: what is linked, where to move the students, the reason. */
export function DeleteDrawer({ screen, id, name, acadYearId, onClose, onDone }) {
  const [impact, setImpact] = useState(null);
  const [sections, setSections] = useState([]);
  const [moveTo, setMoveTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get(`${base(screen)}/${screen}/${id}`).then((r) => setImpact(r.data)).catch((e) => { warn(errorText(e), 'Could not load'); onClose(); });
    if (screen === 'CLASS_SECTION') api.get('/data/CLASS_SECTION').then((r) => setSections(r.data.filter((s) => s.classSectionAllotmentId !== id && s.acadYearId === acadYearId && s.isActive))).catch(() => {});
  }, [screen, id, acadYearId]); // eslint-disable-line react-hooks/exhaustive-deps

  const of = (e) => (impact ?? []).filter((x) => x.effect === e);
  const blocks = of('Block'); const moves = of('Move'); const removes = of('Remove');
  const needsMove = moves.length > 0 && screen === 'CLASS_SECTION';
  const blocked = blocks.length > 0 || (moves.length > 0 && !needsMove);

  async function remove(e) {
    e.preventDefault();
    const errs = [];
    if (needsMove && !moveTo) errs.push('Choose the class-section to move the students to.');
    if (reason.trim().length < 5) errs.push('Reason: at least 5 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    if (!(await confirm({ title: `Delete ${name}?`, text: 'This cannot be undone. Your name, the time and the reason are recorded.', confirmText: 'Delete', danger: true }))) return;
    setBusy(true);
    try {
      const { data } = await api.delete(`${base(screen)}/${screen}/${id}`, { data: { moveToId: needsMove ? Number(moveTo) : null, reason: reason.trim() } });
      toast(data.message); onDone();
    } catch (err) { warn(errorText(err), 'Could not delete'); } finally { setBusy(false); }
  }

  const List = ({ rows }) => <ul className="cd-list">{rows.map((r) => <li key={r.label}><span>{r.label}</span><b>{r.total}</b></li>)}</ul>;
  return (
    <Drawer kicker="Delete" title={name} onClose={onClose} onSubmit={remove}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button>{impact && !blocked && <button className="btn danger" disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>}</>}>
      {!impact ? <div className="muted">Checking linked records…</div> : <>
        {blocks.length > 0 && <section className="cd-box bad"><b>Cannot be deleted: it is in use</b><List rows={blocks} /><span className="small">Remove these first, or make it inactive instead (Edit → Active).</span></section>}
        {moves.length > 0 && <section className="cd-box warn"><b>{needsMove ? 'Moved with the students' : 'Students are still linked'}</b><List rows={moves} />
          {needsMove && !blocked ? <>
            <label className="cd-move">Move the students to <span className="req">*</span>
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">— Select —</option>
                {sections.map((s) => <option key={s.classSectionAllotmentId} value={s.classSectionAllotmentId}>{s.classSectionName ?? `${s.className} - ${s.sectionName}`} ({s.strength ?? 0}{s.maxStrength ? `/${s.maxStrength}` : ''})</option>)}
              </select></label>
            <span className="small">Student logins keep working. Roll numbers are cleared; set them in Roll Number Generation.</span>
          </> : !needsMove && <span className="small">Delete its class-sections first in Class-Section Allotment, moving the students.</span>}
        </section>}
        {removes.length > 0 && !blocked && <section className="cd-box"><b>Deleted with it</b><List rows={removes} /></section>}
        {impact.length === 0 && <section className="cd-box ok"><b>Nothing is linked to it. Safe to delete.</b></section>}
        {!blocked && <label className="cd-move">Reason <span className="req">*</span><input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Created by mistake" /></label>}
      </>}
    </Drawer>
  );
}

/** "Deleted" button: who deleted what, when and why. */
export function DeletedLog({ screen }) {
  const [rows, setRows] = useState(null);
  const open = () => api.get(`${base(screen)}/${screen}/log`).then((r) => setRows(r.data)).catch((e) => warn(errorText(e), 'Could not load'));
  return (
    <>
      <button type="button" className="btn" onClick={open}>Deleted records</button>
      {rows && (
        <Drawer kicker="Deleted records" title="Who deleted what" onClose={() => setRows(null)}
          footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={() => setRows(null)}>Close</button></>}>
          <ul className="sg-audits">{rows.map((r) => (
            <li key={r.deletedRecordLogId} className="sg-audit deleted"><b>{r.entityName}</b> deleted by {r.deletedByName} (user ID {r.deletedUserId}) · {fmtDateTime(r.deletedDateTime)}<div className="small muted">{r.reason}</div></li>
          ))}</ul>
          {rows.length === 0 && <div className="muted">Nothing has been deleted.</div>}
        </Drawer>
      )}
    </>
  );
}
