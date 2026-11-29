import axios from 'axios';
import { fail } from './components/alerts.jsx';

const TOKEN_KEY = 'erp.token';

export const api = axios.create({ baseURL: '/api' });

export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

api.interceptors.request.use((cfg) => {
  const t = tokenStore.get();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

api.interceptors.response.use(
  (r) => {
    // an older server answers an address it does not know with the web page
    if (typeof r.data === 'string' && /^\s*<!doctype html/i.test(r.data)) return Promise.reject(new Error('The server is running an older version. Restart the School ERP API and refresh this page.'));
    return r;
  },
  (err) => {
    if (err.response?.status === 401 && !err.config.url.includes('/auth/login') && !err.config.url.includes('/auth/otp')) onUnauthorized();
    // AMC expired / not active: the server refuses everything; the app shows the lock screen (components/Amc.jsx)
    if (err.response?.status === 403 && err.response.data?.code === 'AMC_EXPIRED') window.dispatchEvent(new CustomEvent('amc-locked', { detail: err.response.data }));
    // IP control refused this address while signed in: end the session here (sign-in shows its own message)
    if (err.response?.status === 403 && err.response.data?.code === 'IP_BLOCKED' && !err.config.url.includes('login') && tokenStore.get()) { onUnauthorized(); fail(err.response.data.message, 'Access denied'); }
    if (err.response?.status === 403 && err.response.data?.code === 'OTP_SETUP') window.dispatchEvent(new Event('otp-setup'));
    if (err.response?.status === 403 && err.response.data?.code === 'PASSWORD_CHANGE') window.dispatchEvent(new Event('password-change'));
    return Promise.reject(err);
  }
);

/** Readable message from an API error. */
export function errorText(err) {
  const d = err?.response?.data;
  if (d?.message) return d.message;
  if (d?.errors) return Object.values(d.errors).flat().join(' ');
  if (d?.title) return d.title;
  if (err?.response?.status === 403) return 'You do not have rights for this action.';
  if (err?.response?.status === 429) return 'Too many attempts. Please wait a minute.';
  return err?.message || 'Something went wrong.';
}
