import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { isoDate } from '../format.js';

const COLORS = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];

function Sky() {
  return (
    <div className="bd-sky" aria-hidden="true">
      {COLORS.map((c, i) => <span key={c} className="bd-balloon" style={{ left: `${4 + i * 17}%`, animationDelay: `${i * 0.7}s`, '--bc': c }} />)}
      {Array.from({ length: 26 }, (_, i) => <span key={i} className={`bd-confetti ${i % 3 ? '' : 'round'}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${((i * 7) % 30) / 10}s`, background: COLORS[i % COLORS.length] }} />)}
    </div>
  );
}

/** The signed-in person's own birthday: a greeting pop-up once that day, and a banner on the dashboard all day. */
export default function BirthdayWish() {
  const { session } = useAuth();
  const [me, setMe] = useState(null);
  const [open, setOpen] = useState(false);
  const key = `erp.bday.${session.school.schoolCode}.${session.user.userId}`;
  useEffect(() => {
    let live = true;
    api.get('/dashboard/my-birthday').then(({ data }) => {
      if (!live || !data.isBirthday) return;
      setMe(data);
      try { setOpen(localStorage.getItem(key) !== isoDate()); } catch { setOpen(true); }
    }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  function close() { setOpen(false); try { localStorage.setItem(key, isoDate()); } catch { /* private mode */ } }

  if (!me) return null;
  const line = me.isStudent ? 'Wishing you a year of learning, fun and success!' : 'Thank you for all you do for our students. Have a wonderful year ahead!';
  return (
    <>
      <section className="bw-banner" aria-label="Birthday wishes"><Sky /><span className="bw-cake" aria-hidden="true">🎂</span>
        <div><b>Happy Birthday, {me.name}!</b><span>{line}</span></div></section>
      {open && (
        <div className="bw-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="bw-card" role="dialog" aria-modal="true" aria-labelledby="bw-title"><Sky />
            <span className="bw-cake big" aria-hidden="true">🎂</span>
            <h2 id="bw-title">Happy Birthday,<br />{me.name}!</h2><p>{line}</p><p className="muted small">With love from everyone at {session.school.schoolName}</p>
            <button type="button" className="btn primary" autoFocus onClick={close}>Thank you! 🎉</button>
          </div>
        </div>
      )}
    </>
  );
}
