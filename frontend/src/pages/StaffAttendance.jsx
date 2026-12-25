import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import { attendanceTone } from '../components/reportKit.js';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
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

const QUICK = [['Present', 'Present', 'ok', 'P'], ['Absent', 'Absent', 'bad', 'A'], ['Half Day', 'Half day', 'info', 'H'], ['Leave', 'Leave', 'warn', 'L'], ['On Duty', 'On duty', 'duty', 'OD']];
const shiftDay = (iso, k) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Daily register: one row per staff member with one-tap status; only the changed rows are saved. */
function DailyRegister({ canEdit }) {
  const [date, setDate] = useState(isoDate());
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState({});
  const [orig, setOrig] = useState({});
  const [q, setQ] = useState('');
  const [show, setShow] = useState('');
  const [busy, setBusy] = useState(false);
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
    return `${ticked.size} staff marked ${st}. Press Save to keep it.`;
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

  const lateN = all.filter((s) => late(s.staffId)).length;
  const marked = all.length - count('');
  const tile = (k) => setShow(show === k ? '' : k);

  return (
    <>
      <section className="hsa-summary">
        <div className="dra-line">
          <div className="hsa-date">
            <button type="button" className="btn" onClick={() => go(shiftDay(date, -1))} aria-label="Previous day">‹</button>
            <DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && go(e.target.value)} />
            <button type="button" className="btn" disabled={date >= isoDate()} onClick={() => go(shiftDay(date, 1))} aria-label="Next day">›</button>
            {date !== isoDate() && <button type="button" className="btn" onClick={() => go(isoDate())}>Today</button>}
          </div>
          <div className="hsa-progress">
            <div>{data ? <><b>{marked}</b> of <b>{all.length}</b> staff marked</> : 'Loading…'}</div>
            <div className="hsa-bar"><i style={{ width: `${all.length ? (marked * 100) / all.length : 0}%` }} /></div>
          </div>
        </div>
        <div className="hsa-cards six">
          {[...QUICK, ['none', 'Not marked', 'none', '']].map(([k, label, tone]) => (
            <button key={k} type="button" className={`hsa-card t-${tone} ${show === k ? 'on' : ''}`} onClick={() => tile(k)} aria-pressed={show === k} title={`Show only: ${label}`}>
              <b>{data ? count(k === 'none' ? '' : k) : '–'}</b><span>{label}</span>
            </button>
          ))}
        </div>
      </section>
      {(holiday || sunday) && <div className="alert info">{fmtDate(date)} is {holiday ? `a holiday (${holiday.eventTitle})` : 'a Sunday'}.</div>}

      <div className="hsa-tools">
        <input className="search" placeholder="Search name, code or designation" value={q} onChange={(e) => setQ(e.target.value)} />
        {(lateN > 0 || show === 'late') && <button type="button" className={`chip ${show === 'late' ? 'on' : ''}`} onClick={() => tile('late')} aria-pressed={show === 'late'}>Came late ({lateN})</button>}
        {show && <button type="button" className="btn small" onClick={() => setShow('')}>Show everyone</button>}
        <div className="spacer" />
        {data && <span className="muted small">School hours {data.setting.startTime} – {data.setting.endTime} · late after {data.setting.lateGraceMinutes} min</span>}
        {canEdit && data && <button type="button" className={`btn small ${showBulk ? 'primary' : ''}`} onClick={() => { setShowBulk(!showBulk); if (showBulk) setTicked(new Set()); }} aria-pressed={showBulk}>Select many</button>}
      </div>
      {canEdit && showBulk && data && (
        <BulkAttendance noun="staff member" ticked={ticked.size} total={all.length} times defaultIn={data.setting.startTime} skipSundaysDefault
          statuses={[['Present', 'Present', 'P', 'ok'], ['Absent', 'Absent', 'A', 'bad'], ['Half Day', 'Half day', 'H', 'info'], ['Leave', 'Leave', 'L', 'warn'], ['On Duty', 'On duty', 'OD', 'info']]}
          onTickAll={() => tick(list.map((s) => s.staffId), true)} onClear={() => setTicked(new Set())} onApply={bulkApply} onRange={bulkRange} />
      )}
      {!data && <div className="card muted center">Loading…</div>}
      {data && list.length === 0 && <div className="card muted center">{show === 'none' && !q ? 'Everyone is marked.' : 'No staff match.'}</div>}
      {data && list.length > 0 && (
        <div className="hsa-room dra-list satt5">
          {list.map((s) => {
            const e = edit[s.staffId] ?? {}; const x = by.get(s.staffId); const scan = scans.get(s.staffId);
            const works = ['Present', 'Half Day', 'On Duty'].includes(e.Status);
            const onLeave = e.leave && e.Status === 'Leave';     // filled in from an approved leave request
            const cls = { Present: 'is-present', Absent: 'is-absent', 'Half Day': 'is-out', Leave: 'is-leave', 'On Duty': 'is-duty' }[e.Status] ?? '';
            return (
              <div key={s.staffId} className={`hsa-row ${cls} ${ticked.has(s.staffId) ? 'ticked' : ''}`}>
                <div className="dra-who">
                  {canEdit && showBulk && <input type="checkbox" className="hsa-tick" checked={ticked.has(s.staffId)} onChange={(v) => tick([s.staffId], v.target.checked)} aria-label={`Tick ${s.staffName}`} />}
                  <span className="av-initials av-n dra-av" aria-hidden="true">{initials(s.staffName)}</span>
                  <div className="hsa-who">
                    <b>{s.staffName}</b>
                    <span>{s.staffCode} · {s.designation ?? s.staffType}</span>
                    {onLeave && <span className="hsa-flag">Approved leave{e.Remarks ? ` · ${e.Remarks}` : ''}</span>}
                    {scan ? <span className="hsa-flag" title={`Last QR scan ${String(scan.scanTime).slice(11, 16)}`}>QR {scan.action === 'Out' ? 'check-out' : 'check-in'}{scan.distanceM != null ? ` · ${scan.distanceM} m from school` : ''}</span>
                      : x?.source === 'Self' ? <span className="hsa-flag">Checked in by self</span> : null}
                    {(x?.lateMinutes > 0 || x?.earlyMinutes > 0 || x?.workedMinutes != null) && (
                      <span>{[x.workedMinutes != null && `Worked ${hm(x.workedMinutes)}`, x.earlyMinutes > 0 && `left ${x.earlyMinutes} min early`].filter(Boolean).join(' · ')}
                        {x.lateMinutes > 0 && <b className="satt-late">{x.workedMinutes != null || x.earlyMinutes > 0 ? ' · ' : ''}{x.lateMinutes} min late</b>}</span>
                    )}
                  </div>
                </div>
                <div className="hsa-marks" role="group" aria-label={`Attendance of ${s.staffName}`}>
                  {QUICK.map(([st, l, tone]) => (
                    <button key={st} type="button" disabled={!canEdit} aria-pressed={e.Status === st} title={e.Status === st ? `${l} (tap again to clear)` : l}
                      className={`hsa-mark t-${tone} ${e.Status === st ? 'on' : ''}`} onClick={() => status(s.staffId, st)}>{l}</button>
                  ))}
                </div>
                <div className="dra-times">
                  {works && [['In', 'CheckInTime'], ['Out', 'CheckOutTime']].map(([l, k]) => (
                    <div key={k} className="dra-time"><label>{l} <input type="time" value={e[k] ?? ''} disabled={!canEdit} onChange={(v) => time(s.staffId, k, v.target.value)} /></label></div>
                  ))}
                </div>
                {onLeave ? <span className="muted small">From the leave request</span>
                  : <input className="dra-note" placeholder={e.Status === 'Absent' ? 'Reason for absence' : 'Note (optional)'} value={e.Remarks ?? ''} disabled={!canEdit} maxLength={200} onChange={(v) => put(s.staffId, { Remarks: v.target.value })} aria-label={`Note for ${s.staffName}`} />}
              </div>
            );
          })}
        </div>
      )}
      {canEdit && data && all.length > 0 && (
        <div className={`att-savebar hsa-save ${changed.length ? 'dirty' : ''}`}>
          <span>{changed.length ? <><b>{changed.length}</b> change{changed.length === 1 ? '' : 's'} not saved yet</> : marked ? `Attendance of ${fmtDate(date)} is saved` : 'Attendance not taken yet'} · <b>{count('')}</b> not marked</span>
          <div className="spacer" />
          {changed.length > 0 && <button type="button" className="btn" disabled={busy} onClick={() => setEdit(orig)}>Undo</button>}
          {count('') > 0 && <button type="button" className="btn" onClick={allPresent}>Mark the rest present ({count('')})</button>}
          <button type="button" className="btn primary" disabled={busy || !changed.length} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      )}
      {data && <p className="muted small">When both In and Out are given, the status is worked out from the hours.</p>}
    </>
  );
}

