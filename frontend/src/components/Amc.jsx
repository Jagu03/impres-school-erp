import { useEffect, useState } from 'react';
import { api, phoneSignIn, tokenStore } from '../api.js';
import { fmtDate } from '../format.js';

/*
 * AMC messages in the browser. Nothing here decides access: the server checks the signed licence on every request
 * and refuses with 403 { code: 'AMC_EXPIRED' } — this file only shows what the server says.
 *   <AmcLock />   full-screen "Your AMC has expired" page whenever the server refuses a request for that reason
 *   <AmcBanner /> renewal reminder (30 days before expiry) or warning (7 days before) for staff logins
 */
export function AmcLock() {
  const [lock, setLock] = useState(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const on = (e) => setLock(e.detail ?? {});
    window.addEventListener('amc-locked', on);
    return () => window.removeEventListener('amc-locked', on);
  }, []);
  if (!lock) return null;

  async function checkAgain() {
    setChecking(true);
    try {
      if (tokenStore.get()) { await api.get('/amc/notice'); window.location.reload(); }
      else setLock(null);           // on the sign-in page: let the user try signing in again
    } catch { /* still refused: the lock stays */ } finally { setChecking(false); }
  }
  function signOut() { phoneSignIn.end(); tokenStore.clear(); window.location.href = '/login'; }

  return (
    <div className="amc-lock" role="alertdialog" aria-modal="true" aria-labelledby="amc-title" aria-describedby="amc-text">
      <div className="amc-box">
        <div className="amc-ico" aria-hidden="true">🔒</div>
        <h2 id="amc-title">AMC expired</h2>
        <p id="amc-text">{lock.message || 'Your AMC has expired. Please contact the administrator to renew your AMC.'}</p>
        {lock.expiryDate && <p className="amc-date">AMC valid till <b>{fmtDate(lock.expiryDate)}</b></p>}
        <p className="muted small">Your data is safe. Access opens again as soon as the AMC is renewed and the payment is cleared.</p>
        <div className="amc-actions">
          <button type="button" className="btn primary" onClick={checkAgain} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>
          {tokenStore.get() && <button type="button" className="btn" onClick={signOut}>Sign out</button>}
        </div>
      </div>
    </div>
  );
}

const DISMISS_KEY = 'erp.amc.dismissed';

export function AmcBanner() {
  const [notice, setNotice] = useState(null);
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === new Date().toDateString(); } catch { return false; } });
  useEffect(() => {
    const load = () => api.get('/amc/notice').then((r) => setNotice(r.data.level === 'none' ? null : r.data)).catch(() => {});
    load();
    const t = setInterval(load, 6 * 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);
  if (!notice) return null;
  // the one-week warning cannot be hidden; the one-month reminder can, for the rest of the day
  if (hidden && notice.level === 'reminder') return null;
  return (
    <div className={`amc-banner ${notice.level}`} role={notice.level === 'warning' ? 'alert' : 'status'}>
      <span className="amc-banner-ico" aria-hidden="true">{notice.level === 'warning' ? '⚠️' : '🔔'}</span>
      <div className="amc-banner-text">
        <b>{notice.level === 'warning' ? `AMC expires in ${notice.daysLeft} day${notice.daysLeft === 1 ? '' : 's'}` : 'AMC renewal reminder'}</b>
        <span>{notice.message}</span>
      </div>
      {notice.level === 'reminder' && (
        <button type="button" className="amc-x" aria-label="Hide for today"
          onClick={() => { setHidden(true); try { sessionStorage.setItem(DISMISS_KEY, new Date().toDateString()); } catch { /* ignore */ } }}>×</button>
      )}
    </div>
  );
}
