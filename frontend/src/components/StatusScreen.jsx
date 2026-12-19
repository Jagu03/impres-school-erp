import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

/*
 * Friendly full-card messages with a drawn picture, used when a page cannot be shown:
 *   notfound    404 – the address does not exist
 *   maintenance the screen is being built / temporarily unavailable
 *   locked      no rights for the screen
 *   error       the screen failed while showing
 *   offline     the server is under maintenance or cannot be reached (ServerDownWatcher shows it over the app)
 */

const INK = '#1e3a8a';
function Art({ kind }) {
  if (kind === 'notfound') return (
    <svg viewBox="0 0 240 160" aria-hidden="true">
      <ellipse cx="120" cy="146" rx="92" ry="9" fill="#e2e8f0" />
      <text x="120" y="92" textAnchor="middle" fontSize="74" fontWeight="800" fill="#dbe5fb" fontFamily="system-ui, sans-serif">404</text>
      <g transform="translate(150 64)">
        <circle r="30" fill="#fff" stroke={INK} strokeWidth="5" />
        <path d="M20 22 L44 48" stroke={INK} strokeWidth="9" strokeLinecap="round" />
        <path d="M-12 -6 q12 -14 24 0" stroke="#93c5fd" strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>
      <g transform="translate(62 100)">
        <rect x="-4" y="-46" width="8" height="58" rx="3" fill="#94a3b8" />
        <path d="M-2 -46 h40 l10 10 l-10 10 h-40 z" fill="#f59e0b" />
        <text x="18" y="-32" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" fontFamily="system-ui">?</text>
      </g>
    </svg>
  );
  if (kind === 'maintenance' || kind === 'offline') return (
    <svg viewBox="0 0 240 160" aria-hidden="true">
      <ellipse cx="120" cy="146" rx="96" ry="9" fill="#e2e8f0" />
      <rect x="58" y="34" width="124" height="86" rx="10" fill="#fff" stroke={INK} strokeWidth="5" />
      <rect x="58" y="34" width="124" height="18" rx="9" fill={INK} />
      <circle cx="70" cy="43" r="3" fill="#fff" /><circle cx="80" cy="43" r="3" fill="#fff" /><circle cx="90" cy="43" r="3" fill="#fff" />
      {kind === 'offline' ? (
        <g transform="translate(120 86)">
          <path d="M-30 -6 q30 -26 60 0" stroke="#93c5fd" strokeWidth="6" fill="none" strokeLinecap="round" />
          <path d="M-18 6 q18 -15 36 0" stroke="#60a5fa" strokeWidth="6" fill="none" strokeLinecap="round" />
          <circle cy="18" r="5" fill={INK} />
          <path d="M-34 -24 L34 30" stroke="#ef4444" strokeWidth="6" strokeLinecap="round" />
        </g>
      ) : (
        <g transform="translate(120 86) rotate(-35)">
          <rect x="-5" y="-30" width="10" height="46" rx="4" fill="#64748b" />
          <path d="M-14 -40 a14 14 0 1 0 28 0 l-7 0 l0 8 l-14 0 l0 -8 z" fill="#64748b" />
        </g>
      )}
      <g transform="translate(36 146)"><path d="M0 0 L12 -42 L24 0 Z" fill="#f97316" /><rect x="5" y="-26" width="14" height="6" fill="#fff" /><rect x="-4" y="-4" width="32" height="6" rx="2" fill="#c2410c" /></g>
      <g transform="translate(182 146)"><path d="M0 0 L12 -42 L24 0 Z" fill="#f97316" /><rect x="5" y="-26" width="14" height="6" fill="#fff" /><rect x="-4" y="-4" width="32" height="6" rx="2" fill="#c2410c" /></g>
    </svg>
  );
  if (kind === 'locked') return (
    <svg viewBox="0 0 240 160" aria-hidden="true">
      <ellipse cx="120" cy="146" rx="80" ry="9" fill="#e2e8f0" />
      <path d="M92 70 v-18 a28 28 0 0 1 56 0 v18" stroke={INK} strokeWidth="10" fill="none" />
      <rect x="76" y="68" width="88" height="70" rx="12" fill="#fbbf24" stroke="#b45309" strokeWidth="4" />
      <circle cx="120" cy="98" r="9" fill="#78350f" /><rect x="116" y="100" width="8" height="20" rx="3" fill="#78350f" />
    </svg>
  );
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true">
      <ellipse cx="120" cy="146" rx="90" ry="9" fill="#e2e8f0" />
      <rect x="54" y="30" width="132" height="94" rx="10" fill="#fff" stroke={INK} strokeWidth="5" />
      <path d="M54 52 h132" stroke={INK} strokeWidth="4" />
      <path d="M104 72 l32 32 M136 72 l-32 32" stroke="#ef4444" strokeWidth="9" strokeLinecap="round" />
      <path d="M150 30 l-10 22 l14 8 l-12 24" stroke="#cbd5e1" strokeWidth="3" fill="none" />
    </svg>
  );
}

