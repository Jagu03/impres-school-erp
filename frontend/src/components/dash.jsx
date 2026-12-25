import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthImg, photoUrl } from './photo.jsx';

/* Shared dashboard pieces (admin, teacher and student dashboards). Tailwind tw: classes. */

export const SERIES = { boys: '#2a78d6', girls: '#eb6834', other: '#1baf7a' };
export const STATUS = { present: '#0ca30c', absent: '#d03b3b', leave: '#fab219', half: '#ec835a' };
export const BLUE = '#2a78d6';
export const GRID = '#e1e0d9';

export const pct = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : 0);
export { fmtDate } from '../format.js';   // DD/MM/YYYY everywhere

/* ---------------------------------------------------------------- small building blocks */

export function Card({ title, subtitle, action, children, className = '' }) {
  return (
    <section className={`tw:bg-white tw:rounded-xl tw:border tw:border-slate-200 tw:shadow-sm tw:p-5 tw:flex tw:flex-col tw:gap-4 ${className}`}>
      {(title || action) && (
        <header className="tw:flex tw:items-start tw:gap-3">
          <div className="tw:flex-1">
            <h3 style={{ margin: 0 }} className="tw:text-[15px] tw:font-semibold tw:text-slate-900">{title}</h3>
            {subtitle && <p style={{ margin: '2px 0 0' }} className="tw:text-xs tw:text-slate-500">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const ICONS = {
  students: 'M16 11a4 4 0 1 0-8 0M4 20a8 8 0 0 1 16 0',
  male: 'M14 4h6v6M20 4l-7 7M10 20a6 6 0 1 1 0-12 6 6 0 0 1 0 12z',
  female: 'M12 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 14v7M9 18h6',
  exit: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  new: 'M12 5v14M5 12h14',
  staff: 'M9 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  class: 'M4 5h16v11H4zM8 20h8M12 16v4',
  check: 'M5 12l5 5 9-10',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  pen: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  exam: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6',
  mega: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6',
  plus: 'M12 5v14M5 12h14',
  hostel: 'M3 21V9l9-6 9 6v12M9 21v-6h6v6M3 21h18',
  dayScholar: 'M4 19V8l8-4 8 4v11M8 19v-5h8v5M2 19h20M12 4V2',
  rupee: 'M6 4h12M6 9h12M9 4a5 5 0 0 1 0 10H6l8 7',
};
export function Icon({ name, color }) {
  return (
    <span className="dash-ico tw:inline-flex tw:items-center tw:justify-center tw:w-10 tw:h-10 tw:rounded-lg tw:shrink-0"
      style={{ background: `${color}1a`, color }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICONS[name]} />
      </svg>
    </span>
  );
}

/**
 * change: { value, text, upIsGood = true } — the arrow line under the number ("↑ 2.1% vs previous day").
 * value > 0 is drawn ↑, < 0 ↓, 0 as "no change"; green when the move is good, red when it is not.
 */
function Change({ value, text, upIsGood = true }) {
  const dir = value > 0 ? 1 : value < 0 ? -1 : 0;
  const tone = dir === 0 ? 'flat' : (dir > 0) === upIsGood ? 'good' : 'bad';
  return (
    <div className={`dsh-change ${tone}`}>
      <b>{dir > 0 ? '↑' : dir < 0 ? '↓' : '→'} {dir === 0 ? 'No change' : `${Math.abs(value)}%`}</b> {text}
    </div>
  );
}

export function StatCard({ icon, color, label, value, sub, to, change }) {
  const body = (
    <div className="tw:flex tw:items-center tw:gap-3">
      <Icon name={icon} color={color} />
      <div className="tw:min-w-0">
        <div className="dsh-val tw:text-2xl tw:font-bold tw:text-slate-900 tw:leading-tight">{value ?? '—'}</div>
        <div className="tw:text-[13px] tw:text-slate-600">{label}</div>
        {change && <Change {...change} />}
        {sub && <div className="tw:text-xs tw:text-slate-400 tw:mt-0.5">{sub}</div>}
      </div>
    </div>
  );
  const cls = 'tw:block tw:bg-white tw:rounded-xl tw:border tw:border-slate-200 tw:shadow-sm tw:p-4';
  const plain = { color: 'inherit', textDecoration: 'none' };
  return to ? <Link to={to} style={plain} className={`${cls} tw:hover:border-blue-400 tw:transition-colors`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function Legend({ items }) {
  return (
    <div className="tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:text-xs tw:text-slate-600">
      {items.map(([label, color]) => (
        <span key={label} className="tw:inline-flex tw:items-center tw:gap-1.5">
          <span className="tw:w-2.5 tw:h-2.5 tw:rounded-sm" style={{ background: color }} />{label}
        </span>
      ))}
    </div>
  );
}

/** Hover tooltip that follows the pointer. */
export function useTip() {
  const [tip, setTip] = useState(null);
  const bind = (content) => ({
    onMouseMove: (e) => setTip({ x: e.clientX, y: e.clientY, content }),
    onMouseLeave: () => setTip(null),
  });
  const node = tip && (
    <div role="tooltip" className="tw:fixed tw:z-50 tw:pointer-events-none tw:bg-slate-900 tw:text-white tw:text-xs tw:rounded-md tw:px-2.5 tw:py-1.5 tw:shadow-lg"
      style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.content}</div>
  );
  return [bind, node];
}

/** Horizontal stacked segments (2px surface gap between them, rounded ends). */
export function StackedBar({ parts, total, height = 14, bind }) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  const base = total || sum || 1;
  return (
    <div className="tw:flex tw:w-full tw:gap-[2px] tw:rounded tw:overflow-hidden tw:bg-slate-100" style={{ height }}>
      {parts.filter((p) => p.value > 0).map((p) => (
        <div key={p.label} style={{ width: `${(p.value * 100) / base}%`, background: p.color }}
          {...(bind ? bind(<>{p.label}: <b>{p.value}</b> ({pct(p.value, sum)}%)</>) : {})} />
      ))}
    </div>
  );
}


/** Photo when the student has one, otherwise initials on a gender-tinted circle. */
export function Avatar({ student }) {
  const initials = student.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const color = student.gender === 'Female' ? SERIES.girls : student.gender === 'Male' ? SERIES.boys : SERIES.other;
  const fallback = (
    <span className="tw:w-11 tw:h-11 tw:rounded-full tw:inline-flex tw:items-center tw:justify-center tw:text-sm tw:font-bold tw:shrink-0 tw:shadow-sm"
      style={{ background: `${color}22`, color }} aria-label={student.studentName}>{initials}</span>
  );
  return (
    <AuthImg url={photoUrl('student', student.studentId, student.photoPath)} alt={student.studentName} fallback={fallback}
      className="tw:w-11 tw:h-11 tw:rounded-full tw:object-cover tw:border-2 tw:border-white tw:shadow tw:shrink-0" />
  );
}

