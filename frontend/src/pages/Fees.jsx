import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, ask, confirm, saved, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { DashLink, useGo } from '../components/DashLink.jsx';
import { EditBtn, GridTable, useGrid } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { feeLedgerPdf, feeReceiptPdf, inr, rupeesInWords } from '../components/feeReceipt.js';
import { fmtDate, fmtDateTime, isoDate } from '../format.js';

/*
 * Fees & Billing, phase 1 (backend: Controllers/FeesControllers.cs, database/School/33_Fees.sql).
 * Set up once: Financial Year → Fees & Sub-fees → Fee Structure (per class) → Cash Counters → Fee Demands.
 * Every day: Counter Open → Fee Collection (receipts) → Day Close. Reports: Collection Reports, Fee Outstanding.
 * Hostel and transport fees are not part of this module.
 */

// ₹ with Indian grouping; paise show as two digits (₹6,500.50), whole rupees without them unless asked
const rs = (v, d = 0) => `₹${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: d || (Number(v ?? 0) % 1 ? 2 : 0), maximumFractionDigits: 2 })}`;
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (n) => Math.round(n * 100) / 100;
const day = (v) => String(v ?? '').slice(0, 10);
const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
const MODES = [['Cash', '💵', 'allowCash'], ['UPI', '📱', 'allowUpi'], ['Card', '💳', 'allowCard'], ['Cheque', '🧾', 'allowCheque'], ['DD', '🏦', 'allowDd'], ['Bank transfer', '🔁', 'allowBank']];
const MODE_ICON = Object.fromEntries(MODES.map(([m, i]) => [m, i]));
const COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#ea580c', '#db2777', '#16a34a', '#ca8a04', '#475569'];
const initials = (n) => String(n ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Years, classes, fees and counters for the fee screens. */
function useFeeLookups() {
  const [d, setD] = useState(null);
  const reload = useCallback(() => api.get('/fees/lookups').then((r) => setD(r.data)).catch(() => setD({ years: [], classes: [], heads: [], counters: [] })), []);
  useEffect(() => { reload(); }, [reload]);
  return [d, reload];
}
const currentYearId = (years) => (years?.find((y) => y.isCurrent) ?? years?.[0])?.finYearId ?? '';

function YearSelect({ years, value, onChange, label = 'Financial year' }) {
  return (
    <label className="hostel-filter">{label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {!years?.length && <option value="">— Add a financial year first —</option>}
        {(years ?? []).map((y) => <option key={y.finYearId} value={y.finYearId}>{y.yearDisplayName}</option>)}
      </select>
    </label>
  );
}

function Empty({ icon, title, text, children }) {
  return <div className="card fee-empty"><span aria-hidden="true">{icon}</span><b>{title}</b>{text && <p className="muted">{text}</p>}{children}</div>;
}

/* ================================================================================================ dashboard */
export function FeeDashboard() {
  const go = useGo();
  const [look] = useFeeLookups();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/fees/dashboard').then((r) => setD(r.data)).catch((e) => setError(errorText(e))); }, []);
  const t = d?.tiles ?? {};
  const pct = t.demand > 0 ? Math.round((t.collected / t.demand) * 100) : 0;
  const steps = look ? [
    ['Financial year', '📅', look.years.length > 0, 'FEE_YEAR', 'Add 2026-27 and make it current'],
    ['Fees & sub-fees', '🏷️', look.heads.some((h) => h.feeSubHeadId), 'FEE_HEAD', 'e.g. Tuition Fee → Term 1, Term 2, Term 3'],
    ['Fee structure', '🧮', (d?.tiles?.demand ?? 0) > 0 || look.heads.some((h) => h.inStructure > 0), 'FEE_STRUCTURE', 'Amount and due date per class'],
    ['Cash counters', '🏧', look.counters.length > 0, 'FEE_COUNTER', 'Counter, receipt prefix and cashiers'],
    ['Fee demands', '📋', (t.demand ?? 0) > 0, 'FEE_DEMAND', 'Raise the fees for the students'],
  ] : [];
  const setupDone = steps.length && steps.every((s) => s[2]);
  const maxDay = Math.max(1, ...(d?.byDay ?? []).map((x) => Number(x.amount)));
  const modeTotal = (d?.byMode ?? []).reduce((a, x) => a + Number(x.amount), 0);
  const tiles = [
    ['Collected today', rs(t.todayCollected), '#16a34a', '💰', go('FEE_RECEIPTS'), `${t.todayReceipts ?? 0} receipts`],
    [`Fee demand ${t.yearName ?? ''}`, rs(t.demand), '#2563eb', '📋', go('FEE_DEMAND')],
    ['Collected this year', rs(t.collected), '#0d9488', '✅', go('FEE_REPORTS'), `${pct}% of the demand`],
    ['Balance to collect', rs(t.balance), '#ea580c', '⏳', go('FEE_OUTSTANDING')],
    ['Overdue', rs(t.overdue), '#dc2626', '🔔', go('FEE_OUTSTANDING'), `${t.overdueStudents ?? 0} students`],
    ['Counters open', t.openCounters ?? 0, '#7c3aed', '🏧', go('FEE_SESSION')],
  ];
  return (
    <div className="hostel-page">
      <HostelBanner tone="emerald" title="Fees Dashboard" text="Today's collection, this year's demand and balance, and the counters at a glance."
        art={<span className="tc-pump" aria-hidden="true">💰</span>}>
        {go('FEE_COLLECTION') && <DashLink to={go('FEE_COLLECTION')} className="btn primary">💵 Collect fees</DashLink>}
      </HostelBanner>
      <Flash error={error} />
      {!setupDone && steps.length > 0 && (
        <section className="card fee-steps">
          <h3>🚀 Getting started: set up fees in 5 steps</h3>
          <ol>{steps.map(([l, i, done, code, hint], n) => (
            <li key={code} className={done ? 'done' : ''}>
              <span className="fee-step-n">{done ? '✓' : n + 1}</span>
              <span className="fee-step-i" aria-hidden="true">{i}</span>
              <div><b>{l}</b><div className="muted small">{hint}</div></div>
              {go(code) && <DashLink to={go(code)} className="btn small">{done ? 'Open' : 'Set up'}</DashLink>}
            </li>
          ))}</ol>
        </section>
      )}
      <div className="hdash-tiles fee-tiles">
        {tiles.map(([l, v, c, ico, to, sub]) => (
          <DashLink key={l} to={to} className="hdash-tile" style={{ '--tone': c }}>
            <span className="hdash-tile-ico" aria-hidden="true" style={{ fontSize: 20 }}>{ico}</span>
            <div><div className="hdash-tile-v">{d ? v : '…'}</div><div className="hdash-tile-l">{l}</div>{sub && <div className="muted small">{sub}</div>}</div>
          </DashLink>
        ))}
      </div>
      {t.demand > 0 && <div className="card fee-progress"><div className="fee-bar"><i style={{ width: `${Math.min(100, pct)}%` }} /></div><span><b>{pct}%</b> of {t.yearName} collected · {rs(t.balance)} still to come</span></div>}
      <div className="fee-dash-grid">
        <section className="card">
          <h3>📈 Last 14 days</h3>
          {!(d?.byDay ?? []).length ? <p className="muted">No collection in the last 14 days.</p> : (
            <div className="fee-days">{d.byDay.map((x) => (
              <div key={x.label} className="fee-day" title={`${x.label}: ${rs(x.amount)} · ${x.receipts} receipts`}>
                <i style={{ height: `${Math.max(4, (Number(x.amount) / maxDay) * 100)}%` }} /><span>{x.label.slice(0, 5)}</span>
              </div>
            ))}</div>
          )}
        </section>
        <section className="card">
          <h3>💳 How parents paid (30 days)</h3>
          {!modeTotal ? <p className="muted">Nothing collected yet.</p> : d.byMode.map((x) => (
            <div key={x.label} className="fee-mode-row">
              <span>{MODE_ICON[x.label]} {x.label}</span>
              <div className="fee-bar small"><i style={{ width: `${(Number(x.amount) / modeTotal) * 100}%` }} /></div>
              <b>{rs(x.amount)}</b>
            </div>
          ))}
        </section>
        <section className="card">
          <h3>🏧 Counters today</h3>
          {!(d?.counters ?? []).length ? <p className="muted">No counters yet.</p> : d.counters.map((c) => (
            <div key={c.counterId} className="fee-counter-row">
              <span className={`fee-dot ${c.openSessionId ? 'on' : ''}`} />
              <div><b>{c.counterName}</b><div className="muted small">{c.openSessionId ? `Open by ${c.openBy} since ${fmtDateTime(c.openedAt).slice(-8)}` : 'Closed'}</div></div>
              <span className="fee-amt">{rs(c.collectedToday)}<small className="muted"> · {c.receiptsToday}</small></span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

/* =========================================================================================== financial year */
function YearDrawer({ row, onClose, onDone }) {
  const nextStart = () => { const n = new Date(); const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1; return y; };
  const [f, setF] = useState(() => (row ? { ...row, fromDate: day(row.fromDate), toDate: day(row.toDate) } : (() => {
    const y = nextStart();
    return { finYearId: 0, yearName: `${y}-${String(y + 1).slice(2)}`, fromDate: `${y}-04-01`, toDate: `${y + 1}-03-31`, isCurrent: true, isClosed: false };
  })()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const fromChanged = (v) => {
    const y = Number(v.slice(0, 4)); const md = v.slice(5);
    put(md === '04-01' ? { fromDate: v, toDate: `${y + 1}-03-31`, yearName: `${y}-${String(y + 1).slice(2)}` } : { fromDate: v });
  };
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/years', f); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Financial Year" title={row ? `Change ${row.yearName}` : 'Add a financial year'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label>From *<DateInput value={f.fromDate} onChange={(e) => fromChanged(e.target.value)} required /></label>
        <label>To *<DateInput value={f.toDate} onChange={(e) => put({ toDate: e.target.value })} required /></label>
        <label className="wide">Year name *<input maxLength={20} value={f.yearName} onChange={(e) => put({ yearName: e.target.value })} required placeholder="2026-27" /></label>
        <label className="ab-check wide"><input type="checkbox" checked={!!f.isCurrent} onChange={(e) => put({ isCurrent: e.target.checked, isClosed: e.target.checked ? false : f.isClosed })} /> This is the current year (new receipts go into it)</label>
        {row && <label className="ab-check wide"><input type="checkbox" checked={!!f.isClosed} onChange={(e) => put({ isClosed: e.target.checked, isCurrent: e.target.checked ? false : f.isCurrent })} /> Close the year (no more receipts or changes in it)</label>}
      </div>
      <p className="muted small">💡 Pick 1 April as the From date and the rest fills in. Years cannot overlap.</p>
    </Drawer>
  );
}

/** Financial Year screen body: the current year in front (how far into the year, what is collected, next steps), then the other years. */
function YearOverview({ rows, rights, onEdit }) {
  const go = useGo();
  const today = isoDate();
  const marked = rows.find((y) => y.isCurrent) ?? null;
  // no year marked current: still show the open year that today falls in, with the warning above it
  const cur = marked ?? rows.find((y) => !y.isClosed && String(day(y.fromDate)) <= today && String(day(y.toDate)) >= today) ?? null;
  const others = rows.filter((y) => y !== cur);
  const pctOf = (y) => (num(y.demandTotal) > 0 ? Math.min(100, Math.round((num(y.collected) / num(y.demandTotal)) * 100)) : 0);
  const status = (y) => (y.isCurrent ? <span className="status s-ok">● Current</span> : y.isClosed ? <span className="status s-done">🔒 Closed</span>
    : String(day(y.fromDate)) > today ? <span className="status s-info">Upcoming</span> : <span className="status">Open</span>);

  let timeline = null;
  if (cur) {
    const from = day(cur.fromDate); const to = day(cur.toDate);
    const total = Math.max(1, (new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86400000 + 1);
    const gone = Math.min(total, Math.max(0, (new Date(`${today}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86400000 + 1));
    timeline = { pct: Math.round((gone / total) * 100), left: Math.max(0, Math.round(total - gone)), ended: today > to };
  }
  const steps = [
    ['FEE_HEAD', '🏷️', 'Fees & Sub-fees', 'The fees the school charges'],
    ['FEE_STRUCTURE', '🧮', 'Fee Structure', 'Amounts and due dates per class'],
    ['FEE_DEMAND', '📋', 'Fee Demands', 'Raise the fees on the students'],
    ['FEE_COLLECTION', '💵', 'Fee Collection', 'Take payments at the counter'],
    ['FEE_CARRY_FORWARD', '📆', 'Carry Forward', 'Year end: move unpaid fees on'],
  ].filter(([c]) => go(c));
  const yearEndSoon = timeline && (timeline.ended || timeline.left <= 45);

  return (
    <>
      {!marked && <p className="fy-alert">⚠️ No year is marked as current. New receipts need a current year: press ✏️ on the year to use and tick “This is the current year”.</p>}
      {cur && (
        <section className="card fy-current">
          <div className="fy-cur-head">
            <div>
              <span className="fy-kicker">{marked ? 'Current financial year' : 'This year (not marked current)'}</span>
              <h2>{cur.yearName}</h2>
              <span className="muted">{fmtDate(cur.fromDate)} – {fmtDate(cur.toDate)}</span>
            </div>
            <div className="fy-cur-acts">{status(cur)}{rights?.canEdit && <EditBtn onClick={() => onEdit(cur)} />}</div>
          </div>
          <div className="fy-timeline" aria-label={`${timeline.pct}% of the year gone`}>
            <div className="fy-track"><i style={{ width: `${timeline.pct}%` }} /><b style={{ left: `${timeline.pct}%` }} title="Today" /></div>
            <div className="fy-track-labels"><span>Apr</span><span>{timeline.ended ? 'The year has ended: close it after carrying forward the dues.' : `${timeline.left} days left in the year`}</span><span>Mar</span></div>
          </div>
          <div className="fy-stats">
            <div style={{ '--c': '#2563eb' }}><small>Students billed</small><b>{num(cur.students).toLocaleString('en-IN')}</b></div>
            <div style={{ '--c': '#7c3aed' }}><small>Fees raised</small><b>{rs(cur.demandTotal)}</b></div>
            <div style={{ '--c': '#16a34a' }}><small>Collected</small><b>{rs(cur.collected)}</b></div>
            <div style={{ '--c': '#dc2626' }}><small>Still to collect</small><b>{rs(Math.max(0, num(cur.demandTotal) - num(cur.collected)))}</b></div>
            <div className="fy-ring" style={{ '--p': `${pctOf(cur)}%` }}><span><b>{pctOf(cur)}%</b><small>collected</small></span></div>
          </div>
        </section>
      )}

      {steps.length > 0 && (
        <section className="fy-steps">
          <h3>Year set-up, step by step</h3>
          <div className="fy-step-list">
            {steps.map(([c, i, t, s], n) => (
              <DashLink key={c} to={go(c)} className={`fy-step ${c === 'FEE_CARRY_FORWARD' && yearEndSoon ? 'hot' : ''}`}>
                <span className="fy-step-no">{n + 1}</span><i aria-hidden="true">{i}</i><span className="fy-step-text"><b>{t}</b><small>{s}</small></span>
              </DashLink>
            ))}
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="fy-others">
          <h3>{cur ? 'Other years' : 'Financial years'}</h3>
          <div className="fee-cards">
            {others.map((y) => {
              const pct = pctOf(y);
              return (
                <article key={y.finYearId} className={`card fee-year ${y.isClosed ? 'closed' : ''}`}>
                  <header><b>{y.yearName}</b>{status(y)}</header>
                  <div className="muted small">{fmtDate(y.fromDate)} – {fmtDate(y.toDate)}</div>
                  <div className="fee-year-stats"><span><b>{y.students}</b> students</span><span><b>{rs(y.demandTotal)}</b> raised</span><span><b>{rs(y.collected)}</b> collected</span></div>
                  <div className="fee-bar"><i style={{ width: `${pct}%` }} /></div>
                  <footer><span className="muted small">{pct}% collected{num(y.demandTotal) - num(y.collected) > 0 ? ` · ${rs(num(y.demandTotal) - num(y.collected))} unpaid` : ''}</span>{rights?.canEdit && <EditBtn onClick={() => onEdit(y)} />}</footer>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

export function FinancialYears({ rights }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => api.get('/fees/years').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Financial Year" text="Fees, demands and receipts belong to a financial year (1 April to 31 March). Receipt numbers start again from 000001 each year."
        art={<span className="tc-pump" aria-hidden="true">📅</span>}>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add financial year</button>}
      </HostelBanner>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : !rows.length ? <Empty icon="📅" title="No financial year yet" text="Add the current year, e.g. 2026-27 (01/04/2026 to 31/03/2027).">{rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add financial year</button>}</Empty> : (
        <YearOverview rows={rows} rights={rights} onEdit={setEditing} />
      )}
      {editing && <YearDrawer row={editing.finYearId ? editing : null} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}

/* ========================================================================================= fees and sub-fees */
function HeadDrawer({ row, count, onClose, onDone }) {
  const [f, setF] = useState(() => (row ? { ...row, displayOrder: row.headOrder, isActive: row.headActive, color: row.color ?? COLORS[0] }
    : { feeHeadId: 0, headName: '', headCode: '', color: COLORS[count % COLORS.length], displayOrder: count + 1, isActive: true, subs: 'Term 1, Term 2, Term 3' }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const autoCode = (name) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 4) || '';
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/heads', { ...f, displayOrder: Number(f.displayOrder) || 1 });
      if (!row && f.subs?.trim() && data.feeHeadId) {
        const names = [...new Set(f.subs.split(',').map((s) => s.trim()).filter(Boolean))];
        for (let i = 0; i < names.length; i++) await api.post('/fees/sub-heads', { feeSubHeadId: 0, feeHeadId: data.feeHeadId, subHeadName: names[i], displayOrder: i + 1, isActive: true, isRefundable: false });
        saved(`${f.headName} added with ${names.length} sub-fee${names.length === 1 ? '' : 's'}.`);
      } else saved(data.message);
      onDone();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Fees & Sub-fees" title={row ? `Change ${row.headName}` : 'Add a fee'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Fee name *<input maxLength={80} value={f.headName} autoFocus onChange={(e) => put({ headName: e.target.value, headCode: row || f.codeTouched ? f.headCode : autoCode(e.target.value) })} required placeholder="e.g. Tuition Fee" /></label>
        <label>Short code *<input maxLength={10} value={f.headCode} onChange={(e) => put({ headCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''), codeTouched: true })} required placeholder="TF" /></label>
        <label>Order<input type="number" min={1} max={999} value={f.displayOrder} onChange={(e) => put({ displayOrder: e.target.value })} /></label>
        <div className="wide"><span className="muted small">Colour</span><div className="fee-colors">{COLORS.map((c) => <button key={c} type="button" className={f.color === c ? 'on' : ''} style={{ background: c }} onClick={() => put({ color: c })} aria-label={`Colour ${c}`} />)}</div></div>
        {!row && <label className="wide">Sub-fees (instalments), separated by commas<input value={f.subs} onChange={(e) => put({ subs: e.target.value })} placeholder="Term 1, Term 2, Term 3" /><span className="muted small">Each sub-fee gets its own amount and due date in Fee Structure. Leave one name (e.g. "Annual") for a one-time fee.</span></label>}
        {row && <label className="ab-check wide"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> In use</label>}
      </div>
    </Drawer>
  );
}

function SubDrawer({ row, heads, onClose, onDone }) {
  const [f, setF] = useState(() => (row?.feeSubHeadId ? { ...row, displayOrder: row.subOrder, isActive: row.subActive }
    : { feeSubHeadId: 0, feeHeadId: row?.feeHeadId ?? heads[0]?.feeHeadId, subHeadName: '', isRefundable: false, displayOrder: (row?.subCount ?? 0) + 1, isActive: true }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/sub-heads', { ...f, feeHeadId: Number(f.feeHeadId), displayOrder: Number(f.displayOrder) || 1 }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Fees & Sub-fees" title={row?.feeSubHeadId ? `Change ${row.subHeadName}` : 'Add a sub-fee'} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Fee *<select value={f.feeHeadId} onChange={(e) => put({ feeHeadId: e.target.value })}>{heads.map((h) => <option key={h.feeHeadId} value={h.feeHeadId}>{h.headName}</option>)}</select></label>
        <label className="wide">Sub-fee name *<input maxLength={80} autoFocus value={f.subHeadName} onChange={(e) => put({ subHeadName: e.target.value })} required placeholder="e.g. Term 1, Admission, Lab" /></label>
        <label>Order<input type="number" min={1} max={999} value={f.displayOrder} onChange={(e) => put({ displayOrder: e.target.value })} /></label>
        <label className="ab-check"><input type="checkbox" checked={!!f.isRefundable} onChange={(e) => put({ isRefundable: e.target.checked })} /> Refundable (e.g. caution deposit)</label>
        {row?.feeSubHeadId && <label className="ab-check wide"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> In use</label>}
      </div>
    </Drawer>
  );
}

export function FeeHeads({ rights }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [head, setHead] = useState(null);
  const [sub, setSub] = useState(null);
  const load = useCallback(() => api.get('/fees/heads').then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const heads = useMemo(() => {
    const m = new Map();
    (rows ?? []).forEach((r) => {
      if (!m.has(r.feeHeadId)) m.set(r.feeHeadId, { ...r, subs: [] });
      if (r.feeSubHeadId) m.get(r.feeHeadId).subs.push(r);
    });
    return [...m.values()];
  }, [rows]);
  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Fees & Sub-fees" text="A fee (Tuition Fee, Exam Fee, Books…) is split into sub-fees, one per instalment or item (Term 1, Term 2…). Each sub-fee gets its amount and due date per class in Fee Structure."
        art={<span className="tc-pump" aria-hidden="true">🏷️</span>}>
        <div className="hb-stats"><span><b>{heads.length}</b> fees</span><span><b>{heads.reduce((a, h) => a + h.subs.length, 0)}</b> sub-fees</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setHead({})}>+ Add fee</button>}
      </HostelBanner>
      <Flash error={error} />
      {!rows ? <div className="card muted center">Loading…</div> : !heads.length ? <Empty icon="🏷️" title="No fees yet" text="Start with Tuition Fee (Term 1, Term 2, Term 3), then Admission Fee, Exam Fee, Books & Uniform…">{rights?.canAdd && <button type="button" className="btn primary" onClick={() => setHead({})}>+ Add fee</button>}</Empty> : (
        <div className="fee-cards">
          {heads.map((h) => (
            <article key={h.feeHeadId} className={`card fee-head ${h.headActive ? '' : 'off'}`} style={{ '--fc': h.color ?? '#2563eb' }}>
              <header><span className="fee-code">{h.headCode}</span><b>{h.headName}</b>{!h.headActive && <span className="status s-done">Not in use</span>}{rights?.canEdit && <EditBtn onClick={() => setHead(h)} />}</header>
              <ul className="fee-subs">
                {h.subs.map((s) => (
                  <li key={s.feeSubHeadId} className={s.subActive ? '' : 'off'}>
                    <span>{s.subHeadName}{s.isRefundable && <small className="status s-ok">refundable</small>}</span>
                    <span className="muted small">{s.inStructure ? `${s.inStructure} class${s.inStructure === 1 ? '' : 'es'}` : 'not in a structure'}{s.inDemands ? ` · ${s.inDemands} student${s.inDemands === 1 ? '' : 's'}` : ''}</span>
                    {rights?.canEdit && <button type="button" className="btn small ghost" onClick={() => setSub(s)} aria-label={`Change ${s.subHeadName}`}>✏️</button>}
                  </li>
                ))}
                {!h.subs.length && <li className="muted small">No sub-fees yet.</li>}
              </ul>
              {rights?.canAdd && <button type="button" className="btn small" onClick={() => setSub({ feeHeadId: h.feeHeadId, subCount: h.subs.length })}>+ Sub-fee</button>}
            </article>
          ))}
        </div>
      )}
      {head && <HeadDrawer row={head.feeHeadId ? head : null} count={heads.length} onClose={() => setHead(null)} onDone={() => { setHead(null); load(); }} />}
      {sub && <SubDrawer row={sub} heads={heads} onClose={() => setSub(null)} onDone={() => { setSub(null); load(); }} />}
    </div>
  );
}

/* ============================================================================================== fee structure */
export function FeeStructure({ rights }) {
  const [look] = useFeeLookups();
  const [yearId, setYearId] = useState('');
  const [summary, setSummary] = useState(null);
  const [classId, setClassId] = useState(null);
  const [lines, setLines] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  const year = look?.years.find((y) => y.finYearId === yearId);
  const loadSummary = useCallback(() => { if (yearId) api.get('/fees/structure/summary', { params: { finYearId: yearId } }).then((r) => setSummary(r.data)).catch((e) => setError(errorText(e))); }, [yearId]);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { if (summary?.length && !classId) setClassId(summary[0].classId); }, [summary, classId]);
  const toLines = (data) => data.map((l) => ({ ...l, on: l.feeStructureId != null, amount: l.amount ?? '', dueDate: day(l.dueDate), forNewOnly: !!l.forNewOnly }));
  const loadLines = useCallback(() => {
    if (!yearId || !classId) return;
    setLines(null); setDirty(false);
    api.get('/fees/structure', { params: { finYearId: yearId, classId } }).then((r) => setLines(toLines(r.data))).catch((e) => setError(errorText(e)));
  }, [yearId, classId]);
  useEffect(() => { loadLines(); }, [loadLines]);
  const put = (id, p) => { setDirty(true); setLines((ls) => ls.map((l) => (l.feeSubHeadId === id ? { ...l, ...p, on: p.on ?? (p.amount !== undefined ? num(p.amount) > 0 : l.on) } : l))); };
  const pickClass = async (id) => { if (dirty && !(await confirm({ title: 'Leave without saving?', text: 'The changes to this class are not saved.', confirmText: 'Leave' }))) return; setClassId(id); };
  const on = (lines ?? []).filter((l) => l.on && num(l.amount) > 0);
  const totalAll = on.filter((l) => !l.forNewOnly).reduce((a, l) => a + num(l.amount), 0);
  const totalNew = on.reduce((a, l) => a + num(l.amount), 0);
  const groups = useMemo(() => { const m = new Map(); (lines ?? []).forEach((l) => { if (!m.has(l.feeHeadId)) m.set(l.feeHeadId, { ...l, items: [] }); m.get(l.feeHeadId).items.push(l); }); return [...m.values()]; }, [lines]);
  const cls = summary?.find((c) => c.classId === classId);
  const locked = !rights?.canEdit || year?.isClosed;
  async function save() {
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/structure', { finYearId: yearId, classId, lines: lines.map((l) => ({ feeSubHeadId: l.feeSubHeadId, amount: l.on ? num(l.amount) : 0, dueDate: l.dueDate || null, forNewOnly: l.forNewOnly })) });
      saved(data.message); setDirty(false); loadSummary(); loadLines();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function copyFromClass(fromId) {
    if (!fromId) return;
    const { data } = await api.get('/fees/structure', { params: { finYearId: yearId, classId: fromId } });
    const src = new Map(data.filter((l) => l.feeStructureId != null).map((l) => [l.feeSubHeadId, l]));
    setLines((ls) => ls.map((l) => (src.has(l.feeSubHeadId) ? { ...l, on: true, amount: src.get(l.feeSubHeadId).amount, dueDate: day(src.get(l.feeSubHeadId).dueDate), forNewOnly: !!src.get(l.feeSubHeadId).forNewOnly } : { ...l, on: false, amount: '' })));
    setDirty(true);
    saved('Copied. Change what differs and press Save.');
  }
  async function copyYear() {
    const prev = look.years.filter((y) => y.finYearId !== yearId);
    if (!prev.length) { warn('There is no other financial year to copy from.'); return; }
    const from = prev[0];
    if (!(await confirm({ title: `Copy ${from.yearName} into ${year.yearName}?`, text: 'Every class\'s fee lines are copied with due dates moved to the new year. Lines already set here are kept.', confirmText: 'Copy', icon: 'question' }))) return;
    try { const { data } = await api.post('/fees/structure/copy', { fromFinYearId: from.finYearId, toFinYearId: yearId }); saved(data.message); loadSummary(); loadLines(); } catch (e) { warn(errorText(e)); }
  }
  if (look && !look.years.length) return <div className="hostel-page"><Empty icon="📅" title="Add a financial year first" text="Fee Structure needs a financial year (Fees › Financial Year)." /></div>;
  if (look && !look.heads.some((h) => h.feeSubHeadId)) return <div className="hostel-page"><Empty icon="🏷️" title="Add the fees first" text="Add fees and their sub-fees in Fees & Sub-fees, then set the amounts here." /></div>;
  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="Fee Structure" text="For each class, tick the fees it pays and enter the amount and due date. Ticks marked “New only” are charged only to students admitted this year."
        art={<span className="tc-pump" aria-hidden="true">🧮</span>}>
        {rights?.canAdd && year && !year.isClosed && look.years.length > 1 && <button type="button" className="btn" onClick={copyYear}>⧉ Copy from last year</button>}
      </HostelBanner>
      <div className="page-head"><YearSelect years={look?.years} value={yearId} onChange={(v) => { setYearId(v); setClassId(null); }} />{year?.isClosed && <span className="status s-done">🔒 {year.yearName} is closed</span>}</div>
      <Flash error={error} />
      <div className="fee-split">
        <aside className="card fee-classes">
          <h4>Classes</h4>
          {(summary ?? []).map((c) => (
            <button key={c.classId} type="button" className={`fee-class ${c.classId === classId ? 'on' : ''}`} onClick={() => pickClass(c.classId)}>
              <b>{c.className}</b>
              <span className="small">{c.lines ? rs(c.totalExisting) : <span className="muted">not set</span>}</span>
              <span className={`fee-dot ${c.lines ? 'on' : ''}`} title={c.lines ? `${c.lines} fee lines` : 'No fees yet'} />
            </button>
          ))}
        </aside>
        <section className="card fee-lines">
          {!lines ? <p className="muted">Loading…</p> : (
            <>
              <header className="fee-lines-head">
                <div><h3>{cls?.className} · {year?.yearName}</h3><span className="muted small">{cls?.students ?? 0} students now · {cls?.studentsDemanded ?? 0} already have demands</span></div>
                {!locked && <label className="hostel-filter">Copy from class<select value="" onChange={(e) => copyFromClass(Number(e.target.value))}><option value="">— choose —</option>{(summary ?? []).filter((c) => c.lines && c.classId !== classId).map((c) => <option key={c.classId} value={c.classId}>{c.className}</option>)}</select></label>}
              </header>
              <table className="fee-table">
                <thead><tr><th style={{ width: 34 }}></th><th>Fee</th><th style={{ width: 130 }}>Amount (₹)</th><th style={{ width: 150 }}>Due date</th><th style={{ width: 90 }}>New only</th></tr></thead>
                {groups.map((g) => (
                  <tbody key={g.feeHeadId}>
                    <tr className="fee-group"><td colSpan={5}><span className="fee-chip" style={{ '--fc': g.color ?? '#2563eb' }}>{g.headCode}</span> {g.headName}</td></tr>
                    {g.items.map((l) => (
                      <tr key={l.feeSubHeadId} className={l.on ? 'on' : 'off'}>
                        <td><input type="checkbox" checked={l.on} disabled={locked} onChange={(e) => put(l.feeSubHeadId, { on: e.target.checked })} aria-label={`Charge ${l.subHeadName}`} /></td>
                        <td>{l.subHeadName}{l.demanded > 0 && <div className="muted small">{l.demanded} students already charged</div>}</td>
                        <td><input type="number" min={0} step="0.01" className="fee-amt-in" value={l.amount} disabled={locked} placeholder="0" onChange={(e) => put(l.feeSubHeadId, { amount: e.target.value })} /></td>
                        <td>{l.on ? <DateInput value={l.dueDate} min={day(year?.fromDate)} max={day(year?.toDate)} disabled={locked} onChange={(e) => put(l.feeSubHeadId, { dueDate: e.target.value })} /> : <span className="muted small">—</span>}{l.on && !l.dueDate && l.forNewOnly && <div className="muted small">on admission</div>}</td>
                        <td className="center"><input type="checkbox" checked={l.forNewOnly} disabled={locked || !l.on} onChange={(e) => put(l.feeSubHeadId, { forNewOnly: e.target.checked })} aria-label="Only for new students" /></td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
              <footer className="fee-lines-foot">
                <div><span className="muted small">Yearly fee</span><b>{rs(totalAll)}</b><span className="muted small">existing students</span></div>
                <div><span className="muted small">Yearly fee</span><b>{rs(totalNew)}</b><span className="muted small">new admissions</span></div>
                <div className="spacer" />
                {!locked && <button type="button" className="btn" disabled={!dirty || busy} onClick={loadLines}>Undo</button>}
                {!locked && <button type="button" className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : `Save ${cls?.className ?? ''}`}</button>}
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ============================================================================================= cash counters */
function CounterDrawer({ row, users, onClose, onDone }) {
  const [f, setF] = useState(() => {
    if (!row) return { counterId: 0, counterName: '', receiptPrefix: '', allowCash: true, allowUpi: true, allowCard: true, allowCheque: true, allowDd: true, allowBank: true, cashierUserIds: [], isActive: true };
    let ids = []; try { ids = JSON.parse(row.cashierUserIds || '[]'); } catch { /* none */ }
    return { ...row, cashierUserIds: ids };
  });
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const toggle = (id) => put({ cashierUserIds: f.cashierUserIds.includes(id) ? f.cashierUserIds.filter((x) => x !== id) : [...f.cashierUserIds, id] });
  const shown = users.filter((u) => !q || u.userDisplayName.toLowerCase().includes(q.toLowerCase()));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/counters', f); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Cash Counters" title={row ? `Change ${row.counterName}` : 'Add a cash counter'} onClose={onClose} onSubmit={submit} wide
      footer={<><span className="muted small">Receipts: <b>{f.receiptPrefix || 'C1'}/2026-27/000001</b></span><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Flash error={error} />
      <section className="vis-sec">
        <h4><span>1</span> Counter</h4>
        <div className="form-grid drawer-grid">
          <label>Counter name *<input maxLength={60} autoFocus value={f.counterName} onChange={(e) => put({ counterName: e.target.value })} required placeholder="Counter 1 / Main office" /></label>
          <label>Receipt prefix *<input maxLength={8} value={f.receiptPrefix} onChange={(e) => put({ receiptPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} required placeholder="C1" /><span className="muted small">Cannot change once receipts are issued.</span></label>
          {row && <label className="ab-check wide"><input type="checkbox" checked={!!f.isActive} onChange={(e) => put({ isActive: e.target.checked })} /> In use</label>}
        </div>
      </section>
      <section className="vis-sec">
        <h4><span>2</span> Ways to pay at this counter</h4>
        <div className="fee-modes">{MODES.map(([m, i, k]) => <button key={m} type="button" className={`chip ${f[k] ? 'on' : ''}`} aria-pressed={!!f[k]} onClick={() => put({ [k]: !f[k] })}>{f[k] ? '✓ ' : ''}{i} {m}</button>)}</div>
      </section>
      <section className="vis-sec">
        <h4><span>3</span> Cashiers <small className="muted" style={{ fontWeight: 400 }}>({f.cashierUserIds.length} chosen) – the logins that may open this counter</small></h4>
        <input className="search" placeholder="Search login…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="sc-secs">{shown.map((u) => <button key={u.userId} type="button" className={`chip ${f.cashierUserIds.includes(u.userId) ? 'on' : ''}`} onClick={() => toggle(u.userId)} aria-pressed={f.cashierUserIds.includes(u.userId)}>{f.cashierUserIds.includes(u.userId) ? '✓ ' : ''}{u.userDisplayName}</button>)}</div>
      </section>
    </Drawer>
  );
}

export function CashCounters({ rights }) {
  const { rights: can } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => api.get('/fees/counters').then((r) => setD(r.data)).catch((e) => { setError(errorText(e)); setD({ counters: [], users: [] }); }), []);
  useEffect(() => { load(); }, [load]);
  async function roles() {
    if (!(await confirm({ title: 'Set up the Accountant and Cashier roles?', text: 'Accountant: everything in Fees & Billing. Cashier: Fee Collection, Counter Open / Day Close, and viewing dues, receipts and reports. Then give a login one of these roles in User Management.', confirmText: 'Set up', icon: 'question' }))) return;
    try { const { data } = await api.post('/fees/roles', {}); saved(data.message); } catch (e) { warn(errorText(e)); }
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="amber" title="Cash Counters" text="Each counter has its own receipt numbers and cashiers. A cashier opens the counter in the morning, collects fees, and closes the day with the cash count."
        art={<span className="tc-pump" aria-hidden="true">🏧</span>}>
        {can('SCREEN_RIGHTS')?.canEdit && <button type="button" className="btn" onClick={roles}>👥 Set up fee roles</button>}
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add counter</button>}
      </HostelBanner>
      <Flash error={error} />
      {!d ? <div className="card muted center">Loading…</div> : !d.counters.length ? <Empty icon="🏧" title="No counters yet" text="Add Counter 1 with prefix C1 and choose its cashiers.">{rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({})}>+ Add counter</button>}</Empty> : (
        <div className="fee-cards">
          {d.counters.map((c) => (
            <article key={c.counterId} className={`card fee-counter ${c.isActive ? '' : 'off'}`}>
              <header><span className={`fee-dot ${c.openSessionId ? 'on' : ''}`} /><b>{c.counterName}</b><span className="fee-code">{c.receiptPrefix}</span>{rights?.canEdit && <EditBtn onClick={() => setEditing(c)} />}</header>
              <div className="small">{c.openSessionId ? <span className="status s-ok">Open · {c.openBy}</span> : <span className="status">Closed</span>}{!c.isActive && <span className="status s-done">Not in use</span>}</div>
              <div className="fee-modes small">{MODES.filter(([, , k]) => c[k]).map(([m, i]) => <span key={m} className="fee-mode-tag">{i} {m}</span>)}</div>
              <div className="muted small">👤 {c.cashiers || 'No cashiers yet'}</div>
              <footer><span className="muted small">Today</span><b>{rs(c.collectedToday)}</b><span className="muted small">{c.receiptsToday} receipts</span></footer>
            </article>
          ))}
        </div>
      )}
      {editing && <CounterDrawer row={editing.counterId ? editing : null} users={d?.users ?? []} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}

/* ================================================================================================ students */
function StudentSearch({ onPick, autoFocus = true, placeholder = 'Search student: name, admission no., class (e.g. 6 - A) or receipt no.' }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return undefined; }
    const t = setTimeout(() => { setBusy(true); api.get('/fees/students', { params: { q: q.trim() } }).then((r) => setRows(r.data)).catch(() => setRows([])).finally(() => setBusy(false)); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (s) => { onPick(s); setQ(''); setRows([]); };
  return (
    <div className="fee-search">
      <input ref={ref} className="search big" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder}
        onKeyDown={(e) => { if (e.key === 'Enter' && rows[0]) { e.preventDefault(); pick(rows[0]); } if (e.key === 'Escape') setQ(''); }} aria-label="Search student" />
      {q.trim().length >= 2 && (
        <div className="fee-results" role="listbox">
          {busy && !rows.length ? <div className="muted small fee-result">Searching…</div> : !rows.length ? <div className="muted small fee-result">No student found.</div> : rows.map((s) => (
            <button key={s.studentId} type="button" className="fee-result" onClick={() => pick(s)} role="option" aria-selected="false">
              <span className="fee-avatar">{initials(s.studentName)}</span>
              <span><b>{s.studentName}</b><span className="muted small">{s.classSectionName ?? '—'}{s.rollNo ? ` · Roll ${s.rollNo}` : ''} · Adm {s.admissionNo ?? '—'}{s.studentStatus !== 'Active' ? ` · ${s.studentStatus}` : ''}</span></span>
              <span className={`fee-due ${s.overdue > 0 ? 'bad' : s.totalDue > 0 ? '' : 'ok'}`}>{s.totalDue > 0 ? rs(s.totalDue) : 'No dues'}{s.overdue > 0 && <small>{rs(s.overdue)} overdue</small>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StudentCard({ s, onClear }) {
  return (
    <div className="card fee-student">
      <span className="fee-avatar big">{initials(s.studentName)}</span>
      <div><b>{s.studentName}</b><div className="muted small">{s.classSectionName ?? '—'}{s.rollNo ? ` · Roll ${s.rollNo}` : ''} · Adm {s.admissionNo ?? '—'}</div>{s.fatherName && <div className="muted small">Father: {s.fatherName}</div>}</div>
      <div className="spacer" />
      {onClear && <button type="button" className="btn small" onClick={onClear}>Change student</button>}
    </div>
  );
}

/* ================================================================================================= receipts */
async function openReceipt(receiptId, letterhead, mode = 'open') {
  try {
    const { data } = await api.get(`/fees/receipts/${receiptId}`);
    await feeReceiptPdf({ ...data, letterhead, mode });
  } catch (e) { warn(errorText(e), 'Could not open the receipt'); }
}

async function cancelReceipt(r, done) {
  const reason = await ask({ title: `Cancel receipt ${r.receiptNo}?`, text: `${r.studentName} · ${rs(r.totalAmount, 2)}. The receipt stays in the register marked Cancelled and its fees become due again. Give back the money to the parent.`, placeholder: 'Reason, e.g. wrong student chosen', confirmText: 'Cancel the receipt', danger: true });
  if (!reason) return;
  try { const { data } = await api.post(`/fees/receipts/${r.receiptId}/cancel`, { reason }); saved(data.message); done?.(); } catch (e) { warn(errorText(e), 'Could not cancel'); }
}

/* ========================================================================================= counter open form */
function OpenCounter({ counters, onDone }) {
  const free = counters.filter((c) => !c.sessionId);
  const [counterId, setCounterId] = useState(free.find((c) => c.assigned)?.counterId ?? free[0]?.counterId ?? '');
  const [float, setFloat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function open(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/counter/open', { counterId: Number(counterId), openingFloat: num(float) }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  if (!counters.length) return <Empty icon="🏧" title="You are not a cashier of any counter" text="Ask the accountant to add your login to a counter in Cash Counters." />;
  return (
    <form className="card fee-open" onSubmit={open}>
      <h3>☀️ Open your counter to start collecting</h3>
      <Flash error={error} />
      <div className="fee-open-row">
        <div className="fee-counter-pick">{counters.map((c) => (
          <button key={c.counterId} type="button" disabled={!!c.sessionId} className={`chip ${Number(counterId) === c.counterId ? 'on' : ''}`} onClick={() => setCounterId(c.counterId)} aria-pressed={Number(counterId) === c.counterId}>
            🏧 {c.counterName} ({c.receiptPrefix}){c.sessionId ? ` · open by ${c.openBy}` : ''}
          </button>
        ))}</div>
        <label>Cash in the drawer now (₹)<input type="number" min={0} step="0.01" value={float} onChange={(e) => setFloat(e.target.value)} placeholder="0" /></label>
        <button className="btn primary" disabled={busy || !counterId}>{busy ? 'Opening…' : 'Open counter'}</button>
      </div>
    </form>
  );
}

/* ============================================================================================ fee collection */
const blankPay = (mode = 'Cash') => ({ payMode: mode, amount: '', reference: '', bankName: '', chequeDate: isoDate() });

export function FeeCollection({ rights }) {
  const { rights: can } = useAuth();
  const letterhead = useSchoolProfile();
  const [me, setMe] = useState(null);
  const [student, setStudent] = useState(null);
  const [dues, setDues] = useState(null);
  const [history, setHistory] = useState([]);
  const [alloc, setAlloc] = useState({});
  const [pays, setPays] = useState([blankPay()]);
  const [payTouched, setPayTouched] = useState(false);
  const [received, setReceived] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [today, setToday] = useState([]);
  const loadMe = useCallback(() => api.get('/fees/my-counter').then((r) => setMe(r.data)).catch((e) => { setError(errorText(e)); setMe({ counters: [] }); }), []);
  useEffect(() => { loadMe(); }, [loadMe]);
  const session = me?.session;
  const loadToday = useCallback(() => {
    if (!session || !can('FEE_RECEIPTS')) return;
    api.get('/fees/receipts', { params: { from: isoDate(), to: isoDate(), counterId: session.counterId } }).then((r) => setToday(r.data.filter((x) => x.sessionId === session.sessionId))).catch(() => {});
  }, [session, can]);
  useEffect(() => { loadToday(); }, [loadToday]);
  const allowed = MODES.filter(([, , k]) => session?.[k]).map(([m]) => m);

  const [fineNote, setFineNote] = useState('');
  const loadDues = useCallback(async (s, chargeFines = false) => {
    setDues(null); setFineNote('');
    // phase 2: the late fee earned up to today is charged first (when the setting is on), so it is collected now
    if (chargeFines) { try { const { data } = await api.post(`/fees/students/${s.studentId}/apply-fines`); setFineNote(data.message ?? ''); } catch { /* collection goes on without it */ } }
    api.get(`/fees/students/${s.studentId}/dues`, { params: { openOnly: true } }).then((r) => {
      setDues(r.data.dues); setHistory(r.data.receipts.slice(0, 5));
      const now = isoDate();
      setAlloc(Object.fromEntries(r.data.dues.filter((x) => day(x.dueDate) <= now && !x.isClosed).map((x) => [x.demandId, String(r2(x.balance))])));
    }).catch((e) => { setError(errorText(e)); setDues([]); });
  }, []);
  const pick = (s) => { setStudent(s); setDone(null); setError(''); setPays([blankPay(allowed[0] ?? 'Cash')]); setPayTouched(false); setReceived(''); setRemarks(''); loadDues(s, !!rights?.canAdd); };
  const clear = () => { setStudent(null); setDues(null); setAlloc({}); setDone(null); };

  const total = r2(Object.values(alloc).reduce((a, v) => a + num(v), 0));
  const paid = r2(pays.reduce((a, p) => a + num(p.amount), 0));
  useEffect(() => { if (!payTouched && pays.length === 1) setPays((p) => [{ ...p[0], amount: total ? String(total) : '' }]); }, [total, payTouched, pays.length]);
  const left = r2(total - paid);
  const tick = (x, onOff) => setAlloc((a) => { const n = { ...a }; if (onOff) n[x.demandId] = String(r2(x.balance)); else delete n[x.demandId]; return n; });
  const setAmt = (x, v) => setAlloc((a) => ({ ...a, [x.demandId]: v }));
  const spread = () => {
    let rest = num(received); const n = {};
    for (const x of (dues ?? []).filter((d) => !d.isClosed)) { if (rest <= 0) break; const take = Math.min(rest, Number(x.balance)); n[x.demandId] = String(r2(take)); rest = r2(rest - take); }
    setAlloc(n);
    if (rest > 0) warn(`₹${inr(rest)} is more than all the dues. Only ${rs(num(received) - rest, 2)} is taken.`);
  };
  // typing an amount in a split row takes it off the first row, so the payments keep matching the fees
  const putPay = (i, p) => {
    setPayTouched(true);
    setPays((ps) => {
      const n = ps.map((x, j) => (j === i ? { ...x, ...p } : x));
      if (i > 0 && p.amount !== undefined) {
        const rest = r2(total - n.slice(1).reduce((a, x) => a + num(x.amount), 0));
        n[0] = { ...n[0], amount: rest > 0 ? String(rest) : '' };
      }
      return n;
    });
  };
  const overBalance = (dues ?? []).find((x) => num(alloc[x.demandId]) > Number(x.balance) + 0.001);

  async function collect() {
    setBusy(true); setError('');
    try {
      const body = {
        studentId: student.studentId, remarks,
        allocations: Object.entries(alloc).filter(([, v]) => num(v) > 0).map(([k, v]) => ({ demandId: Number(k), amount: num(v) })),
        payments: pays.filter((p) => num(p.amount) > 0).map((p) => ({ ...p, amount: num(p.amount), chequeDate: ['Cheque', 'DD'].includes(p.payMode) ? p.chequeDate : null })),
      };
      const { data } = await api.post('/fees/receipts', body);
      saved(data.message);
      setDone({ receiptId: data.receiptId, receiptNo: data.receiptNo, amount: total, student });
      loadMe(); loadToday();
      openReceipt(data.receiptId, letterhead);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  if (!me) return <div className="hostel-page"><div className="card muted center">Loading…</div></div>;
  const totals = Object.fromEntries((me.totals ?? []).map((t) => [t.payMode, t]));
  return (
    <div className="hostel-page fee-collect">
      <HostelBanner tone="green" title="Fee Collection" text="Find the student, tick what is being paid, enter how it is paid, and save. The receipt opens for printing."
        art={<span className="tc-pump" aria-hidden="true">💵</span>}>
        {session && <div className="hb-stats"><span><b>{session.counterName}</b> open</span><span><b>{today.filter((r) => r.status === 'Active').length}</b> receipts</span><span><b>{rs(totals.Cash?.expected)}</b> cash in drawer</span></div>}
      </HostelBanner>
      <Flash error={!student ? error : ''} />
      {!session ? (can('FEE_SESSION')?.canAdd ? <OpenCounter counters={me.counters} onDone={loadMe} /> : <Empty icon="🔒" title="Your counter is not open" text="Ask the accountant to give you the Cashier role, or to open the counter for you." />) : (
        <>
          <div className="fee-session-bar"><span className="fee-dot on" /> <b>{session.counterName}</b> <span className="muted small">open since {fmtDateTime(session.openedAt)}</span><div className="spacer" />{can('FEE_SESSION') && <DashLink to="/app/fee_session" className="btn small">🌙 Day close</DashLink>}</div>
          {!student ? (
            <div className="card fee-start"><h3>🔎 Who is paying?</h3><StudentSearch onPick={pick} /><p className="muted small">Tip: type 3 letters of the name and press Enter to pick the first student.</p></div>
          ) : done ? (
            <div className="card fee-done">
              <div className="fee-done-tick" aria-hidden="true">✓</div>
              <h2>{rs(done.amount, 2)} received</h2>
              <p>Receipt <b>{done.receiptNo}</b> · {done.student.studentName}</p>
              <div className="fee-done-acts">
                <button type="button" className="btn" onClick={() => openReceipt(done.receiptId, letterhead)}>🖨️ Print again</button>
                <button type="button" className="btn" onClick={() => openReceipt(done.receiptId, letterhead, 'download')}>⬇️ Download PDF</button>
                <button type="button" className="btn" onClick={() => pick(done.student)}>➕ More for this student</button>
                <button type="button" className="btn primary" autoFocus onClick={clear}>Next student ›</button>
              </div>
            </div>
          ) : (
            <div className="fee-pay-grid">
              <div>
                <StudentCard s={student} onClear={clear} />
                <section className="card">
                  <header className="fee-lines-head"><h3>What is being paid</h3>
                    <div className="fee-quick"><input type="number" min={0} step="0.01" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="Amount received" aria-label="Amount received" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); spread(); } }} /><button type="button" className="btn small" onClick={spread} disabled={!num(received)}>Fill oldest first</button></div>
                  </header>
                  {fineNote && <p className="fee-warn">⏰ {fineNote}</p>}
                  {!dues ? <p className="muted">Loading…</p> : !dues.length ? <Empty icon="🎉" title="Nothing due" text="This student has paid every fee raised so far." /> : (
                    <table className="fee-table">
                      <thead><tr><th style={{ width: 30 }}></th><th>Fee</th><th>Due</th><th className="right">Balance</th><th className="right" style={{ width: 130 }}>Paying now</th></tr></thead>
                      <tbody>{dues.map((x) => {
                        const on = alloc[x.demandId] !== undefined;
                        return (
                          <tr key={x.demandId} className={`${on ? 'on' : ''} ${x.daysOverdue > 0 ? 'late' : ''}`}>
                            <td><input type="checkbox" checked={on} disabled={x.isClosed} onChange={(e) => tick(x, e.target.checked)} aria-label={`Pay ${x.subHeadName}`} /></td>
                            <td><span className="fee-chip" style={{ '--fc': x.color ?? '#2563eb' }}>{x.headCode}</span> {x.headName} · {x.subHeadName}<div className="muted small">{x.yearName}{x.fineReason ? ` · ${x.fineReason}` : ''}{x.paid > 0 ? ` · ${rs(x.paid)} paid` : ''}{x.concessionAmount > 0 ? ` · ${rs(x.concessionAmount)} concession` : ''}{x.waivedAmount > 0 ? ` · ${rs(x.waivedAmount)} waived` : ''}</div></td>
                            <td>{fmtDate(x.dueDate)}{x.daysOverdue > 0 && <div className="fee-late">{x.daysOverdue} days late</div>}</td>
                            <td className="right">{rs(x.balance, 2)}</td>
                            <td className="right"><input type="number" min={0} step="0.01" className="fee-amt-in" value={alloc[x.demandId] ?? ''} placeholder="0" disabled={x.isClosed}
                              onChange={(e) => (e.target.value === '' ? tick(x, false) : setAmt(x, e.target.value))} /></td>
                          </tr>
                        );
                      })}</tbody>
                      <tfoot><tr><td colSpan={3}><span className="muted small">Total due {rs(dues.reduce((a, x) => a + Number(x.balance), 0), 2)}</span></td><td className="right"><b>Paying</b></td><td className="right"><b>{rs(total, 2)}</b></td></tr></tfoot>
                    </table>
                  )}
                  {overBalance && <p className="fee-warn">⚠️ {overBalance.subHeadName}: more than its balance.</p>}
                </section>
                {history.length > 0 && <section className="card"><h4>Earlier receipts</h4><ul className="fee-hist">{history.map((h) => <li key={h.receiptId} className={h.status === 'Cancelled' ? 'off' : ''}><button type="button" className="link" onClick={() => openReceipt(h.receiptId, letterhead)}>{h.receiptNo}</button><span className="muted small">{fmtDate(h.receiptDate)}</span><b>{rs(h.totalAmount)}</b>{h.status === 'Cancelled' && <span className="status s-done">Cancelled</span>}</li>)}</ul></section>}
              </div>
              <aside className="card fee-payside">
                <h3>How is it paid?</h3>
                {pays.map((p, i) => (
                  <div key={i} className="fee-payrow">
                    <div className="fee-modes">{allowed.map((m) => <button key={m} type="button" className={`chip ${p.payMode === m ? 'on' : ''}`} onClick={() => putPay(i, { payMode: m })} aria-pressed={p.payMode === m}>{MODE_ICON[m]} {m}</button>)}</div>
                    <div className="fee-payfields">
                      <label>Amount (₹)<input type="number" min={0} step="0.01" value={p.amount} onChange={(e) => putPay(i, { amount: e.target.value })} /></label>
                      {p.payMode !== 'Cash' && <label>{p.payMode === 'UPI' ? 'UPI ref / UTR no.' : p.payMode === 'Card' ? 'Card / approval no.' : p.payMode === 'Bank transfer' ? 'Transaction ref' : `${p.payMode} no.`} *<input maxLength={60} value={p.reference} onChange={(e) => putPay(i, { reference: e.target.value })} /></label>}
                      {['Cheque', 'DD'].includes(p.payMode) && <><label>Bank *<input maxLength={80} value={p.bankName} onChange={(e) => putPay(i, { bankName: e.target.value })} /></label><label>{p.payMode} date *<DateInput value={p.chequeDate} onChange={(e) => putPay(i, { chequeDate: e.target.value })} /></label></>}
                    </div>
                    {pays.length > 1 && <button type="button" className="btn small ghost" onClick={() => { setPayTouched(true); setPays((ps) => ps.filter((_, j) => j !== i)); }}>Remove</button>}
                  </div>
                ))}
                {pays.length < 4 && allowed.length > 1 && <button type="button" className="btn small" onClick={() => { setPayTouched(true); setPays((ps) => [...ps, { ...blankPay(allowed.find((m) => !ps.some((x) => x.payMode === m)) ?? allowed[0]), amount: left > 0 ? String(left) : '' }]); }}>+ Split payment (e.g. part cash, part UPI)</button>}
                <label className="fee-remarks">Remarks<input maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></label>
                <div className="fee-sum">
                  <div><span>Fees paid</span><b>{rs(total, 2)}</b></div>
                  <div><span>Payments</span><b>{rs(paid, 2)}</b></div>
                  <div className={left === 0 ? 'ok' : 'bad'}><span>{left === 0 ? 'Matches ✓' : left > 0 ? 'Still to enter' : 'Too much'}</span><b>{rs(Math.abs(left), 2)}</b></div>
                </div>
                {total > 0 && <p className="muted small fee-words">{rupeesInWords(total)}</p>}
                <Flash error={error} />
                <button type="button" className="btn primary big" disabled={busy || !rights?.canAdd || total <= 0 || left !== 0 || !!overBalance} onClick={collect}>{busy ? 'Saving…' : `✓ Collect ${rs(total, 2)} & print`}</button>
              </aside>
            </div>
          )}
          {today.length > 0 && (
            <section className="card fee-today">
              <h3>Today at {session.counterName} <span className="muted small">({today.filter((r) => r.status === 'Active').length} receipts · {rs(today.filter((r) => r.status === 'Active').reduce((a, r) => a + Number(r.totalAmount), 0))})</span></h3>
              <ul className="fee-hist">{today.map((r) => (
                <li key={r.receiptId} className={r.status === 'Cancelled' ? 'off' : ''}>
                  <button type="button" className="link" onClick={() => openReceipt(r.receiptId, letterhead)}>{r.receiptNo}</button>
                  <span>{r.studentName} <span className="muted small">{r.classSectionName}</span></span>
                  <span className="muted small">{r.modes}</span><b>{rs(r.totalAmount, 2)}</b>
                  {r.status === 'Cancelled' ? <span className="status s-done">Cancelled</span> : rights?.canAdd && <button type="button" className="btn small danger" onClick={() => cancelReceipt(r, () => { loadToday(); loadMe(); if (student) loadDues(student); })}>Cancel</button>}
                </li>
              ))}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* =================================================================================== counter open / day close */
const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1];

function CloseForm({ sessionId, title, onDone }) {
  const [totals, setTotals] = useState(null);
  const [denoms, setDenoms] = useState({});
  const [counted, setCounted] = useState({});
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/fees/sessions/${sessionId}/totals`).then((r) => { setTotals(r.data); setCounted(Object.fromEntries(r.data.filter((t) => t.payMode !== 'Cash').map((t) => [t.payMode, String(t.expected)]))); }).catch((e) => setError(errorText(e)));
  }, [sessionId]);
  const cash = NOTES.reduce((a, n) => a + n * num(denoms[n]), 0);
  const useDenoms = Object.values(denoms).some((v) => num(v) > 0);
  const cashCounted = useDenoms ? cash : num(counted.Cash);
  const rows = (totals ?? []).filter((t) => t.payMode === 'Cash' || Number(t.expected) > 0);
  const expected = (totals ?? []).reduce((a, t) => a + Number(t.expected), 0);
  const countedAll = rows.reduce((a, t) => a + (t.payMode === 'Cash' ? cashCounted : num(counted[t.payMode])), 0);
  const diff = r2(countedAll - expected);
  async function close() {
    if (!(await confirm({ title: `Close ${title}?`, text: diff === 0 ? 'The count matches. After closing, no more receipts can be taken in this session.' : `The count differs by ${rs(diff, 2)}. Your remark is saved with the day close.`, confirmText: 'Close the day', icon: 'question' }))) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/fees/counter/close', { sessionId, counted: Object.fromEntries(rows.map((t) => [t.payMode, t.payMode === 'Cash' ? cashCounted : num(counted[t.payMode])])), denominations: useDenoms ? Object.fromEntries(Object.entries(denoms).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, num(v)])) : null, remarks });
      saved(data.message); onDone();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!totals) return <p className="muted">Loading…</p>;
  return (
    <div className="fee-close">
      <Flash error={error} />
      <div className="fee-close-grid">
        <section>
          <h4>💵 Count the cash</h4>
          <table className="fee-table fee-denoms"><tbody>
            {NOTES.map((n) => <tr key={n}><td>₹{n} {n >= 10 ? 'notes' : 'coins'}</td><td>×</td><td><input type="number" min={0} step={1} value={denoms[n] ?? ''} onChange={(e) => setDenoms((d) => ({ ...d, [n]: e.target.value }))} aria-label={`Number of ₹${n}`} /></td><td className="right">{num(denoms[n]) ? rs(n * num(denoms[n])) : ''}</td></tr>)}
          </tbody><tfoot><tr><td colSpan={3}><b>Cash counted</b></td><td className="right"><b>{rs(cash)}</b></td></tr></tfoot></table>
          {!useDenoms && <label>…or enter the cash total (₹)<input type="number" min={0} step="0.01" value={counted.Cash ?? ''} onChange={(e) => setCounted((c) => ({ ...c, Cash: e.target.value }))} /></label>}
        </section>
        <section>
          <h4>🧮 Expected vs counted</h4>
          <table className="fee-table"><thead><tr><th>Mode</th><th className="right">Expected</th><th className="right">Counted</th><th className="right">Diff.</th></tr></thead>
            <tbody>{rows.map((t) => {
              const c = t.payMode === 'Cash' ? cashCounted : num(counted[t.payMode]); const d = r2(c - Number(t.expected));
              return (
                <tr key={t.payMode}><td>{MODE_ICON[t.payMode]} {t.payMode}<div className="muted small">{t.payments} payments{t.payMode === 'Cash' ? ' + opening cash' : ''}</div></td><td className="right">{rs(t.expected, 2)}</td>
                  <td className="right">{t.payMode === 'Cash' ? rs(c, 2) : <input type="number" min={0} step="0.01" className="fee-amt-in" value={counted[t.payMode] ?? ''} onChange={(e) => setCounted((x) => ({ ...x, [t.payMode]: e.target.value }))} />}</td>
                  <td className={`right ${d ? 'fee-bad' : 'fee-ok'}`}>{d ? rs(d, 2) : '✓'}</td></tr>
              );
            })}</tbody>
            <tfoot><tr><td><b>Total</b></td><td className="right"><b>{rs(expected, 2)}</b></td><td className="right"><b>{rs(countedAll, 2)}</b></td><td className={`right ${diff ? 'fee-bad' : 'fee-ok'}`}><b>{diff ? rs(diff, 2) : '✓'}</b></td></tr></tfoot>
          </table>
          <label>Remarks{diff !== 0 ? ' * (the count differs)' : ''}<textarea rows={2} maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={diff ? 'e.g. ₹10 short – change given' : 'Optional'} /></label>
          <button type="button" className="btn primary big" disabled={busy || (diff !== 0 && remarks.trim().length < 5)} onClick={close}>{busy ? 'Closing…' : '🌙 Close the day'}</button>
        </section>
      </div>
    </div>
  );
}

export function CounterSession({ rights }) {
  const [me, setMe] = useState(null);
  const [from, setFrom] = useState(plus(-30));
  const [to, setTo] = useState(isoDate());
  const [rows, setRows] = useState(null);
  const [closing, setClosing] = useState(null);
  const [error, setError] = useState('');
  const loadMe = useCallback(() => api.get('/fees/my-counter').then((r) => setMe(r.data)).catch((e) => { setError(errorText(e)); setMe({ counters: [] }); }), []);
  const loadRows = useCallback(() => api.get('/fees/sessions', { params: { from, to } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), [from, to]);
  useEffect(() => { loadMe(); }, [loadMe]);
  useEffect(() => { loadRows(); }, [loadRows]);
  const reload = () => { loadMe(); loadRows(); setClosing(null); };
  const columns = useMemo(() => [
    { key: 'd', label: 'Opened', text: (r) => fmtDateTime(r.openedAt) },
    { key: 'c', label: 'Counter', text: (r) => r.counterName, filter: 'select' },
    { key: 'u', label: 'Cashier', text: (r) => r.cashierName, filter: 'select' },
    { key: 's', label: 'Status', text: (r) => r.status, filter: 'select', cell: (r) => <span className={`status ${r.status === 'Open' ? 's-ok' : ''}`}>{r.status}</span> },
    { key: 'n', label: 'Receipts', text: (r) => String(r.receipts) },
    { key: 'amt', label: 'Collected', text: (r) => String(r.collected), cell: (r) => <b>{rs(r.collected, 2)}</b> },
    { key: 'cl', label: 'Closed', text: (r) => (r.closedAt ? fmtDateTime(r.closedAt) : '') },
    { key: 'diff', label: 'Difference', text: (r) => (r.difference != null ? String(r.difference) : ''), cell: (r) => (r.difference == null ? '—' : Number(r.difference) === 0 ? <span className="fee-ok">✓ matched</span> : <span className="fee-bad">{rs(r.difference, 2)}</span>) },
    { key: 'rm', label: 'Remarks', text: (r) => r.closeRemarks ?? '' },
  ], []);
  const grid = useGrid(rows ?? [], columns, { id: 'fee-sessions', title: 'Counter sessions', pageSize: 25 });
  const session = me?.session;
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Counter Open / Day Close" text="Open your counter in the morning with the cash in the drawer. At the end of the day count the cash, check the UPI / card / cheque totals and close."
        art={<span className="tc-pump" aria-hidden="true">🌙</span>} />
      <Flash error={error} />
      {me && (session ? (
        <section className="card">
          <h3>🏧 {session.counterName} · open since {fmtDateTime(session.openedAt)} <span className="muted small">(opening cash {rs(session.openingFloat, 2)})</span></h3>
          {rights?.canEdit ? <CloseForm sessionId={session.sessionId} title={session.counterName} onDone={reload} /> : <p className="muted">You do not have the right to close the day.</p>}
        </section>
      ) : rights?.canAdd ? <OpenCounter counters={me.counters} onDone={reload} /> : null)}
      <div className="page-head tc-range">
        <h3>Day closes</h3>
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      <GridTable grid={grid} rowKey={(r) => r.sessionId} loading={!rows} total={rows?.length ?? 0} empty="No counter sessions in these dates."
        actions={rights?.canEdit ? (r) => (r.status === 'Open' && r.sessionId !== session?.sessionId ? <button type="button" className="btn small" onClick={() => setClosing(r)}>Close</button> : null) : null} />
      {closing && (
        <Drawer kicker="Day Close" title={`Close ${closing.counterName} (${closing.cashierName})`} onClose={() => setClosing(null)} wide footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setClosing(null)}>Cancel</button></>}>
          <CloseForm sessionId={closing.sessionId} title={closing.counterName} onDone={reload} />
        </Drawer>
      )}
    </div>
  );
}

/* ================================================================================================ fee demands */
function DemandGenerate({ look, rights }) {
  const [yearId, setYearId] = useState(currentYearId(look.years));
  const [summary, setSummary] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const year = look.years.find((y) => y.finYearId === yearId);
  const loadSummary = useCallback(() => { if (yearId) api.get('/fees/structure/summary', { params: { finYearId: yearId } }).then((r) => setSummary(r.data)).catch((e) => setError(errorText(e))); }, [yearId]);
  useEffect(() => { loadSummary(); setChosen([]); setPreview(null); }, [loadSummary]);
  useEffect(() => {
    if (!chosen.length) { setPreview(null); return; }
    api.get('/fees/demand/preview', { params: { finYearId: yearId, classIds: chosen.join(',') } }).then((r) => setPreview(r.data)).catch((e) => setError(errorText(e)));
  }, [chosen, yearId]);
  const ready = (summary ?? []).filter((c) => c.lines > 0);
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const tot = (preview ?? []).reduce((a, p) => ({ lines: a.lines + p.toCreate, students: a.students + p.studentsToGet, amount: a.amount + Number(p.amountToRaise) }), { lines: 0, students: 0, amount: 0 });
  async function generate() {
    if (!(await confirm({ title: `Raise fees for ${tot.students} students?`, text: `${tot.lines} fee lines, ${rs(tot.amount)} in ${year.yearName}. Students who already have a fee are skipped, so this is safe to run again.`, confirmText: 'Raise the fees', icon: 'question' }))) return;
    setBusy(true); setError('');
    try { const { data } = await api.post('/fees/demand/generate', { finYearId: yearId, classIds: chosen }); saved(data.message); loadSummary(); setChosen([...chosen]); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="page-head"><YearSelect years={look.years} value={yearId} onChange={setYearId} /></div>
      <Flash error={error} />
      <section className="card">
        <h3><span className="fee-step-n">1</span> Choose the classes</h3>
        {!summary ? <p className="muted">Loading…</p> : !ready.length ? <p className="muted">No class has a fee structure for {year?.yearName} yet. Set it in Fee Structure first.</p> : (
          <>
            <div className="sc-secs">
              <button type="button" className="chip" onClick={() => setChosen(chosen.length === ready.length ? [] : ready.map((c) => c.classId))}>{chosen.length === ready.length ? 'Clear all' : '✓ All classes'}</button>
              {ready.map((c) => <button key={c.classId} type="button" className={`chip ${chosen.includes(c.classId) ? 'on' : ''}`} onClick={() => toggle(c.classId)} aria-pressed={chosen.includes(c.classId)}>{chosen.includes(c.classId) ? '✓ ' : ''}{c.className} <small className="muted">{c.studentsDemanded}/{c.students}</small></button>)}
            </div>
            <p className="muted small">The small numbers show students who already have fees / students in the class. Classes without a fee structure are not listed.</p>
          </>
        )}
      </section>
      {preview && (
        <section className="card">
          <h3><span className="fee-step-n">2</span> Check what will be raised</h3>
          <table className="fee-table">
            <thead><tr><th>Class</th><th className="right">Students</th><th className="right">Fee lines in structure</th><th className="right">Already raised</th><th className="right">New lines</th><th className="right">Amount</th></tr></thead>
            <tbody>{preview.map((p) => <tr key={p.classId}><td><b>{p.className}</b></td><td className="right">{p.students}</td><td className="right">{p.structureLines}</td><td className="right">{p.existing}</td><td className="right"><b>{p.toCreate}</b></td><td className="right">{rs(p.amountToRaise)}</td></tr>)}</tbody>
            <tfoot><tr><td><b>Total</b></td><td /><td /><td /><td className="right"><b>{tot.lines}</b></td><td className="right"><b>{rs(tot.amount)}</b></td></tr></tfoot>
          </table>
          <div className="fee-lines-foot"><span className="muted small">“New only” fees go only to students admitted in {year?.yearName}. A fee due “on admission” falls due on the admission date.</span><div className="spacer" />
            {rights?.canAdd && <button type="button" className="btn primary" disabled={busy || !tot.lines || year?.isClosed} onClick={generate}>{busy ? 'Raising…' : tot.lines ? `✓ Raise ${tot.lines} fee lines` : 'Nothing new to raise'}</button>}</div>
        </section>
      )}
    </>
  );
}

function StudentDues({ look, rights }) {
  const [student, setStudent] = useState(null);
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback((s) => api.get(`/fees/students/${s.studentId}/dues`).then((r) => setRows(r.data.dues)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { if (student) load(student); }, [student, load]);
  async function waive(x) {
    const max = r2(Number(x.amount) - Number(x.concessionAmount) - Number(x.paid));
    const amount = await ask({ title: `Waive ${x.headName} · ${x.subHeadName}`, text: `Up to ${rs(max, 2)} can be waived (enter 0 to remove a waiver).`, input: 'number', value: String(x.waivedAmount > 0 ? x.waivedAmount : x.balance), confirmText: 'Next' });
    if (amount == null || amount === '') return;
    let reason = '';
    if (num(amount) > 0) { reason = await ask({ title: 'Reason for the waiver', placeholder: 'e.g. Sibling joined mid-term, approved by the Principal', confirmText: 'Waive' }); if (!reason) return; }
    try { const { data } = await api.post('/fees/demand/waive', { demandId: x.demandId, waivedAmount: num(amount), reason }); saved(data.message); load(student); } catch (e) { warn(errorText(e)); }
  }
  const total = (rows ?? []).reduce((a, x) => ({ amt: a.amt + Number(x.amount), red: a.red + Number(x.waivedAmount) + Number(x.concessionAmount), paid: a.paid + Number(x.paid), bal: a.bal + Number(x.balance) }), { amt: 0, red: 0, paid: 0, bal: 0 });
  return (
    <>
      {!student ? <div className="card fee-start"><h3>🔎 Find the student</h3><StudentSearch onPick={setStudent} /></div> : (
        <>
          <StudentCard s={student} onClear={() => { setStudent(null); setRows(null); }} />
          <Flash error={error} />
          <section className="card">
            <header className="fee-lines-head"><h3>All fees of {student.studentName}</h3>{rights?.canAdd && <button type="button" className="btn small" onClick={() => setAdding(true)}>+ Add a fee</button>}</header>
            {!rows ? <p className="muted">Loading…</p> : !rows.length ? <p className="muted">No fees raised for this student yet.</p> : (
              <table className="fee-table">
                <thead><tr><th>Fee</th><th>Due</th><th className="right">Amount</th><th className="right">Waived</th><th className="right">Paid</th><th className="right">Balance</th><th /></tr></thead>
                <tbody>{rows.map((x) => (
                  <tr key={x.demandId} className={x.daysOverdue > 0 ? 'late' : ''}>
                    <td><span className="fee-chip" style={{ '--fc': x.color ?? '#2563eb' }}>{x.headCode}</span> {x.headName} · {x.subHeadName}<div className="muted small">{x.yearName} · {x.className}{x.source === 'Manual' ? ' · added by hand' : ''}{x.fineReason ? ` · ${x.fineReason}` : ''}{x.concessionAmount > 0 ? ` · ${rs(x.concessionAmount, 2)} concession` : ''}{x.waiveReason ? ` · waiver: ${x.waiveReason}` : ''}</div></td>
                    <td>{fmtDate(x.dueDate)}{x.daysOverdue > 0 && <div className="fee-late">{x.daysOverdue} days late</div>}</td>
                    <td className="right">{rs(x.amount, 2)}</td><td className="right">{x.waivedAmount > 0 ? rs(x.waivedAmount, 2) : '—'}</td><td className="right">{rs(x.paid, 2)}</td>
                    <td className="right">{Number(x.balance) > 0 ? <b>{rs(x.balance, 2)}</b> : <span className="fee-ok">✓ Paid</span>}</td>
                    <td>{rights?.canEdit && !x.isClosed && (Number(x.balance) > 0 || x.waivedAmount > 0) && <button type="button" className="btn small ghost" onClick={() => waive(x)}>Waive</button>}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><td colSpan={2}><b>Total</b></td><td className="right"><b>{rs(total.amt, 2)}</b></td><td className="right">{rs(total.red, 2)}</td><td className="right">{rs(total.paid, 2)}</td><td className="right"><b>{rs(total.bal, 2)}</b></td><td /></tr></tfoot>
              </table>
            )}
          </section>
        </>
      )}
      {adding && <AddFeeDrawer student={student} look={look} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(student); }} />}
    </>
  );
}

function AddFeeDrawer({ student, look, onClose, onDone }) {
  const subs = look.heads.filter((h) => h.feeSubHeadId && h.subActive && h.headActive);
  const [f, setF] = useState({ finYearId: currentYearId(look.years), feeSubHeadId: subs[0]?.feeSubHeadId ?? '', amount: '', dueDate: isoDate() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post('/fees/demand/add', { studentId: student.studentId, finYearId: Number(f.finYearId), feeSubHeadId: Number(f.feeSubHeadId), amount: num(f.amount), dueDate: f.dueDate }); saved(data.message); onDone(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Fee Demands" title={`Add a fee to ${student.studentName}`} onClose={onClose} onSubmit={submit}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Add fee'}</button></>}>
      <Flash error={error} />
      <div className="form-grid drawer-grid">
        <label className="wide">Financial year *<select value={f.finYearId} onChange={(e) => put({ finYearId: e.target.value })}>{look.years.filter((y) => !y.isClosed).map((y) => <option key={y.finYearId} value={y.finYearId}>{y.yearName}</option>)}</select></label>
        <label className="wide">Fee *<select value={f.feeSubHeadId} onChange={(e) => put({ feeSubHeadId: e.target.value })}>{subs.map((s) => <option key={s.feeSubHeadId} value={s.feeSubHeadId}>{s.headName} · {s.subHeadName}</option>)}</select></label>
        <label>Amount (₹) *<input type="number" min={1} step="0.01" value={f.amount} onChange={(e) => put({ amount: e.target.value })} required /></label>
        <label>Due date *<DateInput value={f.dueDate} onChange={(e) => put({ dueDate: e.target.value })} required /></label>
      </div>
      <p className="muted small">Use this for a one-off fee or a student who joined after the fees were raised (or press Raise fees again for the class).</p>
    </Drawer>
  );
}

export function FeeDemands({ rights }) {
  const [look] = useFeeLookups();
  const [tab, setTab] = useState('raise');
  return (
    <div className="hostel-page">
      <HostelBanner tone="rose" title="Fee Demands" text="Raise the fees of the year for the students of a class from its fee structure, then see, waive or add a student's fees."
        art={<span className="tc-pump" aria-hidden="true">📋</span>} />
      <div className="fee-tabs" role="tablist">
        {[['raise', '📋 Raise fees for classes'], ['student', '👤 A student\'s fees']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {!look ? <div className="card muted center">Loading…</div> : !look.years.length ? <Empty icon="📅" title="Add a financial year first" /> : tab === 'raise' ? <DemandGenerate look={look} rights={rights} /> : <StudentDues look={look} rights={rights} />}
    </div>
  );
}

/* ============================================================================================ receipts register */
export function FeeReceipts({ rights }) {
  const { rights: can } = useAuth();
  const letterhead = useSchoolProfile();
  const [look] = useFeeLookups();
  const [from, setFrom] = useState(isoDate());
  const [to, setTo] = useState(isoDate());
  const [counterId, setCounterId] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/fees/receipts', { params: { from, to, counterId: counterId || undefined } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); }), [from, to, counterId]);
  useEffect(() => { load(); }, [load]);
  const active = (rows ?? []).filter((r) => r.status === 'Active');
  const canCancel = rights?.canDelete || can('FEE_COLLECTION')?.canAdd;
  const columns = useMemo(() => [
    { key: 'no', label: 'Receipt no.', text: (r) => r.receiptNo, cell: (r) => <button type="button" className="link" onClick={() => openReceipt(r.receiptId, letterhead)}>{r.receiptNo}</button> },
    { key: 'dt', label: 'Date & time', text: (r) => fmtDateTime(r.receiptDate) },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">{r.classSectionName} · Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'fees', label: 'Fees', text: (r) => r.fees ?? '' },
    { key: 'md', label: 'Paid by', text: (r) => r.modes ?? '', filter: 'select' },
    { key: 'amt', label: 'Amount', text: (r) => String(r.totalAmount), cell: (r) => <b>{rs(r.totalAmount, 2)}</b> },
    { key: 'ctr', label: 'Counter', text: (r) => r.counterName, filter: 'select' },
    { key: 'by', label: 'Cashier', text: (r) => r.cashierName ?? '', filter: 'select' },
    { key: 'status', label: 'Status', text: (r) => r.status, filter: 'select', cell: (r) => (r.status === 'Cancelled' ? <span className="status s-done" title={r.cancelReason}>Cancelled</span> : <span className="status s-ok">Active</span>) },
  ], [letterhead]);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-receipts', title: 'Fee receipts', pageSize: 25 });
  const [tab, setTab] = useState('register');
  return (
    <div className="hostel-page">
      <HostelBanner tone="teal" title="Receipts & Cancellation" text="Every receipt, cancelled ones included. Open one to print it again. A cancelled receipt keeps its number and its fees become due again. Find one student's receipts and fee statement in the second tab."
        art={<span className="tc-pump" aria-hidden="true">🧾</span>}>
        {tab === 'register' && <div className="hb-stats"><span><b>{active.length}</b> receipts</span><span><b>{rs(active.reduce((a, r) => a + Number(r.totalAmount), 0))}</b> collected</span><span><b>{(rows ?? []).length - active.length}</b> cancelled</span></div>}
      </HostelBanner>
      <div className="fee-tabs" role="tablist">
        {[['register', '🧾 Receipt register'], ['student', '👤 Student receipts & statement']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'student' ? <StudentLedger look={look} letterhead={letterhead} canCancel={canCancel} /> : <>
      <div className="page-head tc-range">
        <div className="bed-legend">{[['Today', 0], ['Last 7 days', -6], ['Last 30 days', -29]].map(([l, a]) => <button key={l} type="button" className={`chip ${from === plus(a) && to === isoDate() ? 'on' : ''}`} onClick={() => { setFrom(plus(a)); setTo(isoDate()); }}>{l}</button>)}</div>
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="hostel-filter">Counter<select value={counterId} onChange={(e) => setCounterId(e.target.value)}><option value="">All</option>{(look?.counters ?? []).map((c) => <option key={c.counterId} value={c.counterId}>{c.counterName}</option>)}</select></label>
        <input className="search" placeholder="Search receipt, student…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.receiptId} loading={!rows} total={rows?.length ?? 0} empty="No receipts in these dates." rowClass={(r) => (r.status === 'Cancelled' ? 'tc-removed' : '')}
        actions={(r) => <span className="tc-acts"><button type="button" className="btn small" onClick={() => openReceipt(r.receiptId, letterhead)} title="Print">🖨️</button>{canCancel && r.status === 'Active' && <button type="button" className="btn small danger" onClick={() => cancelReceipt(r, load)}>Cancel</button>}</span>} />
      </>}
    </div>
  );
}

/* phase 2: one student's receipts (every year) and fee statement with a running balance, printable as a PDF */
const ENTRY_ICON = { Fee: '📋', Fine: '⏰', Concession: '🎁', Scholarship: '🎓', Waiver: '🤝', Receipt: '🧾', Cancelled: '↩️' };
function StudentLedger({ look, letterhead, canCancel }) {
  const [student, setStudent] = useState(null);
  const [yearId, setYearId] = useState('');
  const [ledger, setLedger] = useState(null);
  const [receipts, setReceipts] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (!student) return;
    setLedger(null); setError('');
    api.get(`/fees/students/${student.studentId}/ledger`, { params: { finYearId: yearId || undefined } }).then((r) => setLedger(r.data)).catch((e) => { setError(errorText(e)); setLedger([]); });
    api.get(`/fees/students/${student.studentId}/dues`).then((r) => setReceipts(r.data.receipts)).catch(() => setReceipts([]));
  }, [student, yearId]);
  useEffect(() => { load(); }, [load]);
  let bal = 0;
  const rows = (ledger ?? []).map((r) => { bal = r2(bal + Number(r.debit) - Number(r.credit)); return { ...r, bal }; });
  const t = rows.reduce((a, r) => ({ dr: a.dr + Number(r.debit), cr: a.cr + Number(r.credit) }), { dr: 0, cr: 0 });
  const yearName = look?.years.find((y) => y.finYearId === Number(yearId))?.yearName ?? '';
  const pdf = (mode) => feeLedgerPdf({ student, rows: ledger ?? [], yearName, letterhead, mode }).catch((e) => warn(String(e?.message ?? e), 'Could not make the PDF'));
  if (!student) return <div className="card fee-start"><h3>🔎 Whose receipts?</h3><StudentSearch onPick={setStudent} placeholder="Search student: name, admission no., class or a receipt no." /></div>;
  return (
    <>
      <StudentCard s={student} onClear={() => { setStudent(null); setLedger(null); setReceipts(null); }} />
      <Flash error={error} />
      <div className="hw-tiles">{[['Fees & fines', rs(t.dr, 2), '#2563eb'], ['Paid & reduced', rs(t.cr, 2), '#16a34a'], ['Balance due', rs(t.dr - t.cr, 2), t.dr - t.cr > 0 ? '#dc2626' : '#0d9488'],
        ['Receipts', (receipts ?? []).filter((r) => r.status === 'Active').length, '#7c3aed']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
      <div className="fee-ledger-grid">
        <section className="card">
          <header className="fee-lines-head"><h3>📒 Fee statement</h3>
            <div className="fee-quick">
              <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="Financial year"><option value="">All years</option>{(look?.years ?? []).map((y) => <option key={y.finYearId} value={y.finYearId}>{y.yearName}</option>)}</select>
              <button type="button" className="btn small" disabled={!rows.length} onClick={() => pdf('open')}>🖨️ Print</button>
              <button type="button" className="btn small" disabled={!rows.length} onClick={() => pdf('download')}>⬇️ PDF</button>
            </div>
          </header>
          {!ledger ? <p className="muted">Loading…</p> : !rows.length ? <p className="muted">No fees raised for this student yet.</p> : (
            <div className="fee-ledger-wrap"><table className="fee-table fee-ledger">
              <thead><tr><th>Date</th><th>Particulars</th><th className="right">Debit</th><th className="right">Credit</th><th className="right">Balance</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={`${r.entryType}-${r.refId}-${i}`} className={`le-${String(r.entryType).toLowerCase()}`}>
                  <td className="nowrap">{fmtDate(r.entryDate)}</td>
                  <td><span aria-hidden="true">{ENTRY_ICON[r.entryType] ?? '•'}</span> <b>{r.entryType}</b> {r.particulars}{r.refNo && <span className="muted small"> · {r.refNo}</span>}<div className="muted small">{r.yearName}</div></td>
                  <td className="right">{Number(r.debit) ? rs(r.debit, 2) : ''}</td>
                  <td className="right">{Number(r.credit) ? rs(r.credit, 2) : ''}</td>
                  <td className="right"><b>{rs(r.bal, 2)}</b></td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td colSpan={2}><b>Total</b></td><td className="right"><b>{rs(t.dr, 2)}</b></td><td className="right"><b>{rs(t.cr, 2)}</b></td><td className="right"><b>{rs(t.dr - t.cr, 2)}</b></td></tr></tfoot>
            </table></div>
          )}
        </section>
        <section className="card">
          <h3>🧾 Receipts</h3>
          {!receipts ? <p className="muted">Loading…</p> : !receipts.length ? <p className="muted">No receipts yet.</p> : (
            <ul className="fee-hist">{receipts.map((h) => (
              <li key={h.receiptId} className={h.status === 'Cancelled' ? 'off' : ''}>
                <button type="button" className="link" onClick={() => openReceipt(h.receiptId, letterhead)}>{h.receiptNo}</button>
                <span className="muted small">{fmtDate(h.receiptDate)} · {h.modes}</span><b>{rs(h.totalAmount, 2)}</b>
                {h.status === 'Cancelled' ? <span className="status s-done" title={h.cancelReason}>Cancelled</span>
                  : <span className="tc-acts"><button type="button" className="btn small" title="Download" onClick={() => openReceipt(h.receiptId, letterhead, 'download')}>⬇️</button>{canCancel && <button type="button" className="btn small danger" onClick={() => cancelReceipt(h, load)}>Cancel</button>}</span>}
              </li>
            ))}</ul>
          )}
        </section>
      </div>
    </>
  );
}

/* ============================================================================================== reports */
export function FeeReports() {
  const [from, setFrom] = useState(plus(-29));
  const [to, setTo] = useState(isoDate());
  const [by, setBy] = useState('Day');
  const [rows, setRows] = useState(null);
  const [book, setBook] = useState(null);
  const [view, setView] = useState('summary');
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    api.get('/fees/reports/summary', { params: { from, to, groupBy: by } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [from, to, by]);
  useEffect(() => {
    if (view !== 'book') return;
    setBook(null);
    api.get('/fees/reports/day-book', { params: { from, to } }).then((r) => setBook(r.data)).catch((e) => { setError(errorText(e)); setBook([]); });
  }, [from, to, view]);
  const total = (rows ?? []).reduce((a, r) => a + Number(r.amount), 0);
  const max = Math.max(1, ...(rows ?? []).map((r) => Number(r.amount)));
  const GROUPS = [['Day', '📅 Day'], ['Fee', '🏷️ Fee'], ['Class', '🎓 Class'], ['Mode', '💳 Payment mode'], ['Counter', '🏧 Counter'], ['Cashier', '👤 Cashier']];
  // one receipt can hold many fees and payment modes, so receipts add up only for these groups
  const once = ['Day', 'Class', 'Counter', 'Cashier'].includes(by);
  const best = (rows ?? []).reduce((a, r) => (!a || Number(r.amount) > Number(a.amount) ? r : a), null);
  const period = [['Period', `${fmtDate(from)} to ${fmtDate(to)}`]];
  const sumCols = useMemo(() => [
    { key: 'l', label: GROUPS.find(([k]) => k === by)?.[1].slice(3) ?? 'Group', text: (r) => r.label },
    { key: 'r', label: 'Receipts', text: (r) => String(r.receipts), sum: once },
    { key: 's', label: 'Students', text: (r) => String(r.students) },
    { key: 'a', label: 'Amount', money: true, sum: true, text: (r) => String(r.amount), cell: (r) => <div className="fee-barcell"><div className="fee-bar small"><i style={{ width: `${(Number(r.amount) / max) * 100}%` }} /></div><b>{rs(r.amount, 2)}</b></div> },
    { key: 'p', label: 'Share', text: (r) => (total ? `${((Number(r.amount) / total) * 100).toFixed(1)}%` : '') },
  ], [by, max, total]); // eslint-disable-line react-hooks/exhaustive-deps
  const sumGrid = useGrid(rows ?? [], sumCols, { id: `fee-sum-${by}`, title: `Fee collection by ${GROUPS.find(([k]) => k === by)[1].slice(3).toLowerCase()}`, meta: period, pageSize: 50 });
  const bookCols = useMemo(() => [
    { key: 'no', label: 'Receipt no.', text: (r) => r.receiptNo },
    { key: 'dt', label: 'Date', text: (r) => fmtDateTime(r.receiptDate) },
    { key: 'st', label: 'Student', text: (r) => r.studentName },
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'fees', label: 'Fees', text: (r) => r.fees ?? '' },
    { key: 'cash', label: 'Cash', money: true, sum: true, text: (r) => (r.status === 'Active' ? String(r.cashAmount) : '0') },
    { key: 'oth', label: 'UPI / card / bank', money: true, sum: true, text: (r) => (r.status === 'Active' ? String(r.otherAmount) : '0') },
    { key: 'amt', label: 'Total', money: true, sum: true, text: (r) => (r.status === 'Active' ? String(r.totalAmount) : '0'), cell: (r) => (r.status === 'Active' ? <b>{rs(r.totalAmount, 2)}</b> : <span className="muted">cancelled</span>) },
    { key: 'md', label: 'Modes', text: (r) => r.modes ?? '', filter: 'select' },
    { key: 'ctr', label: 'Counter', text: (r) => r.counterName, filter: 'select' },
    { key: 'status', label: 'Status', text: (r) => r.status, filter: 'select' },
  ], []);
  const bookGrid = useGrid(book ?? [], bookCols, { id: 'fee-daybook', title: 'Fee day book', meta: period, pageSize: 50 });
  const act = (book ?? []).filter((r) => r.status === 'Active');
  return (
    <div className="hostel-page rpt">
      <HostelBanner tone="violet" title="Collection Reports" text="Pick the dates to see what was collected. Use Excel, Word or PDF above the table to print or share it." />
      <div className="page-head tc-range">
        <div className="bed-legend">{[['Today', 0], ['7 days', -6], ['30 days', -29], ['90 days', -89]].map(([l, a]) => <button key={l} type="button" className={`chip ${from === plus(a) && to === isoDate() ? 'on' : ''}`} onClick={() => { setFrom(plus(a)); setTo(isoDate()); }}>{l}</button>)}</div>
        <label className="hostel-filter">From<DateInput value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="hostel-filter">To<DateInput value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      <div className="fee-tabs">{[['summary', '📊 Summary'], ['book', '📒 Day book']].map(([k, l]) => <button key={k} type="button" className={`chip ${view === k ? 'on' : ''}`} onClick={() => setView(k)}>{l}</button>)}</div>
      <Flash error={error} />
      {view === 'summary' ? (
        <>
          <div className="fee-tabs small"><span className="muted small">Group by</span>{GROUPS.map(([k, l]) => <button key={k} type="button" className={`chip ${by === k ? 'on' : ''}`} onClick={() => setBy(k)}>{l}</button>)}</div>
          <div className="hw-tiles">{[['Total collected', rs(total), '#16a34a'], ...(once ? [['Receipts', (rows ?? []).reduce((a, r) => a + Number(r.receipts), 0), '#2563eb']] : []),
            ...(best ? [[`Highest: ${best.label}`, rs(best.amount), '#2563eb']] : [])].map(([l, v, c]) => <div key={l} className="hw-tile static" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
          <GridTable grid={sumGrid} rowKey={(r) => r.label} loading={!rows} total={rows?.length ?? 0} empty="Nothing collected in these dates." />
        </>
      ) : (
        <>
          <div className="hw-tiles">{[['Receipts', act.length, '#2563eb'], ['Cash', rs(act.reduce((a, r) => a + Number(r.cashAmount), 0)), '#16a34a'], ['UPI / card / bank', rs(act.reduce((a, r) => a + Number(r.otherAmount), 0)), '#7c3aed'], ['Total', rs(act.reduce((a, r) => a + Number(r.totalAmount), 0)), '#0d9488'], ['Cancelled', (book ?? []).length - act.length, '#64748b']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
          <GridTable grid={bookGrid} rowKey={(r) => r.receiptId} loading={!book} total={book?.length ?? 0} empty="No receipts in these dates." rowClass={(r) => (r.status === 'Cancelled' ? 'tc-removed' : '')} />
        </>
      )}
    </div>
  );
}

/* ============================================================================================ outstanding */
export function FeeOutstanding() {
  const [look] = useFeeLookups();
  const [yearId, setYearId] = useState('');
  const [classId, setClassId] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (look && !yearId) setYearId(currentYearId(look.years)); }, [look, yearId]);
  useEffect(() => {
    if (!yearId) return;
    setRows(null);
    api.get('/fees/reports/outstanding', { params: { finYearId: yearId, classId: classId || undefined, overdueOnly } }).then((r) => setRows(r.data)).catch((e) => { setError(errorText(e)); setRows([]); });
  }, [yearId, classId, overdueOnly]);
  const t = (rows ?? []).reduce((a, r) => ({ raised: a.raised + Number(r.raised), paid: a.paid + Number(r.paid), bal: a.bal + Number(r.balance), over: a.over + Number(r.overdue), late: a.late + (r.overdue > 0 ? 1 : 0) }), { raised: 0, paid: 0, bal: 0, over: 0, late: 0 });
  const columns = useMemo(() => [
    { key: 'cls', label: 'Class', text: (r) => r.classSectionName ?? '', filter: 'select' },
    { key: 'roll', label: 'Roll', text: (r) => String(r.rollNo ?? '') },
    { key: 'st', label: 'Student', text: (r) => r.studentName, cell: (r) => <><b>{r.studentName}</b><div className="muted small">Adm {r.admissionNo ?? '—'}</div></> },
    { key: 'fa', label: 'Father', text: (r) => r.fatherName ?? '' },
    { key: 'ph', label: 'Parent mobile', text: (r) => r.parentMobile ?? '' },
    { key: 'raised', label: 'Fee amount', money: true, sum: true, text: (r) => String(r.raised), cell: (r) => rs(r.raised, 2) },
    { key: 'paid', label: 'Paid amount', money: true, sum: true, text: (r) => String(r.paid), cell: (r) => rs(r.paid, 2) },
    { key: 'bal', label: 'Balance amount', money: true, sum: true, text: (r) => String(r.balance), cell: (r) => <b>{rs(r.balance, 2)}</b> },
    { key: 'over', label: 'Overdue amount', money: true, sum: true, text: (r) => String(r.overdue), cell: (r) => (r.overdue > 0 ? <span className="fee-bad">{rs(r.overdue, 2)}</span> : '—') },
    { key: 'days', label: 'Days late', text: (r) => String(r.daysOverdue), cell: (r) => (r.daysOverdue > 0 ? <span className={`status ${r.daysOverdue > 30 ? 's-bad' : 's-warn'}`}>{r.daysOverdue} days</span> : '—') },
    { key: 'next', label: 'Next due', text: (r) => day(r.nextDue) },
  ], []);
  const year = look?.years.find((y) => y.finYearId === yearId);
  const grid = useGrid(rows ?? [], columns, { search, id: 'fee-outstanding', title: 'Fee outstanding',
    meta: [['Financial year', year?.yearName], ['Class', classId ? look?.classes.find((c) => String(c.classId) === String(classId))?.className : 'All classes'], ...(overdueOnly ? [['Showing', 'Only overdue']] : [])], pageSize: 50 });
  return (
    <div className="hostel-page rpt">
      <HostelBanner tone="rose" title="Fee Outstanding" text="Students with fees still to pay, how late they are, and the parent's mobile to call." />
      <div className="page-head tc-range">
        <YearSelect years={look?.years} value={yearId} onChange={setYearId} />
        <label className="hostel-filter">Class<select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{(look?.classes ?? []).map((c) => <option key={c.classId} value={c.classId}>{c.className}</option>)}</select></label>
        <label className="check small"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Only overdue</label>
        <input className="search" placeholder="Search student, father, mobile…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="hw-tiles">{[['Students', (rows ?? []).length, '#2563eb'], ['Fee amount', rs(t.raised), '#2563eb'], ['Paid', rs(t.paid), '#16a34a'], ['Balance', rs(t.bal), '#ea580c'], ['Overdue', rs(t.over), '#dc2626'], ['Students late', t.late, '#dc2626']].map(([l, v, c]) => <div key={l} className="hw-tile" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>)}</div>
      <Flash error={error} />
      <GridTable grid={grid} rowKey={(r) => r.studentId} loading={!rows} total={rows?.length ?? 0} empty="🎉 No fees outstanding here." rowClass={(r) => (r.daysOverdue > 30 ? 'fee-row-late' : '')} />
    </div>
  );
}

// shared with the phase 2 screens (FeesMore.jsx)
export { rs, num, r2, day, plus, initials, useFeeLookups, currentYearId, YearSelect, Empty, StudentSearch, StudentCard, openReceipt };
