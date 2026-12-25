import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { EditBtn, GridTable, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { dueNoticesPdf } from '../components/feeReceipt.js';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';
import { Empty, StudentCard, StudentSearch, YearSelect, currentYearId, day, num, plus, r2, rs, useFeeLookups } from './Fees.jsx';

/*
 * Fees & Billing, phase 2 (backend: Controllers/FeesPhase2Controllers.cs, database/School/34_FeesFinesScholarships.sql).
 *   Fine Management   : late fee rules, charge the late fee, other fines, waive a fine.
 *   Scholarships      : schemes (percentage or fixed, on chosen fees), give one to a student; above the approval
 *                       limit it waits for the Principal (Scholarship Approval).
 *   Due Reports       : dues by class / fee / month, defaulters with ageing, upcoming dues and due notice letters.
 */

const tabs = (list, tab, setTab) => (
  <div className="fee-tabs" role="tablist">
    {list.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
  </div>
);
const feeHeads = (look) => {
  const seen = new Map();
  (look?.heads ?? []).filter((h) => !h.isFine).forEach((h) => { if (!seen.has(h.feeHeadId)) seen.set(h.feeHeadId, h); });
  return [...seen.values()];
};
const FINE_TYPES = [['PerDay', 'Per day'], ['PerWeek', 'Per week'], ['Flat', 'Once (flat)']];
const fineOf = (rule, daysLate) => {
  const late = daysLate - num(rule.graceDays);
  if (late <= 0) return 0;
  const raw = rule.fineType === 'Flat' ? num(rule.amount) : rule.fineType === 'PerWeek' ? num(rule.amount) * Math.ceil(late / 7) : num(rule.amount) * late;
  return num(rule.maxAmount) > 0 ? Math.min(raw, num(rule.maxAmount)) : raw;
};
const ruleText = (r) => `${rs(r.amount)} ${r.fineType === 'PerDay' ? 'a day' : r.fineType === 'PerWeek' ? 'a week' : 'once'} after ${r.graceDays} grace day${Number(r.graceDays) === 1 ? '' : 's'}${num(r.maxAmount) > 0 ? `, at most ${rs(r.maxAmount)}` : ''}`;

/* ============================================================================================ fine management */
function RuleDrawer({ row, look, onClose, onDone }) {
  const [f, setF] = useState(() => row ?? { fineRuleId: 0, ruleName: 'Late fee after 7 days', feeHeadId: '', graceDays: 7, fineType: 'PerDay', amount: 10, maxAmount: 500, isActive: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/fines/rules', { ...f, feeHeadId: f.feeHeadId ? Number(f.feeHeadId) : null, graceDays: num(f.graceDays), amount: num(f.amount), maxAmount: num(f.maxAmount) || null });
      saved(data.message); onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Fine Management" title={row ? `Change ${row.ruleName}` : 'Add a late fee rule'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save rule'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Rule name *<input maxLength={80} value={f.ruleName} onChange={(e) => put({ ruleName: e.target.value })} required /></label>
        <label className="wide">For which fee<select value={f.feeHeadId ?? ''} onChange={(e) => put({ feeHeadId: e.target.value })}>
          <option value="">Every fee (a rule for one fee wins over this)</option>
          {feeHeads(look).map((h) => <option key={h.feeHeadId} value={h.feeHeadId}>{h.headName}</option>)}
        </select></label>
        <div className="wide"><span className="muted small">How the fine is counted</span>
          <div className="fee-modes">{FINE_TYPES.map(([k, l]) => <button key={k} type="button" className={`chip ${f.fineType === k ? 'on' : ''}`} aria-pressed={f.fineType === k} onClick={() => put({ fineType: k })}>{l}</button>)}</div>
        </div>
        <label>Fine (₹) *<input type="number" min={1} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value })} required /></label>
        <label>Grace days<input type="number" min={0} max={365} value={f.graceDays} onChange={(e) => put({ graceDays: e.target.value })} /></label>
        <label>At most (₹) per fee<input type="number" min={0} step="0.01" value={f.maxAmount ?? ''} onChange={(e) => put({ maxAmount: e.target.value })} placeholder="No limit" /></label>
        <label className="ab-check"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> Rule is on</label>
      </div>
      <div className="fee-example">
        <b>Example</b>
        {[5, 10, 20, 45, 90].map((d) => <div key={d}><span>Paid {d} days late</span><b>{rs(fineOf(f, d), 2)}</b></div>)}
      </div>
      <p className="muted small">💡 Nothing is charged during the grace days. The fine is a separate line on the student's fees (head "Fines &amp; Penalties") and can be waived with a reason.</p>
    </Drawer>
  );
}

function OtherFineDrawer({ onClose, onDone }) {
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ amount: '', reason: '', dueDate: isoDate() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault();
    if (!student) { setError('Choose the student.'); return; }
    setBusy(true); setError('');
    try { const { data } = await api.post('/fees/fines/manual', { studentId: student.studentId, amount: num(f.amount), reason: f.reason, dueDate: f.dueDate }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Fine Management" title="Add another fine" onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !student}>{busy ? 'Saving…' : 'Add fine'}</button></>}>
      <Flash error={error} />
      {!student ? <StudentSearch onPick={setStudent} placeholder="Search student: name, admission no. or class" /> : <StudentCard s={student} onClear={() => setStudent(null)} />}
      <div className="form-grid drawer-grid">
        <label>Amount (₹) *<input type="number" min={1} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value })} required /></label>
        <label>Due date<DateInput value={f.dueDate} onChange={(e) => put({ dueDate: e.target.value })} /></label>
        <label className="wide">Reason *<input maxLength={300} value={f.reason} onChange={(e) => put({ reason: e.target.value })} required placeholder="e.g. Library book lost, broken lab equipment" /></label>
      </div>
      <p className="muted small">The fine is collected at the fee counter with the other fees and shows on the receipt.</p>
    </Drawer>
  );
}

