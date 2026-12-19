import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import BulkAttendance from '../components/BulkAttendance.jsx';
import { GridTable, useGrid } from '../components/ui.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { BlockFloorThumb, HostelBanner, StudentAvatar } from '../components/HostelArt.jsx';
import { ChartCard, HBarChart, StackedBarChart, TrendLine } from '../components/HostelCharts.jsx';
import { CATEGORY_LIST, CalendarIcon, CategoryArt, ClockSmall, DateTimeChip, categoryTone, date10, time12 } from '../components/HostelIcons.jsx';

/*
 * Hostel Management, phase 3 (backend: Controllers/HostelOpsControllers.cs, database/School/14_HostelOps.sql).
 *   HostelMaintenance      - students raise requests for their room (photo optional); the office assigns staff and closes them
 *   HostelVisitors         - visitor check-in / check-out, ID proof (only last 4 characters kept, file optional)
 *   HostelStudentAttendance- daily roll call of hostel students
 *   StudentHostelLeave     - leave requests (students for themselves, or the office), approval
 *   HostelGate             - check-out / check-in at the hostel gate
 *   HostelReports          - occupancy, allocations, visitors, staff attendance, maintenance, gate, leave (Excel / PDF)
 */

const TONE = {
  Pending: 's-warn', 'In Progress': 's-info', Completed: 's-ok', Rejected: 's-bad', Approved: 's-ok', Cancelled: 's-done',
  Inside: 's-info', 'Checked out': 's-done', Out: 's-info', Overdue: 's-bad', Returned: 's-done', Present: 's-ok', Absent: 's-bad', Leave: 's-warn',
};
const Status = ({ value }) => (value ? <span className={`status ${TONE[value] ?? ''}`}>{value}</span> : <span className="muted small">—</span>);
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };

const CATEGORY_HELP = { 'Water Tap': 'Water tap damaged', 'Room Light': 'Room light not working', Fan: 'Fan not working', Bathroom: 'Bathroom maintenance', 'Water Supply': 'Water supply issue', Electrical: 'Electrical problem', 'Door Lock': 'Door lock damaged', Furniture: 'Furniture repair', Plumbing: 'Pipe leaking or blocked drain', Other: 'Something else' };

/** Opens a protected file (photo / ID proof) with the signed-in user's token. */
async function openFile(url) {
  try {
    const r = await api.get(url, { responseType: 'blob' });
    const href = URL.createObjectURL(r.data);
    window.open(href, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  } catch (e) { warn(errorText(e), 'Could not open the file'); }
}

/** Picks a student staying in a hostel now (search by name, admission no or room). */
function StayPicker({ value, onChange, required = true }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => { api.get('/hostel-ops/stay-students').then((r) => setList(r.data)).catch(() => setList([])); }, []);
  const shown = (list ?? []).filter((s) => !q || `${s.name} ${s.admissionNo} ${s.roomNo} ${s.hostelName}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <label className="wide">Student {required && <span className="req">*</span>}
      <input placeholder="Search name, admission no, room…" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 6 }} />
      <select value={value} onChange={(e) => onChange(e.target.value, (list ?? []).find((s) => String(s.studentId) === e.target.value))} disabled={!list}>
        <option value="">{!list ? 'Loading…' : `${shown.length} hostel student${shown.length === 1 ? '' : 's'}`}</option>
        {shown.map((s) => <option key={s.studentId} value={s.studentId}>{s.name} · {s.admissionNo} · {s.hostelName}, room {s.roomNo}</option>)}
      </select>
    </label>
  );
}

const Chips = ({ values, value, onChange }) => (
  <div className="bed-legend">{values.map(([v, l]) => <button key={l} type="button" className={`chip ${value === v ? 'on' : ''}`} onClick={() => onChange(v)}>{l}</button>)}</div>
);

/* ------------------------------------------------------------------------------------------ maintenance */
function RaiseDrawer({ student, onClose, onDone }) {
  const [f, setF] = useState({ category: '', description: '', studentId: '', file: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (!f.category) { setError('Choose a category.'); return; }
    if (f.description.trim().length < 5) { setError('Describe the problem (at least 5 characters).'); return; }
    if (!student && !f.studentId) { setError('Choose the student whose room has the problem.'); return; }
    if (f.file && f.file.size > 3 * 1024 * 1024) { setError('The photo must be 3 MB or smaller.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hostel-ops/maintenance', { category: f.category, description: f.description, studentId: f.studentId ? Number(f.studentId) : null });
      if (f.file) {
        const fd = new FormData(); fd.append('file', f.file);
        try { await api.post(`/hostel-ops/maintenance/${data.requestId}/image`, fd); } catch (err) { setError(`Request saved, but the photo was not: ${errorText(err)}`); setBusy(false); onDone(false); return; }
      }
      saved(data.message); onDone(true);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Hostel" title="Raise a maintenance request" onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Send request</button></>}>
      <Flash error={error} />
      {student && <p className="muted small">For your room: <b>{student.hostelName}, {student.blockFloor ? `${student.blockFloor}, ` : ''}room {student.roomNo}</b>.</p>}
      <div className="form-grid drawer-grid">
        {!student && <StayPicker value={f.studentId} onChange={(v) => setF({ ...f, studentId: v })} />}
        <div className="wide">
          <div className="lbl">What is the problem? <span className="req">*</span></div>
          <div className="cat-pick">
            {CATEGORY_LIST.map((c) => (
              <button key={c} type="button" className={`cat-tile ${f.category === c ? 'on' : ''}`} onClick={() => setF({ ...f, category: c })} aria-pressed={f.category === c}>
                <CategoryArt category={c} size={46} /><span>{c}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="wide">Description <span className="req">*</span><textarea rows={3} maxLength={1000} placeholder={f.category ? CATEGORY_HELP[f.category] ?? 'Describe the problem' : 'What is wrong, and where?'} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <label className="wide">Photo (optional, JPG / PNG, up to 3 MB)<input type="file" accept="image/jpeg,image/png" onChange={(e) => setF({ ...f, file: e.target.files?.[0] ?? null })} /></label>
      </div>
    </Drawer>
  );
}

function UpdateDrawer({ row, onClose, onDone }) {
  const [staff, setStaff] = useState(null);
  const [f, setF] = useState({ status: row.status === 'Pending' ? 'In Progress' : 'Completed', assignedWardenId: row.assignedWardenId ? String(row.assignedWardenId) : '', staffRemarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/data/HOSTEL_WARDEN').then((r) => setStaff(r.data.filter((w) => w.isActive))).catch(() => setStaff([])); }, []);
  async function submit(e) {
    e.preventDefault();
    if (f.status === 'Rejected' && !f.staffRemarks.trim()) { setError('Give the reason for rejecting.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/hostel-ops/maintenance/${row.requestId}/status`, { status: f.status, assignedWardenId: f.assignedWardenId ? Number(f.assignedWardenId) : null, staffRemarks: f.staffRemarks });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker={`Request #${row.requestId}`} title="Update request" onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save</button></>}>
      <Flash error={error} />
      <div className="mt-head"><CategoryArt category={row.category} size={52} /><div><b>{row.category}</b><span className="muted small">{row.hostelName}{row.roomNo ? `, room ${row.roomNo}` : ''}{row.studentName ? ` · ${row.studentName}` : ''}</span><DateTimeChip value={row.requestDate} /></div></div>
      <p className="muted">{row.description}</p>
      <div className="form-grid drawer-grid">
        <label className="wide">Assigned maintenance staff
          <select value={f.assignedWardenId} onChange={(e) => setF({ ...f, assignedWardenId: e.target.value })} disabled={!staff}>
            <option value="">{staff ? 'Choose' : 'Loading…'}</option>
            {(staff ?? []).map((w) => <option key={w.wardenId} value={w.wardenId}>{w.wardenName} – {w.staffRole} ({w.hostelName})</option>)}
          </select>
        </label>
        <div className="wide">
          <div className="lbl">Move to</div>
          <div className="bed-legend">
            {['In Progress', 'Completed', 'Rejected'].filter((s) => !(row.status === 'In Progress' && s === 'In Progress')).map((s) => <button key={s} type="button" className={`chip ${f.status === s ? 'on' : ''}`} onClick={() => setF({ ...f, status: s })}>{s}</button>)}
          </div>
        </div>
        <label className="wide">Remarks {f.status === 'Rejected' && <span className="req">*</span>}<textarea rows={2} maxLength={500} value={f.staffRemarks} onChange={(e) => setF({ ...f, staffRemarks: e.target.value })} /></label>
      </div>
    </Drawer>
  );
}

const STEPS = ['Pending', 'In Progress', 'Completed'];
function Steps({ status }) {
  if (status === 'Rejected') return <div className="mt-steps rejected"><span className="on">Pending</span><span className="bad on">Rejected</span></div>;
  const at = STEPS.indexOf(status);
  return <div className="mt-steps">{STEPS.map((s, i) => <span key={s} className={i <= at ? 'on' : ''}>{s}</span>)}</div>;
}

function MaintenanceCard({ r, student, canEdit, onUpdate }) {
  return (
    <article className="mt-card" style={{ '--cat': categoryTone(r.category) }}>
      <header>
        <CategoryArt category={r.category} size={50} />
        <div className="mt-title"><b>{r.category}</b><span className="muted small">#{r.requestId} · {r.hostelName}{r.blockFloor ? ` · ${r.blockFloor}` : ''}{r.roomNo ? ` · Room ${r.roomNo}` : ''}</span></div>
        <Status value={r.status} />
      </header>
      <p className="mt-desc">{r.description}</p>
      <div className="mt-meta">
        <span className="dt-chip"><span title="Request date"><CalendarIcon /> {date10(r.requestDate)}</span><span title="Request time"><ClockSmall /> {time12(r.requestDate)}</span></span>
        {!student && r.studentName && <span className="mt-who">{r.studentName}<small>{r.admissionNo}</small></span>}
      </div>
      <Steps status={r.status} />
      <footer>
        <span className="mt-staff">{r.assignedStaffName ? <>Assigned: <b>{r.assignedStaffName}</b></> : <span className="muted">Not assigned yet</span>}</span>
        {r.hasImage && <button type="button" className="link-btn" onClick={() => openFile(`/hostel-ops/maintenance/${r.requestId}/image`)}>View photo</button>}
        {canEdit && ['Pending', 'In Progress'].includes(r.status) && <button type="button" className="btn small primary" onClick={() => onUpdate(r)}>Update</button>}
      </footer>
      {r.staffRemarks && <div className="mt-remark">{r.status === 'Rejected' ? 'Reason' : 'Office'}: {r.staffRemarks}{r.completedDateTime && <> · done <CalendarIcon /> {date10(r.completedDateTime)} <ClockSmall /> {time12(r.completedDateTime)}</>}</div>}
    </article>
  );
}