const TONE = { notfound: '#2457c5', maintenance: '#c2410c', offline: '#c2410c', locked: '#b45309', error: '#be123c' };

/** One status message: picture, code, title, text and buttons (children). */
export default function StatusScreen({ kind = 'error', code, title, text, children, full = false }) {
  return (
    <div className={`err-wrap ${full ? 'full' : ''}`} role={kind === 'error' || kind === 'offline' ? 'alert' : 'status'}>
      <div className="card err-card" style={{ '--et': TONE[kind] ?? '#2457c5' }}>
        <div className="err-art"><Art kind={kind} /></div>
        {code && <span className="err-code">{code}</span>}
        <h2>{title}</h2>
        {text && <p className="muted">{text}</p>}
        {children && <div className="err-acts">{children}</div>}
      </div>
    </div>
  );
}

/** 404 for an address the app does not have. */
export function NotFound({ inApp = false }) {
  return (
    <StatusScreen kind="notfound" code="404 – Page Not Found" title="We could not find this page" full={!inApp}
      text="The address may be mistyped, or the page has been moved. Check the address, or go back to where you were.">
      <button type="button" className="btn" onClick={() => window.history.back()}>← Go back</button>
      <Link className="btn primary" to={inApp ? '/app' : '/'}>{inApp ? 'Go to my home page' : 'Go to the home page'}</Link>
    </StatusScreen>
  );
}

/**
 * Shows "under maintenance" over the app when the server stops answering (api.js sends "server-down" for a network
 * error or 502 / 503 / 504). Try again checks the server, and the message closes by itself when it answers again.
 */
export function ServerDownWatcher() {
  const [down, setDown] = useState(false);
  const [checking, setChecking] = useState(false);
  useEffect(() => { const on = () => setDown(true); window.addEventListener('server-down', on); return () => window.removeEventListener('server-down', on); }, []);
  async function check() {
    setChecking(true);
    try { const r = await fetch('/api/lookups/classes', { cache: 'no-store' }); if (r.status < 500) setDown(false); } catch { /* still down */ }
    finally { setChecking(false); }
  }
  useEffect(() => { if (!down) return undefined; const t = setInterval(check, 20000); return () => clearInterval(t); }, [down]);
  if (!down) return null;
  return (
    <div className="err-over">
      <StatusScreen kind="offline" code="Under maintenance" title="This page is currently under maintenance"
        text="The server is being updated or cannot be reached right now. Please try again later — your work on this page is still here.">
        <button type="button" className="btn" onClick={() => setDown(false)}>Close</button>
        <button type="button" className="btn primary" disabled={checking} onClick={check}>{checking ? 'Checking…' : '↻ Try again'}</button>
      </StatusScreen>
    </div>
  );
}