function FineCharge({ look, rights, settings }) {
  const [asOn, setAsOn] = useState(isoDate());
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setRows(null);
    api.get('/fees/fines/preview', { params: { asOn, classId: classId || undefined } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [asOn, classId]);
  useEffect(() => { load(); }, [load]);
  const todo = (rows ?? []).filter((r) => r.toAdd > 0);
  const toAdd = r2(todo.reduce((a, r) => a + Number(r.toAdd), 0));
  const columns = useMemo(() => [
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'fee', label: 'Fee', text: (r) => `${r.headName} · ${r.subHeadName}`, cell: (r) => <><span className="fee-chip" style={{ '--fc': r.color ?? '#2563eb' }}>{r.headName}</span> {r.subHeadName}</> },
    { key: 'due', label: 'Due date', text: (r) => fmtDate(r.dueDate) },
    { key: 'bal', label: 'Unpaid', text: (r) => String(r.balance), cell: (r) => rs(r.balance, 2) },
    { key: 'late', label: 'Days late', text: (r) => String(r.daysLate), cell: (r) => <span className={`status ${r.daysLate > 30 ? 's-bad' : 's-warn'}`}>{r.daysLate} days</span> },
    { key: 'rule', label: 'Rule', text: (r) => r.ruleName, filter: 'select' },
    { key: 'fine', label: 'Late fee', text: (r) => String(r.fine), cell: (r) => <b>{rs(r.fine, 2)}</b> },
    { key: 'had', label: 'Charged already', text: (r) => String(r.existingFine), cell: (r) => (r.existingFine > 0 ? rs(r.existingFine, 2) : '—') },
    { key: 'add', label: 'To add now', text: (r) => String(r.toAdd), cell: (r) => (r.toAdd > 0 ? <b className="fee-bad">{rs(r.toAdd, 2)}</b> : <span className="fee-ok">✓</span>) },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-fine-preview', title: `Late fee as on ${fmtDate(asOn)}`, pageSize: 50 });
  async function charge() {
    if (!await confirm({ title: `Charge ${rs(toAdd, 2)} late fee?`, text: `${todo.length} fee lines of ${new Set(todo.map((r) => r.studentId)).size} students. Each fine becomes a fee line the parents pay at the counter. It can be waived later with a reason.`, confirmText: 'Charge late fee', icon: 'question' })) return;
    setBusy(true); setError('');
    try { const { data } = await api.post('/fees/fines/apply', { asOn, classId: classId ? Number(classId) : null }); saved(data.message); load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!settings?.activeRules) return <Empty icon="📜" title="Add a late fee rule first" text="Open the Fine rules tab and add one, e.g. ₹10 a day after 7 grace days, at most ₹500." />;
  return (
    <>
      <div className="page-head tc-range">
        <label className="hostel-filter">As on<DateInput value={asOn} max={isoDate()} onChange={(e) => e.target.value && setAsOn(e.target.value)} /></label>
        <label className="hostel-filter">Class<select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{(look?.classes ?? []).map((c) => <option key={c.classId} value={c.classId}>{c.className}</option>)}</select></label>
        <input className="search" placeholder="Search student, fee…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        {rights?.canAdd && <button type="button" className="btn primary" disabled={busy || !todo.length} onClick={charge}>{busy ? 'Charging…' : `⏰ Charge ${rs(toAdd)} late fee`}</button>}
      </div>
      {settings?.finesOnCollect && <p className="muted small">💡 The late fee is also charged by itself when the cashier picks a student at Fee Collection.</p>}
      <div className="hw-tiles">{[['Late fee lines', (rows ?? []).length, '#ea580c'], ['Students', new Set((rows ?? []).map((r) => r.studentId)).size, '#7c3aed'], ['Late fee earned', rs((rows ?? []).reduce((a, r) => a + Number(r.fine), 0)), '#dc2626'], ['Still to charge', rs(toAdd), '#2563eb']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.demandId} loading={!rows} total={rows?.length ?? 0} empty="🎉 Nothing is overdue past the grace days." />
    </>
  );
}

function FineRules({ look, rights, settings, onChanged }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/fees/fines/rules').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  async function toggleCollect(on) {
    try { const { data } = await api.post('/fees/settings', { approvalLimit: settings.approvalLimit, finesOnCollect: on }); saved(data.message); onChanged(); } catch (e) { warn(errorText(e)); }
  }
  return (
    <>
      <Flash error={error} />
      {settings && (
        <label className="card fee-setting">
          <input type="checkbox" checked={!!settings.finesOnCollect} disabled={!rights?.canEdit} onChange={(e) => toggleCollect(e.target.checked)} />
          <span><b>Charge the late fee at the fee counter</b><span className="muted small">When the cashier picks a student, the late fee earned up to today is added so it is collected with the fees.</span></span>
        </label>
      )}
      {!rows ? <div className="card muted center">Loading…</div> : !rows.length ? (
        <Empty icon="📜" title="No late fee rule yet" text="A rule says how much is charged when a fee is paid late, e.g. ₹10 a day after 7 grace days, at most ₹500 per fee.">
          {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add late fee rule</button>}
        </Empty>
      ) : (
        <div className="fee-cards">
          {rows.map((r) => (
            <article key={r.fineRuleId} className={`card fee-year ${r.isActive ? 'current' : 'closed'}`}>
              <header><b>⏰ {r.ruleName}</b>{r.isActive ? <span className="status s-ok">On</span> : <span className="status s-done">Off</span>}</header>
              <div className="muted small">{r.headName}</div>
              <p className="fee-rule-text">{ruleText(r)}</p>
              <div className="fee-year-stats">{[10, 30, 60].map((d) => <span key={d}>{d} days late: <b>{rs(fineOf(r, d))}</b></span>)}</div>
              <footer><span className="muted small" />{rights?.canEdit && <EditBtn onClick={() => setEditing(r)} />}</footer>
            </article>
          ))}
          {rights?.canAdd && <button type="button" className="card fee-add-card" onClick={() => setEditing({})}>+ Add a rule for one fee</button>}
        </div>
      )}
      {editing && <RuleDrawer row={editing.fineRuleId ? editing : null} look={look} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); onChanged(); }} />}
    </>
  );
}

