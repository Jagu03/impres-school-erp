import { Link } from 'react-router-dom';
import { useTheme } from '../theme.jsx';
import LoginArt from './LoginArt.jsx';
import { GbsShell } from './GbsFrame.jsx';

const FEATURES = [
  ['Admissions & student records', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 0 0 0-6M21 20a6 6 0 0 0-4-5.6'],
  ['Timetable & attendance', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  ['Tests, marks & grade cards', 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2'],
  ['Circulars, events & calendar', 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6'],
];

const STUDENT_FEATURES = [
  ['Your attendance and timetable', FEATURES[1][1]],
  ['Homework and test results', FEATURES[2][1]],
  ['Apply for leave from your phone', 'M4 6h16v14H4zM4 10h16M9 15l2 2 4-4'],
  ['Circulars and events', FEATURES[3][1]],
];

/** Focus a field on open only on a desktop-size screen: on phones it opens the keyboard and scrolls past the header. */
export const DESKTOP = typeof matchMedia === 'function' && matchMedia('(min-width: 981px)').matches;

const hello = () => { const h = new Date().getHours(); return h < 12 ? '☀️ Good morning' : h < 17 ? '🌤️ Good afternoon' : '🌙 Good evening'; };

/** Greeting and the Staff / Student switch at the top of both sign-in cards. */
export function LoginTop({ student = false }) {
  return (
    <>
      <nav className="login-who" aria-label="Sign in as">
        <Link to="/login" className={student ? '' : 'on'} aria-current={student ? undefined : 'page'}><span aria-hidden="true">🧑‍🏫</span>Staff</Link>
        <Link to="/student-login" className={student ? 'on' : ''} aria-current={student ? 'page' : undefined}><span aria-hidden="true">🎓</span>Student</Link>
      </nav>
      <div><span className="login-hello">{hello()}</span></div>
    </>
  );
}

const svg = (d, size = 18) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const STAFF_INFO = {
  kicker: 'School management for educational institutions', smart: 'School',
  features: [['Student Records', 'Admissions, profiles and documents', FEATURES[0][1]], ['Timetable & Attendance', 'Plan periods and mark attendance easily', FEATURES[1][1]],
    ['Exams & Grade Cards', 'Tests, marks and report cards', FEATURES[2][1]], ['Circulars & Events', 'Notices, events and the school calendar', FEATURES[3][1]]],
};
const STUDENT_INFO = {
  kicker: 'Student and parent portal', smart: 'Learning',
  features: [['Attendance & Timetable', 'Your day, period by period', FEATURES[1][1]], ['Homework & Results', 'Homework, tests and marks', FEATURES[2][1]],
    ['Leave from your Phone', 'Apply and track leave requests', STUDENT_FEATURES[2][1]], ['Circulars & Events', 'Notices and school events', FEATURES[3][1]]],
};

/** Frame for Sign in / Register / Forgot password: the GBS Educational Institutions look (components/GbsFrame.jsx). */
export default function AuthShell({ children, wide = false, student = false }) {
  return <div className={student ? 'gbs-student' : ''}><GbsShell info={student ? STUDENT_INFO : STAFF_INFO} wide={wide}>{children}</GbsShell></div>;
}

/** The earlier split-screen frame (brand panel + form card), kept for reference; no page uses it now. */
export function ClassicAuthShell({ children, wide = false, student = false }) {
  const { resolved, update } = useTheme();
  return (
    <div className="co-page">
    <div className={`login-page ${student ? 'student' : ''}`}>
      <section className="login-brand" aria-hidden="false">
        <div className="login-blob b1" /><div className="login-blob b2" /><div className="login-blob b3" />
        <div className="login-brand-inner">
          <div className="login-logo">
            <span className="login-logo-mark">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" /><path d="M22 9v6" />
              </svg>
            </span>
            School ERP
          </div>
          <h1 className="login-headline">{student ? <>Your school day, <br />in your pocket.</> : <>Run your whole school <br />from one place.</>}</h1>
          <p className="login-sub">{student ? 'See attendance, homework, marks and events, and apply for leave.' : 'Academic, student and staff management with role-based access — every school on its own secure database.'}</p>
          <LoginArt student={student} />
          <ul className="login-features">
            {(student ? STUDENT_FEATURES : FEATURES).map(([x, d]) => <li key={x}><span>{svg(d, 16)}</span>{x}</li>)}
          </ul>
          <p className="login-trust">{svg('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 14)} Role-based access · encrypted sign-in · each school on its own database</p>
        </div>
      </section>

      <section className="login-form-side">
        <button type="button" className="icon-btn login-theme" aria-label="Toggle dark mode"
          onClick={() => update({ mode: resolved === 'dark' ? 'light' : 'dark' })}>
          {resolved === 'dark'
            ? svg('M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z')
            : svg('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z')}
        </button>
        <div className={`login-form-wrap ${wide ? 'wide' : ''}`}>{children}</div>
        <p className="login-foot">© {new Date().getFullYear()} School ERP · Secure sign-in</p>
      </section>
    </div>
    </div>
  );
}

/** Text input with a leading icon. `error` shows under the field (its id is err-<name>, for aria-describedby). */
export function IconField({ label, icon, children, hint, error, name }) {
  return (
    <label className={`ifield ${error ? 'has-error' : ''}`}>
      <span className="ifield-label">{label}</span>
      <span className="ifield-box">
        <span className="ifield-icon">{svg(icon, 17)}</span>
        {children}
      </span>
      {error ? <span className="ifield-err" id={`err-${name}`} role="alert">{error}</span> : hint}
    </label>
  );
}

export const ICON = {
  school: 'M3 21V9l9-5 9 5v12M9 21v-6h6v6',
  user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  pin: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  cake: 'M4 21h16v-8H4zM4 15c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 4 0M12 13V9M12 6a1.5 1.5 0 0 0 1.5-1.5C13.5 3 12 2 12 2s-1.5 1-1.5 2.5A1.5 1.5 0 0 0 12 6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 4.3-1',
};
