import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import { PORTALS, PortalArt } from '../portal.jsx';
import CompanyBanner from '../components/CompanyBanner.jsx';
import { BrandPage, GbsShell } from '../components/GbsFrame.jsx';

const moon = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z';
const sun = 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z';

/** Top of the start page and of each module's sign-in page: the company banner, with the dark-mode switch under it. */
export function PortalBanner() {
  const { resolved, update } = useTheme();
  return (
    <header className="co-wrap">
      <CompanyBanner />
      <button type="button" className="icon-btn pt-theme-float" aria-label="Toggle dark mode" onClick={() => update({ mode: resolved === 'dark' ? 'light' : 'dark' })}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={resolved === 'dark' ? sun : moon} /></svg>
      </button>
    </header>
  );
}

/** Start page: the banner and one card per module; a card opens that module's sign-in page. */
export default function Portal() {
  const { session } = useAuth();
  if (session) return <Navigate to="/app" replace />;
  return (
    <BrandPage className="gbs-start">
      <main className="pt-main">
        <div className="pt-cards">
          {PORTALS.map((p) => (
            <Link key={p.key} to={`/login/${p.key}`} className="pt-card" style={{ '--pc': p.color, '--pc2': p.color2 }}>
              <PortalArt portal={p} size={64} />
              <h2>{p.title}</h2>
              <p>{p.text}</p>
              <span className="pt-go">Sign in <span aria-hidden="true">→</span></span>
            </Link>
          ))}
        </div>
        <div className="pt-others">
          <Link to="/student-login" className="pt-other"><span aria-hidden="true">🎓</span><span><b>Students and parents</b><small>Sign in with roll number and date of birth</small></span></Link>
          <Link to="/register" className="pt-other"><span aria-hidden="true">🏫</span><span><b>New school?</b><small>Register your school</small></span></Link>
        </div>
      </main>
    </BrandPage>
  );
}

/** Frame of a module's sign-in page in the GBS look: the blue panel with the module's features, the form on the right. */
export function ModuleShell({ module, children }) {
  const info = { kicker: `${module.title} management for educational institutions`, smart: module.smart ?? module.short, features: module.features ?? [] };
  return <div className="gbs-module" style={{ '--pc': module.color, '--pc2': module.color2 }}><GbsShell info={info}>{children}</GbsShell></div>;
}