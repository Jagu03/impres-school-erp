import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GridTable, TypeBadge, useGrid } from '../components/ui.jsx';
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
const STATUS = [['Pending', '#b7791f'], ['Approved', '#1f8a4c'], ['Rejected', '#c4372f']];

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
  const grid = useGrid(list, COLUMNS, { id: 'STUDENT_APPLICATION', title: 'Student Applications' });

  if (!loaded) return <div className="card muted">Loading…</div>;

  return (
    <div className="ap">
      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${status === '' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setStatus('')}>
          <b>{allRows.length}</b><span>All applications</span>
        </button>
        {STATUS.map(([s, c]) => (
          <button key={s} type="button" className={`hw-tile ${status === s ? 'on' : ''}`} style={{ '--c': c }} onClick={() => { setStatus(s); setCls(''); }}>
            <b>{counts[s]}</b><span>{s === 'Pending' ? 'Waiting for admission' : s === 'Approved' ? 'Admitted' : 'Rejected'}</span>
          </button>
        ))}
      </div>

      <div className="hw-toolbar">
        <div className="hw-chips">
          <button type="button" className={`chip ${cls === '' ? 'on' : ''}`} onClick={() => setCls('')}>All classes <span className="chip-n">{inStatus.length}</span></button>
          {classes.map(([c, n]) => (
            <button key={c} type="button" className={`chip ${cls === c ? 'on' : ''}`} onClick={() => setCls(c)}>{c} <span className="chip-n">{n}</span></button>
          ))}
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(a) => a.applicationId} total={list.length} empty="No applications."
          actions={rights.canEdit ? (a) => a.applicationStatus === 'Pending' && <button type="button" className="btn small" onClick={() => onEdit(a)}>Edit</button> : null} />
      ) : (
        <div className="ap-grid">
          {list.map((a) => {
            const age = ageOn(a.dob);
            return (
              <article key={a.applicationId} className={`ap-card st-${String(a.applicationStatus).toLowerCase()}`}>
                <div className="ap-head">
                  <span className={`ap-av ${a.gender === 'Female' ? 'f' : ''}`}>{initials(a.studentName)}</span>
                  <div className="ap-who">
                    <b>{a.studentName}</b>
                    <span className="muted small">{a.applicationNo}{a.applicationDate ? ` · applied ${fmtDate(a.applicationDate)}` : ''}</span>
                  </div>
                  <TypeBadge name={a.applicationStatus} />
                </div>
                <div className="ap-class"><span>Applying for</span><b>{a.className}</b><span className="muted small">{a.yearName}</span></div>
                <dl className="ap-facts">
                  <dt>Born</dt><dd>{fmtDate(a.dob)}{age != null ? ` · ${age} yrs` : ''} · {a.gender}</dd>
                  {a.fatherName && <><dt>Father</dt><dd>{a.fatherName}</dd></>}
                  {!a.fatherName && a.motherName && <><dt>Mother</dt><dd>{a.motherName}</dd></>}
                  {(a.fatherMobileNo || a.motherMobileNo) && <><dt>Mobile</dt><dd><a href={`tel:${a.fatherMobileNo || a.motherMobileNo}`}>{a.fatherMobileNo || a.motherMobileNo}</a></dd></>}
                  {a.previousSchool && <><dt>From</dt><dd title={a.previousSchool}>{a.previousSchool}</dd></>}
                </dl>
                {a.statusRemarks && <div className="ap-remark">{a.statusRemarks}</div>}
                {rights.canEdit && a.applicationStatus === 'Pending' && (
                  <div className="ap-actions">
                    <button type="button" className="btn small" onClick={() => onEdit(a)}>Edit</button>
                    <Link className="btn small primary" to="/app/student_admission">Admit →</Link>
                  </div>
                )}
              </article>
            );
          })}
          {list.length === 0 && <div className="card muted hw-empty">No {status ? status.toLowerCase() : ''} applications{cls ? ` for ${cls}` : ''}.</div>}
        </div>
      )}
    </div>
  );
}
