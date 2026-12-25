import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import MasterPage from '../components/MasterPage.jsx';
import { masterConfigs } from '../screens.jsx';
import { fmtDate, fmtTimeRange } from '../format.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const colour = (e) => e.colorCode || '#888888';
const when = (e) => `${fmtDate(e.startDate)}${e.endDate !== e.startDate ? ` to ${fmtDate(e.endDate)}` : ''}`;

/** Calendar Management: a month view of the academic calendar, and the event categories (colours, holidays). */
export default function Calendar({ rights }) {
  const [tab, setTab] = useState('month');
  return (
    <div className="hsa sf">
      <header className="hsa-head">
        <div>
          <h2>Calendar Management</h2>
          <p>{tab === 'month' ? <>Holidays, exams and school events, month by month. Tap an event or a date to see its details.</> : <>The event types, their colours, and which of them are holidays.</>}</p>
        </div>
        <div className="segmented" role="group" aria-label="View">
          {[['month', 'Month view'], ['categories', 'Event categories']].map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </header>
      {tab === 'month' ? <MonthView /> : <MasterPage config={{ ...masterConfigs.CALENDAR, screen: 'CALENDAR' }} rights={rights} />}
    </div>
  );
}

function MonthView() {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);   // the open event
  const [dayKey, setDayKey] = useState(null);       // the chosen date: the list then shows only its events

  // 6 weeks starting on the Monday on/before the 1st
  const days = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - ((month.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  }, [month]);

  useEffect(() => {
    let live = true;   // a slow answer for an earlier month must not replace this one
    setError('');
    api.get('/data/EVENT', { params: { fromDate: iso(days[0]), toDate: iso(days[41]) } })
      .then((r) => live && setEvents(r.data.filter((e) => e.isActive)))
      .catch((e) => live && setError(errorText(e)));
    return () => { live = false; };
  }, [days]);

  const today = iso(new Date());
  const onDay = (k) => events.filter((e) => e.startDate <= k && e.endDate >= k);
  const show = (d) => { setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(null); setDayKey(null); };
  const move = (n) => show(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const monthEvents = events.filter((e) => e.endDate >= iso(month) && e.startDate <= iso(new Date(month.getFullYear(), month.getMonth() + 1, 0)))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const list = dayKey ? onDay(dayKey) : monthEvents;
  const kinds = [...new Map(monthEvents.map((e) => [e.categoryName, e])).values()];
  const monthName = month.toLocaleString(undefined, { month: 'long', year: 'numeric' });
  const pickDay = (k) => { setDayKey(dayKey === k ? null : k); setSelected(null); };

  return (
    <>
      <Flash error={error} />
      <div className="sfc">
        <section className="hsa-summary sfc-main">
          <div className="sfc-bar">
            <button type="button" className="btn" onClick={() => move(-1)} aria-label="Previous month" title="Previous month">‹</button>
            <h3 aria-live="polite">{monthName}</h3>
            <button type="button" className="btn" onClick={() => move(1)} aria-label="Next month" title="Next month">›</button>
            <button type="button" className="btn" onClick={() => show(new Date())}>Today</button>
            <div className="spacer" />
            <div className="sfc-kinds">{kinds.map((e) => <span key={e.categoryName}><i style={{ background: colour(e) }} />{e.categoryName}{e.isHoliday ? ' ★' : ''}</span>)}</div>
          </div>

          <div className="sfc-grid">
            {DAYS.map((d) => <div key={d} className="sfc-dow">{d}</div>)}
            {days.map((d, i) => {
              const k = iso(d);
              const its = onDay(k);
              // how many days of this week the event keeps the same line: its title may use all of them
              const run = (e, line) => { let n = 1; while ((i + n) % 7 && onDay(iso(days[i + n]))[line]?.eventId === e.eventId) n += 1; return n; };
              return (
                <div key={k} className={`sfc-day ${d.getMonth() !== month.getMonth() ? 'other' : ''} ${k === today ? 'today' : ''} ${its.some((e) => e.isHoliday) ? 'holiday' : ''} ${k === dayKey ? 'on' : ''}`}>
                  <button type="button" className="sfc-date" aria-pressed={k === dayKey} aria-label={`${fmtDate(k)}, ${its.length} event${its.length === 1 ? '' : 's'}`} onClick={() => pickDay(k)}><span>{d.getDate()}</span></button>
                  {its.slice(0, 3).map((e, line) => (
                    <button key={e.eventId} type="button" className={`sfc-event ${e.startDate === k || d.getDay() === 1 ? 'lead' : ''}${e.startDate < k && d.getDay() !== 1 ? 'from' : ''} ${e.endDate > k && d.getDay() !== 0 ? 'to' : ''} ${selected?.eventId === e.eventId ? 'on' : ''}`}
                      style={{ '--c': colour(e), '--n': run(e, line) }} title={`${e.eventTitle} · ${e.categoryName}`} aria-label={e.eventTitle} onClick={() => setSelected(e)}>
                      <span>{e.startDate === k || d.getDay() === 1 ? <>{e.isHoliday ? '★ ' : ''}{e.eventTitle}</> : ' '}</span>
                    </button>
                  ))}
                  {its.length > 3 && <button type="button" className="sfc-more" onClick={() => { setDayKey(k); setSelected(null); }}>+{its.length - 3} more</button>}
                </div>
              );
            })}
          </div>
        </section>

        <aside className="hsa-room sfc-side">
          <header>
            <div className="hsa-room-name"><b>{dayKey ? fmtDate(dayKey) : monthName}</b><span>{list.length ? `${list.length} event${list.length === 1 ? '' : 's'}` : 'No events'}</span></div>
            {dayKey && <button type="button" className="btn small" onClick={() => { setDayKey(null); setSelected(null); }}>Whole month</button>}
          </header>
          {/* an event opened from a week of the next or previous month is not in this month's list, so it is added */}
          {(selected && !list.some((e) => e.eventId === selected.eventId) ? [selected, ...list] : list).map((e) => {
            const open = selected?.eventId === e.eventId;
            return (
              <div key={e.eventId} className={`sfc-item ${open ? 'on' : ''}`} style={{ '--c': colour(e) }}>
                <button type="button" aria-expanded={open} onClick={() => setSelected(open ? null : e)}>
                  <b>{e.eventTitle}</b>
                  <span>📅 {when(e)}</span>
                  <small>{e.categoryName}{e.venue ? ` · ${e.venue}` : ''}{e.isHoliday && <em>★ Holiday</em>}{!e.isPublished && <em className="warn">Not published</em>}</small>
                </button>
                {open && (
                  <div className="sfc-more-info">
                    <span>🕘 {e.startTime ? fmtTimeRange(e.startTime, e.endTime) : 'All day'}</span>
                    <span>👥 {e.classNames || 'All classes'}</span>
                    {e.venue && <span>📍 {e.venue}</span>}
                    {e.description && <p>{e.description}</p>}
                  </div>
                )}
              </div>
            );
          })}
          {!list.length && !selected && <p className="muted center sf-none">{dayKey ? 'Nothing is planned on this day.' : 'Nothing is planned this month.'}</p>}
          <footer className="muted small">To add or change an event, open <b>Event Management</b>.</footer>
        </aside>
      </div>
    </>
  );
}
