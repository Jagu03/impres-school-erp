import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import { useAuth } from '../auth.jsx';
import { DateInput } from '../components/inputs.jsx';
import Drawer from '../components/Drawer.jsx';
import BulkAttendance from '../components/BulkAttendance.jsx';
import { fmtDate, isoDate } from '../format.js';
import { QrSettings, ScanLog } from './StaffQr.jsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CODE = { Present: 'P', 'Half Day': 'HD', Absent: 'AB', Leave: 'L', 'On Duty': 'OD' };
const CLS = { Present: 's-P', 'Half Day': 's-half', Absent: 's-A', Leave: 's-L', 'On Duty': 's-O' };
const d10 = (v) => String(v ?? '').slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
const hm = (m) => (m == null ? '—' : `${Math.floor(m / 60)}h ${pad(m % 60)}m`);
const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const credit = (s) => (s === 'Present' || s === 'On Duty' ? 1 : s === 'Half Day' ? 0.5 : 0);

function MonthPicker({ ym, setYm }) {
  const shift = (k) => setYm(({ y, m }) => { const t = new Date(y, m - 1 + k, 1); return { y: t.getFullYear(), m: t.getMonth() + 1 }; });
  return (
    <div className="am-month">
      <button type="button" className="btn small" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
      <select value={ym.m} onChange={(e) => setYm({ ...ym, m: Number(e.target.value) })} aria-label="Month">{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
      <input type="number" value={ym.y} min={2000} max={2100} onChange={(e) => setYm({ ...ym, y: Number(e.target.value) || ym.y })} aria-label="Year" style={{ width: 84 }} />
      <button type="button" className="btn small" onClick={() => shift(1)} aria-label="Next month">›</button>
    </div>
  );
}

function monthDays(ym) {
  const n = new Date(ym.y, ym.m, 0).getDate();
  return Array.from({ length: n }, (_, i) => ({ n: i + 1, iso: `${ym.y}-${pad(ym.m)}-${pad(i + 1)}`, dow: new Date(ym.y, ym.m - 1, i + 1).getDay() }));
}

function totals(rows) {
  return rows.reduce((a, r) => ({
    present: a.present + credit(r.status), worked: a.worked + (r.workedMinutes ?? 0),
    late: a.late + (r.lateMinutes > 0 ? 1 : 0), lateMin: a.lateMin + (r.lateMinutes ?? 0),
    early: a.early + (r.earlyMinutes > 0 ? 1 : 0), earlyMin: a.earlyMin + (r.earlyMinutes ?? 0),
    absent: a.absent + (r.status === 'Absent' ? 1 : 0), leave: a.leave + (r.status === 'Leave' ? 1 : 0),
  }), { present: 0, worked: 0, late: 0, lateMin: 0, early: 0, earlyMin: 0, absent: 0, leave: 0 });
}

/** My attendance: check in / check out (server time) and my month. */
function MyAttendance() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/staff-attendance/me', { params: { year: ym.y, month: ym.m } }).then((r) => setData(r.data)).catch((e) => warn(errorText(e), 'Could not load')), [ym]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <div className="muted">Loading…</div>;
  if (!data.linked) return <div className="alert info">Your login is not linked to a staff record, so there is no attendance to show. The office keeps the register in the “Daily register” tab.</div>;
  const today = data.rows.find((r) => d10(r.attendanceDate) === data.today);
  const t = totals(data.rows);
  const hol = new Map(data.holidays.map((h) => [d10(h.holidayDate), h.eventTitle]));
  const byDay = new Map(data.rows.map((r) => [d10(r.attendanceDate), r]));
  const days = monthDays(ym);
  const lead = days[0].dow;

  async function check(action) {
    if (action === 'Out' && !(await confirm({ title: 'Check out now?', text: 'Your working hours for today are worked out from the check-in and this time.', confirmText: 'Check out', icon: 'question' }))) return;
    setBusy(true);
    try { const { data: r } = await api.post('/staff-attendance/check', { action }); toast(r.message); load(); } catch (e) { warn(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="card sa-today">
        <div className="sa-clock"><span className="muted small">Today · {fmtDate(data.today)}</span><b>{data.now}</b><span className="muted small">School hours {data.setting?.startTime} – {data.setting?.endTime}</span></div>
        <div className="sa-times">
          <div><span className="muted small">Check-in</span><b>{today?.checkInTime ?? '—'}</b>{today?.lateMinutes > 0 && <span className="tag warn">{today.lateMinutes} min late</span>}</div>
          <div><span className="muted small">Check-out</span><b>{today?.checkOutTime ?? '—'}</b>{today?.earlyMinutes > 0 && <span className="tag warn">{today.earlyMinutes} min early</span>}</div>
          <div><span className="muted small">Worked</span><b>{hm(today?.workedMinutes)}</b>{today?.status && <span className={`tag ${today.status === 'Present' ? 'ok' : ''}`}>{today.status}</span>}</div>
        </div>
        <div className="sa-btns">
          {hol.has(data.today) ? <span className="muted">Holiday: {hol.get(data.today)}</span>
            : !today?.checkInTime ? <button type="button" className="btn primary big" disabled={busy || today?.status === 'Leave'} onClick={() => check('In')}>Check in</button>
              : !today?.checkOutTime ? <button type="button" className="btn big" disabled={busy} onClick={() => check('Out')}>Check out</button>
                : <span className="tag ok">Done for today</span>}
        </div>
      </div>

      <div className="page-head"><h3 style={{ margin: 0 }}>My month</h3><div className="spacer" /><MonthPicker ym={ym} setYm={setYm} /></div>
      <div className="hw-tiles">
        <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{t.present}</b><span>Days present</span></div>
        <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{hm(t.worked)}</b><span>Total working hours</span></div>
        <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{t.late}</b><span>Late arrivals ({t.lateMin} min)</span></div>
        <div className="hw-tile static" style={{ '--c': '#c2410c' }}><b>{t.early}</b><span>Early departures ({t.earlyMin} min)</span></div>
        <div className="hw-tile static" style={{ '--c': '#7b4fc4' }}><b>{t.leave}</b><span>Leave days</span></div>
      </div>
      <div className="card sa-cal">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="sa-cal-h">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
        {days.map((d) => {
          const r = byDay.get(d.iso); const h = hol.get(d.iso);
          return (
            <div key={d.iso} className={`sa-day ${d.dow === 0 ? 'sun' : ''} ${h ? 'hol' : ''} ${r ? CLS[r.status] : ''} ${d.iso === data.today ? 'today' : ''}`} title={h ?? r?.remarks ?? ''}>
              <span className="sa-dn">{d.n}</span>
              {r ? <><b>{CODE[r.status]}</b>{r.checkInTime && <span className="small">{r.checkInTime}–{r.checkOutTime ?? '…'}</span>}</> : h ? <b>H</b> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

const QUICK = [['Present', '✅', 'Present'], ['Absent', '❌', 'Absent'], ['Half Day', '🌗', 'Half day'], ['Leave', '🏖️', 'Leave'], ['On Duty', '🚗', 'On duty']];
const COLOR = { Present: '#1f8a4c', 'Half Day': '#c2410c', Absent: '#c4372f', Leave: '#b7791f', 'On Duty': '#7e22ce', '': '#94a3b8' };
const shiftDay = (iso, k) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Daily register: one card per staff member with one-tap status; only the changed cards are saved. */
function DailyRegister({ canEdit }) {
  const [date, setDate] = useState(isoDate());
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState({});
  const [orig, setOrig] = useState({});
  const [q, setQ] = useState('');
  const [show, setShow] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [ticked, setTicked] = useState(() => new Set());
  const [showBulk, setShowBulk] = useState(false);
  const [scans, setScans] = useState(new Map());       // staffId -> last accepted QR scan of the day
  const tick = (ids, on) => setTicked((t) => { const n = new Set(t); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  useEffect(() => {
    setTicked(new Set());
    api.get('/staff-qr/scans', { params: { date } }).then((r) => { const m = new Map(); [...r.data].reverse().filter((x) => x.accepted).forEach((x) => m.set(x.staffId, x)); setScans(m); }).catch(() => setScans(new Map()));
  }, [date]);
  const load = useCallback(() => {
    let live = true;
    setData(null);
    api.get('/staff-attendance/day', { params: { date } }).then((r) => {
      if (!live) return;
      const by = new Map(r.data.rows.map((x) => [x.staffId, x]));
      const o = Object.fromEntries(r.data.staff.map((s) => { const x = by.get(s.staffId); return [s.staffId, { CheckInTime: x?.checkInTime ?? '', CheckOutTime: x?.checkOutTime ?? '', Status: x?.status ?? '', Remarks: x?.remarks ?? '', leave: !!x && !x.staffAttendanceId }]; }));
      setData(r.data); setEdit(o); setOrig(o);
    }).catch((e) => live && warn(errorText(e), 'Could not load'));
    return () => { live = false; };
  }, [date]);
  useEffect(() => load(), [load]);

  const by = useMemo(() => new Map((data?.rows ?? []).map((x) => [x.staffId, x])), [data]);
  const isCh = (id) => JSON.stringify(edit[id]) !== JSON.stringify(orig[id]);
  const changed = Object.keys(edit).filter(isCh);
  const all = data?.staff ?? [];
  const late = (id) => (by.get(id)?.lateMinutes ?? 0) > 0;
  const count = (st) => all.filter((s) => (edit[s.staffId]?.Status ?? '') === st).length;
  const list = all.filter((s) => (show === '' || (show === 'none' ? !edit[s.staffId]?.Status : show === 'late' ? late(s.staffId) : edit[s.staffId]?.Status === show))
    && (!q.trim() || `${s.staffName} ${s.staffCode} ${s.designation ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const put = (id, p) => setEdit((x) => ({ ...x, [id]: { ...x[id], ...p } }));
  function status(id, st) {
    const e = edit[id];
    if (e.Status === st) { put(id, { Status: '' }); return; }
    put(id, { Status: st, ...(['Absent', 'Leave'].includes(st) ? { CheckInTime: '', CheckOutTime: '' } : ['Present', 'Half Day'].includes(st) && !e.CheckInTime ? { CheckInTime: data.setting.startTime } : {}) });
  }
  const time = (id, k, v) => put(id, { [k]: v, ...(k === 'CheckInTime' && v && !edit[id].Status ? { Status: 'Present' } : {}) });
  function allPresent() { const s = data.setting; setEdit((x) => Object.fromEntries(Object.entries(x).map(([id, e]) => [id, e.Status ? e : { ...e, Status: 'Present', CheckInTime: e.CheckInTime || s.startTime }]))); }
  async function go(d) {
    if (d > isoDate()) return;
    if (changed.length && !(await confirm({ title: 'Discard changes?', text: `${changed.length} unsaved change(s) on ${fmtDate(date)}.`, confirmText: 'Discard', danger: true }))) return;
    setDate(d);
  }
  async function save() {
    const rows = changed.filter((id) => !edit[id].leave || edit[id].Status !== orig[id].Status).map((id) => ({ id, ...edit[id] }));
    const cleared = rows.filter((r) => !r.Status);
    if (cleared.length) { warn(`Choose a status for ${cleared.map((r) => all.find((s) => String(s.staffId) === r.id)?.staffName).join(', ')}.`, 'Please check'); return; }
    const bad = rows.find((r) => r.CheckInTime && r.CheckOutTime && r.CheckOutTime <= r.CheckInTime);
    if (bad) { warn(`${all.find((s) => String(s.staffId) === bad.id)?.staffName}: check-out must be after check-in.`, 'Please check'); return; }
    if (!rows.length) return;
    setBusy(true);
    try {
      const { data: r } = await api.put('/staff-attendance/day', rows.map((x) => ({ StaffId: Number(x.id), CheckInTime: x.CheckInTime || null, CheckOutTime: x.CheckOutTime || null, Status: x.Status, Remarks: x.Remarks || null })), { params: { date } });
      toast(r.message); load();
    } catch (e) { warn(errorText(e), 'Could not save'); } finally { setBusy(false); }
  }
  const holiday = data?.holidays?.[0];
  const sunday = new Date(`${date}T00:00:00`).getDay() === 0;
  // bulk: the ticked staff get one status now (then Save), or the same status is saved for several days
  const bulkApply = ({ status: st, remark, inTime, outTime }) => {
    const works = ['Present', 'Half Day'].includes(st);
    setEdit((x) => Object.fromEntries(Object.entries(x).map(([id, e]) => [id, ticked.has(Number(id)) ? { ...e, Status: st, CheckInTime: works ? inTime : '', CheckOutTime: works ? outTime : '', Remarks: remark || e.Remarks } : e])));
    return `${ticked.size} staff marked ${st}. Press Save attendance to keep it.`;
  };
  const bulkRange = async ({ status: st, remark, inTime, outTime, dates }) => {
    const done = [], skipped = [];
    const works = ['Present', 'Half Day'].includes(st);
    for (const d of dates) {
      try {
        const day = await api.get('/staff-attendance/day', { params: { date: d } });
        if (day.data.holidays?.length) { skipped.push(`${fmtDate(d)} (holiday)`); continue; }
        const ids = [...ticked].filter((id) => day.data.staff.some((s) => s.staffId === id));
        await api.put('/staff-attendance/day', ids.map((id) => ({ StaffId: id, CheckInTime: works ? inTime || null : null, CheckOutTime: works ? outTime || null : null, Status: st, Remarks: remark || null })), { params: { date: d } });
        done.push(d);
      } catch (e) { skipped.push(`${fmtDate(d)} (${errorText(e)})`); }
    }
    if (dates.includes(date)) load();
    return { done, skipped };
  };

  return (
    <>
      <ol className="satt-how small"><li><b>1</b> Choose the day</li><li><b>2</b> Tap <b className="k">Everyone present</b></li><li><b>3</b> Change only those who are not</li><li><b>4</b> Save</li></ol>
      <div className="card satt-bar">
        <div className="satt-date"><button type="button" className="btn small" onClick={() => go(shiftDay(date, -1))} aria-label="Previous day">‹</button>
          <DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && go(e.target.value)} />
          <button type="button" className="btn small" disabled={date >= isoDate()} onClick={() => go(shiftDay(date, 1))} aria-label="Next day">›</button>
          {date !== isoDate() && <button type="button" className="btn small link" onClick={() => go(isoDate())}>Today</button>}</div>
        <div className="spacer" />
        {canEdit && <button type="button" className="btn primary satt-all" disabled={!data || !count('')} onClick={allPresent}>✅ Everyone present{data && count('') ? ` (${count('')} left)` : ''}</button>}
      </div>
      {(holiday || sunday) && <div className="alert info">{fmtDate(date)} is {holiday ? `a holiday (${holiday.eventTitle})` : 'a Sunday'}.</div>}
      {data && <div className="satt-prog"><div className="satt-track"><i style={{ width: `${all.length ? ((all.length - count('')) * 100) / all.length : 0}%` }} /></div><b>{all.length - count('')} of {all.length} marked</b></div>}
      {data && <div className="hw-toolbar satt-filter"><div className="hw-chips">
        {[['', '👥 All', all.length], ['none', '⏳ Not marked', count('')], ['Present', '✅ Present', count('Present')], ['Absent', '❌ Absent', count('Absent')], ['Half Day', '🌗 Half day', count('Half Day')], ['Leave', '🏖️ Leave', count('Leave')], ['On Duty', '🚗 On duty', count('On Duty')], ['late', '⏰ Late', all.filter((s) => late(s.staffId)).length]]
          .map(([k, l, n]) => <button key={l} type="button" className={`chip ${show === k ? 'on' : ''}`} onClick={() => setShow(k)}>{l} <span className="chip-n">{n}</span></button>)}</div>
        <div className="spacer" /><input className="search" placeholder="🔍 Search staff…" value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && <button type="button" className={`btn ${showBulk ? 'primary' : ''}`} onClick={() => { setShowBulk(!showBulk); if (showBulk) setTicked(new Set()); }} aria-pressed={showBulk}>☑ Bulk attendance</button>}</div>}
      {canEdit && showBulk && data && (
        <BulkAttendance noun="staff member" ticked={ticked.size} total={all.length} times defaultIn={data.setting.startTime} skipSundaysDefault
          statuses={[['Present', 'Present', 'P', 'ok'], ['Absent', 'Absent', 'A', 'bad'], ['Half Day', 'Half day', 'H', 'info'], ['Leave', 'Leave', 'L', 'warn'], ['On Duty', 'On duty', 'OD', 'info']]}
          onTickAll={() => tick(list.map((s) => s.staffId), true)} onClear={() => setTicked(new Set())} onApply={bulkApply} onRange={bulkRange} />
      )}
      <div className="satt-list">
        {list.map((s) => { const e = edit[s.staffId] ?? {}; const x = by.get(s.staffId); const off = !canEdit; const noTime = off || ['Absent', 'Leave'].includes(e.Status); const isOpen = open === s.staffId; return (
          <article key={s.staffId} className={`satt-row ${isCh(s.staffId) ? 'dirty' : ''} ${ticked.has(s.staffId) ? 'ticked' : ''}`} style={{ '--sc': COLOR[e.Status ?? ''] }}>
            <div className="satt-main">
              {canEdit && showBulk && <input type="checkbox" className="bk-box" checked={ticked.has(s.staffId)} onChange={(v) => tick([s.staffId], v.target.checked)} aria-label={`Tick ${s.staffName}`} />}
              <span className={`se-av ${s.gender === 'Female' ? 'f' : ''}`}>{initials(s.staffName)}</span>
              <div className="ad-who"><b>{s.staffName}</b><span className="muted small">{s.designation ?? s.staffType}{scans.get(s.staffId) ? '' : x?.source === 'Self' ? ' · checked in by self' : ''}{e.leave && e.Status === 'Leave' ? ` · ${e.Remarks}` : ''}</span>
                {scans.get(s.staffId) && <span className="satt-qr small" title={`Last QR scan ${String(scans.get(s.staffId).scanTime).slice(11, 16)}`}>📱 QR {scans.get(s.staffId).action === 'Out' ? 'check-out' : 'check-in'}{scans.get(s.staffId).distanceM != null ? ` · ${scans.get(s.staffId).distanceM} m from school` : ''}</span>}</div>
              <div className="satt-quick" role="group" aria-label={`Attendance of ${s.staffName}`}>{QUICK.map(([st, ic, l]) => <button key={st} type="button" disabled={off} aria-pressed={e.Status === st} className={e.Status === st ? 'on' : ''} style={{ '--sc': COLOR[st] }} onClick={() => status(s.staffId, st)}><span aria-hidden="true">{ic}</span>{l}</button>)}</div>
              <button type="button" className="satt-more small" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.staffId)}><span>🕘 {e.CheckInTime || '--:--'} – {e.CheckOutTime || '--:--'}</span>{x?.lateMinutes > 0 && <span className="tag warn">late {x.lateMinutes}m</span>}<span aria-hidden="true">{isOpen ? '▴' : '▾'}</span></button>
            </div>
            {isOpen && <div className="satt-times"><label>In time<input type="time" value={e.CheckInTime ?? ''} disabled={noTime} onChange={(v) => time(s.staffId, 'CheckInTime', v.target.value)} /></label><label>Out time<input type="time" value={e.CheckOutTime ?? ''} disabled={noTime} onChange={(v) => time(s.staffId, 'CheckOutTime', v.target.value)} /></label>
              <label className="grow">Remarks<input value={e.leave && e.Status === 'Leave' ? '' : e.Remarks ?? ''} disabled={off || (e.leave && e.Status === 'Leave')} maxLength={200} onChange={(v) => put(s.staffId, { Remarks: v.target.value })} /></label>
              {x?.workedMinutes != null && <span className="small">Worked <b>{hm(x.workedMinutes)}</b>{x.earlyMinutes > 0 ? ` · left ${x.earlyMinutes} min early` : ''}</span>}</div>}
          </article>); })}
        {!data && <div className="muted">Loading…</div>}
        {data && list.length === 0 && <div className="card mp-empty"><b>No staff here</b></div>}
      </div>
      {data && <p className="muted small">School {data.setting.startTime}–{data.setting.endTime}; late after {data.setting.lateGraceMinutes} min. Tap the time to change it. When both times are given, the status is worked out from the hours.</p>}
      {changed.length > 0 && <div className="se-savebar"><span><b>{changed.length}</b> unsaved for {fmtDate(date)}</span><div className="spacer" /><button type="button" className="btn" disabled={busy} onClick={() => setEdit(orig)}>Undo</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save attendance'}</button></div>}
    </>
  );
}

/** Monthly report: staff x day grid with present days, hours, late and early counts. */
function MonthlyReport() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [grid, setGrid] = useState(false);
  useEffect(() => { setData(null); api.get('/staff-attendance/month', { params: { year: ym.y, month: ym.m } }).then((r) => setData(r.data)).catch((e) => warn(errorText(e), 'Could not load')); }, [ym]);

  const model = useMemo(() => {
    if (!data) return null;
    const days = monthDays(ym);
    const hol = new Map(data.holidays.map((h) => [d10(h.holidayDate), h.eventTitle]));
    const map = new Map(); data.rows.forEach((r) => map.set(`${r.staffId}|${d10(r.attendanceDate)}`, r));
    const working = days.filter((d) => d.dow !== 0 && !hol.has(d.iso) && d.iso <= isoDate()).length;
    const rows = data.staff.map((s) => {
      const mine = data.rows.filter((r) => r.staffId === s.staffId);
      return { ...s, t: totals(mine), cells: days.map((d) => (hol.has(d.iso) ? { code: 'H', cls: 's-H', title: hol.get(d.iso) } : map.get(`${s.staffId}|${d.iso}`))) };
    });
    return { days, hol, rows, working };
  }, [data, ym]);

  function exportCsv() {
    const head = ['Staff code', 'Staff', ...model.days.map((d) => d.n), 'Present days', 'Worked hours', 'Late', 'Early', 'Absent', 'Leave'];
    const lines = [head, ...model.rows.map((r) => [r.staffCode, r.staffName, ...r.cells.map((c) => (c?.code ?? (c ? CODE[c.status] : ''))), r.t.present, (r.t.worked / 60).toFixed(1), r.t.late, r.t.early, r.t.absent, r.t.leave])];
    const csv = lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv' })); a.download = `Staff-Attendance-${ym.y}-${pad(ym.m)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <>
      <div className="page-head"><MonthPicker ym={ym} setYm={setYm} /><div className="segmented"><button type="button" className={grid ? '' : 'on'} onClick={() => setGrid(false)}>Summary</button><button type="button" className={grid ? 'on' : ''} onClick={() => setGrid(true)}>Day-wise</button></div><div className="spacer" />
        <button type="button" className="btn" disabled={!model} onClick={exportCsv}>Export Excel (CSV)</button>
        <button type="button" className="btn primary" disabled={!model} onClick={() => window.print()}>Print</button></div>
      {!model && <div className="muted">Loading…</div>}
      {model && <div className="am-print">
        <div className="am-print-title"><b>Staff Attendance</b> — {MONTHS[ym.m - 1]} {ym.y}</div>
        <p className="muted small">Working days so far: <b>{model.working}</b> (Sundays and holidays excluded).</p>
        {!grid && <div className="card am-card"><div className="table-wrap"><table>
          <thead><tr><th>Staff</th><th>Attendance</th><th className="center">Present</th><th className="center">Absent</th><th className="center">Leave</th><th className="center">Late</th><th className="center">Early</th><th className="right">Hours</th></tr></thead>
          <tbody>{model.rows.map((r) => { const p = model.working ? Math.min(100, Math.round((r.t.present * 100) / model.working)) : 0; return (
            <tr key={r.staffId}><td><div className="me-who"><span className={`se-av ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.staffName)}</span><div><b>{r.staffName}</b><div className="muted small">{r.designation ?? r.staffType}</div></div></div></td>
              <td><div className="ps-bar"><div style={{ width: `${p}%` }} /><span>{p}%</span></div></td><td className="center"><b>{r.t.present}</b> / {model.working}</td><td className="center">{r.t.absent || '—'}</td><td className="center">{r.t.leave || '—'}</td>
              <td className="center">{r.t.late ? `${r.t.late} (${r.t.lateMin} min)` : '—'}</td><td className="center">{r.t.early ? `${r.t.early} (${r.t.earlyMin} min)` : '—'}</td><td className="right nowrap">{hm(r.t.worked)}</td></tr>); })}</tbody>
        </table></div></div>}
        {grid && <div className="card am-card"><div className="table-wrap">
          <table className="am-table">
            <thead><tr><th className="am-sticky am-name first">Staff</th>{model.days.map((d) => <th key={d.n} className={d.dow === 0 ? 'sun' : model.hol.has(d.iso) ? 'hol' : ''}>{d.n}</th>)}<th>Present</th><th>Hours</th><th>Late</th><th>Early</th><th>AB</th><th>L</th></tr></thead>
            <tbody>
              {model.rows.map((r) => (
                <tr key={r.staffId}>
                  <td className="am-sticky am-name first" title={r.designation ?? ''}>{r.staffName}</td>
                  {r.cells.map((c, i) => (c?.code ? <td key={i} className={`am-c ${c.cls}`} title={c.title}>{c.code}</td>
                    : c ? <td key={i} className={`am-c ${CLS[c.status]}`} title={`${c.checkInTime ?? ''}–${c.checkOutTime ?? ''}${c.lateMinutes ? ` · late ${c.lateMinutes}m` : ''}${c.earlyMinutes ? ` · early ${c.earlyMinutes}m` : ''}${c.remarks ? ` · ${c.remarks}` : ''}`}>{CODE[c.status]}{c.lateMinutes > 0 && <sup>•</sup>}</td>
                      : <td key={i} className={`am-c ${model.days[i].dow === 0 ? 's-sun' : ''}`} />))}
                  <td className="center"><b>{r.t.present}</b></td><td className="center nowrap">{(r.t.worked / 60).toFixed(1)}</td>
                  <td className="center">{r.t.late || ''}</td><td className="center">{r.t.early || ''}</td><td className="center">{r.t.absent || ''}</td><td className="center">{r.t.leave || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>}
        <div className="att-legend am-legend small">
          <span><b className="leg s-P">P</b> Present</span><span><b className="leg s-half">HD</b> Half day</span><span><b className="leg s-A">AB</b> Absent</span>
          <span><b className="leg s-L">L</b> Leave</span><span><b className="leg s-O">OD</b> On duty</span><span><b className="leg s-H">H</b> Holiday</span><span>• = late arrival</span>
        </div>
      </div>}
    </>
  );
}

function SettingsDrawer({ onClose }) {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/staff-attendance/day', { params: { date: isoDate() } }).then((r) => setS(r.data.setting)); }, []);
  async function save(e) {
    e.preventDefault(); setBusy(true);
    try { const { data } = await api.put('/staff-attendance/settings', { ...s, lateGraceMinutes: Number(s.lateGraceMinutes), earlyGraceMinutes: Number(s.earlyGraceMinutes), fullDayMinutes: Number(s.fullDayMinutes), halfDayMinutes: Number(s.halfDayMinutes) }); toast(data.message); onClose(); }
    catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <Drawer kicker="Staff Attendance" title="Timings" onClose={onClose} onSubmit={save}
      footer={<><div className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !s}>Save</button></>}>
      {!s ? <div className="muted">Loading…</div> : <div className="form-grid drawer-grid">
        <label>School starts<input type="time" value={s.startTime} onChange={(e) => setS({ ...s, startTime: e.target.value })} /></label>
        <label>School ends<input type="time" value={s.endTime} onChange={(e) => setS({ ...s, endTime: e.target.value })} /></label>
        <label>Late after (grace, minutes)<input type="number" min={0} max={120} value={s.lateGraceMinutes} onChange={(e) => setS({ ...s, lateGraceMinutes: e.target.value })} /></label>
        <label>Early before (grace, minutes)<input type="number" min={0} max={120} value={s.earlyGraceMinutes} onChange={(e) => setS({ ...s, earlyGraceMinutes: e.target.value })} /></label>
        <label>Full day needs (minutes worked)<input type="number" min={60} max={720} value={s.fullDayMinutes} onChange={(e) => setS({ ...s, fullDayMinutes: e.target.value })} /></label>
        <label>Half day needs (minutes worked)<input type="number" min={30} max={480} value={s.halfDayMinutes} onChange={(e) => setS({ ...s, halfDayMinutes: e.target.value })} /></label>
      </div>}
      <p className="muted small">Example: 420 minutes = 7 hours for a full day; less than the half-day minutes counts as absent.</p>
    </Drawer>
  );
}

/** Staff Attendance: my check-in / out and month; the office's daily register, monthly report and timings. */
export default function StaffAttendance({ rights }) {
  const { session } = useAuth();
  const [tab, setTab] = useState(rights.canEdit ? 'day' : 'me');
  const [settings, setSettings] = useState(false);
  return (
    <div className="sa">
      <div className="page-head">
        <h2>Staff Attendance</h2>
        <div className="spacer" />
        <div className="segmented satt-tabs2">
          {(session.user.staffId || !rights.canEdit) && <button className={tab === 'me' ? 'on' : ''} onClick={() => setTab('me')}>🙋 My attendance</button>}
          {rights.canEdit && <button className={tab === 'day' ? 'on' : ''} onClick={() => setTab('day')}>📋 Mark attendance</button>}
          {rights.canEdit && <button className={tab === 'month' ? 'on' : ''} onClick={() => setTab('month')}>📊 Monthly report</button>}
          {rights.canEdit && <button className={tab === 'scans' ? 'on' : ''} onClick={() => setTab('scans')}>🧾 QR scans</button>}
          {rights.canEdit && <button className={tab === 'qr' ? 'on' : ''} onClick={() => setTab('qr')}>📱 QR settings</button>}
        </div>
        {rights.canEdit && <button type="button" className="btn" onClick={() => setSettings(true)}>⚙️ Timings</button>}
      </div>
      <Flash />
      {tab === 'me' && <MyAttendance />}
      {tab === 'day' && rights.canEdit && <DailyRegister canEdit />}
      {tab === 'month' && rights.canEdit && <MonthlyReport />}
      {tab === 'scans' && rights.canEdit && <ScanLog />}
      {tab === 'qr' && rights.canEdit && <QrSettings />}
      {settings && <SettingsDrawer onClose={() => setSettings(false)} />}
    </div>
  );
}
