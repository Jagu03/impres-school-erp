import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, isPhone, phoneSignIn, renewPhone, setUnauthorizedHandler, tokenStore } from './api.js';
import { forgetSchoolProfile } from './components/schoolProfile.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null); // { user, school, menu }
  const [loading, setLoading] = useState(!!tokenStore.get() || phoneSignIn.on());

  // the server ended the sign-in
  const drop = useCallback(() => {
    tokenStore.clear();
    phoneSignIn.set(false);
    forgetSchoolProfile();
    setSession(null);
  }, []);
  // the person signs out: a phone that stays signed in ends on the server too
  const logout = useCallback(() => { phoneSignIn.end(); drop(); }, [drop]);

  useEffect(() => {
    const on = () => setSession((s) => (s ? { ...s, user: { ...s.user, mustChangePassword: true } } : s));
    const otp = () => setSession((s) => (s ? { ...s, user: { ...s.user, otp: { ...s.user.otp, mustSetup: true } } } : s));
    window.addEventListener('password-change', on);
    window.addEventListener('otp-setup', otp);
    return () => { window.removeEventListener('password-change', on); window.removeEventListener('otp-setup', otp); };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(drop);
    if (!tokenStore.get() && !phoneSignIn.on()) return;
    // Only a 401 means the sign-in is no longer valid. If the API is just starting or unreachable,
    // retry for a while instead of signing the user out.
    let cancelled = false;
    // the app was closed and opened again on a phone that stays signed in: a new short pass brings the session with it
    const load = (attempt) => (tokenStore.get() ? api.get('/auth/me') : renewPhone().then((data) => ({ data })))
      .then((r) => {
        if (cancelled) return;
        if (r.data.user.role === 'Student') { try { sessionStorage.setItem('erp.student', '1'); } catch { /* private mode */ } }
        setSession({ user: r.data.user, school: r.data.school, menu: r.data.menu });
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        // refused for now (address or AMC): the phone keeps its pass for the next opening
        if (err.response?.status === 403 && phoneSignIn.on()) { setLoading(false); return; }
        if (err.response?.status === 401 || !tokenStore.get() && !phoneSignIn.on()) { drop(); setLoading(false); return; }
        if (attempt >= 10) { if (!phoneSignIn.on()) drop(); setLoading(false); return; }
        setTimeout(() => load(attempt + 1), 2000);
      });
    load(1);
    return () => { cancelled = true; };
  }, [drop]);

  const start = useCallback((data) => {
    tokenStore.set(data.token);
    phoneSignIn.set(!!data.phone);
    forgetSchoolProfile();
    localStorage.setItem('erp.lastSchoolCode', data.school.schoolCode);
    setSession({ user: data.user, school: data.school, menu: data.menu });
  }, []);

  const login = useCallback(async (schoolCode, userName, password, keepPhone = false) => {
    const { data } = await api.post('/auth/login', { schoolCode, userName, password, keepPhone: isPhone && keepPhone });
    if (data.otpRequired) return data;       // the password was right: the code is asked next
    start(data);
    return null;
  }, [start]);

  /** Second step: the code of the authenticator app, or a recovery code. */
  const loginOtp = useCallback(async (ticket, code, keepPhone = false) => {
    const { data } = await api.post('/auth/otp', { ticket, code, keepPhone: isPhone && keepPhone });
    start(data);
  }, [start]);

  /** Student / parent sign-in with roll number (or admission number) and date of birth. True = the office code of a new phone is needed. */
  const loginStudent = useCallback(async (schoolCode, rollNo, dob, classSectionAllotmentId, mode, keepPhone = false, phoneCode = undefined) => {
    const { data } = await api.post('/auth/student-login', { schoolCode, rollNo, dob, classSectionAllotmentId, mode, keepPhone: isPhone && keepPhone, phoneCode });
    if (data.phoneCodeRequired) return true;
    start(data);
    return false;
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
