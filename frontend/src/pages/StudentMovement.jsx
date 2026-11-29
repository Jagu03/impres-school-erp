import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, confirm, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import { GridTable, TypeBadge, useGrid } from '../components/ui.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { fmtDate, isoDate } from '../format.js';

const HISTORY_COLUMNS = [
  { key: 'changeDate', label: 'Date', text: (h) => h.changeDate, className: 'nowrap' },
  { key: 'studentName', label: 'Student', text: (h) => `${h.studentName} (${h.admissionNo})`,
    cell: (h) => <>{h.studentName}<div className="muted small">{h.admissionNo}</div></> },
  { key: 'changeType', label: 'Change', text: (h) => h.changeType, filter: 'select', cell: (h) => <TypeBadge name={h.changeType} /> },
  { key: 'fromClassSection', label: 'From', text: (h) => h.fromClassSection ?? '', filter: 'select' },
  { key: 'toClassSection', label: 'To', text: (h) => h.toClassSection ?? '', filter: 'select' },
  { key: 'reason', label: 'Reason', text: (h) => h.reason ?? '' },
];

const MODES = {
  promotion: {
    screen: 'CLASS_PROMOTION', title: 'Class Promotion', url: '/student-movement/promote', verb: 'Promote', icon: '⬆️', color: '#1f8a4c',
    note: 'Promote students to a higher class in the next academic year. Create that year and its class-sections first.',
    reasons: ['Passed the annual exam', 'Promoted on attendance', 'Promoted on re-test'],
  },
  demotion: {
    screen: 'CLASS_DEMOTION', title: 'Class Demotion', url: '/student-movement/demote', verb: 'Demote', icon: '⬇️', color: '#c2410c',
    note: 'Move students to a lower class, or keep them in the same class for the next academic year (detained). A reason is required.',
    reasons: ['Failed the annual exam', 'Low attendance', 'Parent request', 'Long absence (medical)'],
  },
  discontinue: {
    screen: 'STUDENT_DISCONTINUE', title: 'Student Discontinuation', verb: 'Discontinue', icon: '🚪', color: '#c4372f',
    note: 'Discontinuing a student (or issuing a TC) closes their login. Rejoin brings them back to their class.',
    reasons: ['Family relocating', 'Joining another school', 'Financial reasons', 'Health reasons', 'Long absence'],
  },
};
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pct = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : 0);

/** Promotion summary for an academic year: eligible / promoted / failed / success %, and the same per class-section. */
function PromotionStats({ refresh }) {
  const years = useLookups(['academic-years'])['academic-years'] ?? [];
  const [year, setYear] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (year || !years.length) return;
    const y = new Date().getFullYear(); const m = new Date().getMonth() + 1;
    const start = m >= 6 ? y : y - 1;   // academic year starts in June
    setYear(String((years.find((x) => String(x.name).startsWith(String(start))) ?? years[0]).id));
  }, [years, year]);
  useEffect(() => { if (year) api.get('/reports/promotion-stats', { params: { acadYearId: year } }).then((r) => setRows(r.data)).catch(() => setRows([])); }, [year, refresh]);

  const t = (rows ?? []).reduce((a, r) => ({ e: a.e + r.eligible, p: a.p + r.promoted, f: a.f + r.failed, n: a.n + r.pending }), { e: 0, p: 0, f: 0, n: 0 });
  const decided = t.p + t.f;
  const yearName = years.find((x) => String(x.id) === year)?.name;
  return (
    <section className="card ps">
      <div className="ps-head">
        <b>Promotion summary</b>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year">{years.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <div className="spacer" />
        <button type="button" className="btn small link" onClick={() => setOpen(!open)}>{open ? 'Hide class-wise' : 'Show class-wise'}</button>
      </div>
      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#0f172a' }}><b>{yearName ?? '—'}</b><span>Academic year</span></div>
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{t.e}</b><span>Eligible students</span></div>
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{t.p}</b><span>Promoted</span></div>
        <div className="hw-tile static" style={{ '--c': '#c4372f' }}><b>{t.f}</b><span>Failed / detained</span></div>
        <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{t.n}</b><span>Not decided yet</span></div>
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{decided ? `${pct(t.p, decided)}%` : '—'}</b><span>Success % (of decided)</span></div>
      </div>
      {open && (
        <div className="table-wrap">
          <table className="ps-table">
            <thead><tr><th>Class-section</th><th className="center">Eligible</th><th className="center">Promoted</th><th className="center">Failed</th><th className="center">Pending</th><th className="center">Left</th><th>Success %</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => {
                const d = r.promoted + r.failed; const s = pct(r.promoted, d);
                return (
                  <tr key={r.classSectionAllotmentId}>
                    <td><b>{r.classSectionName}</b></td><td className="center">{r.eligible}</td><td className="center ok">{r.promoted}</td>
                    <td className={`center ${r.failed ? 'bad' : ''}`}>{r.failed}</td><td className="center">{r.pending}</td><td className="center muted">{r.leftSchool}</td>
                    <td>{d ? <div className="ps-bar"><div style={{ width: `${s}%` }} /><span>{s}%</span></div> : <span className="muted small">not started</span>}</td>
                  </tr>
                );
              })}
              {rows && rows.length === 0 && <tr><td colSpan={7} className="muted center">No class-sections in this academic year.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ margin: '6px 0 0' }}>Eligible = students enrolled in the year who have not left. Success % = promoted ÷ (promoted + failed).</p>
    </section>
  );
}

