import { useEffect } from 'react';
import Swal from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';

/**
 * Messages for the whole app, following the light / dark mode. Which kind is used where:
 *   toast  (small corner message, closes by itself) – things that went right: saved, copied, sent, deleted
 *   SweetAlert pop-up (needs OK)                      – things the user must read: refused saves, errors, warnings
 *   SweetAlert question                                – confirm / ask before something important
 *
 *   saved(msg)          – success toast
 *   warn(msg)           – pop-up: a rule was not met (the server refused the save)
 *   fail(msg)           – pop-up: something went wrong
 *   confirm({ … })      – Yes / Cancel question, resolves to true / false
 *   toast(msg, icon)    – success / info toast; 'error' and 'warning' open the pop-up instead, so they are not missed
 */
const theme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

const corner = (message, icon) => Swal.fire({
  toast: true, position: 'top-end', icon, title: message, timer: icon === 'success' ? 2500 : 3500, timerProgressBar: true, showConfirmButton: false,
  showCloseButton: true, theme: theme(), didOpen: (el) => { el.addEventListener('mouseenter', Swal.stopTimer); el.addEventListener('mouseleave', Swal.resumeTimer); },
});

/** A corner toast whatever the icon (for the few errors that must not interrupt, such as a wrong password). */
export const notify = (message, icon = 'info') => corner(message, icon);

/** Success: a toast, so the user can carry on working. `title` is kept for older calls ("Saved"). */
export const saved = (message, title = 'Saved') => corner(message || title, 'success');

export const warn = (message, title = 'Please check') => Swal.fire({
  icon: 'warning', title, text: message, confirmButtonText: 'OK', theme: theme(),
});

export const fail = (message, title = 'Something went wrong') => Swal.fire({
  icon: 'error', title, text: message, confirmButtonText: 'OK', theme: theme(),
});

export const toast = (message, icon = 'success') => {
  if (icon === 'error') return fail(message);
  if (icon === 'warning') return warn(message);
  return corner(message, icon);
};

/** Asks before something irreversible or important. `danger` paints the confirm button red. */
export async function confirm({ title = 'Are you sure?', text = '', confirmText = 'Yes', cancelText = 'Cancel', danger = false, icon = 'warning' } = {}) {
  const r = await Swal.fire({
    icon, title, text, showCancelButton: true, confirmButtonText: confirmText, cancelButtonText: cancelText,
    reverseButtons: true, focusCancel: danger, theme: theme(),
    customClass: { confirmButton: danger ? 'danger' : '' },
  });
  return r.isConfirmed;
}

/** Asks for a short text (e.g. a reason). Resolves to the text, or null when cancelled. */
export async function ask({ title, text = '', placeholder = '', confirmText = 'OK', required = true, danger = false, input = 'textarea', value = '' } = {}) {
  const r = await Swal.fire({
    icon: 'question', title, text, input, inputValue: value, inputPlaceholder: placeholder, showCancelButton: true,
    confirmButtonText: confirmText, reverseButtons: true, theme: theme(),
    customClass: { confirmButton: danger ? 'danger' : '' },
    inputValidator: (v) => (required && !v?.trim() ? 'Please type a reason.' : undefined),
  });
  return r.isConfirmed ? r.value.trim() : null;
}

/** Messages that look like a failure of the system rather than a business rule. */
const isSystemError = (m) => /network|timeout|500|unexpected|something went wrong|could not connect|failed to fetch/i.test(m);

/**
 * Drop-in for the old inline notice / error boxes: shows a SweetAlert when `notice` or `error` changes.
 * The error also stays on the page as a red line, so it is still visible after the pop-up closes.
 */
export function Flash({ notice, error, inline = true }) {
  useEffect(() => { if (notice && !error) saved(notice); }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (error) (isSystemError(error) ? fail : warn)(error); }, [error]);
  return inline && error ? <div className="alert error">{error}</div> : null;
}
