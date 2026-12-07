import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, ask, confirm, toast, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import { LeaveRequestArt } from '../components/StudentArt.jsx';
import { screenArt } from '../components/HostelArt.jsx';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

const STATUS_COLOR = { Pending: '#b7791f', Approved: '#1f8a4c', Rejected: '#c4372f', Cancelled: '#64748b' };
const STATUS_ICON = { '': '📋', Pending: '⏳', Approved: '✅', Rejected: '❌', Cancelled: '🚫' };
const TYPE_COLOR ={ CL: '#2457c5', ML: '#be185d', PL: '#1f8a4c', LOP: '#c2410c' };
const SESSIONS = [['Full', 'Full day'], ['FN', 'Forenoon only (½)'], ['AN', 'Afternoon only (½)']];
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const num = (v) => Number(v ?? 0);
const days = (v) => { const n = num(v); return `${n % 1 ? n.toFixed(1) : n} day${n === 1 ? '' : 's'}`; };
const range = (r) => (String(r.fromDate).slice(0, 10) === String(r.toDate).slice(0, 10) ? fmtDate(r.fromDate) : `${fmtDate(r.fromDate)} – ${fmtDate(r.toDate)}`);

/** Rough day count for the form preview (Sundays skipped; the server also skips school holidays). */
function estimate(from, to, session) {
  if (!from || !to || to < from) return 0;
  let n = 0; const d = new Date(`${from}T00:00:00`); const end = new Date(`${to}T00:00:00`);
  while (d <= end) { if (d.getDay() !== 0) n += 1; d.setDate(d.getDate() + 1); }
  return session === 'Full' ? n : n * 0.5;
}