function FineList({ look, rights, reloadKey }) {
  const [yearId, setYearId] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  const load = useCallback(() => {
    if (!yearId) return;
    setRows(null);
    api.get('/fees/fines', { params: { finYearId: yearId, openOnly } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [yearId, openOnly]);
  useEffect(() => { load(); }, [load, reloadKey]);
  async function waive(x) {
    const max = r2(Number(x.amount) - Number(x.concessionAmount) - Number(x.paid));
    const amount = await ask({ title: `Waive the fine of ${x.studentName}?`, text: `${x.fineReason ?? x.subHeadName}. Up to ${rs(max, 2)} can be waived (0 removes a waiver).`, input: 'number', value: String(x.waivedAmount > 0 ? x.waivedAmount : x.balance), confirmText: 'Next' });
    if (amount == null || amount === '') return;
    let reason = '';
    if (num(amount) > 0) { reason = await ask({ title: 'Reason for the waiver', placeholder: 'e.g. Parent was in hospital, approved by the Principal', confirmText: 'Waive' }); if (!reason) return; }
    try { const { data } = await api.post(`/fees/fines/${x.demandId}/waive`, { waivedAmount: num(amount), reason }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  const t = (rows ?? []).reduce((a, r) => ({ amt: a.amt + Number(r.amount), paid: a.paid + Number(r.paid), waived: a.waived + Number(r.waivedAmount), bal: a.bal + Number(r.balance) }), { amt: 0, paid: 0, waived: 0, bal: 0 });
  const columns = useMemo(() => [
    { key: 'dt', label: 'Added on', text: (r) => fmtDate(r.createdDateTime) },
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'kind', label: 'Kind', text: (r) => r.fineKind, filter: 'select', cell: (r) => <span className={`status ${r.fineKind === 'Late fee' ? 's-warn' : ''}`}>{r.fineKind}</span> },
    { key: 'why', label: 'Reason', text: (r) => r.fineReason ?? '' },
    { key: 'amt', label: 'Fine', text: (r) => String(r.amount), cell: (r) => rs(r.amount, 2) },
    { key: 'paid', label: 'Paid', text: (r) => String(r.paid), cell: (r) => rs(r.paid, 2) },
    { key: 'wv', label: 'Waived', text: (r) => String(r.waivedAmount), cell: (r) => (r.waivedAmount > 0 ? <span title={r.waiveReason}>{rs(r.waivedAmount, 2)}</span> : '—') },
    { key: 'bal', label: 'Balance', text: (r) => String(r.balance), cell: (r) => (Number(r.balance) > 0 ? <b>{rs(r.balance, 2)}</b> : <span className="fee-ok">✓ Settled</span>) },
    { key: 'by', label: 'Added by', text: (r) => r.addedBy ?? '', filter: 'select' },
  ], []);
  const year = look?.years.find((y) => y.finYearId === yearId);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-fines', title: `Fines ${year?.yearName ?? ''}`, pageSize: 50 });
  return (
    <>
      <div className="page-head tc-range">
        <YearSelect years={look?.years} value={yearId} onChange={setYearId} />
        <label className="check small"><input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Only unpaid</label>
        <input className="search" placeholder="Search student, reason…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="hw-tiles">{[['Fines', rs(t.amt), '#ea580c'], ['Paid', rs(t.paid), '#16a34a'], ['Waived', rs(t.waived), '#64748b'], ['Unpaid', rs(t.bal), '#dc2626']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.demandId} loading={!rows} total={rows?.length ?? 0} empty="No fines in this year."
        actions={(r) => rights?.canEdit && (Number(r.balance) > 0 || r.waivedAmount > 0) && <button type="button" className="btn small ghost" onClick={() => waive(r)}>Waive</button>} />
    </>
  );
}

export function FineManagement({ rights }) {
  const [look] = useFeeLookups();
  const [tab, setTab] = useState('charge');
  const [settings, setSettings] = useState(null);
  const [other, setOther] = useState(false);
  const [listKey, setListKey] = useState(0);
  const loadSettings = useCallback(() => api.get('/fees/settings').then((r) => setSettings(r.data.settings)).catch(() => setSettings({})), []);
  useEffect(() => { loadSettings(); }, [loadSettings]);
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Fine Management" text="Late fee for fees paid after the due date (after the grace days, with a cap), and other fines like a lost library book. Fines are collected at the fee counter and can be waived with a reason."
        art={<span className="tc-pump" aria-hidden="true">⏰</span>}>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setOther(true)}>+ Other fine</button>}
      </HostelBanner>
      {tabs([['charge', '⏰ Charge late fee'], ['rules', '📜 Fine rules'], ['list', '🧾 Fines charged']], tab, setTab)}
      {!look || !settings ? <div className="card muted center">Loading…</div> : !look.years.length ? <Empty icon="📅" title="Add a financial year first" />
        : tab === 'charge' ? <FineCharge look={look} rights={rights} settings={settings} />
          : tab === 'rules' ? <FineRules look={look} rights={rights} settings={settings} onChanged={loadSettings} />
            : <FineList look={look} rights={rights} reloadKey={listKey} />}
      {other && <OtherFineDrawer onClose={() => setOther(false)} onDone={() => { setOther(false); setListKey((k) => k + 1); setTab('list'); }} />}
    </div>
  );
}

/* ========================================================================================= scholarships */
function SchemeDrawer({ row, look, onClose, onDone }) {
  const [f, setF] = useState(() => (row ? { ...row, feeHeadIds: JSON.parse(row.feeHeadIdsJson || '[]') } : { scholarshipId: 0, name: '', kind: 'Concession', sponsor: '', calcType: 'Percent', value: '', feeHeadIds: [], description: '', isActive: true }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const heads = feeHeads(look);
  const toggleHead = (id) => put({ feeHeadIds: f.feeHeadIds.includes(id) ? f.feeHeadIds.filter((x) => x !== id) : [...f.feeHeadIds, id] });
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/scholarships', { ...f, value: num(f.value) }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Scholarships & Concessions" title={row ? `Change ${row.name}` : 'Add a scholarship or concession'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <div className="wide fee-modes">{[['Concession', '🎁 Concession'], ['Scholarship', '🎓 Scholarship']].map(([k, l]) => <button key={k} type="button" className={`chip ${f.kind === k ? 'on' : ''}`} aria-pressed={f.kind === k} onClick={() => put({ kind: k })}>{l}</button>)}</div>
        <label className="wide">Name *<input maxLength={100} value={f.name} onChange={(e) => put({ name: e.target.value })} required placeholder={f.kind === 'Concession' ? 'e.g. Sibling Concession, Staff Ward' : 'e.g. Merit Scholarship, Sports Scholarship'} /></label>
        {f.kind === 'Scholarship' && <label className="wide">Given by (sponsor)<input maxLength={120} value={f.sponsor ?? ''} onChange={(e) => put({ sponsor: e.target.value })} placeholder="e.g. School Trust, Rotary Club" /></label>}
        <div className="wide fee-modes">{[['Percent', '% of the fee'], ['Fixed', '₹ fixed amount']].map(([k, l]) => <button key={k} type="button" className={`chip ${f.calcType === k ? 'on' : ''}`} aria-pressed={f.calcType === k} onClick={() => put({ calcType: k })}>{l}</button>)}</div>
        <label>{f.calcType === 'Percent' ? 'Percentage *' : 'Amount for the year (₹) *'}<input type="number" min={1} max={f.calcType === 'Percent' ? 100 : undefined} step="0.01" value={f.value} onChange={(e) => put({ value: e.target.value })} required /></label>
        <label className="ab-check"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> Can be given now</label>
        <div className="wide"><span className="muted small">On which fees? (none ticked = every fee; fines never)</span>
          <div className="fee-modes">{heads.map((h) => <button key={h.feeHeadId} type="button" className={`chip ${f.feeHeadIds.includes(h.feeHeadId) ? 'on' : ''}`} aria-pressed={f.feeHeadIds.includes(h.feeHeadId)} onClick={() => toggleHead(h.feeHeadId)}>{h.headName}</button>)}</div>
        </div>
        <label className="wide">Notes<input maxLength={300} value={f.description ?? ''} onChange={(e) => put({ description: e.target.value })} placeholder="Who can get it, papers needed…" /></label>
      </div>
      <p className="muted small">💡 {f.calcType === 'Percent' ? 'The percentage is taken off each chosen fee line of the year.' : 'The amount is taken off the chosen fees, the earliest due first.'} Students already given it keep what they got if you change it later.</p>
    </Drawer>
  );
}

function Schemes({ look, rights }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/fees/scholarships').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : !rows.length ? (
        <Empty icon="🎓" title="No scholarship or concession yet" text="Add the ones your school gives, e.g. Sibling Concession 10%, Staff Ward 50% of tuition, Merit Scholarship ₹10,000.">
          {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add one</button>}
        </Empty>
      ) : (
        <div className="fee-cards">
          {rows.map((r) => (
            <article key={r.scholarshipId} className={`card fee-year ${r.isActive ? '' : 'closed'}`}>
              <header><b>{r.kind === 'Scholarship' ? '🎓' : '🎁'} {r.name}</b><span className={`status ${r.isActive ? 's-ok' : 's-done'}`}>{r.isActive ? r.kind : 'Off'}</span></header>
              <div className="fee-big">{r.calcType === 'Percent' ? `${Number(r.value)}%` : rs(r.value)}<span className="muted small"> off {r.headNames}</span></div>
              {r.sponsor && <div className="muted small">By {r.sponsor}</div>}
              {r.description && <div className="muted small">{r.description}</div>}
              <div className="fee-year-stats"><span><b>{r.students}</b> students</span><span><b>{rs(r.amountThisYear)}</b> this year</span>{r.pending > 0 && <span className="fee-bad"><b>{r.pending}</b> waiting</span>}</div>
              <footer><span />{rights?.canEdit && <EditBtn onClick={() => setEditing(r)} />}</footer>
            </article>
          ))}
          {rights?.canAdd && <button type="button" className="card fee-add-card" onClick={() => setEditing({})}>+ Add scholarship / concession</button>}
        </div>
      )}
      {editing && <SchemeDrawer row={editing.scholarshipId ? editing : null} look={look} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </>
  );
}

function GiveScholarship({ look, rights, onGiven }) {
  const [student, setStudent] = useState(null);
  const [yearId, setYearId] = useState(() => currentYearId(look.years));
  const [schemes, setSchemes] = useState(null);
  const [schemeId, setSchemeId] = useState('');
  const [pv, setPv] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/fees/scholarships', { params: { activeOnly: true } }).then((r) => setSchemes(r.data)).catch(() => setSchemes([])); }, []);
  useEffect(() => {
    if (!student || !schemeId || !yearId) { setPv(null); return; }
    setPv(null);
    api.get('/fees/scholarships/preview', { params: { studentId: student.studentId, finYearId: yearId, scholarshipId: schemeId } }).then((r) => setPv(r.data)).catch((e) => setError(errorText(e)));
  }, [student, schemeId, yearId]);
  const lines = (pv?.lines ?? []).filter((l) => Number(l.amount) > 0);
  const total = r2(lines.reduce((a, l) => a + Number(l.amount), 0));
  const needsOk = pv && !pv.canApprove && total > Number(pv.approvalLimit ?? 0);
  async function give() {
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/scholarships/award', { studentId: student.studentId, finYearId: Number(yearId), scholarshipId: Number(schemeId), remarks });
      saved(data.message, data.status === 'Pending' ? 'Sent for approval' : 'Applied');
      setSchemeId(''); setRemarks(''); setPv(null); onGiven();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const scheme = (schemes ?? []).find((s) => s.scholarshipId === Number(schemeId));
  return (
    <>
      {!student ? <div className="card fee-start"><h3>🔎 Who gets it?</h3><StudentSearch onPick={setStudent} placeholder="Search student: name, admission no. or class" /></div> : (
        <div className="fee-pay-grid">
          <div>
            <StudentCard s={student} onClear={() => { setStudent(null); setPv(null); }} />
            <section className="card">
              <header className="fee-lines-head"><h3>1. Choose the scholarship / concession</h3><YearSelect years={look.years.filter((y) => !y.isClosed)} value={Number(yearId)} onChange={setYearId} /></header>
              {!schemes ? <p className="muted">Loading…</p> : !schemes.length ? <p className="muted">Add one in the Scholarships &amp; concessions tab first.</p> : (
                <div className="fee-scheme-pick">{schemes.map((s) => (
                  <button key={s.scholarshipId} type="button" className={`fee-scheme ${Number(schemeId) === s.scholarshipId ? 'on' : ''}`} aria-pressed={Number(schemeId) === s.scholarshipId} onClick={() => setSchemeId(s.scholarshipId)}>
                    <b>{s.kind === 'Scholarship' ? '🎓' : '🎁'} {s.name}</b><span>{s.calcType === 'Percent' ? `${Number(s.value)}%` : rs(s.value)} off {s.headNames}</span>
                  </button>
                ))}</div>
              )}
            </section>
            {schemeId && (
              <section className="card">
                <h3>2. Fees it reduces</h3>
                {!pv ? <p className="muted">Working it out…</p> : !lines.length ? <Empty icon="🤷" title="Nothing to reduce" text="The student has no unpaid fee of this kind in that year." /> : (
                  <table className="fee-table">
                    <thead><tr><th>Fee</th><th>Due</th><th className="right">Fee amount</th><th className="right">Unpaid</th><th className="right">Reduced by</th></tr></thead>
                    <tbody>{lines.map((l) => <tr key={l.demandId}><td><span className="fee-chip" style={{ '--fc': l.color ?? '#2563eb' }}>{l.headName}</span> {l.subHeadName}</td><td>{fmtDate(l.dueDate)}</td><td className="right">{rs(l.lineAmount, 2)}</td><td className="right">{rs(l.balance, 2)}</td><td className="right"><b>{rs(l.amount, 2)}</b></td></tr>)}</tbody>
                    <tfoot><tr><td colSpan={4}><b>Total {scheme?.kind?.toLowerCase()}</b></td><td className="right"><b>{rs(total, 2)}</b></td></tr></tfoot>
                  </table>
                )}
              </section>
            )}
          </div>
          <aside className="card fee-payside">
            <h3>3. Give it</h3>
            <div className="fee-sum"><div><span>Reduction</span><b>{rs(total, 2)}</b></div><div><span>Approval limit</span><b>{pv ? rs(pv.approvalLimit) : '—'}</b></div></div>
            {needsOk ? <p className="fee-warn">🔏 Above {rs(pv.approvalLimit)}: it goes to the Principal for approval and reduces the fees only after that.</p>
              : pv && total > 0 && <p className="muted small">✓ The student's fees are reduced as soon as you press the button.</p>}
            <label className="fee-remarks">Remarks<input maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Elder brother in Class 9 A" /></label>
            <Flash error={error} />
            <button type="button" className="btn primary big" disabled={busy || !rights?.canAdd || total <= 0} onClick={give}>{busy ? 'Saving…' : needsOk ? `🔏 Send ${rs(total)} for approval` : `✓ Apply ${rs(total)}`}</button>
          </aside>
        </div>
      )}
    </>
  );
}

const STATUS_CLASS = { Pending: 's-warn', Approved: 's-ok', Rejected: 's-bad', Cancelled: 's-done' };
function AwardList({ look, rights, reloadKey }) {
  const [yearId, setYearId] = useState(() => currentYearId(look.years));
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setRows(null);
    api.get('/fees/scholarships/awards', { params: { finYearId: yearId || undefined, status: status || undefined } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [yearId, status]);
  useEffect(() => { load(); }, [load, reloadKey]);
  async function withdraw(a) {
    const reason = await ask({ title: `Withdraw ${a.scholarshipName} of ${a.studentName}?`, text: a.status === 'Approved' ? `The ${rs(a.amount)} it took off becomes due again.` : 'The request is withdrawn.', placeholder: 'Reason', confirmText: 'Withdraw', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/fees/scholarships/awards/${a.awardId}/cancel`, { reason }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  const approved = (rows ?? []).filter((r) => r.status === 'Approved');
  const columns = useMemo(() => [
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'} · {r.yearName}</div></> },
    { key: 'sch', label: 'Scholarship / concession', text: (r) => r.scholarshipName, filter: 'select', cell: (r) => <>{r.kind === 'Scholarship' ? '🎓' : '🎁'} {r.scholarshipName}<div className="muted small">{r.calcType === 'Percent' ? `${Number(r.value)}%` : rs(r.value)} off {r.headNames}</div></> },
    { key: 'amt', label: 'Amount', text: (r) => String(r.amount), cell: (r) => <b>{rs(r.amount, 2)}</b> },
    { key: 'status', label: 'Status', text: (r) => r.status, filter: 'select', cell: (r) => <span className={`status ${STATUS_CLASS[r.status]}`} title={r.decisionRemarks ?? r.cancelReason ?? ''}>{r.status}</span> },
    { key: 'req', label: 'Asked by', text: (r) => `${r.requestedBy ?? ''} ${fmtDate(r.requestedAt)}`, cell: (r) => <>{r.requestedBy}<div className="muted small">{fmtDateTime(r.requestedAt)}</div></> },
    { key: 'dec', label: 'Decided by', text: (r) => r.decidedBy ?? '', cell: (r) => (r.decidedBy ? <>{r.decidedBy}<div className="muted small">{r.decisionRemarks ?? ''}</div></> : '—') },
    { key: 'rem', label: 'Remarks', text: (r) => r.remarks ?? r.cancelReason ?? '' },
  ], []);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-awards', title: 'Scholarships and concessions given', pageSize: 50 });
  return (
    <>
      <div className="page-head tc-range">
        <label className="hostel-filter">Financial year<select value={yearId} onChange={(e) => setYearId(e.target.value)}><option value="">All years</option>{look.years.map((y) => <option key={y.finYearId} value={y.finYearId}>{y.yearName}</option>)}</select></label>
        <div className="bed-legend">{[['', 'All'], ['Approved', 'Applied'], ['Pending', 'Waiting'], ['Rejected', 'Rejected'], ['Cancelled', 'Withdrawn']].map(([k, l]) => <button key={l} type="button" className={`chip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <input className="search" placeholder="Search student, scheme…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="hw-tiles">{[['Students helped', new Set(approved.map((r) => r.studentId)).size, '#16a34a'], ['Amount given', rs(approved.reduce((a, r) => a + Number(r.amount), 0)), '#2563eb'], ['Waiting approval', (rows ?? []).filter((r) => r.status === 'Pending').length, '#ea580c']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.awardId} loading={!rows} total={rows?.length ?? 0} empty="None given yet." rowClass={(r) => (r.status === 'Cancelled' || r.status === 'Rejected' ? 'tc-removed' : '')}
        actions={(r) => rights?.canDelete && ['Approved', 'Pending'].includes(r.status) && <button type="button" className="btn small danger" onClick={() => withdraw(r)}>Withdraw</button>} />
    </>
  );
}

export function Scholarships({ rights }) {
  const [look] = useFeeLookups();
  const [tab, setTab] = useState('give');
  const [key, setKey] = useState(0);
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Scholarships & Concessions" text="Set up the scholarships and concessions your school gives, then give one to a student. It reduces their fees at once; above the approval limit the Principal approves it first."
        art={<span className="tc-pump" aria-hidden="true">🎓</span>} />
      {tabs([['give', '🎁 Give to a student'], ['list', '📋 Given & requests'], ['schemes', '🎓 Scholarships & concessions']], tab, setTab)}
      {!look ? <div className="card muted center">Loading…</div> : !look.years.length ? <Empty icon="📅" title="Add a financial year first" />
        : tab === 'give' ? <GiveScholarship look={look} rights={rights} onGiven={() => { setKey((k) => k + 1); }} />
          : tab === 'list' ? <AwardList look={look} rights={rights} reloadKey={key} />
            : <Schemes look={look} rights={rights} />}
    </div>
  );
}

/* ================================================================================== scholarship approval */
function AwardLines({ awardId }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get(`/fees/scholarships/awards/${awardId}/lines`).then((r) => setRows(r.data)).catch(() => setRows([])); }, [awardId]);
  if (!rows) return <p className="muted small">Loading…</p>;
  return <ul className="fee-mini">{rows.map((l) => <li key={l.demandId}><span>{l.headName} · {l.subHeadName} <span className="muted small">due {fmtDate(l.dueDate)}</span></span><b>{rs(l.amount, 2)}</b></li>)}</ul>;
}

export function ScholarshipApproval({ rights }) {
  const [rows, setRows] = useState(null);
  const [done, setDone] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.get('/fees/scholarships/awards', { params: { status: 'Pending' } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
    api.get('/fees/scholarships/awards').then((r) => setDone(r.data.filter((x) => x.status !== 'Pending' && x.decidedAt).slice(0, 30))).catch(() => setDone([]));
    api.get('/fees/settings').then((r) => setSettings(r.data.settings)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(a, approve) {
    const remarks = await ask(approve
      ? { title: `Approve ${rs(a.amount)} for ${a.studentName}?`, text: `${a.scholarshipName}. The amount is worked out again on today's unpaid fees and taken off at once.`, placeholder: 'Remarks (optional)', confirmText: '✓ Approve', required: false }
      : { title: `Reject the request for ${a.studentName}?`, placeholder: 'Reason (the accountant sees it)', confirmText: 'Reject', danger: true });
    if (remarks == null || (!approve && !remarks)) return;
    try { const { data } = await api.post(`/fees/scholarships/awards/${a.awardId}/decide`, { approve, remarks }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  async function changeLimit() {
    const v = await ask({ title: 'Approval limit (₹)', text: 'A scholarship / concession above this amount waits for approval. 0 = every one needs approval.', input: 'number', value: String(settings?.approvalLimit ?? 5000), confirmText: 'Save' });
    if (v == null || v === '') return;
    try { const { data } = await api.post('/fees/settings', { approvalLimit: num(v), finesOnCollect: !!settings?.finesOnCollect }); saved(data.message); load(); } catch (e) { warn(errorText(e)); }
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Scholarship Approval" text="Scholarships and concessions above the approval limit wait here. Approve to reduce the student's fees, or reject with a reason. Nobody can approve their own request."
        art={<span className="tc-pump" aria-hidden="true">🔏</span>}>
        <div className="hb-stats"><span><b>{(rows ?? []).length}</b> waiting</span><span>Limit <b>{settings ? rs(settings.approvalLimit) : '…'}</b></span></div>
        {rights?.canEdit && settings && <button type="button" className="btn" onClick={changeLimit}>Change limit</button>}
      </HostelBanner>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : !rows.length ? <Empty icon="✅" title="Nothing waiting for approval" text="New requests above the limit show up here." /> : (
        <div className="fee-approvals">
          {rows.map((a) => (
            <article key={a.awardId} className="card fee-approval">
              <header>
                <div><b>{a.studentName}</b><div className="muted small">{a.classSectionName} · Adm {a.admissionNo ?? '—'} · {a.yearName}</div></div>
                <div className="fee-big">{rs(a.amount)}</div>
              </header>
              <p>{a.kind === 'Scholarship' ? '🎓' : '🎁'} <b>{a.scholarshipName}</b> · {a.calcType === 'Percent' ? `${Number(a.value)}%` : rs(a.value)} off {a.headNames}{a.sponsor ? ` · by ${a.sponsor}` : ''}</p>
              <div className="fee-year-stats"><span>Fees this year <b>{rs(a.yearFees)}</b></span><span>Unpaid now <b>{rs(a.yearBalance)}</b></span></div>
              <AwardLines awardId={a.awardId} />
              <div className="muted small">Asked by {a.requestedBy} on {fmtDateTime(a.requestedAt)}{a.remarks ? ` · “${a.remarks}”` : ''}</div>
              {rights?.canEdit && <footer><button type="button" className="btn danger" onClick={() => decide(a, false)}>✕ Reject</button><button type="button" className="btn primary" onClick={() => decide(a, true)}>✓ Approve</button></footer>}
            </article>
          ))}
        </div>
      )}
      {(done ?? []).length > 0 && (
        <section className="card">
          <h3>Recently decided</h3>
          <ul className="fee-hist">{done.map((a) => (
            <li key={a.awardId} className={a.status !== 'Approved' ? 'off' : ''}>
              <span><b>{a.studentName}</b> <span className="muted small">{a.scholarshipName}</span></span>
              <span className="muted small">{a.decidedBy} · {fmtDate(a.decidedAt)}</span><b>{rs(a.amount)}</b>
              <span className={`status ${STATUS_CLASS[a.status]}`}>{a.status}</span>
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

/* ============================================================================================= due reports */
const VIEWS = [['Class', '🎓 By class'], ['Fee', '🏷️ By fee'], ['Month', '📅 By month'], ['Defaulters', '🔔 Defaulters'], ['Upcoming', '⏭️ Coming due']];

/** Groups the due-notice lines per student and makes the letters. */
async function printNotices(params, letterhead, asOn, payBy, mode = 'open') {
  try {
    const { data } = await api.get('/fees/due-notices', { params: { ...params, asOn } });
    if (!data.length) { warn('Nothing is due for these students.'); return; }
    const by = new Map();
    data.forEach((l) => { if (!by.has(l.studentId)) by.set(l.studentId, { student: l, lines: [] }); by.get(l.studentId).lines.push(l); });
    await dueNoticesPdf({ notices: [...by.values()], letterhead, asOn, payBy, mode });
  } catch (e) { warn(errorText(e), 'Could not make the notices'); }
}

export function DueReports() {
  const [look] = useFeeLookups();
  const letterhead = useSchoolProfile();
  const [yearId, setYearId] = useState('');
  const [view, setView] = useState('Class');
  const [classId, setClassId] = useState('');
  const [asOn, setAsOn] = useState(isoDate());
  const [days, setDays] = useState(0);
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [payBy, setPayBy] = useState(plus(7));
  const [error, setError] = useState('');
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  useEffect(() => { setDays(view === 'Upcoming' ? 30 : 0); setPicked(new Set()); }, [view]);
  useEffect(() => {
    if (!yearId) return;
    setRows(null);
    api.get('/fees/due-report', { params: { finYearId: yearId, view, asOn, classId: classId || undefined, days } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [yearId, view, asOn, classId, days]);
  const year = look?.years.find((y) => y.finYearId === yearId);
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const summary = ['Class', 'Fee', 'Month'].includes(view);
  const max = Math.max(1, ...(rows ?? []).map((r) => Number(r.balance ?? 0)));
  const columns = useMemo(() => {
    if (summary) return [
      { key: 'l', label: VIEWS.find(([k]) => k === view)[1].slice(3), text: (r) => r.label, cell: (r) => (view === 'Fee' ? <><span className="fee-chip" style={{ '--fc': r.color ?? '#2563eb' }}>■</span> {r.label}</> : <b>{r.label}</b>) },
      { key: 's', label: 'Students', text: (r) => String(r.students) },
      { key: 'r', label: 'Fees raised', money: true, sum: true, text: (r) => String(r.raised), cell: (r) => rs(r.raised) },
      { key: 'd', label: 'Concession / waived', money: true, sum: true, text: (r) => String(r.reduced), cell: (r) => (Number(r.reduced) ? rs(r.reduced) : '—') },
      { key: 'p', label: 'Paid', money: true, sum: true, text: (r) => String(r.paid), cell: (r) => rs(r.paid) },
      { key: 'pc', label: 'Collected %', text: (r) => { const net = Number(r.raised) - Number(r.reduced); return net > 0 ? `${Math.round((Number(r.paid) / net) * 100)}%` : '—'; } },
      { key: 'b', label: 'Balance', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => <div className="fee-barcell"><div className="fee-bar small warn"><i style={{ width: `${(Number(r.balance) / max) * 100}%` }} /></div><b>{rs(r.balance)}</b></div> },
      { key: 'o', label: 'Overdue', money: true, sum: true, text: (r) => String(r.overdue), cell: (r) => (Number(r.overdue) > 0 ? <span className="fee-bad">{rs(r.overdue)}</span> : '—') },
      { key: 'os', label: 'Students overdue', text: (r) => String(r.overdueStudents) },
    ];
    if (view === 'Defaulters') return [
      { key: 'pick', label: '✓', export: false, filter: 'none', text: () => '', cell: (r) => <input type="checkbox" checked={picked.has(r.studentId)} onChange={() => toggle(r.studentId)} aria-label={`Pick ${r.studentName}`} /> },
      { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
      { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}{r.studentStatus !== 'Active' ? ` · ${r.studentStatus}` : ''}</div></> },
      { key: 'fa', label: 'Father', text: (r) => r.fatherName ?? '' },
      { key: 'ph', label: 'Parent mobile', text: (r) => r.parentMobile ?? '' },
      { key: 'o', label: 'Overdue', money: true, sum: true, text: (r) => String(r.overdue), cell: (r) => <b className="fee-bad">{rs(r.overdue, 2)}</b> },
      { key: 'a1', label: '1-30 days', money: true, sum: true, text: (r) => String(r.age30), cell: (r) => (Number(r.age30) ? rs(r.age30) : '—') },
      { key: 'a2', label: '31-60', money: true, sum: true, text: (r) => String(r.age60), cell: (r) => (Number(r.age60) ? rs(r.age60) : '—') },
      { key: 'a3', label: '61-90', money: true, sum: true, text: (r) => String(r.age90), cell: (r) => (Number(r.age90) ? rs(r.age90) : '—') },
      { key: 'a4', label: '90+ days', money: true, sum: true, text: (r) => String(r.age90Plus), cell: (r) => (Number(r.age90Plus) ? <span className="fee-bad">{rs(r.age90Plus)}</span> : '—') },
      { key: 'fi', label: 'Fines in it', money: true, sum: true, text: (r) => String(r.fines), cell: (r) => (Number(r.fines) ? rs(r.fines) : '—') },
      { key: 'dl', label: 'Oldest late by', text: (r) => String(r.daysOverdue), cell: (r) => <span className={`status ${r.daysOverdue > 60 ? 's-bad' : 's-warn'}`}>{r.daysOverdue} days</span> },
      { key: 'b', label: 'Total balance', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => rs(r.balance, 2) },
    ];
    return [
      { key: 'due', label: 'Due date', text: (r) => fmtDate(r.dueDate), cell: (r) => <><b>{fmtDate(r.dueDate)}</b><div className="muted small">{r.daysLeft === 0 ? 'today' : `in ${r.daysLeft} days`}</div></> },
      { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
      { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
      { key: 'fee', label: 'Fee', text: (r) => `${r.headName} · ${r.subHeadName}`, filter: 'select' },
      { key: 'b', label: 'Amount due', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => <b>{rs(r.balance, 2)}</b> },
      { key: 'fa', label: 'Father', text: (r) => r.fatherName ?? '' },
      { key: 'ph', label: 'Parent mobile', text: (r) => r.parentMobile ?? '' },
    ];
  }, [view, summary, max, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const grid = useGrid(rows ?? [], columns, { search, id: `fee-due-${view}`, title: { Class: 'Fee dues by class', Fee: 'Fee dues by fee', Month: 'Fee dues by month', Defaulters: 'Fee defaulters', Upcoming: 'Fees coming due' }[view] ?? 'Due report',
    meta: [['Financial year', year?.yearName], ['As on', fmtDate(asOn)], ['Class', classId ? look?.classes.find((c) => String(c.classId) === String(classId))?.className : 'All classes'],
      ...(view === 'Defaulters' && days ? [['Late by', `${days} days or more`]] : view === 'Upcoming' ? [['Due within', `${days} days`]] : [])], pageSize: 50 });
  const t = summary ? (rows ?? []).reduce((a, r) => ({ raised: a.raised + Number(r.raised), paid: a.paid + Number(r.paid), bal: a.bal + Number(r.balance), over: a.over + Number(r.overdue) }), { raised: 0, paid: 0, bal: 0, over: 0 }) : null;
  const notice = (ids, mode) => printNotices({ studentIds: ids.join(','), classId: classId || undefined }, letterhead, asOn, payBy, mode);
  return (
    <div className="hostel-page rpt">
      <HostelBanner tone="rose" title="Due Reports" text="What is still to be collected, who is late, and what comes due next. Print due notices for the parents."
        art={<span className="tc-pump" aria-hidden="true">🔔</span>} />
      <div className="page-head tc-range">
        <YearSelect years={look?.years} value={yearId} onChange={setYearId} />
        <label className="hostel-filter">Class<select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{(look?.classes ?? []).map((c) => <option key={c.classId} value={c.classId}>{c.className}</option>)}</select></label>
        <label className="hostel-filter">As on<DateInput value={asOn} onChange={(e) => e.target.value && setAsOn(e.target.value)} /></label>
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {tabs(VIEWS, view, setView)}
      {view === 'Defaulters' && <div className="fee-tabs small"><span className="muted small">Late by at least</span>{[[0, 'Any'], [30, '30 days'], [60, '60 days'], [90, '90 days']].map(([d, l]) => <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{l}</button>)}</div>}
      {view === 'Upcoming' && <div className="fee-tabs small"><span className="muted small">Due in the next</span>{[7, 15, 30, 60].map((d) => <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{d} days</button>)}</div>}
      {summary && t && <div className="hw-tiles">{[['Fees raised', rs(t.raised), '#2563eb'], ['Paid', rs(t.paid), '#16a34a'], ['Balance', rs(t.bal), '#ea580c'], ['Overdue', rs(t.over), '#dc2626']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>}
      {view === 'Defaulters' && (
        <div className="card fee-notice-bar">
          <span>📨 <b>Due notices</b> <span className="muted small">a letter per student with every unpaid fee</span></span>
          <label className="hostel-filter">Pay by<DateInput value={payBy} onChange={(e) => setPayBy(e.target.value)} /></label>
          <div className="spacer" />
          <button type="button" className="btn" disabled={!picked.size} onClick={() => notice([...picked], 'open')}>🖨️ Selected ({picked.size})</button>
          <button type="button" className="btn primary" disabled={!(rows ?? []).length} onClick={() => notice((rows ?? []).map((r) => r.studentId), 'open')}>🖨️ All {(rows ?? []).length} students</button>
        </div>
      )}
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => (summary ? r.label : view === 'Defaulters' ? r.studentId : r.demandId)} loading={!rows} total={rows?.length ?? 0}
        empty={view === 'Defaulters' ? '🎉 No defaulters.' : view === 'Upcoming' ? 'Nothing falls due in these days.' : 'No fees raised in this year.'}
        rowClass={(r) => (view === 'Defaulters' && r.daysOverdue > 60 ? 'fee-row-late' : '')}
        actions={view === 'Defaulters' ? (r) => <button type="button" className="btn small" title="Due notice" onClick={() => notice([r.studentId], 'open')}>📨</button> : undefined} />
      {view === 'Upcoming' && <p className="muted small">💡 Remind parents a few days before the due date; the late fee starts after the grace days.</p>}
      {rows && day(asOn) !== isoDate() && <p className="muted small">Overdue is worked out as on {fmtDate(asOn)}; amounts paid are as of today.</p>}
    </div>
  );
}
