import { useState } from 'react';
import { confirm } from './alerts.jsx';
import { DateInput } from './inputs.jsx';
import { fmtDate, isoDate } from '../format.js';

/**
 * Bulk attendance panel shared by Hostel Student Attendance and Driver Attendance (same idea as the student
 * Attendance screen's bulk box). Two ways:
 *   Ticked  - the ticked people get one mark (and remark / times) now; the user then presses Save.
 *   Several days - the same mark is saved straight away for the ticked people on every day From → To.
 * The screen owns the list and the saving; this only collects the choice and calls back.
 *   statuses: [[value, label, letter, tone]]   tone: ok | bad | warn | info
 *   onApply({ status, remark, inTime, outTime })          -> message text
 *   onRange({ status, remark, inTime, outTime, dates })   -> Promise<{ done: string[], skipped: string[] }>
 */
export default function BulkAttendance({ noun = 'student', ticked, total, statuses, times = false, defaultIn = '06:30', skipSundaysDefault = false,
  onTickAll, onClear, onApply, onRange, maxBackDays = 60 }) {
  const [tab, setTab] = useState('ticked');
  const [status, setStatus] = useState(statuses[0][0]);
  const [remark, setRemark] = useState('');
  const [inTime, setInTime] = useState(defaultIn);
  const [outTime, setOutTime] = useState('');
  const [from, setFrom] = useState(isoDate());
  const [to, setTo] = useState(isoDate());
  const [skipSun, setSkipSun] = useState(skipSundaysDefault);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const plural = (n) => `${n} ${noun}${n === 1 ? '' : 's'}`;
  const label = statuses.find(([v]) => v === status)?.[1] ?? status;
  const works = times && ['Present', 'Half Day'].includes(status);
  const oldest = (() => { const d = new Date(); d.setDate(d.getDate() - maxBackDays); return isoDate(d); })();

  function checkTimes() {
    if (!works) return true;
    if (!inTime) { setMsg({ kind: 'error', text: 'Enter the check-in time.' }); return false; }
    if (outTime && outTime <= inTime) { setMsg({ kind: 'error', text: 'The Out time must be after the In time.' }); return false; }
    return true;
  }
  function apply() {
    if (!ticked) { setMsg({ kind: 'error', text: `Tick the ${noun}s first (the boxes in the list), or press "Tick all shown".` }); return; }
    if (!checkTimes()) return;
    setMsg({ kind: 'ok', text: onApply({ status, remark: remark.trim(), inTime: works ? inTime : '', outTime: works ? outTime : '' }) });
  }
  async function saveRange() {
    if (!ticked) { setMsg({ kind: 'error', text: `Tick the ${noun}s first.` }); return; }
    if (!from || !to || to < from) { setMsg({ kind: 'error', text: "Pick the dates: 'To' must be on or after 'From'." }); return; }
    if (to > isoDate()) { setMsg({ kind: 'error', text: 'Attendance cannot be marked for future dates.' }); return; }
    if (from < oldest) { setMsg({ kind: 'error', text: `Attendance older than ${maxBackDays} days cannot be changed.` }); return; }
    if (!checkTimes()) return;
    if (status !== statuses[0][0] && !remark.trim()) { setMsg({ kind: 'error', text: `Write the reason (e.g. why they were ${label.toLowerCase()}).` }); return; }
    const dates = [];
    for (let d = new Date(`${from}T00:00:00`); isoDate(d) <= to; d.setDate(d.getDate() + 1)) if (!(skipSun && d.getDay() === 0)) dates.push(isoDate(d));
    if (!dates.length) { setMsg({ kind: 'error', text: 'No days to mark in these dates.' }); return; }
    if (dates.length > 31) { setMsg({ kind: 'error', text: 'Pick at most 31 days at a time.' }); return; }
    if (!(await confirm({ title: `Save ${label} for ${plural(ticked)}?`, text: `On ${dates.length} day${dates.length === 1 ? '' : 's'} (${fmtDate(from)} – ${fmtDate(to)}). This is saved straight away; other ${noun}s' marks are not touched.`, confirmText: 'Save', icon: 'question' }))) return;
    setBusy(true); setMsg(null);
    try {
      const { done, skipped } = await onRange({ status, remark: remark.trim(), inTime: works ? inTime : '', outTime: works ? outTime : '', dates });
      setMsg({ kind: skipped.length ? 'warn' : 'ok', text: `Saved ${label} for ${plural(ticked)} on ${done.length} day${done.length === 1 ? '' : 's'}.${skipped.length ? ` Skipped: ${skipped.join('; ')}.` : ''}` });
    } finally { setBusy(false); }
  }

  return (
    <section className="card ab bk">
      <div className="ab-head">
        <b>⚡ Bulk attendance</b>
        <div className="ab-tabs" role="tablist">
          {[['ticked', `Ticked ${noun}s (${ticked})`], ['range', 'Several days']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => { setTab(k); setMsg(null); }}>{l}</button>
          ))}
        </div>
        <div className="bk-tick">
          <button type="button" className="btn small" onClick={onTickAll}>☑ Tick all shown</button>
          {ticked > 0 && <button type="button" className="btn small" onClick={onClear}>Clear ticks</button>}
          <span className="muted small">{ticked} of {total} ticked</span>
        </div>
        <details className="ab-help">
          <summary>How does it work?</summary>
          <ol>
            <li><b>Ticked {noun}s</b>: tick {noun}s in the list (or filter the list and press <i>Tick all shown</i>), choose the mark, press <i>Apply</i>, then <i>Save</i> at the bottom.</li>
            <li><b>Several days</b>: for ticked {noun}s away for more than a day (home visit, medical leave, tour). Pick From and To; it is saved straight away for every day in between. Other {noun}s' marks are not touched.</li>
          </ol>
        </details>
      </div>
      <div className="ab-body">
        {tab === 'range' && <>
          <label>From<DateInput value={from} min={oldest} max={isoDate()} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<DateInput value={to} min={oldest} max={isoDate()} onChange={(e) => setTo(e.target.value)} /></label>
        </>}
        <div className="ab-field">
          <span>Mark as</span>
          <div className="bk-pick" role="radiogroup" aria-label="Mark as">
            {statuses.map(([v, l, letter, tone]) => (
              <button key={v} type="button" aria-pressed={status === v} title={l} className={`att-mark t-${tone} ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>{letter}</button>
            ))}
            <span className="small muted">{label}</span>
          </div>
        </div>
        {works && <>
          <label>In<input type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} /></label>
          <label>Out (optional)<input type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} /></label>
        </>}
        <label className="ab-remark">Remarks {tab === 'range' && status !== statuses[0][0] ? '' : '(optional)'}
          <input maxLength={300} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder={status === statuses[0][0] ? '' : 'e.g. Fever, went home with parent'} />
        </label>
        {tab === 'range' && <label className="ab-check"><input type="checkbox" checked={skipSun} onChange={(e) => setSkipSun(e.target.checked)} /> Skip Sundays</label>}
        <div className="ab-go">
          {tab === 'ticked'
            ? <button type="button" className="btn primary" onClick={apply} disabled={!ticked}>Apply to {ticked ? plural(ticked) : `ticked ${noun}s`}</button>
            : <button type="button" className="btn primary" onClick={saveRange} disabled={busy || !ticked}>{busy ? 'Saving…' : `Save for ${ticked ? plural(ticked) : `ticked ${noun}s`}`}</button>}
        </div>
      </div>
      {msg && <div className={`alert ${msg.kind === 'error' ? 'error' : msg.kind === 'warn' ? 'info' : 'success'} small ab-msg`}>{msg.text}</div>}
    </section>
  );
}