/** Leave balance tiles: total allowed, per type (CL / ML / PL / LOP), taken and remaining. */
export function BalanceTiles({ balance }) {
  const limited = balance.filter((b) => num(b.allowed) > 0);
  const total = limited.reduce((a, b) => a + num(b.allowed), 0);
  const taken = balance.reduce((a, b) => a + num(b.taken), 0);
  const remaining = limited.reduce((a, b) => a + num(b.remaining), 0);
  const unpaid = balance.filter((b) => !b.isPaid).reduce((a, b) => a + num(b.taken), 0);
  return (
    <>
      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#0f172a' }}><b>{total}</b><span>Total leave / year</span></div>
        <div className="hw-tile static" style={{ '--c': '#c4372f' }}><b>{taken}</b><span>Leave taken</span></div>
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{remaining}</b><span>Remaining balance</span></div>
        <div className="hw-tile static" style={{ '--c': '#c2410c' }}><b>{unpaid}</b><span>Unpaid leave taken</span></div>
      </div>
      <div className="lv-types">
        {balance.map((b) => {
          const c = TYPE_COLOR[b.shortCode] ?? '#7b4fc4';
          const allowed = num(b.allowed);
          return (
            <div key={b.leaveTypeId} className="lv-type" style={{ '--lc': c }}>
              <div className="lv-type-top"><span className="lv-code">{b.shortCode}</span><b>{b.leaveTypeName}</b>{!b.isPaid && <span className="tag warn">unpaid</span>}</div>
              {allowed > 0 ? <>
                <div className="lv-meter"><div style={{ width: `${Math.min(100, (num(b.taken) * 100) / allowed)}%` }} /><div className="pend" style={{ width: `${Math.min(100, (num(b.pending) * 100) / allowed)}%` }} /></div>
                <div className="lv-type-nums small"><span><b>{num(b.remaining)}</b> left of {allowed}</span><span>{num(b.taken)} taken{num(b.pending) ? ` · ${num(b.pending)} pending` : ''}</span></div>
              </> : <div className="lv-type-nums small"><span>No limit</span><span>{num(b.taken)} taken{num(b.pending) ? ` · ${num(b.pending)} pending` : ''}</span></div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

function RequestRow({ r, who, actions }) {
  return (
    <article className="lv-req" style={{ '--sc': STATUS_COLOR[r.status] }}>
      {who && <span className={`se-av ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.staffName)}</span>}
      <div className="lv-req-main">
        <div className="lv-req-top">
          {who && <b>{r.staffName}</b>}{who && <span className="muted small">{r.designation ?? r.staffCode}</span>}
          <span className="lv-code" style={{ '--lc': TYPE_COLOR[r.shortCode] ?? '#7b4fc4' }}>{r.shortCode}</span>
          <b>{range(r)}</b><span className="muted small">{days(r.totalDays)}{r.daySession !== 'Full' ? ` · ${r.daySession}` : ''}</span>
          <div className="spacer" />
          <span className="ac-status" style={{ '--sc': STATUS_COLOR[r.status] }}>{r.status}</span>
        </div>
        <div className="small">{r.reason}</div>
        <div className="muted small">Applied {fmtDateTime(r.createdDateTime)}{r.approverName && r.status !== 'Pending' ? ` · ${r.status === 'Cancelled' ? 'Cancelled' : r.status} by ${r.approverName} ${fmtDateTime(r.approvedDateTime)}` : ''}</div>
        {r.approverRemarks && <div className="sg-reply small"><b>Remarks:</b> {r.approverRemarks}</div>}
      </div>
      {actions && <div className="lv-req-acts">{actions}</div>}
    </article>
  );
}

/** Leave Request (staff login): balance, apply, own requests with cancel. */
export function LeaveRequest({ rights }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/leave/my').then((r) => setData(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);

  const est = form ? estimate(form.fromDate, form.toDate, form.daySession) : 0;
  const bal = form && data ? data.balance.find((b) => String(b.leaveTypeId) === String(form.leaveTypeId)) : null;

  async function apply(e) {
    e.preventDefault();
    const errs = [];
    if (!form.leaveTypeId) errs.push('Choose the leave type.');
    if (!form.fromDate || !form.toDate) errs.push('Enter the from and to dates.');
    else if (form.toDate < form.fromDate) errs.push('"To" date cannot be before "From" date.');
    if ((form.reason ?? '').trim().length < 5) errs.push('Reason: at least 5 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try {
      const { data: r } = await api.post('/leave/my', { ...form, leaveTypeId: Number(form.leaveTypeId), toDate: form.daySession === 'Full' ? form.toDate : form.fromDate });
      toast(r.message); setForm(null); load();
    } catch (err) { warn(errorText(err), 'Could not apply'); } finally { setBusy(false); }
  }

  async function cancel(r) {
    if (!(await confirm({ title: 'Cancel this leave request?', text: `${r.leaveTypeName}, ${range(r)}.`, confirmText: 'Cancel request', danger: true }))) return;
    try { const { data: x } = await api.post(`/leave/my/${r.leaveRequestId}/cancel`); toast(x.message); load(); } catch (err) { warn(errorText(err), 'Could not cancel'); }
  }

  const reqs = (data?.requests ?? []).filter((r) => !filter || r.status === filter);
  return (
    <div className="lv">
      <section className="sa-hero request">
        <div className="sa-hero-text">
          <span className="sa-kicker">{screenArt('LEAVE', 20)} Leave Request</span>
          <h2>Leave Request</h2>
          <p>Your leave balance for this academic year. Requests go to the Principal / Administrator for approval. Sundays and school holidays are not counted.</p>
          <ol className="sa-steps">
            <li><i aria-hidden="true">🗂️</i>Pick the leave type</li>
            <li><i aria-hidden="true">📅</i>Choose the dates, write the reason</li>
            <li><i aria-hidden="true">🏫</i>Principal approves; balance updates</li>
          </ol>
          {rights.canAdd && data && <button className="btn primary" onClick={() => setForm({ leaveTypeId: data.types[0]?.leaveTypeId ?? '', fromDate: isoDate(), toDate: isoDate(), daySession: 'Full', reason: '' })}>+ Apply for leave</button>}
        </div>
        <LeaveRequestArt />
      </section>
      <Flash error={error} />
      {data && <BalanceTiles balance={data.balance} />}

      {data && <>
        <div className="lv-head">
          <h3>My requests</h3>
          <div className="spacer" />
          <div className="segmented">{['', 'Pending', 'Approved', 'Rejected', 'Cancelled'].map((s) => <button key={s || 'all'} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>{STATUS_ICON[s]} {s || 'All'} ({(data.requests ?? []).filter((r) => !s || r.status === s).length})</button>)}</div>
        </div>
        <div className="lv-list">
          {reqs.map((r) => <RequestRow key={r.leaveRequestId} r={r} actions={r.status === 'Pending' && <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel</button>} />)}
          {reqs.length === 0 && <div className="card mp-empty sa-empty"><LeaveRequestArt size={120} /><b>No leave requests</b><span className="muted small">Press “Apply for leave” to send one.</span></div>}
        </div>
      </>}

      {form && (
        <Drawer kicker="Leave Request" title="Apply for leave" onClose={() => setForm(null)} onSubmit={apply}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send for approval'}</button></>}>
          <div className="lv-pick">
            {data.types.map((t) => {
              const b = data.balance.find((x) => x.leaveTypeId === t.leaveTypeId);
              return (
                <button key={t.leaveTypeId} type="button" className={`lv-pick-btn ${String(form.leaveTypeId) === String(t.leaveTypeId) ? 'on' : ''}`} style={{ '--lc': TYPE_COLOR[t.shortCode] ?? '#7b4fc4' }}
                  onClick={() => setForm({ ...form, leaveTypeId: t.leaveTypeId })}>
                  <span className="lv-code">{t.shortCode}</span><b>{t.leaveTypeName}</b>
                  <span className="muted small">{num(t.daysPerYear) > 0 ? `${num(b?.remaining)} left` : 'no limit'}</span>
                </button>
              );
            })}
          </div>
          <div className="form-grid drawer-grid">
            <label className="wide">Day<select value={form.daySession} onChange={(e) => setForm({ ...form, daySession: e.target.value })}>{SESSIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>From <span className="req">*</span><DateInput value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value, toDate: form.toDate < e.target.value ? e.target.value : form.toDate })} /></label>
            {form.daySession === 'Full' && <label>To <span className="req">*</span><DateInput value={form.toDate} min={form.fromDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></label>}
            <label className="wide">Reason <span className="req">*</span><textarea rows={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Family function at native place" /></label>
          </div>
          <div className={`lv-est ${bal && num(bal.allowed) > 0 && est > num(bal.remaining) - num(bal.pending) ? 'bad' : ''}`}>
            About <b>{days(form.daySession === 'Full' ? est : estimate(form.fromDate, form.fromDate, form.daySession))}</b> (Sundays skipped; holidays are also skipped when saved).
            {bal && num(bal.allowed) > 0 && <> Balance: {num(bal.remaining)} left{num(bal.pending) ? `, ${num(bal.pending)} already pending` : ''}.</>}
          </div>
        </Drawer>
      )}
    </div>
  );
}

/** Leave Approval (Principal / Admin): pending queue first, approve or reject with remarks, staff balance on hand. */
export function LeaveApproval({ rights }) {
  const [rows, setRows] = useState(null);
  const [status, setStatus] = useState('Pending');
  const [q, setQ] = useState('');
  const [peek, setPeek] = useState(null);   // { r, balance }
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/leave/requests').then((r) => setRows(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);

  const all = useMemo(() => rows ?? [], [rows]);
  const isToday = (r) => r.status === 'Approved' && String(r.fromDate).slice(0, 10) <= isoDate() && String(r.toDate).slice(0, 10) >= isoDate();
  // 'Today' = approved leave that covers today
  const list = all.filter((r) => (!status || (status === 'Today' ? isToday(r) : r.status === status)) && (!q.trim() || `${r.staffName} ${r.staffCode} ${r.leaveTypeName} ${r.reason}`.toLowerCase().includes(q.trim().toLowerCase())));
  const count = (s) => all.filter((r) => r.status === s).length;
  const onLeaveToday = all.filter(isToday);

  async function decide(r, action) {
    let remarks = '';
    if (action === 'Reject') {
      remarks = await ask({ title: `Reject ${r.staffName}'s leave?`, text: 'The reason is shown to the staff member.', input: 'textarea', placeholder: 'Reason for rejecting', confirmText: 'Reject', danger: true });
      if (remarks == null) return;
      if (!remarks.trim()) { warn('A reason is required to reject.', 'Please check'); return; }
    } else {
      remarks = await ask({ title: `Approve ${days(r.totalDays)} ${r.leaveTypeName}?`, text: `${r.staffName}, ${range(r)}. Remarks are optional.`, input: 'text', placeholder: 'Remarks (optional)', confirmText: 'Approve', required: false });
      if (remarks == null) return;
    }
    try { const { data } = await api.post(`/leave/requests/${r.leaveRequestId}/decision`, { action, remarks }); toast(data.message); setPeek(null); load(); } catch (err) { warn(errorText(err), 'Could not save'); }
  }
  async function showBalance(r) {
    try { const { data } = await api.get(`/leave/balance/${r.staffId}`); setPeek({ r, balance: data }); } catch (err) { warn(errorText(err), 'Could not load'); }
  }

  const acts = (r) => <>
    <button type="button" className="btn small link" onClick={() => showBalance(r)}>Balance</button>
    {rights.canEdit && r.status === 'Pending' && <>
      <button type="button" className="btn small danger" onClick={() => decide(r, 'Reject')}>Reject</button>
      <button type="button" className="btn small primary" onClick={() => decide(r, 'Approve')}>Approve</button>
    </>}
  </>;

  return (
    <div className="lv">
      <div className="page-head">
        <h2>Leave Approval</h2>
        <div className="spacer" />
        <input className="search" placeholder="Search staff, type, reason…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="muted small">Staff leave requests. Approving checks the balance again; rejecting needs a reason. You cannot decide your own leave.</p>
      <Flash error={error} />
      <div className="hw-tiles">
        {['Pending', 'Approved', 'Rejected', 'Cancelled'].map((s) => <button key={s} type="button" className={`hw-tile ${status === s ? 'on' : ''}`} style={{ '--c': STATUS_COLOR[s] }} onClick={() => setStatus(s)}><b>{count(s)}</b><span>{s}</span></button>)}
        <button type="button" className={`hw-tile ${status === '' ? 'on' : ''}`} style={{ '--c': '#0f172a' }} onClick={() => setStatus('')}><b>{all.length}</b><span>All requests</span></button>
        <button type="button" className={`hw-tile ${status === 'Today' ? 'on' : ''}`} style={{ '--c': '#7b4fc4' }} onClick={() => setStatus('Today')} aria-pressed={status === 'Today'}><b>{onLeaveToday.length}</b><span>On leave today</span></button>
      </div>
      {status === 'Today' && <div className="tile-filter small">Showing staff on approved leave today ({fmtDate(isoDate())}). <button type="button" className="link-btn" onClick={() => setStatus('Pending')}>Back to pending</button></div>}
      <div className="lv-list">
        {list.map((r) => <RequestRow key={r.leaveRequestId} r={r} who actions={acts(r)} />)}
        {rows && list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">✅</div><b>{status === 'Pending' ? 'No requests waiting' : status === 'Today' ? 'No staff are on leave today' : 'Nothing here'}</b></div>}
      </div>
      {peek && (
        <Drawer kicker="Leave balance" title={peek.r.staffName} onClose={() => setPeek(null)}
          footer={<><div className="spacer" />{rights.canEdit && peek.r.status === 'Pending' && <><button type="button" className="btn danger" onClick={() => decide(peek.r, 'Reject')}>Reject</button><button type="button" className="btn primary" onClick={() => decide(peek.r, 'Approve')}>Approve</button></>}<button type="button" className="btn" onClick={() => setPeek(null)}>Close</button></>}>
          <RequestRow r={peek.r} />
          <BalanceTiles balance={peek.balance} />
        </Drawer>
      )}
    </div>
  );
}
