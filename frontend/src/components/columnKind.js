/** What a table column holds, from its label and values: used by GridTable (ui.jsx) and the exports (exporters.js). */
// a number only when it stays the same in Excel: no leading zero (phone, PIN, codes) and at most 15 digits
export const NUM = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;
const ID_COL = /\b(no|number|roll|phone|mobile|contact|code|pin|year|id|aadhaar|room|bed)\b\.?/i;
const MONEY_COL = /amount|cost|salary|price|expense|₹|balance|overdue|outstanding/i;
const NOT_MONEY = /\bkm\b|days|students|%|count|litre/i;
/** 'id' (left, unchanged) | 'money' | 'number' | 'percent' | 'text'. col.money = true / false decides money when set. */
export function columnKind(col, values) {
  const v = values.filter((x) => x !== '' && x !== '—' && x !== '-');
  if (!v.length) return col.money ? 'money' : 'text';
  if (v.every((x) => /^-?\d+(\.\d+)?%$/.test(x))) return 'percent';
  if (!v.every((x) => NUM.test(x))) return 'text';
  if (col.money ?? (MONEY_COL.test(col.label) && !NOT_MONEY.test(col.label))) return 'money';
  return ID_COL.test(col.label) ? 'id' : 'number';
}
export const isRight = (k) => k === 'money' || k === 'number' || k === 'percent';
export const inr = (n, d = 0) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: 2 });
