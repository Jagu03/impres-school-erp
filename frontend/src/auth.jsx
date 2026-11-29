import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from './api.js';
import { forgetSchoolProfile } from './components/schoolProfile.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null); // { user, school, menu }
  const [loading, setLoading] = useState(!!tokenStore.get());

  const logout = useCallback(() => {
    tokenStore.clear();
    forgetSchoolProfile();
    setSession(null);
  }, []);

  useEffect(() => {
    const on = () => setSession((s) => (s ? { ...s, user: { ...s.user, mustChangePassword: true } } : s));
    const otp = () => setSession((s) => (s ? { ...s, user: { ...s.user, otp: { ...s.user.otp, mustSetup: true } } } : s));
    window.addEventListener('password-change', on);
    window.addEventListener('otp-setup', otp);
    return () => { window.removeEventListener('password-change', on); window.removeEventListener('otp-setup', otp); };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    // Only a 401 means the sign-in is no longer valid. If the API is just starting or unreachable,
    // retry for a while instead of signing the user out.
    let cancelled = false;
    const load = (attempt) => api.get('/auth/me')
      .then((r) => { if (!cancelled) { setSession(r.data); setLoading(false); } })
      .catch((err) => {
        if (cancelled) return;
        if (err.response?.status === 401 || attempt >= 10) { logout(); setLoading(false); return; }
        setTimeout(() => load(attempt + 1), 2000);
      });
    load(1);
    return () => { cancelled = true; };
  }, [logout]);

  const start = useCallback((data) => {
    tokenStore.set(data.token);
    forgetSchoolProfile();
    localStorage.setItem('erp.lastSchoolCode', data.school.schoolCode);
    setSession({ user: data.user, school: data.school, menu: data.menu });
  }, []);

  const login = useCallback(async (schoolCode, userName, password) => {
    const { data } = await api.post('/auth/login', { schoolCode, userName, password });
    if (data.otpRequired) return data;       // the password was right: the code is asked next
    start(data);
    return null;
  }, [start]);

  /** Second step: the code of the authenticator app, or a recovery code. */
  const loginOtp = useCallback(async (ticket, code) => {
    const { data } = await api.post('/auth/otp', { ticket, code });
    start(data);
  }, [start]);

  /** Student / parent sign-in with roll number (or admission number) and date of birth. */
  const loginStudent = useCallback(async (schoolCode, rollNo, dob, classSectionAllotmentId, mode) => {
    const { data } = await api.post('/auth/student-login', { schoolCode, rollNo, dob, classSectionAllotmentId, mode });
    start(data);
  }, [start]);

  const value = useMemo(() => ({
    session, loading, login, loginOtp, loginStudent, logout,
    otpChanged: (o) => setSession((s) => (s ? { ...s, user: { ...s.user, otp: { ...s.user.otp, ...o } } } : s)),
    passwordChanged: () => setSession((s) => (s ? { ...s, user: { ...s.user, mustChangePassword: false } } : s)),
    /** Rights for a screen code, or null if the user cannot open it. */
    rights: (code) => session?.menu.find((m) => m.screenCode === code) ?? null,
  }), [session, loading, login, loginOtp, loginStudent, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
