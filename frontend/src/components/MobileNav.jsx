import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { SCREEN_EMOJI } from '../icons.js';
import { screenArt } from './HostelArt.jsx';

/*
 * Phone layout for the parent / student and teacher logins (mobile app, step 1). Computer screens are not affected:
 * the bottom menu is hidden by CSS above 860px and usePhone() is false there.
 */
const PHONE = '(max-width: 860px)';

/** True on a phone-width screen; follows rotation and window resizing. */
export function usePhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const m = window.matchMedia(PHONE);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

/** Coloured icon of a screen, the same one the side menu uses. */
export const ScreenIco = ({ code, size = 26 }) => <span className="mico" aria-hidden="true">{screenArt(code, size) ?? SCREEN_EMOJI[code] ?? '📄'}</span>;

/* Bottom menu per role. Only screens the login has rights to are shown; every other screen is under Menu. */
const NAV = {
  Student: [['HOMEWORK_SUBMISSION', 'Homework'], ['MY_FEES', 'Fees'], ['STUDENT_LEAVE', 'Leave']],
  Teacher: [['ATTENDANCE', 'Attendance'], ['HOMEWORK', 'Homework'], ['MARK_ENTRY', 'Marks']],
};

/** Bottom menu on phones. menuOpen / onMenu: the side menu of Layout. */
export default function MobileNav({ menuOpen, onMenu, onLeave }) {
  const { session, rights } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const list = NAV[session.user.role];
  if (!list) return null;
  const active = location.pathname.split('/')[2]?.toUpperCase() || 'DASHBOARD';
  const go = (code) => {
    onLeave();
    if (code === 'DASHBOARD') {   // Home always opens the first tab of the student home, not the tab used last
      try { sessionStorage.setItem('erp.studentTab', 'home'); } catch { /* private mode */ }
      window.dispatchEvent(new Event('phone-home'));
    }
    navigate(`/app/${code.toLowerCase()}`);
    window.scrollTo({ top: 0 });
  };
  const items = [['DASHBOARD', 'Home'], ...list].filter(([code]) => rights(code));
  return (
    <nav className="mnav" aria-label="Main">
      {items.map(([code, label]) => {
        const on = !menuOpen && active === code;
        return (
          <button key={code} type="button" className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={() => go(code)}>
            <ScreenIco code={code} size={24} /><span>{label}</span>
          </button>
        );
      })}
      <button type="button" className={menuOpen ? 'on' : ''} aria-expanded={menuOpen} onClick={onMenu}>
        <span className="mico" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="2.4" fill="#2563eb" /><rect x="13" y="3" width="8" height="8" rx="2.4" fill="#16a34a" /><rect x="3" y="13" width="8" height="8" rx="2.4" fill="#f59e0b" /><rect x="13" y="13" width="8" height="8" rx="2.4" fill="#db2777" /></svg></span>
        <span>Menu</span>
      </button>
    </nav>
  );
}
