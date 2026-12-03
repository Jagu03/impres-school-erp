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
import { MustSetupOtp } from './components/Otp.jsx';
import { AmcLock } from './components/Amc.jsx';

function RequireAuth({ children }) {
  const { session, loading } = useAuth();
  const where = useLocation();
  if (loading) return <div className="center-page">Connecting to the server…</div>;
  // remember the page asked for (e.g. the attendance QR link opened from a phone) so sign-in comes back to it
  if (!session) return <Navigate to="/login" replace state={where.pathname.startsWith('/app/') ? { next: `${where.pathname}${where.search}` } : undefined} />;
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
  if (!r) return <div className="card"><h2>No access</h2><p>You do not have rights to open this screen.</p></div>;
  const Page = screenComponents[screenCode];
  return <ScreenError key={screenCode}>{Page ? <Page rights={r} /> : <ComingSoon screen={r} />}</ScreenError>;
}

/** The first page after sign-in: the Dashboard, or for a login without it (e.g. a Driver) the first screen it may open. */
function Home() {
  const { session, rights } = useAuth();
  if (rights('DASHBOARD')) return <Navigate to="dashboard" replace />;
  const first = session?.menu?.[0]?.screenCode;
  return first ? <Navigate to={first.toLowerCase()} replace /> : <Navigate to="dashboard" replace />;
}

export default function App() {
  return (
    <>
    <AmcLock />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/student-login" element={<StudentLogin />} />
      <Route path="/app" element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Home />} />
        <Route path=":code" element={<ScreenRoute />} />
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
    </>
  );
}
