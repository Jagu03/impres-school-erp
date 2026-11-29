import { useEffect, useRef, useState } from 'react';
import { fmtDate, parseDmy } from '../format.js';

/**
 * Date field shown as DD/MM/YYYY whatever the browser's language, with a calendar button.
 * Same props as <input type="date">: value is yyyy-mm-dd, onChange gets { target: { value: 'yyyy-mm-dd' | '' } }.
 */
export function DateInput({ value, onChange, min, max, required, disabled, autoFocus, style, className = '', id, name, 'aria-label': ariaLabel }) {
  const [text, setText] = useState(fmtDate(value));
  const [bad, setBad] = useState(false);
  const textRef = useRef(null);
  const pickerRef = useRef(null);

  // follow changes made from outside (form reset, another field, the picker)
  useEffect(() => { setText(fmtDate(value)); setBad(false); }, [value]);

  const emit = (iso) => onChange?.({ target: { value: iso ?? '', name } });

  function validity(iso, raw) {
    let msg = '';
    if (raw && !iso) msg = 'Enter the date as DD/MM/YYYY.';
    else if (iso && min && iso < min) msg = `The date cannot be before ${fmtDate(min)}.`;
    else if (iso && max && iso > max) msg = `The date cannot be after ${fmtDate(max)}.`;
    textRef.current?.setCustomValidity(msg);
    setBad(!!msg);
    return !msg;
  }

  function typed(e) {
    // keep digits, add the slashes as the user types: 18112026 → 18/11/2026
    let raw = e.target.value.replace(/[^\d/.-]/g, '');
    const digits = raw.replace(/\D/g, '');
    if (!/[/.-]/.test(raw) && digits.length > 2) {
      raw = digits.length <= 4 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
    }
    setText(raw.slice(0, 10));
    const iso = parseDmy(raw);
    if (iso) { if (validity(iso, raw)) emit(iso); } else if (raw === '') { validity(null, ''); emit(''); }
  }

  function blur() {
    const iso = parseDmy(text);
    if (!validity(iso, text) && !iso) return;
    if (iso && iso !== value) emit(iso);
    if (iso) setText(fmtDate(iso));
  }

  function openPicker() {
    const p = pickerRef.current;
    if (!p || disabled) return;
    try { p.showPicker(); } catch { p.focus(); p.click(); }
  }

  return (
    <span className={`date-input ${bad ? 'bad' : ''} ${disabled ? 'disabled' : ''} ${className}`} style={style}>
      <input ref={textRef} id={id} name={name} value={text} onChange={typed} onBlur={blur} placeholder="DD/MM/YYYY"
        inputMode="numeric" autoComplete="off" required={required} disabled={disabled} autoFocus={autoFocus}
        aria-label={ariaLabel} maxLength={10} />
      <button type="button" className="date-btn" onClick={openPicker} disabled={disabled} aria-label="Open calendar" tabIndex={-1}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
        </svg>
      </button>
      {/* the native picker only supplies the calendar pop-up; its own text is never shown */}
      <input ref={pickerRef} type="date" className="date-native" tabIndex={-1} aria-hidden="true" value={value ?? ''} min={min} max={max}
        onChange={(e) => { setText(fmtDate(e.target.value)); textRef.current?.setCustomValidity(''); setBad(false); emit(e.target.value); }} />
    </span>
  );
}

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const pad = (n) => String(n).padStart(2, '0');

/**
 * Time field in 12-hour form: hour, minutes and AM / PM. Same contract as <input type="time">:
 * value 'HH:mm' (or 'HH:mm:ss'), onChange gets { target: { value: 'HH:mm' | '' } }.
 */
export function TimeInput({ value, onChange, required, disabled, step = 5, 'aria-label': ariaLabel }) {
  const m = /^(\d{1,2}):(\d{2})/.exec(value ?? '');
  const h24 = m ? Number(m[1]) : null;
  const min = m ? Number(m[2]) : null;
  const hour = h24 == null ? '' : h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 == null ? 'AM' : h24 < 12 ? 'AM' : 'PM';

  const minutes = [];
  for (let i = 0; i < 60; i += step) minutes.push(i);
  if (min != null && !minutes.includes(min)) minutes.push(min);
  minutes.sort((a, b) => a - b);

  const emit = (hh, mm, ap) => {
    if (hh === '' || hh == null) { onChange?.({ target: { value: '' } }); return; }
    const h = (Number(hh) % 12) + (ap === 'PM' ? 12 : 0);
    onChange?.({ target: { value: `${pad(h)}:${pad(mm ?? 0)}` } });
  };

  return (
    <span className={`time-input ${disabled ? 'disabled' : ''}`} role="group" aria-label={ariaLabel ?? 'Time'}>
      <select value={hour} required={required} disabled={disabled} aria-label="Hour" onChange={(e) => emit(e.target.value, min ?? 0, ampm)}>
        <option value="">--</option>
        {HOURS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <span className="time-colon">:</span>
      <select value={min ?? ''} disabled={disabled || hour === ''} aria-label="Minutes" onChange={(e) => emit(hour, Number(e.target.value), ampm)}>
        {hour === '' && <option value="">--</option>}
        {minutes.map((x) => <option key={x} value={x}>{pad(x)}</option>)}
      </select>
      <span className="ampm" role="radiogroup" aria-label="AM or PM">
        {['AM', 'PM'].map((x) => (
          <button key={x} type="button" className={ampm === x && hour !== '' ? 'on' : ''} disabled={disabled} aria-pressed={ampm === x}
            onClick={() => emit(hour === '' ? (x === 'AM' ? 9 : 1) : hour, min ?? 0, x)}>{x}</button>
        ))}
      </span>
    </span>
  );
}
