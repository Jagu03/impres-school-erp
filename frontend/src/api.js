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
    // server stopped / being updated (IIS app_offline, 502-504) or not reachable: show the maintenance message
    if (!err.response && err.code !== 'ERR_CANCELED') window.dispatchEvent(new Event('server-down'));
    if ([502, 503, 504].includes(err.response?.status)) window.dispatchEvent(new Event('server-down'));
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
  if ([502, 503, 504].includes(err?.response?.status) || (err && !err.response && err.code === 'ERR_NETWORK')) return 'The server is under maintenance or cannot be reached. Please try again later.';
  if (err?.response?.status === 404 && typeof d !== 'object') return 'This page or record could not be found.';
  return err?.message || 'Something went wrong.';
}