/** Monthly report: staff x day grid with present days, hours, late and early counts. */
function MonthlyReport() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [grid, setGrid] = useState(false);
  const profile = useSchoolProfile();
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

  async function exportFile(kind) {
    try {
      const ex = await import('../components/exporters.js');
      const small = (label, extra) => ({ label: String(label), center: true, money: false, ...extra });
      await (kind === 'pdf' ? ex.exportPdf : ex.exportExcel)({
        title: 'Staff Attendance Register', letterhead: profile ?? {}, landscape: true, compact: true, tone: attendanceTone,
        meta: [['Month', `${MONTHS[ym.m - 1]} ${ym.y}`], ['Working days so far', model.working]],
        columns: [{ label: 'Staff code', width: 48 }, { label: 'Staff', bold: true, width: 100 }, ...model.days.map((d) => small(d.n)), small('Present days', { width: 30 }), small('Hours', { width: 28 }), small('Late', { width: 22 }), small('Early', { width: 22 }), small('Absent', { width: 27 }), small('Leave', { width: 24 })],
        rows: model.rows.map((r) => [r.staffCode, r.staffName, ...r.cells.map((c) => (c?.code ?? (c ? CODE[c.status] : ''))), r.t.present, (r.t.worked / 60).toFixed(1), r.t.late, r.t.early, r.t.absent, r.t.leave]).map((r) => r.map((v) => String(v ?? ''))),
        legend: 'P = Present    HD = Half day    AB = Absent    L = Leave    OD = On duty    H = Holiday',
        fileName: `Staff attendance ${ym.y}-${pad(ym.m)}`,
      });
    } catch (e) { warn(String(e?.message ?? e), 'Could not make the file'); }
  }

  return (
    <>
      <div className="page-head"><MonthPicker ym={ym} setYm={setYm} /><div className="segmented"><button type="button" className={grid ? '' : 'on'} onClick={() => setGrid(false)}>Summary</button><button type="button" className={grid ? 'on' : ''} onClick={() => setGrid(true)}>Day-wise</button></div><div className="spacer" />
        <button type="button" className="btn" disabled={!model} onClick={() => exportFile('excel')}>⬇ Excel</button>
        <button type="button" className="btn" disabled={!model} onClick={() => exportFile('pdf')}>⬇ PDF</button>
        <button type="button" className="btn primary" disabled={!model} onClick={() => window.print()}>Print</button></div>
      {!model && <div className="muted">Loading…</div>}
      {model && <div className="am-print">
        <div className="am-print-title"><strong>{profile?.schoolName}</strong><b>Staff Attendance Register</b><span>{MONTHS[ym.m - 1]} {ym.y}</span></div>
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

const TAB_HELP = {
  me: 'Check in and out, and see your own month.',
  day: 'Mark everyone present, change only those who are not, then press Save. Approved leave is filled in for you.',
  month: 'Days present, hours worked, late arrivals and leave for each staff member.',
  scans: 'Every QR check-in and check-out, accepted or not.',
  qr: 'Set up QR check-in at the school gate.',
};

/** Staff Attendance: my check-in / out and month; the office's daily register, monthly report and timings. */
export default function StaffAttendance({ rights }) {
  const { session } = useAuth();
  const [tab, setTab] = useState(rights.canEdit ? 'day' : 'me');
  const [settings, setSettings] = useState(false);
  const tabs = [
    (session.user.staffId || !rights.canEdit) && ['me', 'My attendance'],
    ...(rights.canEdit ? [['day', 'Daily'], ['month', 'Monthly report'], ['scans', 'QR scans'], ['qr', 'QR settings']] : []),
  ].filter(Boolean);
  return (
    <div className="sa hsa dra">
      <header className="hsa-head">
        <div>
          <h2>Staff Attendance</h2>
          <p>{TAB_HELP[tab]}</p>
        </div>
        <div className="dra-switches">
          {tabs.length > 1 && <div className="segmented" role="group" aria-label="View">
            {tabs.map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
          </div>}
          {rights.canEdit && <button type="button" className="btn" onClick={() => setSettings(true)}>Timings</button>}
        </div>
      </header>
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
