import { useEffect, useState } from 'react';
import { HostelBanner, screenArt } from './HostelArt.jsx';

/** Banner of a teaching screen: drawn icon, title, one line of help, figures and the main button. */
export function TeachHero({ code, title, text, tone, stats = [], children }) {
  return (
    <HostelBanner title={title} text={text} tone={tone} art={screenArt(code, 72)}>
      {stats.length > 0 && <div className="hb-stats">{stats.map(([label, n]) => <span key={label}><b>{n}</b> {label}</span>)}</div>}
      {children}
    </HostelBanner>
  );
}

/** Shows a long list a part at a time. Goes back to the first part when `key` (the filters) changes. */
export function useMore(size, key = '') {
  const [n, setN] = useState(size);
  useEffect(() => setN(size), [key, size]);
  return { cut: (list) => list.slice(0, n), n, more: () => setN((x) => x + size) };
}

export function MoreBar({ shown, total, onMore, what }) {
  if (total <= shown) return null;
  return (
    <div className="tu-more">
      <span className="muted small">Showing {shown} of {total} {what}</span>
      <button type="button" className="btn small" onClick={onMore}>Show more</button>
    </div>
  );
}

/** One label and its value in a side panel. */
export function Fact({ label, children }) {
  return <div className="tu-fact"><span>{label}</span><b>{children}</b></div>;
}
