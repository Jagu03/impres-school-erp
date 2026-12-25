import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GridTable, TypeBadge, useGrid, EditBtn } from '../components/ui.jsx';
import { fmtDate } from '../format.js';

/*
 * Student Application Form list (the MasterPage form still adds / edits an application):
 * status tiles, class chips, and application cards (or the table, with Excel / PDF export).
 */
export const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const ageOn = (dob, on = new Date()) => {
  if (!dob) return null;
  const d = new Date(`${String(dob).slice(0, 10)}T00:00:00`);
  let a = on.getFullYear() - d.getFullYear();
  if (on.getMonth() < d.getMonth() || (on.getMonth() === d.getMonth() && on.getDate() < d.getDate())) a -= 1;
  return a;
};
const STATUS = [['Pending', 't-warn', 'Waiting for admission'], ['Approved', 't-ok', 'Admitted'], ['Rejected', 't-bad', 'Rejected']];

/** Long lists open quickly: the first rows now, the rest with "Show more". Starts again when the list changes. */
export function useMore(list, step = 60) {
  const [n, setN] = useState(step);
  useEffect(() => setN(step), [list, step]);
  const left = list.length - n;
  return [list.slice(0, n), left > 0 && <button type="button" className="btn sf-more" onClick={() => setN(n + step)}>Show {Math.min(step, left)} more ({left} left)</button>];
}

const COLUMNS = [
  { key: 'applicationNo', label: 'Application no', text: (a) => a.applicationNo },
  { key: 'studentName', label: 'Student', text: (a) => a.studentName },
  { key: 'className', label: 'Class applied', text: (a) => a.className, filter: 'select' },
  { key: 'dob', label: 'DOB', text: (a) => a.dob },
  { key: 'gender', label: 'Gender', text: (a) => a.gender, filter: 'select', cell: (a) => <TypeBadge name={a.gender} /> },
  { key: 'fatherName', label: 'Father', text: (a) => a.fatherName },
  { key: 'fatherMobileNo', label: 'Mobile', text: (a) => a.fatherMobileNo ?? a.motherMobileNo },
  { key: 'previousSchool', label: 'Previous school', text: (a) => a.previousSchool },
  { key: 'applicationStatus', label: 'Status', text: (a) => a.applicationStatus, filter: 'select', cell: (a) => <TypeBadge name={a.applicationStatus} /> },
];

export function ApplicationBoard({ rows, allRows, loaded, rights, onEdit }) {
  const [status, setStatus] = useState('Pending');
  const [cls, setCls] = useState('');
  const [view, setView] = useState('cards');

  const counts = useMemo(() => Object.fromEntries(STATUS.map(([s]) => [s, allRows.filter((a) => a.applicationStatus === s).length])), [allRows]);
  const inStatus = useMemo(() => rows.filter((a) => !status || a.applicationStatus === status), [rows, status]);
  const classes = useMemo(() => {
    const m = new Map();
    inStatus.forEach((a) => m.set(a.className, (m.get(a.className) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [inStatus]);
  const list = useMemo(() => inStatus.filter((a) => !cls || a.className === cls), [inStatus, cls]);
  const [shown, more] = useMore(list);
  const grid = useGrid(list, COLUMNS, { id: 'STUDENT_APPLICATION', title: 'Student Applications' });

  if (!loaded) return <div className="card muted">Loading…</div>;

  return (
    <div className="hsa sf ap">
      <section className="hsa-summary">
        <div className="hsa-cards sf-four">
          <button type="button" className={`hsa-card t-pri ${status === '' ? 'on' : ''}`} aria-pressed={status === ''} onClick={() => setStatus('')}><b>{allRows.length}</b><span>All applications</span></button>
          {STATUS.map(([s, tone, label]) => (
            <button key={s} type="button" className={`hsa-card ${tone} ${status === s ? 'on' : ''}`} aria-pressed={status === s} onClick={() => { setStatus(s); setCls(''); }}><b>{counts[s]}</b><span>{label}</span></button>
          ))}
        </div>
      </section>

      <div className="hsa-tools">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Class">
          <option value="">All classes ({inStatus.length})</option>
          {classes.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}
        </select>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>List</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(a) => a.applicationId} total={list.length} empty="No applications."
          actions={rights.canEdit ? (a) => a.applicationStatus === 'Pending' && <EditBtn onClick={() => onEdit(a)} /> : null} />
      ) : (
        <>
          <section className="hsa-room sf-adm">
            {shown.map((a) => {
              const age = ageOn(a.dob);
              const mobile = a.fatherMobileNo || a.motherMobileNo;
              return (
                <div key={a.applicationId} className={`hsa-row ${a.applicationStatus === 'Approved' ? 'is-present' : a.applicationStatus === 'Rejected' ? 'is-absent' : 'is-leave'}`}>
                  <div className="sf-who">
                    <span className={`ap-av ${a.gender === 'Female' ? 'f' : ''}`} aria-hidden="true">{initials(a.studentName)}</span>
                    <div className="hsa-who"><b>{a.studentName}</b><span>{a.applicationNo}{a.applicationDate ? ` · applied ${fmtDate(a.applicationDate)}` : ''}</span></div>
                  </div>
                  <div className="sf-cell"><b>{a.className}</b><span>{a.yearName}</span></div>
                  <div className="sf-cell"><span>{a.gender}{age != null ? `, ${age} years` : ''} · born {fmtDate(a.dob)}</span>{a.previousSchool && <span>From {a.previousSchool}</span>}{a.statusRemarks && <span className="ap-remark">{a.statusRemarks}</span>}</div>
                  <div className="sf-cell"><span>{a.fatherName || a.motherName || '—'}</span>{mobile && <a href={`tel:${mobile}`}>{mobile}</a>}</div>
                  <div className="sf-acts">
                    {rights.canEdit && a.applicationStatus === 'Pending'
                      ? <><EditBtn onClick={() => onEdit(a)} /><Link className="btn small primary" to="/app/student_admission">Admit</Link></>
                      : <TypeBadge name={a.applicationStatus} />}
                  </div>
                </div>
              );
            })}
            {list.length === 0 && <p className="muted center sf-none">No {status ? status.toLowerCase() : ''} applications{cls ? ` for ${cls}` : ''}.</p>}
          </section>
          {more}
        </>
      )}
    </div>
  );
}
