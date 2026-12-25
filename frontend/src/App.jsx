import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import StudentLogin from './pages/StudentLogin.jsx';
import Layout from './pages/Layout.jsx';
import { screenComponents } from './screens.jsx';
import ComingSoon from './pages/ComingSoon.jsx';
import { MustChangePassword } from './components/ChangePassword.jsx';
import ScreenError from './components/ScreenError.jsx';
import StatusScreen, { NotFound, ServerDownWatcher } from './components/StatusScreen.jsx';
import { MustSetupOtp } from './components/Otp.jsx';
import { AmcLock } from './components/Amc.jsx';
import Portal from './pages/Portal.jsx';
import { getPortalKey, portalByKey, portalMenu, usePortal } from './portal.jsx';

const wasStudent = () => { try { return sessionStorage.getItem('erp.student') === '1'; } catch { return false; } };

/** /login/:module: that module's sign-in page; an unknown name goes back to the start page. */
function ModuleLogin() {
  const { module } = useParams();
  const p = portalByKey(module);
  return p ? <Login key={p.key} module={p} /> : <Navigate to="/" replace />;
}

function RequireAuth({ children }) {
  const { session, loading } = useAuth();
  const where = useLocation();
  if (loading) return <div className="center-page">Connecting to the server…</div>;
  // remember the page asked for (e.g. the attendance QR link opened from a phone) so sign-in comes back to it
  if (!session) return <Navigate to={wasStudent() ? '/student-login' : portalByKey(getPortalKey()) ? `/login/${getPortalKey()}` : '/login'} replace state={where.pathname.startsWith('/app/') ? { next: `${where.pathname}${where.search}` } : undefined} />;
  if (session.user.mustChangePassword) return <MustChangePassword />;
  if (session.user.otp?.mustSetup) return <MustSetupOtp />;
  return children;
}

/** Opens the page for a screen code if the signed-in role has View rights on it. */
function ScreenRoute() {
  const { code } = useParams();
  const { rights } = useAuth();
  const screenCode = code.toUpperCase();
  const r = rights(screenCode);
  const Page = screenComponents[screenCode];
  // an address the app does not have: 404; a screen without rights for this login: no access
  if (!r && !Page) return <NotFound inApp />;
  if (!r) return (
    <StatusScreen kind="locked" code="No access" title="You do not have access to this screen"
      text="This screen is not part of your login's rights, or it is not available to you right now. Ask the administrator if you need it.">
      <button type="button" className="btn" onClick={() => window.history.back()}>← Go back</button>
      <a className="btn primary" href="/app">Go to my home page</a>
    </StatusScreen>
  );
  return <ScreenError key={screenCode}>{Page ? <Page rights={r} /> : <ComingSoon screen={r} />}</ScreenError>;
}

/** The first page after sign-in: the Dashboard, or for a login without it (e.g. a Driver) the first screen it may open. */
function Home() {
  const { session, rights } = useAuth();
  const portal = usePortal(session?.user?.role);
  // signed in to one module: its dashboard, else its first screen
  if (portal) {
    const mine = portalMenu(session?.menu, portal);
    const to = mine.find((m) => m.screenCode === portal.home) ?? mine.find((m) => portal.modules.includes(m.moduleName)) ?? mine[0];
    if (to) return <Navigate to={to.screenCode.toLowerCase()} replace />;
  }
  if (rights('DASHBOARD')) return <Navigate to="dashboard" replace />;
  const first = session?.menu?.[0]?.screenCode;
  return first ? <Navigate to={first.toLowerCase()} replace /> : <Navigate to="dashboard" replace />;
}

export default function App() {
  return (
    <>
    <AmcLock />
    <ServerDownWatcher />
    <Routes>
      <Route path="/" element={<Portal />} />
      <Route path="/login" element={<Login />} />
      <Route path="/login/:module" element={<ModuleLogin />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/student-login" element={<StudentLogin />} />
      <Route path="/app" element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Home />} />
        <Route path=":code" element={<ScreenRoute />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
    </>
  );
}
