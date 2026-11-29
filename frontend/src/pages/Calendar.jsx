import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import MasterPage from '../components/MasterPage.jsx';
import { masterConfigs } from '../screens.jsx';
import { TypeBadge, dayColour } from '../components/ui.jsx';
import { fmtDate, fmtTimeRange } from '../format.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Calendar Management: a month view of the academic calendar, and the event categories (colours, holidays). */
export default function Calendar({ rights }) {
  const [tab, setTab] = useState('month');
  return (
    <div>
      <div className="page-head">
        <h2>Calendar Management</h2>
        <div className="tabs">
          <button className={`btn small ${tab === 'month' ? 'primary' : ''}`} onClick={() => setTab('month')}>Month view</button>
          <button className={`btn small ${tab === 'categories' ? 'primary' : ''}`} onClick={() => setTab('categories')}>Event categories</button>
        </div>
      </div>
      {tab === 'month' ? <MonthView /> : <MasterPage config={{ ...masterConfigs.CALENDAR, screen: 'CALENDAR' }} rights={rights} />}
    </div>
  );
}

function MonthView() {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  // 6 weeks starting on the Monday on/before the 1st
  const days = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - ((month.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  }, [month]);

  useEffect(() => {
    setError('');
    api.get('/data/EVENT', { params: { fromDate: iso(days[0]), toDate: iso(days[41]) } })
      .then((r) => setEvents(r.data.filter((e) => e.isActive)))
      .catch((e) => setError(errorText(e)));
  }, [days]);

  const today = iso(new Date());
  const onDay = (d) => { const k = iso(d); return events.filter((e) => e.startDate <= k && e.endDate >= k); };
  const move = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const monthEvents = events.filter((e) => e.endDate >= iso(month) && e.startDate <= iso(new Date(month.getFullYear(), month.getMonth() + 1, 0)));

  return (
    <div>
      <div className="page-head">
        <button className="btn small" onClick={() => move(-1)}>‹ Prev</button>
        <h3 style={{ margin: 0, minWidth: 160, textAlign: 'center' }}>{month.toLocaleString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <button className="btn small" onClick={() => move(1)}>Next ›</button>
        <button className="btn small" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
        <div className="spacer" />
        <span className="muted small">Add and edit events in Event Management.</span>
      </div>
      <Flash error={error} />

      <div className="card calendar">
        {DAYS.map((d, i) => <div key={d} className="cal-head" style={{ '--day': dayColour(i + 1) }}>{d}</div>)}
        {days.map((d) => {
          const list = onDay(d);
          const holiday = list.some((e) => e.isHoliday);
          const first = list[0]?.colorCode || '#2457C5';
          const k = iso(d);
          return (
            <div key={k} style={list.length ? { '--ev': first } : undefined}
              className={`cal-day ${d.getMonth() !== month.getMonth() ? 'other' : ''} ${k === today ? 'today' : ''} ${holiday ? 'holiday' : ''} ${list.length ? 'has-event' : ''}`}>
              <div className="cal-date">{d.getDate()}{list.length > 0 && <span className="cal-count">{list.length}</span>}</div>
              {list.slice(0, 3).map((e) => {
                const c = e.colorCode || '#888';
                const pos = e.startDate === e.endDate ? 'single' : k === e.startDate ? 'start' : k === e.endDate ? 'end' : 'mid';
                return (
                  <button key={e.eventId} className={`cal-event ev-${pos} ${selected?.eventId === e.eventId ? 'on' : ''}`}
                    style={{ '--c': c }} title={`${e.eventTitle} · ${e.categoryName}`} onClick={() => setSelected(e)}>
                    {e.isHoliday ? '★ ' : ''}{e.eventTitle}
                  </button>
                );
              })}
              {list.length > 3 && <div className="muted small">+{list.length - 3} more</div>}
            </div>
          );
        })}
      </div>

      {selected && (
        <div className="card form cal-detail" style={{ '--c': selected.colorCode || '#888' }}>
          <h3><span className="swatch" style={{ background: selected.colorCode }} />{selected.eventTitle}</h3>
          <p className="small">
            <b>{selected.categoryName}</b>{selected.isHoliday ? ' (holiday)' : ''} · {fmtDate(selected.startDate)}
            {selected.endDate !== selected.startDate ? ` to ${fmtDate(selected.endDate)}` : ''}
            {selected.startTime ? ` · ${fmtTimeRange(selected.startTime, selected.endTime)}` : ' · all day'}
            {selected.venue ? ` · ${selected.venue}` : ''} · {selected.classNames}
            {!selected.isPublished && <span className="status s-warn"> not published</span>}
          </p>
          {selected.description && <p>{selected.description}</p>}
          <button className="btn small" onClick={() => setSelected(null)}>Close</button>
        </div>
      )}

      <div className="card table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Event</th><th>Category</th><th>Classes</th><th>Venue</th></tr></thead>
          <tbody>
            {monthEvents.map((e) => (
              <tr key={e.eventId} onClick={() => setSelected(e)} className={`cal-row ${selected?.eventId === e.eventId ? 'row-selected' : ''}`}
                style={{ cursor: 'pointer', '--c': e.colorCode || '#888' }}>
                <td className="nowrap">{fmtDate(e.startDate)}{e.endDate !== e.startDate ? ` – ${fmtDate(e.endDate)}` : ''}</td>
                <td><b>{e.eventTitle}</b>{e.isHoliday && <span className="yn yn-holiday yes" style={{ marginLeft: 8 }}>Holiday</span>}</td>
                <td><TypeBadge name={e.categoryName} color={e.colorCode} /></td>
                <td>{e.classNames}</td>
                <td>{e.venue}</td>
              </tr>
            ))}
            {monthEvents.length === 0 && <tr><td colSpan={5} className="muted center">No events this month.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
