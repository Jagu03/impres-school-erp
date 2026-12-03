import { useEffect, useState } from 'react';
import { api } from '../api.js';

/*
 * Roll code: a display code made from the roll number with the school's pattern (Roll Number Generation > Roll code format),
 * e.g. {class}{section}-{roll:000} -> 11C-001. The roll number itself stays a number.
 *   {class}   class number (Class 11 -> 11) or its short name (LKG)   {section} section letter(s)
 *   {roll}    roll number; {roll:00} / {roll:000} pad it with zeros   {year}    the year, e.g. 26 for 2026-27
 */
export const DEFAULT_ROLL_PATTERN = '{class}{section}-{roll:000}';
export const ROLL_TOKENS = [['{class}', 'Class'], ['{section}', 'Section'], ['{roll:000}', 'Roll 001'], ['{roll:00}', 'Roll 01'], ['{roll}', 'Roll 1'], ['{year}', 'Year 26']];

/** "Class 11" -> "11", "XI" -> "XI", "LKG" -> "LKG". */
export const classCode = (name = '') => {
  const s = String(name).replace(/^\s*(class|std\.?|standard|grade)\s*/i, '').trim();
  const d = s.match(/\d+/);
  return d ? d[0] : s.replace(/\s+/g, '').toUpperCase().slice(0, 6);
};
/** "2026-27" / "2026-2027" -> "26". */
const yearCode = (y = '') => { const m = String(y).match(/(\d{4})/); return m ? m[1].slice(2) : ''; };

/** The code for one student; empty when there is no roll number. */
export function formatRollCode(pattern, { className, sectionName, rollNo, yearName } = {}) {
  if (rollNo == null || rollNo === '') return '';
  const n = Number(rollNo);
  return String(pattern || DEFAULT_ROLL_PATTERN)
    .replace(/\{roll:(0+)\}/g, (_, z) => String(n).padStart(z.length, '0'))
    .replace(/\{roll\}/g, String(n))
    .replace(/\{class\}/g, classCode(className))
    .replace(/\{section\}/g, String(sectionName ?? '').trim().toUpperCase())
    .replace(/\{year\}/g, yearCode(yearName));
}

/** "Class 11 - C (2026-27)" -> { className: 'Class 11', sectionName: 'C', yearName: '2026-27' } (class-section lookup names). */
export function splitClassSection(name = '') {
  const m = String(name).match(/^(.*?)\s*-\s*([^(]+?)\s*(?:\(([^)]*)\))?\s*$/);
  return m ? { className: m[1], sectionName: m[2], yearName: m[3] ?? '' } : { className: name, sectionName: '', yearName: '' };
}

let cached = null;
/** The school's pattern (read once per page load; `refresh()` after it is changed). */
export function useRollPattern() {
  const [p, setP] = useState(cached ?? DEFAULT_ROLL_PATTERN);
  useEffect(() => {
    if (cached) return;
    api.get('/roll-code').then((r) => { cached = r.data?.pattern || DEFAULT_ROLL_PATTERN; setP(cached); }).catch(() => {});
  }, []);
  return [p, (np) => { cached = np; setP(np); }];
}
