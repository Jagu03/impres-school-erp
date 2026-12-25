import { useMemo, useState } from 'react';
import { GridTable, TypeBadge, useGrid, EditBtn } from '../components/ui.jsx';

/*
 * Leave Types list (the MasterPage form still adds / edits a leave type): count cards, then one row per
 * leave type with its days per year; the Table view keeps the Excel / Word / PDF export.
 */
const days = (r) => Number(r.daysPerYear ?? 0);
const COLUMNS = [
  { key: 'leaveTypeName', label: 'Leave type', text: (r) => r.leaveTypeName },
  { key: 'shortCode', label: 'Short code', text: (r) => r.shortCode },
  { key: 'daysPerYear', label: 'Days per year', text: (r) => (days(r) ? String(days(r)) : 'No limit') },
  { key: 'isPaid', label: 'Paid leave', text: (r) => (r.isPaid ? 'Paid' : 'Unpaid'), filter: 'select' },
  { key: 'displayOrder', label: 'Order', text: (r) => String(r.displayOrder ?? '') },
  { key: 'isActive', label: 'Status', text: (r) => (r.isActive === false ? 'Inactive' : 'Active'), filter: 'select', cell: (r) => <TypeBadge name={r.isActive === false ? 'Inactive' : 'Active'} /> },
];
const SHOW = { all: () => true, paid: (r) => !!r.isPaid, unpaid: (r) => !r.isPaid, inactive: (r) => r.isActive === false };

export function LeaveTypeBoard({ rows, allRows, loaded, rights, onEdit }) {
  const [show, setShow] = useState('all');
  const [view, setView] = useState('cards');
  const list = useMemo(() => rows.filter(SHOW[show]).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)), [rows, show]);
  const grid = useGrid(list, COLUMNS, { id: 'LEAVE_TYPE.board', title: 'Leave Types' });
  if (!loaded) return <div className="card muted">Loading…</div>;

  return (
    <div className="hsa sf">
      <section className="hsa-summary">
        <div className="hsa-cards sf-four">
          {[['all', 'All leave types', 't-pri'], ['paid', 'Paid leave', 't-ok'], ['unpaid', 'Unpaid leave', 't-warn'], ['inactive', 'Not in use', 't-none']].map(([k, label, tone]) => (
            <button key={k} type="button" className={`hsa-card ${tone} ${show === k ? 'on' : ''}`} aria-pressed={show === k} onClick={() => setShow(show === k ? 'all' : k)}><b>{allRows.filter(SHOW[k]).length}</b><span>{label}</span></button>
          ))}
        </div>
      </section>
      <div className="hsa-tools">
        <span className="muted small">{list.length} shown</span>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>List</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>
      {view === 'table' ? (
        <GridTable grid={grid} rowKey={(r) => r.leaveTypeId} total={list.length} empty="No leave types." rowClass={(r) => (r.isActive === false ? 'row-muted' : '')}
          actions={rights.canEdit ? (r) => <EditBtn onClick={() => onEdit(r)} /> : null} actionsLabel="Actions" />
      ) : (
        <section className="hsa-room sf-cols sf-leave">
          {list.map((r) => (
            <div key={r.leaveTypeId} className={`hsa-row ${r.isActive === false ? 'sf-off' : r.isPaid ? 'is-present' : 'is-leave'}`}>
              <div className="sf-who"><span className="sf-code">{r.shortCode}</span><div className="hsa-who"><b>{r.leaveTypeName}</b><span>{r.isPaid ? 'Salary is paid' : 'Deducted from salary'}</span></div></div>
              <div className="sf-big">{days(r) ? <><b>{days(r)}</b> days a year</> : <b className="sf-any">No limit</b>}</div>
              <div><span className={`status ${r.isPaid ? 's-ok' : 's-warn'}`}>{r.isPaid ? 'Paid' : 'Unpaid'}</span>{r.isActive === false && <span className="status"> Not in use</span>}</div>
              <div className="sf-acts">{rights.canEdit && <EditBtn onClick={() => onEdit(r)} />}</div>
            </div>
          ))}
          {list.length === 0 && <p className="muted center sf-none">{allRows.length ? 'Nothing matches.' : 'No leave types yet. Press “Add leave type” to create the first one.'}</p>}
        </section>
      )}
    </div>
  );
}