/** Class Promotion / Class Demotion / Student Discontinuation share this page (mode picks which). */
export default function StudentMovement({ mode, rights }) {
  const cfg = MODES[mode];
  const lookups = useLookups(['class-sections']);
  const sections = lookups['class-sections'] ?? [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [students, setStudents] = useState([]);
  const [picked, setPicked] = useState([]);
  const [changeDate, setChangeDate] = useState(isoDate());
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [action, setAction] = useState(null);  // discontinue: { student, action }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadHistory = useCallback(() => api.get('/student-movement/history', { params: { screen: cfg.screen } })
    .then((r) => setHistory(r.data)).catch(() => {}), [cfg.screen]);
  const loadStudents = useCallback(() => {
    setPicked([]);
    if (!from) { setStudents([]); return; }
    api.get('/student-movement/students', { params: { screen: cfg.screen, classSectionAllotmentId: from } })
      .then((r) => setStudents(r.data)).catch((e) => setError(errorText(e)));
  }, [from, cfg.screen]);
  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => { loadStudents(); }, [loadStudents]);

  const grid = useGrid(history, HISTORY_COLUMNS, { id: `history.${cfg.screen}`, title: `${cfg.title} History` });
  const movable = students.filter((s) => s.isCurrent && s.studentStatus === 'Active');
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const canAct = rights.canAdd || rights.canEdit;
  const { rights: screenRights } = useAuth();
  const canTc = !!screenRights('TRANSFER_CERTIFICATE')?.canAdd;
  const fromName = sections.find((o) => String(o.id) === from)?.name;
  const toName = sections.find((o) => String(o.id) === to)?.name;
  const thisYear = useMemo(() => history.filter((h) => String(h.changeDate ?? '').slice(0, 4) === String(new Date().getFullYear())).length, [history]);

  async function move() {
    const errs = [];
    if (!to) errs.push('Choose the class-section to move to.');
    if (!picked.length) errs.push('Tick the students to move.');
    if (!changeDate) errs.push('Date is required.');
    if (mode === 'demotion' && !reason.trim()) errs.push('A reason is required for demotion.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    if (!(await confirm({ title: `${cfg.verb} ${picked.length} student${picked.length > 1 ? 's' : ''}?`, text: `${fromName} → ${toName} on ${fmtDate(changeDate)}.`, confirmText: cfg.verb, icon: 'question' }))) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const { data } = await api.post(cfg.url, {
        fromClassSectionAllotmentId: Number(from), toClassSectionAllotmentId: to ? Number(to) : null,
        studentIds: picked, changeDate, reason,
      });
      setNotice(data.message); setReason('');
      loadStudents(); loadHistory();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function discontinue(e) {
    e.preventDefault();
    if (action.action !== 'Rejoin' && !reason.trim()) { warn('A reason is required.', 'Please check'); return; }
    if (changeDate > isoDate()) { warn('The date cannot be in the future.', 'Please check'); return; }
    setError(''); setNotice(''); setBusy(true);
    try {
      const { data } = await api.post('/student-movement/discontinue', {
        studentId: action.student.studentId, action: action.action, changeDate, reason,
      });
      setNotice(data.message); setAction(null); setReason('');
      loadStudents(); loadHistory();
    } catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }

  const Reasons = () => (
    <div className="hw-quick">
      {cfg.reasons.map((x) => <button key={x} type="button" className={`chip ${reason === x ? 'on' : ''}`} onClick={() => setReason(x)}>{x}</button>)}
    </div>
  );

  return (
    <div className="mv" style={{ '--mvc': cfg.color }}>
      <div className="page-head">
        <h2>{cfg.title}</h2>
        <div className="spacer" />
        <button type="button" className={`btn ${showHistory ? 'primary' : ''}`} onClick={() => setShowHistory(!showHistory)}>History ({history.length})</button>
      </div>
      <p className="muted small">{cfg.note}</p>
      <Flash error={error} notice={notice} />
      {mode === 'promotion' && <PromotionStats refresh={history.length} />}

      <div className="card mv-flow">
        <div className="mv-step">
          <span className="mv-n">1</span>
          <label>{mode === 'discontinue' ? 'Class-section' : 'From class-section'}
            <select value={from} onChange={(e) => { setFrom(e.target.value); setNotice(''); setError(''); }}>
              <option value="">— Select —</option>
              {sections.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        </div>
        {mode !== 'discontinue' && <>
          <span className="mv-arrow" aria-hidden="true">{cfg.icon}</span>
          <div className="mv-step">
            <span className="mv-n">2</span>
            <label>To class-section
              <select value={to} onChange={(e) => setTo(e.target.value)} disabled={!from}>
                <option value="">— Select —</option>
                {sections.filter((o) => String(o.id) !== from).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          </div>
          <div className="mv-step">
            <span className="mv-n">3</span>
            <label>Date<DateInput value={changeDate} onChange={(e) => setChangeDate(e.target.value)} /></label>
          </div>
          <div className="mv-step wide">
            <span className="mv-n">4</span>
            <label>Reason{mode === 'demotion' ? <span className="req"> *</span> : ' (optional)'}
              <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              <Reasons />
            </label>
          </div>
        </>}
      </div>

      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{students.length}</b><span>{fromName ? `In ${fromName}` : 'Pick a class'}</span></div>
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{movable.length}</b><span>Active, can be {mode === 'discontinue' ? 'discontinued' : 'moved'}</span></div>
        {mode !== 'discontinue'
          ? <div className="hw-tile static" style={{ '--c': cfg.color }}><b>{picked.length}</b><span>Selected</span></div>
          : <div className="hw-tile static" style={{ '--c': cfg.color }}><b>{students.filter((s) => s.studentStatus !== 'Active').length}</b><span>Discontinued / TC</span></div>}
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{thisYear}</b><span>{cfg.title.replace('Class ', '').replace('Student ', '')} this year</span></div>
      </div>

      {from && (
        <div className="card me-card">
          {mode !== 'discontinue' && canAct && (
            <div className="se-toolbar">
              <button type="button" className="chip" onClick={() => setPicked(picked.length === movable.length ? [] : movable.map((s) => s.studentId))}>
                {picked.length === movable.length && movable.length ? 'Clear selection' : `Select all ${movable.length}`}
              </button>
              <span className="muted small">Tick the students to {cfg.verb.toLowerCase()}.</span>
            </div>
          )}
          <div className="mv-list">
            {students.map((s) => {
              const can = s.isCurrent && s.studentStatus === 'Active';
              const on = picked.includes(s.studentId);
              const Row = mode !== 'discontinue' && can && canAct ? 'label' : 'div';
              return (
                <Row key={s.studentId} className={`mv-row ${on ? 'on' : ''} ${!can ? 'off' : ''}`}>
                  {mode !== 'discontinue' && <input type="checkbox" disabled={!can || !canAct} checked={on} onChange={() => toggle(s.studentId)} />}
                  <span className={`se-av ${s.gender === 'Female' ? 'f' : ''}`}>{initials(s.studentName)}</span>
                  <div className="mv-who"><b>{s.studentName}</b><span className="muted small">Roll {s.rollNo ?? '—'} · {s.admissionNo}</span></div>
                  <TypeBadge name={s.studentStatus} />
                  <span className="muted small mv-now">{s.isCurrent ? 'In this class' : `Now in ${s.currentClassSectionName ?? '—'}`}</span>
                  {mode === 'discontinue' && canAct && (
                    <div className="mv-acts">
                      {s.studentStatus === 'Active' && s.isCurrent && <>
                        <button type="button" className="btn small danger" onClick={() => { setReason(''); setChangeDate(isoDate()); setAction({ student: s, action: 'Discontinue' }); }}>Discontinue</button>
                        {canTc
                          ? <Link className="btn small" to={`/app/transfer_certificate?student=${s.studentId}`} title="Prepare and print the Transfer Certificate">Issue TC</Link>
                          : <button type="button" className="btn small" onClick={() => { setReason(''); setAction({ student: s, action: 'TC' }); }}>Issue TC</button>}
                      </>}
                      {(s.studentStatus === 'Discontinued' || s.studentStatus === 'TC') && <>
                        {canTc && <Link className="btn small" to={`/app/transfer_certificate?student=${s.studentId}`}>TC</Link>}
                        <button type="button" className="btn small primary" onClick={() => { setReason(''); setChangeDate(isoDate()); setAction({ student: s, action: 'Rejoin' }); }}>Rejoin</button>
                      </>}
                    </div>
                  )}
                </Row>
              );
            })}
            {students.length === 0 && <div className="muted se-empty">No students in this class-section.</div>}
          </div>
        </div>
      )}
      {!from && <div className="card mp-empty"><div className="mp-empty-ico">{cfg.icon}</div><b>Pick a class-section to begin</b><span className="muted small">Its students are listed here.</span></div>}

      {mode !== 'discontinue' && canAct && picked.length > 0 && (
        <div className="se-savebar">
          <span><b>{picked.length}</b> selected · {fromName} → {toName ?? <span className="muted">choose “To class-section”</span>}</span>
          <div className="spacer" />
          <button type="button" className="btn" onClick={() => setPicked([])}>Clear</button>
          <button type="button" className="btn primary" disabled={busy} onClick={move}>{busy ? 'Saving…' : `${cfg.verb} ${picked.length} student${picked.length === 1 ? '' : 's'}`}</button>
        </div>
      )}

      {showHistory && (
        <>
          <h3 className="mv-h">History</h3>
          <GridTable grid={grid} rowKey={(h) => h.studentStatusHistoryId} total={history.length} empty="Nothing yet." />
        </>
      )}

      {action && (
        <Drawer kicker={cfg.title} title={`${action.action === 'Rejoin' ? 'Rejoin' : action.action === 'TC' ? 'Issue TC for' : 'Discontinue'} ${action.student.studentName}`}
          onClose={() => setAction(null)} onSubmit={discontinue}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setAction(null)}>Cancel</button>
            <button className={`btn ${action.action === 'Rejoin' ? 'primary' : 'danger-solid'}`} disabled={busy}>{busy ? 'Saving…' : `Confirm ${action.action === 'TC' ? 'TC' : action.action.toLowerCase()}`}</button></>}>
          <div className="mv-student">
            <span className={`ap-av ${action.student.gender === 'Female' ? 'f' : ''}`}>{initials(action.student.studentName)}</span>
            <div><b>{action.student.studentName}</b><div className="muted small">{action.student.admissionNo} · {fromName}, roll {action.student.rollNo ?? '—'}</div></div>
          </div>
          {action.action !== 'Rejoin' && <div className="alert info small">The student's login is closed. Use Rejoin to bring them back to this class.</div>}
          <div className="form-grid drawer-grid">
            <label>Date <span className="req">*</span><DateInput value={changeDate} max={isoDate()} onChange={(e) => setChangeDate(e.target.value)} /></label>
            <label className="wide">Reason{action.action === 'Rejoin' ? ' (optional)' : <span className="req"> *</span>}
              <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          {action.action !== 'Rejoin' && <Reasons />}
        </Drawer>
      )}
    </div>
  );
}
