import { useEffect, useRef, useState } from 'react';

/*
 * Small SVG charts for the hostel screens (no chart library). Follows the app's chart rules:
 *   - colours come from CSS variables (--hc-*) so light and dark mode each use their own validated steps
 *   - a legend whenever there are 2+ series; one value axis; light grid; 2px gaps between stacked parts
 *   - every bar / point has a hover tooltip; the data is also in the report table below each chart
 * Series order for attendance (validated for colour-blind separation): Present, Half day, Leave, On duty, Absent.
 */

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const nice = (max) => {
  if (max <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(max)); const m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
};

export function Legend({ series }) {
  return (
    <div className="hc-legend">
      {series.map((s) => <span key={s.key}><i style={{ background: `var(${s.color})` }} />{s.label}</span>)}
    </div>
  );
}

function Tip({ tip }) {
  if (!tip) return null;
  return (
    <div className="hc-tip" style={{ left: tip.x, top: tip.y }} role="status">
      <b>{tip.title}</b>
      {tip.rows.map(([label, value, color]) => <div key={label}>{color && <i style={{ background: `var(${color})` }} />}<span>{label}</span><b>{value}</b></div>)}
    </div>
  );
}

/** Vertical bars, stacked when several series. data: [{ label, sub?, values: { key: n } }]. */
export function StackedBarChart({ data, series, height = 220, unit = '', emptyText = 'No data for these dates.' }) {
  const [ref, w] = useWidth();
  const [tip, setTip] = useState(null);
  const pad = { l: 34, r: 8, t: 10, b: 34 };
  const totals = data.map((d) => series.reduce((a, s) => a + Number(d.values[s.key] ?? 0), 0));
  const max = nice(Math.max(1, ...totals));
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const step = iw / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(42, step * 0.62));
  const y = (v) => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 46)));
  if (!data.length || !totals.some(Boolean)) return <div ref={ref} className="hc-empty">{emptyText}</div>;
  return (
    <div ref={ref} className="hc" onMouseLeave={() => setTip(null)}>
      {series.length > 1 && <Legend series={series} />}
      <svg width={w} height={height} role="img" aria-label={`Bar chart of ${data.length} values`}>
        {ticks.map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="hc-grid" /><text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="hc-axis">{Math.round(t)}{unit}</text></g>)}
        {data.map((d, i) => {
          const x = pad.l + i * step + (step - bw) / 2;
          let acc = 0;
          const parts = series.map((s) => { const v = Number(d.values[s.key] ?? 0); const y0 = acc; acc += v; return { s, v, y0 }; }).filter((p) => p.v > 0);
          return (
            <g key={d.label}>
              {parts.map((p, j) => {
                const top = y(p.y0 + p.v), bottom = y(p.y0);
                const hgt = Math.max(1, bottom - top - (j < parts.length - 1 ? 2 : 0));   // 2px gap between stacked parts
                const last = j === parts.length - 1;
                return last
                  ? <path key={p.s.key} d={`M${x},${top + hgt} V${top + Math.min(4, hgt)} Q${x},${top} ${x + Math.min(4, bw / 2)},${top} H${x + bw - Math.min(4, bw / 2)} Q${x + bw},${top} ${x + bw},${top + Math.min(4, hgt)} V${top + hgt} Z`} fill={`var(${p.s.color})`} />
                  : <rect key={p.s.key} x={x} y={top} width={bw} height={hgt} fill={`var(${p.s.color})`} />;
              })}
              {(i % every === 0) && <text x={x + bw / 2} y={height - pad.b + 14} textAnchor="middle" className="hc-axis">{d.label}</text>}
              {(i % every === 0) && d.sub && <text x={x + bw / 2} y={height - pad.b + 26} textAnchor="middle" className="hc-axis hc-sub">{d.sub}</text>}
              <rect x={pad.l + i * step} y={pad.t} width={step} height={ih} fill="transparent"
                onMouseMove={(e) => { const box = ref.current.getBoundingClientRect(); setTip({ x: Math.min(e.clientX - box.left + 12, w - 170), y: e.clientY - box.top - 10, title: d.title ?? d.label, rows: [...series.map((s) => [s.label, `${d.values[s.key] ?? 0}${unit}`, s.color]), ...(series.length > 1 ? [['Total', `${totals[i]}${unit}`]] : [])] }); }} />
            </g>
          );
        })}
      </svg>
      <Tip tip={tip} />
    </div>
  );
}

