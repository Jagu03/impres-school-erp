import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Look & feel chosen in the Customize panel, saved per browser in localStorage ('erp.ui'):
 *   mode    – 'system' | 'light' | 'dark'
 *   accent  – any #RRGGBB (buttons, links, active menu, focus)
 *   sidebar – 'dark' | 'light' | 'brand' (accent-coloured)
 *   density – 'comfortable' | 'compact'
 *   look    – 'pro' (calm: one accent, colour only for status) | 'colourful' (the original look)
 * index.html applies the same attributes before the page draws.
 */
export const ACCENTS = [
  ['Royal blue', '#2457C5'], ['Indigo', '#4F46E5'], ['Violet', '#7C3AED'], ['Teal', '#0F766E'],
  ['Green', '#15803D'], ['Amber', '#B45309'], ['Rose', '#BE123C'], ['Slate', '#334155'],
];
const DEFAULTS = { mode: 'system', accent: '#2457C5', sidebar: 'dark', density: 'comfortable', look: 'pro' };
const KEY = 'erp.ui';

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [prefs, setPrefs] = useState(load);
  const [systemDark, setSystemDark] = useState(() => media().matches);

  useEffect(() => {
    const m = media();
    const on = (e) => setSystemDark(e.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);

  const resolved = prefs.mode === 'system' ? (systemDark ? 'dark' : 'light') : prefs.mode;

  useEffect(() => {
    const d = document.documentElement;
    d.setAttribute('data-theme', resolved);
    d.setAttribute('data-bs-theme', resolved);
    d.setAttribute('data-sidebar', prefs.sidebar);
    d.setAttribute('data-density', prefs.density);
    d.style.setProperty('--primary', prefs.accent);
    d.classList.toggle('ui-pro', prefs.look === 'pro');
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private window */ }
  }, [prefs, resolved]);

  const update = useCallback((patch) => setPrefs((p) => ({ ...p, ...patch })), []);
  const reset = useCallback(() => setPrefs({ ...DEFAULTS }), []);
  const value = useMemo(() => ({ prefs, resolved, update, reset }), [prefs, resolved, update, reset]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

/* ---------------------------------------------------------------- Customize panel (top-right gear) */

const MODES = [
  ['light', 'Light', 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z'],
  ['dark', 'Dark', 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  ['system', 'System', 'M3 5h18v11H3zM8 21h8M12 16v5'],
];
const SIDEBARS = [['dark', 'Dark'], ['light', 'Light'], ['brand', 'Accent']];
const DENSITIES = [['comfortable', 'Comfortable'], ['compact', 'Compact']];
const LOOKS = [['pro', 'Professional'], ['colourful', 'Colourful']];

export function CustomizePanel({ onClose }) {
  const { prefs, update, reset } = useTheme();
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Customize">
        <header className="drawer-head">
          <div>
            <h3 style={{ margin: 0 }}>Customize</h3>
            <div className="muted small">Saved on this browser</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <div className="drawer-section">
          <div className="drawer-label">Look</div>
          <div className="choice-grid two">
            {LOOKS.map(([k, label]) => (
              <button key={k} className={`choice ${prefs.look === k ? 'on' : ''}`} onClick={() => update({ look: k })} aria-pressed={prefs.look === k}>{label}</button>
            ))}
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>Professional: one accent colour; red, amber and green only for status.</div>
        </div>

        <div className="drawer-section">
          <div className="drawer-label">Mode</div>
          <div className="choice-grid three">
            {MODES.map(([k, label, d]) => (
              <button key={k} className={`choice ${prefs.mode === k ? 'on' : ''}`} onClick={() => update({ mode: k })} aria-pressed={prefs.mode === k}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="drawer-section">
          <div className="drawer-label">Accent colour</div>
          <div className="swatch-row">
            {ACCENTS.map(([name, hex]) => (
              <button key={hex} title={name} aria-label={name} className={`accent-dot ${prefs.accent.toUpperCase() === hex ? 'on' : ''}`}
                style={{ background: hex }} onClick={() => update({ accent: hex })} />
            ))}
            <label className="accent-dot custom" title="Custom colour">
              <input type="color" value={prefs.accent} onChange={(e) => update({ accent: e.target.value.toUpperCase() })} aria-label="Custom accent colour" />
              <span>+</span>
            </label>
          </div>
        </div>

        <div className="drawer-section">
          <div className="drawer-label">Sidebar style</div>
          <div className="choice-grid three">
            {SIDEBARS.map(([k, label]) => (
              <button key={k} className={`choice ${prefs.sidebar === k ? 'on' : ''}`} onClick={() => update({ sidebar: k })} aria-pressed={prefs.sidebar === k}>
                <span className={`sb-preview sb-${k}`}><i /><i /><i /></span>{label}
              </button>
            ))}
          </div>
        </div>

        <div className="drawer-section">
          <div className="drawer-label">Density</div>
          <div className="choice-grid two">
            {DENSITIES.map(([k, label]) => (
              <button key={k} className={`choice ${prefs.density === k ? 'on' : ''}`} onClick={() => update({ density: k })} aria-pressed={prefs.density === k}>{label}</button>
            ))}
          </div>
        </div>

        <div className="drawer-foot">
          <button className="btn" onClick={reset}>Reset to default</button>
        </div>
      </aside>
    </>
  );
}