export function HostelMaintenance({ rights }) {
  const [status, setStatus] = useState('');
  const [cat, setCat] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [raising, setRaising] = useState(false);
  const [updating, setUpdating] = useState(null);
  const [search, setSearch] = useState('');
  const [view, setView] = useState('cards');
  const load = useCallback(() => api.get('/hostel-ops/maintenance').then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData({ rows: [] }); }), []);
  useEffect(() => { load(); }, [load]);
  const student = data?.student;
  const all = data?.rows ?? [];
  const rows = all.filter((r) => (!status || r.status === status) && (!cat || r.category === cat));
  const columns = useMemo(() => [
    { key: 'id', label: 'Request ID', text: (r) => `#${r.requestId}` },
    { key: 'cat', label: 'Category', text: (r) => r.category, cell: (r) => <span className="mt-catcell"><CategoryArt category={r.category} size={28} />{r.category}</span>, filter: 'select' },
    ...(student ? [] : [{ key: 'st', label: 'Student', text: (r) => r.studentName ?? '(hostel)' }]),
    { key: 'h', label: 'Hostel / room', text: (r) => `${r.hostelName}${r.roomNo ? ` · ${r.roomNo}` : ''}`, filter: 'select' },
    { key: 'desc', label: 'Description', text: (r) => r.description, className: 'answer' },
    { key: 'date', label: 'Request date', text: (r) => date10(r.requestDate), cell: (r) => <span className="dt-chip"><span><CalendarIcon /> {date10(r.requestDate)}</span></span> },
    { key: 'time', label: 'Request time', text: (r) => time12(r.requestDate), cell: (r) => <span className="dt-chip"><span><ClockSmall /> {time12(r.requestDate)}</span></span> },
    { key: 'staff', label: 'Assigned staff', text: (r) => r.assignedStaffName ?? '' },
    { key: 'status', label: 'Status', text: (r) => r.status, cell: (r) => <Status value={r.status} />, filter: 'select' },
  ], [student]);
  const grid = useGrid(rows, columns, { search, id: 'hostel-maintenance', title: 'Hostel Maintenance Requests', pageSize: 25 });
  const canRaise = rights?.canAdd && (!student || data?.stay);
  const n = (s) => all.filter((r) => r.status === s).length;
  const cats = CATEGORY_LIST.filter((c) => all.some((r) => r.category === c));
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Hostel Maintenance Requests" text={student ? 'Tell the hostel office what needs repair in your room. Add a photo if it helps.' : 'Repairs raised by hostel students: assign staff, follow them to completion.'}
        art={<CategoryArt category="Other" size={72} />}>
        <div className="hb-stats"><span><b>{n('Pending')}</b> pending</span><span><b>{n('In Progress')}</b> in progress</span><span><b>{n('Completed')}</b> completed</span></div>
        {canRaise && <button type="button" className="btn primary" onClick={() => setRaising(true)}>+ Raise request</button>}
      </HostelBanner>
      {student && data && !data.stay && <div className="card muted">You are not staying in a hostel, so you cannot raise hostel maintenance requests.</div>}
      <div className="page-head">
        <Chips values={[['', `All (${all.length})`], ['Pending', `Pending (${n('Pending')})`], ['In Progress', `In progress (${n('In Progress')})`], ['Completed', `Completed (${n('Completed')})`], ['Rejected', `Rejected (${n('Rejected')})`]]} value={status} onChange={setStatus} />
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        <div className="seg" role="group" aria-label="View"><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button></div>
      </div>
      {cats.length > 1 && (
        <div className="cat-filter">
          <button type="button" className={`chip ${cat === '' ? 'on' : ''}`} onClick={() => setCat('')}>All categories</button>
          {cats.map((c) => <button key={c} type="button" className={`chip cat-chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(cat === c ? '' : c)}><CategoryArt category={c} size={20} />{c}</button>)}
        </div>
      )}
      <Flash error={error} />
      {view === 'cards' ? (
        <>
          <div className="mt-grid">{grid.filtered.map((r) => <MaintenanceCard key={r.requestId} r={r} student={student} canEdit={!student && rights?.canEdit} onUpdate={setUpdating} />)}</div>
          {data && !grid.filtered.length && <div className="card muted center">No maintenance requests.</div>}
          {!data && <div className="card muted center">Loading…</div>}
        </>
      ) : (
        <GridTable grid={grid} rowKey={(r) => r.requestId} loading={!data} total={all.length} empty="No maintenance requests."
          actions={!student && rights?.canEdit ? (r) => (['Pending', 'In Progress'].includes(r.status) ? <button type="button" className="btn small" onClick={() => setUpdating(r)}>Update</button> : null) : null} />
      )}
      {raising && <RaiseDrawer student={student ? data.stay : null} onClose={() => setRaising(false)} onDone={() => { setRaising(false); load(); }} />}
      {updating && <UpdateDrawer row={updating} onClose={() => setUpdating(null)} onDone={() => { setUpdating(null); load(); }} />}
    </div>
  );
}

/* --------------------------------------------------------------------------------------------- visitors */
const REL_ICON = { Father: '👨', Mother: '👩', Guardian: '🧑‍🦳', Brother: '👦', Sister: '👧', Relative: '🧑', Other: '🙂' };
const since = (v, now) => { const m = Math.max(0, Math.round((now - new Date(v)) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const initialsOf = (s = '') => s.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function VisitorDrawer({ onClose, onDone }) {
  const [f, setF] = useState({ visitorName: '', studentId: '', relationship: 'Father', contactNumber: '', purpose: '', idProofType: 'Aadhaar', idProofNumber: '', checkInTime: nowLocal(), file: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (f.visitorName.trim().length < 2) { setError("Enter the visitor's name."); return; }
    if (!f.studentId) { setError('Choose the student being visited.'); return; }
    if (f.contactNumber && !/^[0-9+]{10,15}$/.test(f.contactNumber.replace(/[\s-]/g, ''))) { setError('Contact number: 10 to 15 digits.'); return; }
    if (f.idProofType !== 'None' && f.idProofNumber.replace(/[\s-]/g, '').length < 4) { setError('Enter the ID proof number (at least the last 4 characters).'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hostel-ops/visitors', { ...f, studentId: Number(f.studentId), file: undefined });
      if (f.file) { const fd = new FormData(); fd.append('file', f.file); try { await api.post(`/hostel-ops/visitors/${data.visitorId}/proof`, fd); } catch (err) { setError(`Visitor checked in, but the ID proof file was not saved: ${errorText(err)}`); setBusy(false); onDone(false); return; } }
      saved(data.message); onDone(true);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Hostel gate" title="Visitor check-in" onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Check in</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> Visitor</h4>
        <div className="form-grid drawer-grid">
          <label>Visitor name <span className="req">*</span><input maxLength={100} value={f.visitorName} onChange={set('visitorName')} autoFocus /></label>
          <label>Contact number<input maxLength={15} inputMode="tel" value={f.contactNumber} onChange={set('contactNumber')} placeholder="10-digit mobile" /></label>
          <div className="wide"><div className="lbl">Relationship with the student <span className="req">*</span></div>
            <div className="bed-legend">{Object.keys(REL_ICON).map((r) => <button key={r} type="button" className={`chip ${f.relationship === r ? 'on' : ''}`} onClick={() => setF({ ...f, relationship: r })}><span aria-hidden="true">{REL_ICON[r]}</span> {r}</button>)}</div>
          </div>
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> Visiting</h4>
        <div className="form-grid drawer-grid">
          <StayPicker value={f.studentId} onChange={(v) => setF({ ...f, studentId: v })} />
          <label><span><CalendarIcon /> <ClockSmall /> Check-in time</span><input type="datetime-local" value={f.checkInTime} max={nowLocal()} onChange={set('checkInTime')} /></label>
          <label>Purpose<input maxLength={200} value={f.purpose} onChange={set('purpose')} placeholder="e.g. weekend visit, brought clothes" /></label>
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>3</span> ID proof</h4>
        <div className="form-grid drawer-grid">
          <label>Type<select value={f.idProofType} onChange={set('idProofType')}>{['Aadhaar', 'Driving Licence', 'Voter ID', 'PAN', 'Passport', 'Other', 'None'].map((r) => <option key={r}>{r}</option>)}</select></label>
          {f.idProofType !== 'None' && <label>ID number <span className="req">*</span><input maxLength={30} autoComplete="off" value={f.idProofNumber} onChange={set('idProofNumber')} /></label>}
          {f.idProofType !== 'None' && <label className="wide">ID proof file (optional, JPG / PNG / PDF, up to 3 MB)<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setF({ ...f, file: e.target.files?.[0] ?? null })} /></label>}
        </div>
        <p className="muted small">🔒 Only the last 4 characters of the ID number are kept (shown as XXXX1234).</p>
      </section>
    </Drawer>
  );
}

export function HostelVisitors({ rights }) {
  const [range, setRange] = useState({ from: daysAgo(7), to: isoDate() });
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const load = useCallback(() => api.get('/hostel-ops/visitors', { params: range }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), [range]);
  useEffect(() => { load(); }, [load]);
  async function checkout(r) {
    if (!(await confirm({ title: `Check out ${r.visitorName}?`, text: `Visiting ${r.studentName} since ${date10(r.checkInTime)} ${time12(r.checkInTime)}.`, confirmText: 'Check out', icon: 'question' }))) return;
    try { const { data } = await api.post(`/hostel-ops/visitors/${r.visitorId}/checkout`, {}); saved(data.message); load(); } catch (e) { setError(errorText(e)); }
  }
  const all = rows ?? [];
  const inside = all.filter((r) => r.visitorStatus === 'Inside');
  const todayN = all.filter((r) => String(r.checkInTime).slice(0, 10) === isoDate()).length;
  const columns = useMemo(() => [
    { key: 'id', label: 'Visitor ID', text: (r) => `V${r.visitorId}` },
    { key: 'name', label: 'Visitor', text: (r) => r.visitorName, cell: (r) => <span className="vis-who"><span className="av-initials av-v" style={{ width: 30, height: 30, fontSize: 11 }}>{initialsOf(r.visitorName)}</span><span><b>{r.visitorName}</b>{r.contactNumber && <small>{r.contactNumber}</small>}</span></span> },
    { key: 'rel', label: 'Relationship', text: (r) => r.relationship, cell: (r) => <span className="vis-rel">{REL_ICON[r.relationship]} {r.relationship}</span>, filter: 'select' },
    { key: 'st', label: 'Student visited', text: (r) => r.studentName, cell: (r) => <>{r.studentName}<div className="muted small">{r.admissionNo} · {r.classSectionName}</div></> },
    { key: 'h', label: 'Hostel', text: (r) => r.hostelName, filter: 'select' },
    { key: 'in', label: 'Check-in', text: (r) => `${date10(r.checkInTime)} ${time12(r.checkInTime)}`, cell: (r) => <DateTimeChip value={r.checkInTime} /> },
    { key: 'out', label: 'Check-out', text: (r) => (r.checkOutTime ? `${date10(r.checkOutTime)} ${time12(r.checkOutTime)}` : ''), cell: (r) => (r.checkOutTime ? <DateTimeChip value={r.checkOutTime} /> : <span className="muted">—</span>) },
    { key: 'id2', label: 'ID proof', text: (r) => (r.idProofType === 'None' ? '' : `${r.idProofType} ${r.idProofMasked ?? ''}`), cell: (r) => (r.idProofType === 'None' ? <span className="muted">None</span> : <span className="vis-id">🪪 {r.idProofType} <code>{r.idProofMasked}</code>{r.hasIdProofFile && <> · <button type="button" className="link-btn" onClick={() => openFile(`/hostel-ops/visitors/${r.visitorId}/proof`)}>File</button></>}</span>) },
    { key: 'status', label: 'Status', text: (r) => r.visitorStatus, cell: (r) => <Status value={r.visitorStatus} />, filter: 'select' },
  ], []);
  const grid = useGrid(all, columns, { search, id: 'hostel-visitors', title: 'Hostel Visitor Log', pageSize: 25 });
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Hostel Visitor Log" text="Check visitors in and out at the hostel gate. Only the last 4 characters of an ID number are kept."
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#ede9fe" /><rect x="14" y="16" width="36" height="28" rx="5" fill="#fff" stroke="#7c3aed" strokeWidth="2.5" /><circle cx="25" cy="28" r="5" fill="#7c3aed" /><path d="M18 39a7 7 0 0 1 14 0" fill="#7c3aed" /><path d="M36 26h9M36 32h7" stroke="#c4b5fd" strokeWidth="2.5" strokeLinecap="round" /><path d="M24 50h16" stroke="#7c3aed" strokeWidth="3" strokeLinecap="round" /></svg>}>
        <div className="hb-stats"><span><b>{inside.length}</b> inside now</span><span><b>{todayN}</b> today</span><span><b>{all.length}</b> in these dates</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)}>+ Visitor check-in</button>}
      </HostelBanner>
      <Flash error={error} />
      <section className="vis-inside">
        <h3>Inside now <span className="muted small">{inside.length ? `${inside.length} visitor${inside.length === 1 ? '' : 's'}` : 'Nobody'}</span></h3>
        <div className="vis-grid">
          {inside.map((r) => (
            <article key={r.visitorId} className="vis-card">
              <header>
                <span className="av-initials av-v" style={{ width: 46, height: 46, fontSize: 16 }}>{initialsOf(r.visitorName)}</span>
                <div><b>{r.visitorName}</b><span className="vis-rel">{REL_ICON[r.relationship]} {r.relationship} of <b>{r.studentName}</b></span></div>
                <span className="vis-timer" title="Time inside"><ClockSmall /> {since(r.checkInTime, now)}</span>
              </header>
              <div className="vis-meta">
                <DateTimeChip value={r.checkInTime} />
                <span className="muted small">{r.hostelName} · V{r.visitorId}</span>
                {r.idProofType !== 'None' && <span className="vis-id">🪪 {r.idProofType} <code>{r.idProofMasked}</code></span>}
              </div>
              {r.purpose && <p className="muted small">{r.purpose}</p>}
              {rights?.canEdit && <button type="button" className="btn small primary" onClick={() => checkout(r)}>Check out</button>}
            </article>
          ))}
          {rows && !inside.length && <div className="card muted center vis-empty">No visitors inside the hostels right now.</div>}
        </div>
      </section>
      <h3 className="hdash-h">Visit history</h3>
      <div className="page-head">
        <label className="hostel-filter"><CalendarIcon /> From <DateInput value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label className="hostel-filter">To <DateInput value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <GridTable grid={grid} rowKey={(r) => r.visitorId} loading={!rows} total={all.length} empty="No visitors in these dates."
        actions={rights?.canEdit ? (r) => (r.visitorStatus === 'Inside' ? <button type="button" className="btn small" onClick={() => checkout(r)}>Check out</button> : null) : null} />
      {adding && <VisitorDrawer onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------- hostel student attendance */
const MARKS = [['Present', 'P', 'ok'], ['Absent', 'A', 'bad'], ['Leave', 'L', 'warn'], ['Out', 'O', 'info']];

export function HostelStudentAttendance({ rights }) {
  const [date, setDate] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [hostel, setHostel] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('erp.hostelAtt.mode') || 'rooms'; } catch { return 'rooms'; } });
  const [hideDone, setHideDone] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [ticked, setTicked] = useState(() => new Set());
  const [showBulk, setShowBulk] = useState(false);
  const canEdit = !!rights?.canEdit;
  const tick = (ids, on) => setTicked((t) => { const n = new Set(t); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const pickMode = (m) => { setMode(m); try { localStorage.setItem('erp.hostelAtt.mode', m); } catch { /* ignore */ } };
  const load = useCallback(() => {
    setRows(null); setError(''); setDirty(false);
    api.get('/hostel-ops/attendance', { params: { date } })
      .then((r) => setRows(r.data.map((x) => ({ ...x, saved: x.status ?? '', savedRemarks: x.remarks ?? '', status: x.status ?? (x.onLeave ? 'Leave' : x.outNow && date === isoDate() ? 'Out' : ''), remarks: x.remarks ?? '' }))))
      .catch((e) => { setError(errorText(e)); setRows([]); });
  }, [date]);
  useEffect(() => { load(); setSavedAt(null); setTicked(new Set()); }, [load]);
  // warn before leaving the page with marks not saved
  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
  const set = (id, patch) => { setDirty(true); setRows((rs) => rs.map((r) => (r.studentId === id ? { ...r, ...patch } : r))); };
  const markMany = (ids, status) => { setDirty(true); setRows((rs) => rs.map((r) => (ids.includes(r.studentId) && (status !== 'Present' || !r.status) ? { ...r, status } : r))); };
  async function save() {
    const marked = rows.filter((r) => r.status);
    if (!marked.length) { setError('Mark at least one student.'); return; }
    setBusy(true); setError('');
    try { const { data } = await api.put('/hostel-ops/attendance', marked.map((r) => ({ StudentId: r.studentId, Status: r.status, Remarks: r.remarks })), { params: { date } }); saved(data.message); load(); setSavedAt(new Date()); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function changeDate(v) {
    if (dirty && !(await confirm({ title: 'Leave without saving?', text: 'The marks you made for this day are not saved yet.', confirmText: 'Discard and change day', danger: true }))) return;
    setDate(v);
  }
  const step = (n) => { const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() + n); const v = isoDate(d); if (v <= isoDate()) changeDate(v); };

  const all = rows ?? [];
  const hostels = [...new Set(all.map((r) => r.hostelName))];
  const shown = all.filter((r) => (!hostel || r.hostelName === hostel) && (!only || (only === 'none' ? !r.status : r.status === only))
    && (!q || `${r.studentName} ${r.admissionNo} ${r.roomNo}`.toLowerCase().includes(q.toLowerCase())));
  const count = (s, list = all) => list.filter((r) => (s ? r.status === s : !r.status)).length;
  const pct = all.length ? Math.round(((all.length - count('')) / all.length) * 100) : 0;
  const rooms = useMemo(() => {
    const m = new Map();
    for (const r of shown) { const k = `${r.hostelName}|${r.blockFloor ?? ''}|${r.roomNo}`; if (!m.has(k)) m.set(k, { key: k, hostelName: r.hostelName, hostelType: r.hostelType, blockFloor: r.blockFloor, roomNo: r.roomNo, students: [] }); m.get(k).students.push(r); }
    return [...m.values()].filter((room) => !hideDone || room.students.some((s) => !s.status));
  }, [shown, hideDone]);
  const changed = all.filter((r) => r.status !== r.saved || r.remarks !== r.savedRemarks).length;
  const undo = () => { setDirty(false); setRows((rs) => rs.map((r) => ({ ...r, remarks: r.savedRemarks, status: r.saved || (r.onLeave ? 'Leave' : r.outNow && date === isoDate() ? 'Out' : '') }))); };

  // bulk: ticked students get one mark now (then Save), or the same mark is saved for several days
  const bulkApply = ({ status, remark }) => {
    setDirty(true);
    setRows((rs) => rs.map((r) => (ticked.has(r.studentId) ? { ...r, status, remarks: remark || r.remarks } : r)));
    return `${ticked.size} student${ticked.size === 1 ? '' : 's'} marked ${status}. Press Save roll call to keep it.`;
  };
  const bulkRange = async ({ status, remark, dates }) => {
    const done = [], skipped = [];
    for (const d of dates) {
      try {
        const day = await api.get('/hostel-ops/attendance', { params: { date: d } });
        const here = day.data.filter((x) => ticked.has(x.studentId));   // only those staying in a hostel that day
        if (!here.length) { skipped.push(`${fmtDate(d)} (not in a hostel)`); continue; }
        await api.put('/hostel-ops/attendance', here.map((x) => ({ StudentId: x.studentId, Status: status, Remarks: remark || x.remarks || null })), { params: { date: d } });
        done.push(d);
      } catch (e) { skipped.push(`${fmtDate(d)} (${errorText(e)})`); }
    }
    if (dates.includes(date)) load();
    return { done, skipped };
  };

  // plain render function (not a component) so the remark box keeps focus while typing
  const studentRow = (r, showRoom = false) => (
    <div key={r.studentId} className={`att-student ${r.status ? `is-${r.status.toLowerCase()}` : ''} ${r.status !== r.saved ? 'changed' : ''} ${showBulk ? 'tickable' : ''} ${ticked.has(r.studentId) ? 'ticked' : ''}`}>
      {canEdit && showBulk && <input type="checkbox" className="bk-box" checked={ticked.has(r.studentId)} onChange={(e) => tick([r.studentId], e.target.checked)} aria-label={`Tick ${r.studentName}`} />}
      <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={40} />
      <div className="att-who">
        <b>{r.studentName}</b>
        <span className="muted small">{showRoom ? `${r.hostelName} · Room ${r.roomNo} · ` : ''}Bed {r.bedNo} · {r.classSectionName ?? ''}{r.rollNo != null ? ` · Roll ${r.rollNo}` : ''}</span>
        {(r.onLeave || r.outNow) && <span className="small">{r.onLeave && <span className="status s-warn">Approved leave</span>} {r.outNow && <span className="status s-info">Out at the gate</span>}</span>}
      </div>
      {canEdit ? (
        <div className="att-marks" role="group" aria-label={`Attendance of ${r.studentName}`}>
          {MARKS.map(([s, letter, tone]) => (
            <button key={s} type="button" title={s} aria-pressed={r.status === s} className={`att-mark t-${tone} ${r.status === s ? 'on' : ''}`} onClick={() => set(r.studentId, { status: r.status === s ? '' : s })}>{letter}</button>
          ))}
        </div>
      ) : <Status value={r.status} />}
      {canEdit && (r.status === 'Absent' || r.remarks) && <input className="att-remark" value={r.remarks} maxLength={300} placeholder="Remark (e.g. reason)" onChange={(e) => set(r.studentId, { remarks: e.target.value })} aria-label="Remarks" />}
    </div>
  );

  return (
    <div className="hostel-page">
      <HostelBanner tone="green" title="Hostel Student Attendance" text="Daily roll call. Tap a letter for each student (tap again to clear), or mark a whole room present in one go. Students on approved leave or out at the gate are filled in for you."
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#dcfce7" /><rect x="16" y="12" width="32" height="42" rx="5" fill="#fff" stroke="#16a34a" strokeWidth="2.5" /><rect x="25" y="8" width="14" height="8" rx="3" fill="#16a34a" />{[24, 33, 42].map((y) => <g key={y}><path d={`M21 ${y}l3 3 5-6`} stroke="#16a34a" strokeWidth="2.5" fill="none" strokeLinecap="round" /><rect x="32" y={y - 1} width="11" height="3" rx="1.5" fill="#bbf7d0" /></g>)}</svg>}>
        <div className="att-progress">
          <div className="att-ring" style={{ '--p': pct }}><b>{pct}%</b><span>marked</span></div>
          <div className="att-counts">
            {MARKS.map(([s, , tone]) => <button key={s} type="button" className={`att-count t-${tone} ${only === s ? 'on' : ''}`} onClick={() => setOnly(only === s ? '' : s)}><b>{count(s)}</b>{s}</button>)}
            <button type="button" className={`att-count t-none ${only === 'none' ? 'on' : ''}`} onClick={() => setOnly(only === 'none' ? '' : 'none')}><b>{count('')}</b>Not marked</button>
          </div>
        </div>
      </HostelBanner>
      <ol className="att-steps">
        <li className={rows ? 'done' : 'now'}><b>1</b> Pick the day and hostel</li>
        <li className={count('') === 0 && all.length ? 'done' : rows ? 'now' : ''}><b>2</b> Tap P / A / L / O for each student</li>
        <li className={!dirty && (savedAt || all.some((r) => r.saved)) ? 'done' :dirty && count('') === 0 ? 'now' : ''}><b>3</b> Save the roll call</li>
      </ol>
      <div className="att-key small"><span><i className="t-ok">P</i> Present</span><span><i className="t-bad">A</i> Absent</span><span><i className="t-warn">L</i> On leave</span><span><i className="t-info">O</i> Out (outing, hospital…)</span></div>
      <div className="page-head">
        <div className="seg">
          <button type="button" onClick={() => step(-1)} aria-label="Previous day">‹</button>
          <DateInput value={date} max={isoDate()} onChange={(e) => changeDate(e.target.value)} />
          <button type="button" onClick={() => step(1)} disabled={date >= isoDate()} aria-label="Next day">›</button>
        </div>
        {date !== isoDate() && <button type="button" className="btn small" onClick={() => changeDate(isoDate())}>Today</button>}
        <div className="bed-legend">
          <button type="button" className={`chip ${hostel === '' ? 'on' : ''}`} onClick={() => setHostel('')}>All hostels</button>
          {hostels.map((h) => <button key={h} type="button" className={`chip ${hostel === h ? 'on' : ''}`} onClick={() => setHostel(h)}>{h}</button>)}
        </div>
        <input className="search" placeholder="Search name, admission no, room…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="page-head">
        <div className="seg" role="group" aria-label="View"><button type="button" className={mode === 'rooms' ? 'on' : ''} onClick={() => pickMode('rooms')}>By room</button><button type="button" className={mode === 'list' ? 'on' : ''} onClick={() => pickMode('list')}>One list</button></div>
        {mode === 'rooms' && <label className="check small"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Hide rooms already marked</label>}
        {canEdit && shown.some((r) => !r.status) && (only || q || hostel) && <button type="button" className="btn small" onClick={() => markMany(shown.map((r) => r.studentId), 'Present')}>Mark these {shown.filter((r) => !r.status).length} present</button>}
        {only && <span className="tile-filter">Showing: <b>{only === 'none' ? 'Not marked' : only}</b> <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all</button></span>}
        <div className="spacer" />
        {canEdit && all.length > 0 && <button type="button" className={`btn ${showBulk ? 'primary' : ''}`} onClick={() => { setShowBulk(!showBulk); if (showBulk) setTicked(new Set()); }} aria-pressed={showBulk}>⚡ Bulk attendance</button>}
      </div>
      {canEdit && showBulk && all.length > 0 && (
        <BulkAttendance noun="student" ticked={ticked.size} total={all.length} statuses={MARKS.map(([s, l, t]) => [s, s, l, t])}
          onTickAll={() => tick(shown.map((r) => r.studentId), true)} onClear={() => setTicked(new Set())} onApply={bulkApply} onRange={bulkRange} />
      )}
      <Flash error={error} />
      {rows && !all.length && <div className="card muted center">No students stayed in a hostel on {fmtDate(date)}.</div>}
      {!rows && <div className="card muted center">Loading…</div>}
      {mode === 'rooms' ? (
        <div className="att-rooms">
          {rooms.map((room) => {
            const n = room.students.filter((s) => s.status).length, total = room.students.length;
            return (
              <section key={room.key} className={`card att-room ${n === total ? 'complete' : ''}`}>
                <header>
                  {canEdit && showBulk && <input type="checkbox" className="bk-box" checked={room.students.every((s) => ticked.has(s.studentId))} onChange={(e) => tick(room.students.map((s) => s.studentId), e.target.checked)} aria-label={`Tick room ${room.roomNo}`} title="Tick the whole room" />}
                  <BlockFloorThumb blockFloor={room.blockFloor} type={room.hostelType} size={38} />
                  <div><b>Room {room.roomNo}</b><span className="muted small">{room.hostelName}</span></div>
                  <span className="att-room-n">{n === total ? '✓ ' : ''}{n}/{total}</span>
                  {canEdit && n < total && <button type="button" className="btn small" onClick={() => markMany(room.students.map((s) => s.studentId), 'Present')}>All present</button>}
                </header>
                <div className="att-room-bar"><i style={{ width: `${(n / total) * 100}%` }} /></div>
                {room.students.map((r) => studentRow(r))}
              </section>
            );
          })}
          {rows && all.length > 0 && !rooms.length && <div className="card muted center">{hideDone ? '✅ Every room is marked.' : 'No students match.'}</div>}
        </div>
      ) : (
        <div className="card att-list">
          {shown.map((r) => studentRow(r, true))}
          {rows && all.length > 0 && !shown.length && <div className="muted center" style={{ padding: 16 }}>No students match.</div>}
        </div>
      )}
      {canEdit && rows && all.length > 0 && (
        <div className={`att-savebar ${dirty ? 'dirty' : ''}`}>
          <span>{dirty ? <><b>{changed}</b> change{changed === 1 ? '' : 's'} not saved yet</> : savedAt ? <>✅ Saved at {savedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</> : all.some((r) => r.saved) ? `✅ Roll call of ${fmtDate(date)} is saved` : 'Roll call not taken yet'} · <b>{count('')}</b> not marked</span>
          <div className="spacer" />
          {dirty && <button type="button" className="btn" onClick={undo}>Undo</button>}
          {count('') > 0 && <button type="button" className="btn" onClick={() => markMany(all.map((r) => r.studentId), 'Present')}>Mark the rest present ({count('')})</button>}
          <button type="button" className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save roll call'}</button>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------------- student hostel leave */
const localPlus = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const span = (a, b) => {
  const mins = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60);
  return d ? `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} h` : ''}` : `${h || 1} h`;
};
const LEAVE_TONE = { Pending: 'amber', Approved: 'green', Rejected: 'red', Cancelled: 'slate' };

function LeaveDrawer({ student, onClose, onDone }) {
  const [f, setF] = useState({ studentId: '', fromDateTime: localPlus(1, 17), toDateTime: localPlus(3, 18), reason: '', goingWith: '', contactNumber: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const quick = [['Weekend', localPlus(((6 - new Date().getDay()) + 7) % 7 || 7, 9), localPlus((((6 - new Date().getDay()) + 7) % 7 || 7) + 1, 18)], ['Tomorrow, 1 day', localPlus(1, 9), localPlus(1, 18)], ['3 days', localPlus(1, 17), localPlus(4, 18)], ['1 week', localPlus(1, 17), localPlus(8, 18)]];
  const ok = f.fromDateTime && f.toDateTime && f.toDateTime > f.fromDateTime;
  async function submit(e) {
    e.preventDefault();
    if (!student && !f.studentId) { setError('Choose the student.'); return; }
    if (!ok) { setError('The return must be after the start.'); return; }
    if (f.reason.trim().length < 3) { setError('Enter the reason.'); return; }
    setBusy(true); setError('');
    try { const { data } = await api.post('/hostel-ops/leave', { ...f, studentId: f.studentId ? Number(f.studentId) : null }); saved(data.message); onDone(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Hostel" title={student ? 'Apply for hostel leave' : 'New hostel leave request'} onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Send for approval</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        {!student && <StayPicker value={f.studentId} onChange={(v) => setF({ ...f, studentId: v })} />}
        <div className="wide"><div className="lbl">Quick choice</div>
          <div className="bed-legend">{quick.map(([l, a, b]) => <button key={l} type="button" className={`chip ${f.fromDateTime === a && f.toDateTime === b ? 'on' : ''}`} onClick={() => setF({ ...f, fromDateTime: a, toDateTime: b })}>{l}</button>)}</div>
        </div>
        <label><span><CalendarIcon /> <ClockSmall /> Leaving <span className="req">*</span></span><input type="datetime-local" value={f.fromDateTime} onChange={set('fromDateTime')} /></label>
        <label><span><CalendarIcon /> <ClockSmall /> Returning <span className="req">*</span></span><input type="datetime-local" value={f.toDateTime} min={f.fromDateTime} onChange={set('toDateTime')} /></label>
        <div className="wide lv-preview">
          {ok ? <><span className="lv-node"><b>{date10(f.fromDateTime)}</b><small>{time12(f.fromDateTime)}</small></span><span className="lv-line"><em>{span(f.fromDateTime, f.toDateTime)}</em></span><span className="lv-node"><b>{date10(f.toDateTime)}</b><small>{time12(f.toDateTime)}</small></span></>
            : <span className="muted small">Choose when the student leaves and comes back.</span>}
        </div>
        <label className="wide">Reason <span className="req">*</span><textarea rows={2} maxLength={500} value={f.reason} onChange={set('reason')} placeholder="e.g. family function at home" /></label>
        <label>Going with (parent / guardian)<input maxLength={100} value={f.goingWith} onChange={set('goingWith')} /></label>
        <label>Contact number<input maxLength={15} inputMode="tel" value={f.contactNumber} onChange={set('contactNumber')} /></label>
      </div>
    </Drawer>
  );
}

function LeaveCard({ r, student, canEdit, onAct }) {
  const tone = LEAVE_TONE[r.status] ?? 'slate';
  return (
    <article className={`lv-card t-${tone}`}>
      <span className="lv-ribbon">{r.status}</span>
      <header>
        {!student ? <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={46} /> : null}
        <div className="lv-who">
          {!student && <b>{r.studentName}</b>}
          <span className="muted small">{student ? 'Your leave' : `${r.admissionNo} · ${r.classSectionName ?? ''}`}</span>
          <span className="muted small">{r.hostelName}{r.roomNo ? ` · Room ${r.roomNo}` : ''}{r.raisedBy === 'Student' && !student ? ' · applied by the student' : ''}</span>
        </div>
      </header>
      <div className="lv-time">
        <span className="lv-node"><small>Leaving</small><b><CalendarIcon /> {date10(r.fromDateTime)}</b><span><ClockSmall /> {time12(r.fromDateTime)}</span></span>
        <span className="lv-line"><em>{span(r.fromDateTime, r.toDateTime)}</em></span>
        <span className="lv-node"><small>Returning</small><b><CalendarIcon /> {date10(r.toDateTime)}</b><span><ClockSmall /> {time12(r.toDateTime)}</span></span>
      </div>
      <p className="lv-reason">{r.reason}</p>
      <div className="lv-meta">
        {r.goingWith && <span>👪 With <b>{r.goingWith}</b></span>}
        {r.contactNumber && <span>📞 {r.contactNumber}</span>}
        {r.gateStatus && <span className={`lv-gate ${r.gateStatus === 'Out' ? 'out' : ''}`}>{r.gateStatus === 'Out' ? '🚶 Out of the hostel now' : '🏠 Returned'}</span>}
      </div>
      {(r.decidedByName || r.decisionRemarks) && <div className="lv-decision">{r.status} by <b>{r.decidedByName ?? '—'}</b>{r.decidedDateTime && <> · {date10(r.decidedDateTime)} {time12(r.decidedDateTime)}</>}{r.decisionRemarks && <div>“{r.decisionRemarks}”</div>}</div>}
      {r.status === 'Pending' && (
        <footer>
          {!student && canEdit && <><button type="button" className="btn primary" onClick={() => onAct(r, 'Approve')}>✓ Approve</button><button type="button" className="btn danger" onClick={() => onAct(r, 'Reject')}>✕ Reject</button></>}
          {(student || canEdit) && <button type="button" className="btn" onClick={() => onAct(r, 'Cancel')}>Cancel</button>}
        </footer>
      )}
    </article>
  );
}

export function StudentHostelLeave({ rights }) {
  const [status, setStatus] = useState('Pending');
  const [data, setData] = useState(null);
  const [all, setAll] = useState([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const load = useCallback(() => {
    api.get('/hostel-ops/leave', { params: status ? { status } : {} }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData({ rows: [] }); });
    api.get('/hostel-ops/leave').then((r) => setAll(r.data.rows)).catch(() => {});
  }, [status]);
  useEffect(() => { load(); }, [load]);
  const student = data?.student;
  async function act(r, action) {
    let remarks = '';
    if (action === 'Reject') { remarks = await ask({ title: `Reject ${r.studentName}'s leave?`, placeholder: 'Reason for rejecting', confirmText: 'Reject', danger: true }); if (!remarks) return; }
    else if (!(await confirm({ title: `${action} this leave?`, text: `${r.studentName}: ${date10(r.fromDateTime)} ${time12(r.fromDateTime)} – ${date10(r.toDateTime)} ${time12(r.toDateTime)}`, confirmText: action, icon: 'question' }))) return;
    try { const { data: x } = await api.post(`/hostel-ops/leave/${r.studentLeaveId}/decision`, { action, remarks }); saved(x.message); load(); } catch (e) { setError(errorText(e)); }
  }
  const n = (s) => all.filter((r) => r.status === s).length;
  const rows = (data?.rows ?? []).filter((r) => !q || `${r.studentName} ${r.admissionNo} ${r.reason} ${r.roomNo}`.toLowerCase().includes(q.toLowerCase()));
  const away = all.filter((r) => r.gateStatus === 'Out').length;
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Student Hostel Leave" text={student ? 'Ask for leave from the hostel and follow its approval.' : 'Leave requests of hostel students: approve or reject, then record the exit at the gate.'}
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#fef3c7" /><rect x="16" y="22" width="32" height="26" rx="5" fill="#d97706" /><path d="M25 22v-5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5" fill="none" stroke="#b45309" strokeWidth="3" /><path d="M16 32h32" stroke="#fde68a" strokeWidth="2.5" /><circle cx="22" cy="51" r="3" fill="#92400e" /><circle cx="42" cy="51" r="3" fill="#92400e" /></svg>}>
        <div className="hb-stats"><span><b>{n('Pending')}</b> waiting</span><span><b>{n('Approved')}</b> approved</span>{!student && <span><b>{away}</b> away now</span>}</div>
        {rights?.canAdd && (!student || data?.stay) && <button type="button" className="btn primary" onClick={() => setAdding(true)}>+ {student ? 'Apply for leave' : 'New leave request'}</button>}
      </HostelBanner>
      {student && data && !data.stay && <div className="card muted">You are not staying in a hostel.</div>}
      <div className="page-head">
        <Chips values={[['Pending', `Waiting (${n('Pending')})`], ['Approved', `Approved (${n('Approved')})`], ['Rejected', `Rejected (${n('Rejected')})`], ['Cancelled', `Cancelled (${n('Cancelled')})`], ['', `All (${all.length})`]]} value={status} onChange={setStatus} />
        {!student && <input className="search" placeholder="Search student, reason, room…" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      <Flash error={error} />
      <div className="lv-grid">{rows.map((r) => <LeaveCard key={r.studentLeaveId} r={r} student={student} canEdit={rights?.canEdit} onAct={act} />)}</div>
      {data && !rows.length && <div className="card muted center empty-state">🧳 No {status ? status.toLowerCase() : ''} leave requests.</div>}
      {!data && <div className="card muted center">Loading…</div>}
      {adding && <LeaveDrawer student={student ? data.stay : null} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ gate register */
const PURPOSE = { Leave: ['🧳', '#d97706'], Outing: ['🛍️', '#2563eb'], Hospital: ['🏥', '#dc2626'], Home: ['🏠', '#16a34a'], Other: ['📍', '#64748b'] };
const until = (v, now) => {
  if (!v) return null;
  const mins = Math.round((new Date(v) - now) / 60000);
  const fmt = (m) => { const a = Math.abs(m); return a < 60 ? `${a} min` : a < 1440 ? `${Math.floor(a / 60)} h ${a % 60} min` : `${Math.floor(a / 1440)} day${Math.floor(a / 1440) === 1 ? '' : 's'}`; };
  return mins >= 0 ? { late: false, text: `back in ${fmt(mins)}` } : { late: true, text: `overdue by ${fmt(mins)}` };
};

function GateOutDrawer({ approved, onClose, onDone }) {
  const [f, setF] = useState({ studentId: '', purpose: 'Outing', outTime: nowLocal(), expectedReturn: '', studentLeaveId: '', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const leaves = approved.filter((l) => String(l.studentId) === f.studentId && !l.movementId);
  async function submit(e) {
    e.preventDefault();
    if (!f.studentId) { setError('Choose the student.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hostel-ops/gate/out', { studentId: Number(f.studentId), purpose: f.purpose, outTime: f.outTime || null, expectedReturn: f.expectedReturn || null, studentLeaveId: f.studentLeaveId ? Number(f.studentLeaveId) : null, remarks: f.remarks });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Hostel gate" title="Student check-out" onClose={onClose} onSubmit={submit} wide
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Record check-out</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <StayPicker value={f.studentId} onChange={(v) => setF({ ...f, studentId: v, studentLeaveId: '', purpose: approved.some((l) => String(l.studentId) === v && !l.movementId) ? 'Leave' : f.purpose })} />
        <div className="wide"><div className="lbl">Going out for</div>
          <div className="gt-purposes">{Object.entries(PURPOSE).map(([p, [ico, col]]) => (
            <button key={p} type="button" className={`gt-purpose ${f.purpose === p ? 'on' : ''}`} style={{ '--pc': col }} onClick={() => setF({ ...f, purpose: p })} aria-pressed={f.purpose === p}><span aria-hidden="true">{ico}</span>{p}</button>
          ))}</div>
        </div>
        {f.purpose === 'Leave' && (
          <label className="wide">Approved leave
            <select value={f.studentLeaveId} onChange={set('studentLeaveId')}>
              <option value="">{leaves.length ? 'The current one' : 'No approved leave for this student'}</option>
              {leaves.map((l) => <option key={l.studentLeaveId} value={l.studentLeaveId}>{date10(l.fromDateTime)} {time12(l.fromDateTime)} – {date10(l.toDateTime)} {time12(l.toDateTime)} · {l.reason}</option>)}
            </select>
          </label>
        )}
        <label><span><CalendarIcon /> <ClockSmall /> Out time</span><input type="datetime-local" value={f.outTime} max={nowLocal()} onChange={set('outTime')} /></label>
        {f.purpose !== 'Leave' && <label><span><CalendarIcon /> <ClockSmall /> Expected back</span><input type="datetime-local" value={f.expectedReturn} min={f.outTime} onChange={set('expectedReturn')} /></label>}
        <label className="wide">Remarks<input maxLength={300} value={f.remarks} onChange={set('remarks')} placeholder="e.g. taken by the warden, going to the bank" /></label>
      </div>
    </Drawer>
  );
}

/**
 * Quick gate desk: type 3 letters of the name or the roll / admission number, pick the student, press Check-Out or
 * Check-In. The student's photo, name, roll number, status and the date and time are shown as soon as it is recorded.
 */
function QuickGate({ openRows, approved, canOut, canIn, onDone }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [purpose, setPurpose] = useState('Outing');
  const [back, setBack] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [cursor, setCursor] = useState(0);
  useEffect(() => { api.get('/hostel-ops/stay-students').then((r) => setList(r.data)).catch(() => setList([])); }, []);
  const outOf = useMemo(() => new Map(openRows.map((r) => [r.studentId, r])), [openRows]);
  const term = q.trim().toLowerCase();
  const matches = term.length < 3 ? [] : (list ?? []).filter((s) => `${s.name} ${s.rollNo ?? ''} ${s.admissionNo ?? ''}`.toLowerCase().includes(term)).slice(0, 8);
  const out = pick ? outOf.get(pick.studentId) : null;
  const hasLeave = pick && approved.some((l) => l.studentId === pick.studentId && !l.movementId);
  function choose(s) {
    setPick(s); setQ(''); setError(''); setDone(null); setBack('');
    setPurpose(approved.some((l) => l.studentId === s.studentId && !l.movementId) ? 'Leave' : 'Outing');
  }
  async function act(kind) {
    if (!pick) return;
    setBusy(true); setError('');
    try {
      const when = new Date();
      if (kind === 'out') {
        const { data } = await api.post('/hostel-ops/gate/out', { studentId: pick.studentId, purpose, outTime: null, expectedReturn: purpose === 'Leave' ? null : (back || null), studentLeaveId: null, remarks: '' });
        saved(data.message);
      } else {
        const { data } = await api.post(`/hostel-ops/gate/${out.movementId}/in`, {});
        saved(data.message);
      }
      setDone({ ...pick, kind, at: when, purpose: kind === 'out' ? purpose : out.purpose, since: kind === 'in' ? out.outTime : null });
      setPick(null); onDone();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const show = done ?? pick;
  return (
    <section className="card gq">
      <div className="gq-search">
        <label htmlFor="gq-q"><b>🔎 Find the student</b> <span className="muted small">Type at least 3 letters of the name, or the roll / admission number</span></label>
        <input id="gq-q" autoComplete="off" value={q} placeholder={list ? 'e.g. Arj, 12, ADM00…' : 'Loading hostel students…'} disabled={!list}
          onChange={(e) => { setQ(e.target.value); setCursor(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, matches.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            if (e.key === 'Enter' && matches[cursor]) { e.preventDefault(); choose(matches[cursor]); }
          }} />
        {term.length > 0 && term.length < 3 && <div className="muted small gq-hint">Keep typing… ({3 - term.length} more)</div>}
        {term.length >= 3 && (
          <ul className="gq-results" role="listbox">
            {matches.map((s, i) => {
              const o = outOf.get(s.studentId);
              return (
                <li key={s.studentId}>
                  <button type="button" role="option" aria-selected={i === cursor} className={i === cursor ? 'on' : ''} onClick={() => choose(s)} onMouseEnter={() => setCursor(i)}>
                    <StudentAvatar id={s.studentId} name={s.name} gender={s.gender} photoPath={s.photoPath} size={36} />
                    <span className="gq-who"><b>{s.name}</b><span className="muted small">Roll {s.rollNo ?? '—'} · {s.admissionNo} · {s.classSection}</span></span>
                    <span className={`gq-st ${o ? 'out' : 'in'}`}>{o ? `Out · ${o.purpose}` : 'Inside'}</span>
                  </button>
                </li>
              );
            })}
            {!matches.length && <li className="muted small gq-none">No hostel student matches “{q.trim()}”.</li>}
          </ul>
        )}
      </div>
      <div className={`gq-card ${done ? `done ${done.kind}` : pick ? (out ? 'is-out' : 'is-in') : 'empty'}`}>
        {!show ? (
          <div className="gq-empty"><span aria-hidden="true">🏠</span><b>Search and choose a student</b><span className="muted small">Their photo, details and the Check-In / Check-Out buttons appear here.</span></div>
        ) : (
          <>
            <div className="gq-top">
              <StudentAvatar id={show.studentId} name={show.name} gender={show.gender} photoPath={show.photoPath} size={92} />
              <div className="gq-info">
                <b className="gq-name">{show.name}</b>
                <span>Roll No <b>{show.rollNo ?? '—'}</b> · Adm {show.admissionNo}</span>
                <span className="muted small">{show.classSection} · {show.hostelName}{show.roomNo ? ` · Room ${show.roomNo}` : ''}{show.bedNo ? ` · Bed ${show.bedNo}` : ''}</span>
              </div>
            </div>
            {done ? (
              <div className="gq-receipt">
                <span className="gq-big">{done.kind === 'out' ? '↗ Checked out' : '↙ Checked in'}</span>
                <div className="gq-when"><span><small>Date</small><b>{fmtDate(isoDate(done.at))}</b></span><span><small>Time</small><b>{done.at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</b></span><span><small>{done.kind === 'out' ? 'Going for' : 'Was out for'}</small><b>{done.purpose}</b></span>
                  {done.since && <span><small>Went out</small><b>{date10(done.since)} {time12(done.since)}</b></span>}</div>
                <button type="button" className="btn" onClick={() => { setDone(null); document.getElementById('gq-q')?.focus(); }}>Next student</button>
              </div>
            ) : (
              <>
                <div className={`gq-now ${out ? 'out' : 'in'}`}>{out ? <>Now: <b>Out of the hostel</b> since {date10(out.outTime)} {time12(out.outTime)} ({out.purpose})</> : <>Now: <b>Inside the hostel</b>{hasLeave ? ' · has approved leave' : ''}</>}</div>
                {!out && canOut && (
                  <div className="gq-purpose">
                    <div className="gt-purposes">{Object.entries(PURPOSE).map(([pp, [ico, col]]) => (
                      <button key={pp} type="button" className={`gt-purpose ${purpose === pp ? 'on' : ''}`} style={{ '--pc': col }} onClick={() => setPurpose(pp)} aria-pressed={purpose === pp}><span aria-hidden="true">{ico}</span>{pp}</button>
                    ))}</div>
                    {purpose !== 'Leave' && <label className="gq-back"><span><CalendarIcon /> <ClockSmall /> Expected back (optional)</span><input type="datetime-local" value={back} min={nowLocal()} onChange={(e) => setBack(e.target.value)} /></label>}
                  </div>
                )}
                <Flash error={error} />
                <div className="gq-btns">
                  <button type="button" className="btn gq-out" disabled={busy || !!out || !canOut} onClick={() => act('out')}>↗ Check-Out</button>
                  <button type="button" className="btn gq-in" disabled={busy || !out || !canIn} onClick={() => act('in')}>↙ Check-In</button>
                  <button type="button" className="btn small" onClick={() => setPick(null)}>Clear</button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function HostelGate({ rights }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState('');
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const load = useCallback(() => api.get('/hostel-ops/gate', { params: { from: daysAgo(30), to: isoDate() } }).then((r) => setData(r.data)).catch((e) => { setError(errorText(e)); setData({ rows: [], approvedLeave: [] }); }), []);
  useEffect(() => { load(); }, [load]);
  async function checkIn(r) {
    if (!(await confirm({ title: `${r.studentName} is back?`, text: `Out since ${date10(r.outTime)} ${time12(r.outTime)} (${r.purpose}). The check-in time is now.`, confirmText: 'Record check-in', icon: 'question' }))) return;
    try { const { data: x } = await api.post(`/hostel-ops/gate/${r.movementId}/in`, {}); saved(x.message); load(); } catch (e) { setError(errorText(e)); }
  }
  const rows = data?.rows ?? [];
  const out = rows.filter((r) => !r.inTime).sort((a, b) => (a.gateStatus === 'Overdue' ? -1 : 0) - (b.gateStatus === 'Overdue' ? -1 : 0));
  const today = isoDate();
  const todayMoves = rows.flatMap((r) => [
    String(r.outTime).slice(0, 10) === today && { t: r.outTime, kind: 'out', r },
    r.inTime && String(r.inTime).slice(0, 10) === today && { t: r.inTime, kind: 'in', r },
  ]).filter(Boolean).sort((a, b) => new Date(b.t) - new Date(a.t));
  const history = rows.filter((r) => r.inTime && (!q || `${r.studentName} ${r.admissionNo} ${r.purpose}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Hostel Check-in / Check-out" text="Students going out of the hostel and coming back. Overdue students are listed first."
        art={<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#dbeafe" /><path d="M12 52V22l20-10 20 10v30" fill="#fff" stroke="#2563eb" strokeWidth="2.5" /><rect x="24" y="30" width="16" height="22" rx="2" fill="#2563eb" /><circle cx="36" cy="42" r="1.6" fill="#fff" /><path d="M46 40h10M52 36l4 4-4 4" stroke="#16a34a" strokeWidth="2.5" fill="none" strokeLinecap="round" /></svg>}>
        <div className="hb-stats"><span><b>{out.length}</b> out now</span><span className="hb-bad"><b>{out.filter((r) => r.gateStatus === 'Overdue').length}</b> overdue</span><span><b>{todayMoves.filter((m) => m.kind === 'in').length}</b> back today</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setAdding(true)}>+ Check-out</button>}
      </HostelBanner>
      <Flash error={error} />
      <QuickGate openRows={out} approved={data?.approvedLeave ?? []} canOut={!!rights?.canAdd} canIn={!!rights?.canEdit} onDone={load} />
      <div className="gt-layout">
        <section>
          <h3 className="hdash-h">Out of the hostel now</h3>
          <div className="gt-grid">
            {out.map((r) => {
              const [ico, col] = PURPOSE[r.purpose] ?? PURPOSE.Other;
              const u = until(r.expectedReturn, now);
              return (
                <article key={r.movementId} className={`gt-card ${r.gateStatus === 'Overdue' ? 'late' : ''}`} style={{ '--pc': col }}>
                  <header>
                    <StudentAvatar id={r.studentId} name={r.studentName} gender={r.gender} photoPath={r.photoPath} size={44} />
                    <div><b>{r.studentName}</b><span className="muted small">{r.classSectionName} · {r.hostelName}{r.roomNo ? ` · Room ${r.roomNo}` : ''}</span></div>
                    <span className="gt-purpose-badge"><span aria-hidden="true">{ico}</span>{r.purpose}</span>
                  </header>
                  <div className="gt-times">
                    <span><small>Went out</small><b><CalendarIcon /> {date10(r.outTime)}</b><span><ClockSmall /> {time12(r.outTime)}</span></span>
                    <span><small>Expected back</small>{r.expectedReturn ? <><b><CalendarIcon /> {date10(r.expectedReturn)}</b><span><ClockSmall /> {time12(r.expectedReturn)}</span></> : <b>Not given</b>}</span>
                  </div>
                  {u && <div className={`gt-count ${u.late ? 'late' : ''}`}>{u.late ? '⚠ ' : '⏳ '}{u.text}</div>}
                  {r.remarks && <p className="muted small">{r.remarks}</p>}
                  {rights?.canEdit && <button type="button" className="btn primary" onClick={() => checkIn(r)}>✓ Check in now</button>}
                </article>
              );
            })}
            {data && !out.length && <div className="card muted center empty-state">🏠 Every hostel student is inside.</div>}
          </div>
        </section>
        <aside className="card gt-today">
          <h4>Today at the gate</h4>
          {todayMoves.length ? (
            <ol className="gt-timeline">
              {todayMoves.map((m) => (
                <li key={`${m.kind}${m.r.movementId}`} className={m.kind}>
                  <span className="gt-dot" aria-hidden="true">{m.kind === 'out' ? '↗' : '↙'}</span>
                  <div><b>{time12(m.t)}</b> {m.r.studentName}<div className="muted small">{m.kind === 'out' ? `went out · ${m.r.purpose}` : 'came back'}</div></div>
                </li>
              ))}
            </ol>
          ) : <p className="muted small">No movement yet today.</p>}
        </aside>
      </div>
      <div className="page-head"><h3 className="hdash-h" style={{ margin: 0 }}>Returned (last 30 days)</h3><input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Student</th><th>Purpose</th><th>Out</th><th>Back</th><th>Away for</th><th>Recorded by</th></tr></thead>
          <tbody>
            {history.map((r) => (
              <tr key={r.movementId}>
                <td><b>{r.studentName}</b><div className="muted small">{r.admissionNo} · {r.hostelName}</div></td>
                <td><span className="gt-purpose-badge" style={{ '--pc': (PURPOSE[r.purpose] ?? PURPOSE.Other)[1] }}><span aria-hidden="true">{(PURPOSE[r.purpose] ?? PURPOSE.Other)[0]}</span>{r.purpose}</span></td>
                <td><DateTimeChip value={r.outTime} /></td>
                <td><DateTimeChip value={r.inTime} /></td>
                <td>{span(r.outTime, r.inTime)}</td>
                <td className="muted small">{r.outByName}{r.inByName && r.inByName !== r.outByName ? ` / ${r.inByName}` : ''}</td>
              </tr>
            ))}
            {data && !history.length && <tr><td colSpan={6} className="muted center">No returns recorded.</td></tr>}
          </tbody>
        </table>
      </div>
      {adding && <GateOutDrawer approved={data?.approvedLeave ?? []} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- report charts */
const OCC_SERIES = [{ key: 'occupied', label: 'Occupied', color: '--hc-occ' }, { key: 'free', label: 'Free', color: '--hc-free' }, { key: 'maintenance', label: 'Maintenance', color: '--hc-maint' }];
const ROLL_SERIES = [{ key: 'present', label: 'Present', color: '--hc-present' }, { key: 'leave', label: 'Leave', color: '--hc-leave' }, { key: 'out', label: 'Out', color: '--hc-half' }, { key: 'absent', label: 'Absent', color: '--hc-absent' }];
const STAFF_SERIES = [{ key: 'present', label: 'Present', color: '--hc-present' }, { key: 'halfDay', label: 'Half day', color: '--hc-half' }, { key: 'leave', label: 'Leave', color: '--hc-leave' }, { key: 'onDuty', label: 'On duty', color: '--hc-duty' }, { key: 'absent', label: 'Absent', color: '--hc-absent' }];
const dd = (iso) => new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const countBy = (rows, key) => Object.entries(rows.reduce((m, r) => { const k = r[key] ?? '—'; m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);

function ReportOverview({ range }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setD(null); setError('');
    const get = (t) => api.get(`/hostel-ops/reports/${t}`, { params: range }).then((r) => r.data);
    Promise.all(['occupancy', 'maintenance', 'visitors', 'gate', 'student-leave', 'student-attendance-daily', 'staff-attendance-daily', 'allocations'].map(get))
      .then(([occupancy, maintenance, visitors, gate, leave, roll, staff, allocations]) => setD({ occupancy, maintenance, visitors, gate, leave, roll, staff, allocations }))
      .catch((e) => setError(errorText(e)));
  }, [range]);
  if (error) return <Flash error={error} />;
  if (!d) return <div className="card muted center">Loading charts…</div>;

  const hostels = [...new Set(d.occupancy.map((r) => r.hostelName))];
  const occ = hostels.map((h) => {
    const rs = d.occupancy.filter((r) => r.hostelName === h);
    const maint = rs.filter((r) => r.roomStatus === 'Maintenance').reduce((a, r) => a + Number(r.capacity), 0);
    const occupied = rs.reduce((a, r) => a + Number(r.occupiedBeds), 0);
    return { label: h, values: { occupied, maintenance: maint, free: rs.reduce((a, r) => a + Number(r.capacity), 0) - occupied - maint } };
  });
  const beds = occ.reduce((a, o) => a + o.values.occupied + o.values.free + o.values.maintenance, 0);
  const occupied = occ.reduce((a, o) => a + o.values.occupied, 0);
  const rollMarked = d.roll.filter((r) => Number(r.marked));
  const rollRate = rollMarked.length ? Math.round(rollMarked.reduce((a, r) => a + Number(r.present) / Number(r.marked), 0) / rollMarked.length * 100) : null;
  const open = d.maintenance.filter((m) => ['Pending', 'In Progress'].includes(m.status)).length;
  const done = d.maintenance.filter((m) => m.status === 'Completed');
  const days = d.roll.map((r) => r.attendanceDate);
  const visitsByDay = days.map((day) => ({ label: dd(day), title: fmtDate(day), values: { visits: d.visitors.filter((v) => String(v.checkInTime).slice(0, 10) === day).length } }));
  const tiles = [
    ['Bed occupancy', beds ? `${Math.round((occupied / beds) * 100)}%` : '—', `${occupied} of ${beds} beds`, '--hc-occ'],
    ['Roll call present', rollRate == null ? '—' : `${rollRate}%`, `${rollMarked.length} days marked`, '--hc-present'],
    ['Maintenance requests', d.maintenance.length, `${open} open · ${done.length} completed`, '--hc-leave'],
    ['Visitors', d.visitors.length, `${d.visitors.filter((v) => !v.checkOutTime).length} inside now`, '--hc-half'],
    ['Gate exits', d.gate.length, `${d.gate.filter((g) => g.gateStatus === 'Overdue').length} overdue`, '--hc-duty'],
    ['New allocations', d.allocations.filter((a) => a.checkInDate >= range.from && a.checkInDate <= range.to).length, 'check-ins in these dates', '--hc-free'],
  ];
  return (
    <>
      <div className="hc-tiles">
        {tiles.map(([l, v, s, c]) => <div key={l} className="hc-tile" style={{ '--t': `var(${c})` }}><b>{v}</b><span>{l}</span><small>{s}</small></div>)}
      </div>
      <div className="hc-grid2">
        <ChartCard title="Bed occupancy by hostel" note="Today. Hover for the numbers.">
          <StackedBarChart series={OCC_SERIES} data={occ} height={230} />
        </ChartCard>
        <ChartCard title="Student roll call — % present" note="Present out of the students marked each day.">
          <TrendLine label="Present" points={d.roll.map((r) => ({ label: dd(r.attendanceDate), title: fmtDate(r.attendanceDate), value: Number(r.marked) ? Math.round((Number(r.present) / Number(r.marked)) * 100) : null }))} />
        </ChartCard>
        <ChartCard wide title="Student roll call per day">
          <StackedBarChart series={ROLL_SERIES} data={d.roll.map((r) => ({ label: dd(r.attendanceDate), title: `${fmtDate(r.attendanceDate)} · ${r.staying} staying`, values: r }))} />
        </ChartCard>
        <ChartCard wide title="Hostel staff attendance per day">
          <StackedBarChart series={STAFF_SERIES} data={d.staff.map((r) => ({ label: dd(r.attendanceDate), title: fmtDate(r.attendanceDate), values: r }))} />
        </ChartCard>
        <ChartCard title="Maintenance by category">
          <HBarChart color="--hc-leave" rows={countBy(d.maintenance, 'category').map(([k, v]) => ({ label: k, value: v, icon: <CategoryArt category={k} size={22} /> }))} emptyText="No requests in these dates." />
        </ChartCard>
        <ChartCard title="Maintenance by status">
          <HBarChart rows={['Pending', 'In Progress', 'Completed', 'Rejected'].map((s) => ({ label: s, value: d.maintenance.filter((m) => m.status === s).length, color: { Pending: '--hc-leave', 'In Progress': '--hc-half', Completed: '--hc-present', Rejected: '--hc-absent' }[s] }))} emptyText="No requests in these dates." />
        </ChartCard>
        <ChartCard title="Visitors per day">
          <StackedBarChart series={[{ key: 'visits', label: 'Visitors', color: '--hc-half' }]} data={visitsByDay} height={200} emptyText="No visitors in these dates." />
        </ChartCard>
        <ChartCard title="Gate exits by purpose">
          <HBarChart color="--hc-duty" rows={countBy(d.gate, 'purpose').map(([k, v]) => ({ label: k, value: v }))} emptyText="No gate records in these dates." />
        </ChartCard>
        <ChartCard title="Student leave by status">
          <HBarChart rows={['Pending', 'Approved', 'Rejected', 'Cancelled'].map((s) => ({ label: s, value: d.leave.filter((l) => l.status === s).length, color: { Pending: '--hc-leave', Approved: '--hc-present', Rejected: '--hc-absent', Cancelled: '--hc-muted' }[s] }))} emptyText="No leave in these dates." />
        </ChartCard>
        <ChartCard title="Visitors by relationship">
          <HBarChart color="--hc-half" rows={countBy(d.visitors, 'relationship').map(([k, v]) => ({ label: k, value: v }))} emptyText="No visitors in these dates." />
        </ChartCard>
      </div>
    </>
  );
}

/* --------------------------------------------------------------------------------------------- reports */
const REPORTS = {
  occupancy: ['Room occupancy', [['Hostel', (r) => r.hostelName], ['Block / floor', (r) => r.blockFloor ?? ''], ['Room', (r) => r.roomNo], ['Room type', (r) => r.roomTypeName], ['Beds', (r) => r.capacity], ['Occupied', (r) => r.occupiedBeds], ['Free', (r) => r.freeBeds], ['Status', (r) => r.roomStatus]]],
  allocations: ['Student allocation', [['Student', (r) => r.studentName], ['Admission No', (r) => r.admissionNo], ['Class', (r) => r.classSectionName ?? ''], ['Hostel', (r) => r.hostelName], ['Room', (r) => r.roomNo], ['Bed', (r) => r.bedNo], ['Room type', (r) => r.roomTypeName], ['Check-in', (r) => r.checkInDate], ['Check-out', (r) => r.checkOutDate ?? ''], ['Status', (r) => r.status]]],
  visitors: ['Visitor log', [['Visitor ID', (r) => `V${r.visitorId}`], ['Visitor', (r) => r.visitorName], ['Relationship', (r) => r.relationship], ['Student', (r) => r.studentName], ['Hostel', (r) => r.hostelName], ['Check-in', (r) => fmtDateTime(r.checkInTime)], ['Check-out', (r) => (r.checkOutTime ? fmtDateTime(r.checkOutTime) : '')], ['ID proof', (r) => (r.idProofType === 'None' ? '' : `${r.idProofType} ${r.idProofMasked ?? ''}`)], ['Status', (r) => r.visitorStatus]]],
  'staff-attendance': ['Staff attendance', [['Name', (r) => r.wardenName], ['Employee ID', (r) => r.employeeId], ['Role', (r) => r.staffRole], ['Hostel', (r) => r.hostelName], ['Present', (r) => r.present], ['Half day', (r) => r.halfDay], ['Absent', (r) => r.absent], ['Leave', (r) => r.leave], ['On duty', (r) => r.onDuty], ['Days marked', (r) => r.markedDays]]],
  maintenance: ['Maintenance', [['Request', (r) => `#${r.requestId}`], ['Date', (r) => fmtDateTime(r.requestDate)], ['Hostel', (r) => r.hostelName], ['Room', (r) => r.roomNo ?? ''], ['Category', (r) => r.category], ['Description', (r) => r.description], ['Student', (r) => r.studentName ?? ''], ['Assigned', (r) => r.assignedStaffName ?? ''], ['Status', (r) => r.status], ['Completed', (r) => (r.completedDateTime ? fmtDateTime(r.completedDateTime) : '')]]],
  gate: ['Check-in / check-out', [['Student', (r) => r.studentName], ['Hostel', (r) => r.hostelName], ['Purpose', (r) => r.purpose], ['Out', (r) => fmtDateTime(r.outTime)], ['Expected back', (r) => (r.expectedReturn ? fmtDateTime(r.expectedReturn) : '')], ['Back', (r) => (r.inTime ? fmtDateTime(r.inTime) : '')], ['Status', (r) => r.gateStatus]]],
  'student-leave': ['Student hostel leave', [['Student', (r) => r.studentName], ['Hostel', (r) => r.hostelName], ['Leaving', (r) => fmtDateTime(r.fromDateTime)], ['Returning', (r) => fmtDateTime(r.toDateTime)], ['Reason', (r) => r.reason], ['Status', (r) => r.status], ['Decided by', (r) => r.decidedByName ?? '']]],
};

export function HostelReports() {
  const [type, setType] = useState('overview');
  const [range, setRange] = useState({ from: daysAgo(30), to: isoDate() });
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    setRows(null); setError('');
    if (type === 'overview') return;
    api.get(`/hostel-ops/reports/${type}`, { params: range }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [type, range]);
  const [title, cols] = REPORTS[type] ?? REPORTS.occupancy;
  const columns = useMemo(() => cols.map(([label, text], i) => ({ key: `c${i}`, label, text: (r) => { const v = text(r); return v == null ? '' : String(v); }, filter: ['Hostel', 'Status', 'Room type', 'Category', 'Role', 'Purpose', 'Relationship'].includes(label) ? 'select' : 'text' })), [cols]);
  const grid = useGrid(rows ?? [], columns, { search, id: `hostel-report-${type}`, title: `Hostel report: ${title}`, pageSize: 25 });
  return (
    <div className="hostel-page">
      <div className="page-head">
        <Chips values={[['overview', 'Charts overview'], ...Object.entries(REPORTS).map(([k, [t]]) => [k, t])]} value={type} onChange={setType} />
      </div>
      <div className="page-head">
        {!['occupancy'].includes(type) && <>
          <label className="hostel-filter">From <DateInput value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label className="hostel-filter">To <DateInput value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        </>}
        {type !== 'overview' && <><input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="muted small">Use Excel / PDF above the table to export.</span></>}
      </div>
      {type === 'overview' ? <ReportOverview range={range} /> : <>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => JSON.stringify(r).slice(0, 120) + (r.allocationId ?? r.visitorId ?? r.requestId ?? r.movementId ?? r.studentLeaveId ?? r.wardenId ?? r.hostelRoomId)} loading={!rows} total={rows?.length ?? 0} empty="No records for these dates." />
      </>}
    </div>
  );
}
