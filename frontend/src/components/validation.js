/*
 * Form validation shared by every screen. A field is checked from its type, its name and optional `rule`:
 *   required, maxLength, min / max, email, mobile (10 digits starting 6-9, optional +91 / 0), person names, codes,
 *   Aadhaar last 4 digits, pincode, dates (date of birth by age, joining date not in the future), and pairs
 *   (From <= To, Start < End, Pass marks <= Max marks, Min % <= Max %, Assigned <= Due).
 * validate(fields, values) -> { fieldName: 'message' }; an empty object means the form is fine.
 * The database procedures check again on save, so these messages are for the user, not the only guard.
 */
import { fmtDate, isoDate } from '../format.js';

const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

const NAME_FIELDS = /^(first|middle|last|father|mother|guardian|staff|student|principal|contact)?name$|^(father|mother|guardian)name$|^(firstname|middlename|lastname)$/i;
const PERSON_NAME = /^[\p{L}][\p{L}\p{M} .'-]*$/u;
const CODE = /^[A-Za-z0-9][A-Za-z0-9 ./_-]*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const MOBILE = /^(?:\+91[-\s]?|0)?[6-9]\d{9}$/;
const PHONE = /^[+\d][\d\s-]{5,19}$/;          // landline / office numbers
const PINCODE = /^[1-9]\d{5}$/;

function ruleFor(f) {
  if (f.rule) return f.rule;
  const n = (f.name ?? '').toLowerCase();
  if (f.type === 'email' || n.endsWith('email')) return 'email';
  if (n.includes('mobile') || n === 'emergencycontactno') return 'mobile';
  if (n === 'phone' || n.endsWith('phoneno')) return 'phone';
  if (n.includes('aadhaar')) return 'aadhaar4';
  if (n.includes('pincode') || n === 'pin') return 'pincode';
  if (NAME_FIELDS.test(n)) return 'personName';
  if (/(code|roomno|admissionno|tcno)$/.test(n)) return 'code';
  if (n === 'dob') return 'dob';
  return null;
}

const age = (iso) => {
  const d = new Date(`${iso}T00:00:00`); const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
  return a;
};

/** One field's message, or ''. `ctx.minAge` / `ctx.maxAge` tune the date-of-birth check (students 2-25 by default). */
export function checkField(f, value, ctx = {}) {
  const label = f.label ?? f.name;
  if (f.type === 'checkbox' || f.type === 'color' || f.form === false || f.readOnly) return '';
  if (blank(value)) return f.required ? `${label} is required.` : '';
  const s = typeof value === 'string' ? value.trim() : value;

  if (typeof s === 'string' && f.maxLength && s.length > f.maxLength) return `${label}: at most ${f.maxLength} characters.`;
  if (typeof s === 'string' && f.minLength && s.length < f.minLength) return `${label}: at least ${f.minLength} characters.`;
  if (f.type === 'number') {
    const n = Number(s);
    if (Number.isNaN(n)) return `${label} must be a number.`;
    if (f.min != null && n < f.min) return `${label} cannot be less than ${f.min}.`;
    if (f.max != null && n > f.max) return `${label} cannot be more than ${f.max}.`;
    // a number field without a decimal step (counts, orders, periods, capacity) takes whole numbers only
    if ((f.integer || f.step == null) && !Number.isInteger(n)) return `${label} must be a whole number.`;
  }
  if (f.pattern && typeof s === 'string' && !new RegExp(f.pattern).test(s)) return f.patternMessage ?? `${label} is not in the expected format.`;
  if (f.type === 'date' && typeof s === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${label}: enter a valid date (DD/MM/YYYY).`;
    if (f.min && s < f.min) return `${label} cannot be before ${fmtDate(f.min)}.`;
    if (f.max && s > f.max) return `${label} cannot be after ${fmtDate(f.max)}.`;
    if (f.noFuture && s > isoDate()) return `${label} cannot be in the future.`;
  }
  switch (ruleFor(f)) {
    case 'email': return EMAIL.test(s) ? '' : `${label}: enter a valid email, e.g. name@school.in.`;
    case 'mobile': return MOBILE.test(String(s).replace(/[\s-]/g, '')) ? '' : `${label}: enter a 10-digit mobile number starting with 6, 7, 8 or 9.`;
    case 'phone': return PHONE.test(s) ? '' : `${label}: enter a valid phone number (digits, spaces, + or -).`;
    case 'aadhaar4': return /^\d{4}$/.test(s) ? '' : `${label}: exactly 4 digits.`;
    case 'pincode': return PINCODE.test(s) ? '' : `${label}: a 6-digit PIN code.`;
    case 'personName': return PERSON_NAME.test(s) ? '' : `${label}: use letters, spaces, dot, apostrophe or hyphen only.`;
    case 'code': return CODE.test(s) ? '' : `${label}: use letters, digits, space, dot, slash, - or _.`;
    case 'dob': {
      if (s > isoDate()) return `${label} cannot be in the future.`;
      const a = age(s); const min = ctx.minAge ?? 2; const max = ctx.maxAge ?? 25;
      return a < min || a > max ? `${label}: the age would be ${a} years; expected ${min} to ${max}.` : '';
    }
    default: return '';
  }
}

/** Pairs of fields that must be in order. [first, second, kind, message] */
const PAIRS = [
  ['fromDate', 'toDate', 'lte', 'To date must be on or after From date.'],
  ['startDate', 'endDate', 'lte', 'End date must be on or after Start date.'],
  ['assignedDate', 'dueDate', 'lte', 'Due date must be on or after the assigned date.'],
  ['plannedStartDate', 'plannedEndDate', 'lte', 'Planned end must be on or after planned start.'],
  ['dateOfJoining', 'relievingDate', 'lte', 'Relieving date must be on or after the date of joining.'],
  ['startTime', 'endTime', 'lt', 'End time must be after the start time.'],
  ['passMarks', 'maxMarks', 'lteNum', 'Pass marks cannot be more than the maximum marks.'],
  ['minPercentage', 'maxPercentage', 'lteNum', 'Min % must not be more than Max %.'],
  ['daysPresent', 'workingDays', 'lteNum', 'Days present cannot be more than the working days.'],
];

/** Errors for a whole form: { fieldName: message }. */
export function validate(fields, values, ctx = {}) {
  const errors = {};
  for (const f of fields) {
    const m = checkField(f, values[f.name], ctx);
    if (m) errors[f.name] = m;
  }
  const has = (k) => fields.some((f) => f.name === k && f.form !== false);
  for (const [a, b, kind, msg] of PAIRS) {
    if (!has(a) || !has(b) || errors[a] || errors[b]) continue;
    const x = values[a]; const y = values[b];
    if (blank(x) || blank(y)) continue;
    const bad = kind === 'lteNum' ? Number(x) > Number(y) : kind === 'lt' ? String(x) >= String(y) : String(x) > String(y);
    if (bad) errors[b] = msg;
  }
  return errors;
}

/** Trims text values (leading / trailing spaces) before saving. */
export const tidy = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

/** Moves the cursor to the first field with an error inside `form`. */
export function focusFirstError(form) {
  setTimeout(() => {
    const el = form?.querySelector('.field-invalid input, .field-invalid select, .field-invalid textarea, [aria-invalid="true"]');
    el?.focus(); el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 30);
}