/** Horizontal bars of one series, labelled at the end. rows: [{ label, value, icon? }]. */
export function HBarChart({ rows, color = '--hc-1', unit = '', emptyText = 'No data.' }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.value)));
  if (!rows.length || !rows.some((r) => Number(r.value))) return <div className="hc-empty">{emptyText}</div>;
  return (
    <div className="hc-hbars">
      {rows.map((r) => (
        <div key={r.label} className="hc-hbar" title={`${r.label}: ${r.value}${unit}`}>
          <span className="hc-hbar-label">{r.icon}{r.label}</span>
          <span className="hc-hbar-track"><i style={{ width: `${(Number(r.value) / max) * 100}%`, background: `var(${r.color ?? color})` }} /></span>
          <b>{r.value}{unit}</b>
        </div>
      ))}
    </div>
  );
}

/** One row per person / item, stacked across the series (for "who was present how often"). rows: [{ label, sub, values }]. */
export function StackedRows({ rows, series, emptyText = 'No data.' }) {
  if (!rows.length) return <div className="hc-empty">{emptyText}</div>;
  const max = Math.max(1, ...rows.map((r) => series.reduce((a, s) => a + Number(r.values[s.key] ?? 0), 0)));
  return (
    <div className="hc-rows">
      <Legend series={series} />
      {rows.map((r) => {
        const total = series.reduce((a, s) => a + Number(r.values[s.key] ?? 0), 0);
        return (
          <div key={r.label} className="hc-row">
            <span className="hc-row-label"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span>
            <span className="hc-row-track" style={{ width: `${(total / max) * 100}%` }}>
              {series.map((s) => Number(r.values[s.key]) > 0 && (
                <i key={s.key} style={{ flexGrow: Number(r.values[s.key]), background: `var(${s.color})` }} title={`${r.label}: ${s.label} ${r.values[s.key]}`} />
              ))}
            </span>
            <b className="hc-row-total">{total}</b>
          </div>
        );
      })}
    </div>
  );
}

/** A line over days (e.g. % present), with a crosshair tooltip. points: [{ label, value, title? }]. */
export function TrendLine({ points, height = 200, unit = '%', max: fixedMax = 100, color = '--hc-1', label = 'Value' }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 34, r: 12, t: 12, b: 28 };
  const shown = points.filter((p) => p.value != null);
  if (!shown.length) return <div ref={ref} className="hc-empty">No data for these dates.</div>;
  const max = fixedMax ?? nice(Math.max(...shown.map((p) => p.value)));
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const x = (i) => pad.l + (points.length < 2 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v) => pad.t + ih - (v / max) * ih;
  const path = points.map((p, i) => (p.value == null ? null : `${x(i)},${y(p.value)}`)).filter(Boolean);
  const every = Math.ceil(points.length / Math.max(1, Math.floor(iw / 46)));
  return (
    <div ref={ref} className="hc" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} role="img" aria-label={`${label} over ${points.length} days`}
        onMouseMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - box.left - pad.l) / iw) * (points.length - 1)); setHover(Math.max(0, Math.min(points.length - 1, i))); }}>
        {[0, max / 2, max].map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="hc-grid" /><text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="hc-axis">{Math.round(t)}{unit}</text></g>)}
        <polyline points={path.join(' ')} fill="none" stroke={`var(${color})`} strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => p.value != null && <circle key={p.label} cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 3} fill={`var(${color})`} stroke="var(--surface)" strokeWidth="2" />)}
        {points.map((p, i) => i % every === 0 && <text key={`l${p.label}`} x={x(i)} y={height - 8} textAnchor="middle" className="hc-axis">{p.label}</text>)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="hc-cross" />}
      </svg>
      {hover != null && <Tip tip={{ x: Math.min(x(hover) + 12, w - 160), y: 8, title: points[hover].title ?? points[hover].label, rows: [[label, points[hover].value == null ? 'Not marked' : `${points[hover].value}${unit}`, color]] }} />}
    </div>
  );
}

/** A chart card with a title and a short note. */
export function ChartCard({ title, note, children, wide = false }) {
  return (
    <section className={`card hc-card ${wide ? 'wide' : ''}`}>
      <header><h4>{title}</h4>{note && <span className="muted small">{note}</span>}</header>
      {children}
    </section>
  );
}
