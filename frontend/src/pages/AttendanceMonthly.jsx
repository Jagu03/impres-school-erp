import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash, warn } from '../components/alerts.jsx';
import { attendanceTone } from '../components/reportKit.js';
import { useSchoolProfile } from '../components/schoolProfile.jsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const d10 = (v) => String(v ?? '').slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
const credit = (s) => (s === 'P' || s === 'O' ? 0.5 : 0);
const CODE = { P: 'P', A: 'AB', L: 'L', O: 'OD' };

/** The code shown in a day cell, and the present-day credit (1, ½ or 0). */
function cell(m) {
  const fn = m.forenoonStatus; const an = m.afternoonStatus;
  const c = credit(fn) + credit(an);
  if (fn === an) return { code: CODE[fn] ?? fn, credit: c, cls: `s-${fn}` };
  return { code: `${CODE[fn] ?? fn}/${CODE[an] ?? an}`, credit: c, cls: c === 1 ? 's-O' : c ? 's-half' : 's-A', half: c === 0.5 };
}

/**
 * Monthly attendance register: one row per student, one column per day of the month (P, AB, H, OD, L; mixed
 * sessions show both, e.g. P/AB = ½ day). Working days, present days and % are worked out automatically.
 */
export default function AttendanceMonthly({ csId, className }) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const profile = useSchoolProfile();

  useEffect(() => {
    setData(null); setError('');
    api.get(`/reports/attendance-month/${csId}`, { params: { year: ym.y, month: ym.m } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [csId, ym]);

  const model = useMemo(() => {
    if (!data) return null;
    const total = new Date(ym.y, ym.m, 0).getDate();
    const days = Array.from({ length: total }, (_, i) => {
      const iso = `${ym.y}-${pad(ym.m)}-${pad(i + 1)}`;
      return { n: i + 1, iso, dow: new Date(ym.y, ym.m - 1, i + 1).getDay() };
    });
    const hol = new Map(data.holidays.map((h) => [d10(h.holidayDate), h.eventTitle]));
    const marks = new Map();
    data.marks.forEach((m) => marks.set(`${m.studentId}|${d10(m.attendanceDate)}`, m));
    const markedDays = new Set(data.marks.map((m) => d10(m.attendanceDate)).filter((d) => !hol.has(d)));
    const rows = [...data.students].sort((a, b) => (a.rollNo ?? 9999) - (b.rollNo ?? 9999) || a.studentName.localeCompare(b.studentName)).map((s) => {
      let working = 0; let present = 0; let absent = 0; let od = 0; let leave = 0;
      const cells = days.map((d) => {
        if (hol.has(d.iso)) return { code: 'H', cls: 's-H', title: hol.get(d.iso) };
        const m = marks.get(`${s.studentId}|${d.iso}`);
        if (!m) return d.dow === 0 ? { code: '', cls: 's-sun', title: 'Sunday' } : { code: '', cls: '' };
        const c = cell(m);
        working += 1; present += c.credit;
        if (m.forenoonStatus === 'O' || m.afternoonStatus === 'O') od += 1;
        if (m.forenoonStatus === 'A' && m.afternoonStatus === 'A') absent += 1;
        if (m.forenoonStatus === 'L' && m.afternoonStatus === 'L') leave += 1;
        return { ...c, title: `FN ${m.forenoonStatus} · AN ${m.afternoonStatus}${m.remarks ? ` · ${m.remarks}` : ''}` };
      });
      return { ...s, cells, working, present, absent, od, leave, pct: working ? Math.round((present * 1000) / working) / 10 : null };
    });
    const withPct = rows.filter((r) => r.pct != null);
    const avg = withPct.length ? Math.round((withPct.reduce((a, r) => a + r.pct, 0) / withPct.length) * 10) / 10 : null;
    return { total, days, hol, rows, working: markedDays.size, holidays: [...hol.keys()].length, sundays: days.filter((d) => d.dow === 0).length, avg, low: withPct.filter((r) => r.pct < 75).length };
  }, [data, ym]);

  const shift = (k) => setYm(({ y, m }) => { const t = new Date(y, m - 1 + k, 1); return { y: t.getFullYear(), m: t.getMonth() + 1 }; });
  const title = `${MONTHS[ym.m - 1]} ${ym.y}`;

  async function exportFile(kind) {
    try {
      const ex = await import('../components/exporters.js');
      const small = (label, extra) => ({ label: String(label), center: true, money: false, ...extra });
      await (kind === 'pdf' ? ex.exportPdf : ex.exportExcel)({
        title: 'Monthly Attendance Register', letterhead: profile ?? {}, landscape: true, compact: true, tone: attendanceTone,
        meta: [['Class', className], ['Month', title], ['Working days', model.working], ['Holidays and Sundays', model.holidays + model.sundays], ['Class average', model.avg == null ? '' : `${model.avg}%`]],
        columns: [small('Roll', { width: 24 }), { label: 'Admission no', width: 58 }, { label: 'Student', bold: true, width: 104 }, ...model.days.map((d) => small(d.n)), small('Working days', { width: 32 }), small('Present days', { width: 32 }), small('%', { width: 24 })],
        rows: model.rows.map((r) => [r.rollNo, r.admissionNo, r.studentName, ...r.cells.map((c) => c.code), r.working, r.present, r.pct]).map((r) => r.map((v) => String(v ?? ''))),
        legend: 'P = Present    AB = Absent    L = Leave    OD = On duty (counts as present)    H = Holiday    P/AB = half day.    % = present days / working days.',
        fileName: `Attendance ${className ?? 'class'} ${ym.y}-${pad(ym.m)}`,
      });
    } catch (e) { warn(String(e?.message ?? e), 'Could not make the file'); }
  }

  return (
    <>
      <div className="page-head am-head">
        <div className="am-month">
          <button type="button" className="btn small" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <select value={ym.m} onChange={(e) => setYm({ ...ym, m: Number(e.target.value) })} aria-label="Month">{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
          <input type="number" value={ym.y} min={2000} max={2100} onChange={(e) => setYm({ ...ym, y: Number(e.target.value) || ym.y })} aria-label="Year" style={{ width: 84 }} />
          <button type="button" className="btn small" onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
        <div className="spacer" />
        <button type="button" className="btn" disabled={!model} onClick={() => exportFile('excel')}>⬇ Excel</button>
        <button type="button" className="btn" disabled={!model} onClick={() => exportFile('pdf')}>⬇ PDF</button>
        <button type="button" className="btn primary" disabled={!model} onClick={() => window.print()}>Print</button>
      </div>
      <Flash error={error} />
      {!model && !error && <div className="muted">Loading…</div>}
      {model && (
        <div className="am-print">
          <div className="am-print-title"><strong>{profile?.schoolName}</strong><b>Monthly Attendance Register</b><span>{className} · {title}</span></div>
          <div className="hw-tiles">
            <div className="hw-tile static" style={{ '--c': '#0f172a' }}><b>{model.total}</b><span>{MONTHS[ym.m - 1]} — total days</span></div>
            <div className="hw-tile static" style={{ '--c': '#2457c5' }}><b>{model.working}</b><span>Working days (marked)</span></div>
            <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{model.holidays + model.sundays}</b><span>Holidays + Sundays</span></div>
            <div className="hw-tile static" style={{ '--c': '#1f8a4c' }}><b>{model.avg == null ? '—' : `${model.avg}%`}</b><span>Class average</span></div>
            <div className="hw-tile static" style={{ '--c': model.low ? '#c4372f' : '#64748b' }}><b>{model.low}</b><span>Below 75%</span></div>
          </div>
          <div className="card am-card">
            <div className="table-wrap">
              <table className="am-table">
                <thead>
                  <tr>
                    <th className="am-sticky">Roll</th><th className="am-sticky am-name">Student name</th>
                    {model.days.map((d) => <th key={d.n} className={d.dow === 0 ? 'sun' : model.hol.has(d.iso) ? 'hol' : ''}>{d.n}<small>{DOW[d.dow]}</small></th>)}
                    <th>Working</th><th>Present</th><th>Absent</th><th>OD</th><th>%</th>
                  </tr>
                </thead>
                <tbody>
                  {model.rows.map((r) => (
                    <tr key={r.studentId}>
                      <td className="am-sticky">{r.rollNo ?? '—'}</td>
                      <td className="am-sticky am-name" title={r.admissionNo}>{r.studentName}</td>
                      {r.cells.map((c, i) => <td key={i} className={`am-c ${c.cls}`} title={c.title}>{c.code}</td>)}
                      <td className="center">{r.working}</td><td className="center"><b>{r.present}</b></td><td className="center">{r.absent}</td><td className="center">{r.od}</td>
                      <td className={`center ${r.pct != null && r.pct < 75 ? 'low' : ''}`}><b>{r.pct == null ? '—' : `${r.pct}%`}</b></td>
                    </tr>
                  ))}
                  {model.rows.length === 0 && <tr><td colSpan={model.total + 7} className="muted center">No students in this class-section.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <div className="att-legend am-legend small">
            <span><b className="leg s-P">P</b> Present</span><span><b className="leg s-A">AB</b> Absent</span><span><b className="leg s-H">H</b> Holiday</span>
            <span><b className="leg s-O">OD</b> On duty (counts as present)</span><span><b className="leg s-L">L</b> Leave</span>
            <span><b className="leg s-half">P/AB</b> Forenoon / afternoon differ = ½ day</span>
            <span>Working days = days attendance was marked (holidays excluded). Present days count P and OD (½ per session). % = present ÷ working days.</span>
          </div>
        </div>
      )}
    </>
  );
}
