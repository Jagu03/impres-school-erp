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
    note: 'Move students up to the next class. Create the next academic year and its classes first.',
    reasons: ['Passed the annual exam', 'Promoted on attendance', 'Promoted on re-test'],
  },
  demotion: {
    screen: 'CLASS_DEMOTION', title: 'Class Demotion', url: '/student-movement/demote', verb: 'Demote', icon: '⬇️', color: '#c2410c',
    note: 'Move students to a lower class, or keep them in the same class for next year. Always give a reason.',
    reasons: ['Failed the annual exam', 'Low attendance', 'Parent request', 'Long absence (medical)'],
  },
  discontinue: {
    screen: 'STUDENT_DISCONTINUE', title: 'Student Discontinuation', verb: 'Discontinue', icon: '🚪', color: '#c4372f',
    note: 'Choose the class, then press Discontinue next to the student. Their login is closed; Rejoin brings them back.',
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
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (year || !years.length) return;
    const y = new Date().getFullYear(); const m = new Date().getMonth() + 1;
    const start = m >= 6 ? y : y - 1;   // academic year starts in June
    setYear(String((years.find((x) => String(x.name).startsWith(String(start))) ?? years[0]).id));
  }, [years, year]);
  useEffect(() => { if (year) api.get('/reports/promotion-stats', { params: { acadYearId: year } }).then((r) => setRows(r.data)).catch(() => setRows([])); }, [year, refresh]);

  const t = (rows ?? []).reduce((a, r) => ({ e: a.e + r.eligible, p: a.p + r.promoted, f: a.f + r.failed, n: a.n + r.pending }), { e: 0, p: 0, f: 0, n: 0 });
  const decided = t.p + t.f;
  return (
    <section className="hsa-summary ps">
      <div className="sf-sum-head">
        <h3>Promotion so far</h3>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year">{years.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <div className="spacer" />
        <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide classes' : 'See each class'}</button>
      </div>
      <div className="hsa-progress"><span><b>{decided} of {t.e}</b> students decided{decided ? <> · <b>{pct(t.p, decided)}%</b> passed</> : ''}</span><div className="hsa-bar" role="img" aria-label={`${pct(decided, t.e)}% decided`}><i style={{ width: `${Math.min(100, pct(decided, t.e))}%` }} /></div></div>
      <div className="hsa-cards sf-four">
        {[['Students', t.e, 't-pri'], ['Promoted', t.p, 't-ok'], ['Failed / kept back', t.f, 't-bad'], ['Not decided yet', t.n, 't-warn']].map(([label, n, tone]) => <div key={label} className={`hsa-card sf-static ${tone}`}><b>{n}</b><span>{label}</span></div>)}
      </div>
      {open && (
        <div className="table-wrap sf-sum-table">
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
      {open && <p className="muted small" style={{ margin: '8px 0 0' }}>Eligible = students of the year who have not left. Success % = promoted ÷ (promoted + failed).</p>}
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
    <div className="hsa sf mv" style={{ '--mvc': cfg.color }}>
      <header className="hsa-head">
        <div><h2>{cfg.title}</h2><p>{cfg.note}</p></div>
        <button type="button" className={`btn ${showHistory ? 'primary' : ''}`} aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Hide history' : `History (${history.length})`}</button>
      </header>
      <Flash error={error} notice={notice} />
      {mode === 'promotion' && <PromotionStats refresh={history.length} />}

      {showHistory && (
        <div className="sf-block">
          <h3>History</h3>
          <GridTable grid={grid} rowKey={(h) => h.studentStatusHistoryId} total={history.length} empty="Nothing yet." />
        </div>
      )}

      <section className="hsa-summary">
        <div className="sf-pick sf-steps4">
          <label>{mode === 'discontinue' ? 'Class' : '1. From class'}
            <select value={from} onChange={(e) => { setFrom(e.target.value); setNotice(''); setError(''); }}>
              <option value="">— Choose —</option>
              {sections.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          {mode !== 'discontinue' && <>
            <label>2. To class
              <select value={to} onChange={(e) => setTo(e.target.value)} disabled={!from}>
                <option value="">— Choose —</option>
                {sections.filter((o) => String(o.id) !== from).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <label>3. Date<DateInput value={changeDate} onChange={(e) => setChangeDate(e.target.value)} /></label>
            <div className="sf-reason">
              <label>4. Reason{mode === 'demotion' ? ' (required)' : ' (optional)'}
                <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Type it, or tap one below" />
              </label>
              <Reasons />
            </div>
          </>}
          {mode === 'discontinue' && from && (
            <div className="sf-nums">
              <div><b>{movable.length}</b><span>Studying</span></div>
              <div><b>{students.filter((s) => s.studentStatus !== 'Active').length}</b><span>Discontinued / TC</span></div>
              <div><b>{thisYear}</b><span>Whole school this year</span></div>
            </div>
          )}
        </div>
      </section>

      {from && (
        <>
          <div className="hsa-tools">
            <span><b>{fromName}</b> <span className="muted">· {students.length} student{students.length === 1 ? '' : 's'}{mode !== 'discontinue' ? `, ${movable.length} can be moved` : ''}</span></span>
            <div className="spacer" />
            {mode !== 'discontinue' && canAct && movable.length > 0 && (
              <button type="button" className="btn small" onClick={() => setPicked(picked.length === movable.length ? [] : movable.map((s) => s.studentId))}>
                {picked.length === movable.length ? 'Untick all' : `Tick all ${movable.length}`}
              </button>
            )}
          </div>
          <section className={`hsa-room sf-cols ${mode === 'discontinue' ? 'sf-leavers' : 'sf-move'}`}>
            {students.map((s) => {
              const can = s.isCurrent && s.studentStatus === 'Active';
              const on = picked.includes(s.studentId);
              const Row = mode !== 'discontinue' && can && canAct ? 'label' : 'div';
              return (
                <Row key={s.studentId} className={`hsa-row ${on ? 'ticked' : ''} ${!can ? 'sf-off' : ''}`}>
                  {mode !== 'discontinue' && <input type="checkbox" className="hsa-tick" aria-label={`Choose ${s.studentName}`} disabled={!can || !canAct} checked={on} onChange={() => toggle(s.studentId)} />}
                  <div className="sf-who"><span className={`ap-av ${s.gender === 'Female' ? 'f' : ''}`} aria-hidden="true">{initials(s.studentName)}</span>
                    <div className="hsa-who"><b>{s.studentName}</b><span>Roll {s.rollNo ?? '—'} · {s.admissionNo}</span></div></div>
                  <div className="sf-cell"><span>{s.isCurrent ? 'In this class' : `Now in ${s.currentClassSectionName ?? '—'}`}</span></div>
                  <div><TypeBadge name={s.studentStatus} /></div>
                  {mode === 'discontinue' && canAct && (
                    <div className="sf-acts">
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
            {students.length === 0 && <p className="muted center sf-none">No students in this class.</p>}
          </section>
        </>
      )}
      {!from && <div className="card mp-empty"><div className="mp-empty-ico">{cfg.icon}</div><b>Choose a class to begin</b><span className="muted small">Its students are listed here.</span></div>}

      {mode !== 'discontinue' && canAct && picked.length > 0 && (
        <div className="se-savebar hsa-save">
          <span><b>{picked.length}</b> ticked · {fromName} → {toName ?? <span className="fee-bad">choose “To class”</span>}</span>
          <div className="spacer" />
          <button type="button" className="btn" onClick={() => setPicked([])}>Clear</button>
          <button type="button" className="btn primary" disabled={busy} onClick={move}>{busy ? 'Saving…' : `${cfg.verb} ${picked.length} student${picked.length === 1 ? '' : 's'}`}</button>
        </div>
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
