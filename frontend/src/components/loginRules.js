/*
 * Sign-in checks done in the browser before anything is sent. The server checks everything again;
 * these only give a clear message at once, next to the field.
 */
const clean = (v) => (v ?? '').trim();

export const rules = {
  schoolCode(v) {
    const s = clean(v).toUpperCase();
    if (!s) return 'Enter your School Code.';
    if (/\s/.test(s)) return 'The School Code has no spaces.';
    if (!/^[A-Z]{2,6}\d{3,8}$/.test(s)) return 'A School Code looks like SCH00001: letters, then numbers.';
    return null;
  },
  userName(v) {
    const s = clean(v);
    if (!s) return 'Enter your username.';
    if (s.length < 3) return 'The username has at least 3 characters.';
    if (s.length > 50) return 'The username has at most 50 characters.';
    if (/\s/.test(s)) return 'The username has no spaces.';
    if (!/^[A-Za-z0-9._@-]+$/.test(s)) return 'Use only letters, numbers and . _ - @ in the username.';
    return null;
  },
  password(v) {
    if (!v) return 'Enter your password.';
    if (v.length > 100) return 'The password has at most 100 characters.';
    return null;
  },
  rollNo(v) {
    const s = clean(v);
    if (!s) return 'Enter the roll number.';
    if (!/^\d{1,3}$/.test(s)) return 'Roll number: digits only, for example 12.';
    if (Number(s) < 1) return 'The roll number starts from 1.';
    return null;
  },
  admissionNo(v) {
    const s = clean(v);
    if (!s) return 'Enter the admission number.';
    if (s.length < 3 || s.length > 30) return 'The admission number has 3 to 30 characters, for example ADM2026-0001.';
    if (!/^[A-Za-z0-9/-]+$/.test(s)) return 'Use only letters, numbers, - and / in the admission number.';
    return null;
  },
  dob(v) {
    if (!v) return 'Enter the date of birth.';
    const d = new Date(`${v}T00:00:00`);
    if (Number.isNaN(d.getTime())) return 'Enter a valid date, for example 21-11-2015.';
    const years = (Date.now() - d.getTime()) / (365.25 * 864e5);
    if (years < 0) return 'The date of birth cannot be in the future.';
    if (years < 2) return 'A student is at least 2 years old.';
    if (years > 25) return 'Check the year of birth.';
    return null;
  },
};

/** Messages for answers the server gives, in the words a user understands. */
export function signInError(err, fallback) {
  const r = err?.response;
  if (!r) return typeof navigator !== 'undefined' && navigator.onLine === false
    ? 'You are offline. Check the internet connection and try again.'
    : 'The server could not be reached. Try again in a moment.';
  const code = r.data?.code;
  if (code === 'LOCKED' || r.status === 429) return r.data?.message || 'Too many attempts. Try again after 15 minutes.';
  if (code === 'IP_BLOCKED') return r.data.message;
  if (code === 'AMC_EXPIRED') return r.data?.message || 'This school\'s access is not active. Contact the school office.';
  if (r.status === 401) return fallback;
  if (r.status >= 500) return 'Sign-in is not available just now. Try again in a minute.';
  return r.data?.message || fallback;
}

/** Ids of a field's error text, for aria-describedby. */
export const errId = (name) => `err-${name}`;
