import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api.js';

/*
 * Application usage time. Every 15 s the tracker adds 15 s to the current screen when the tab is visible and the
 * user was active (mouse, keyboard, touch, scroll) in the last 5 minutes; an idle or hidden tab does not count.
 * The time is sent to /api/usage/beat about once a minute, when the screen changes and when the tab is hidden.
 */
const TICK = 15;
const IDLE_MS = 5 * 60 * 1000;

export function useUsageTracker() {
  const { pathname } = useLocation();
  const screen = (/^\/app\/([^/?#]+)/.exec(pathname)?.[1] ?? 'dashboard').toUpperCase();
  const state = useRef({ screen, seconds: 0, last: Date.now(), ticks: 0 });

  const flush = () => {
    const s = state.current;
    if (s.seconds <= 0) return;
    const body = { screenCode: s.screen, seconds: Math.min(s.seconds, 120) };
    s.seconds = 0;
    api.post('/usage/beat', body).catch(() => { /* offline: the time is dropped, never double-counted */ });
  };

  // screen changed: send the time of the previous screen first
  useEffect(() => {
    if (state.current.screen !== screen) { flush(); state.current.screen = screen; }
  }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const seen = () => { state.current.last = Date.now(); };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart', 'wheel'];
    events.forEach((e) => window.addEventListener(e, seen, { passive: true }));
    const timer = setInterval(() => {
      const s = state.current;
      if (document.visibilityState === 'visible' && Date.now() - s.last < IDLE_MS) s.seconds += TICK;
      s.ticks += 1;
      if (s.ticks % 4 === 0) flush();
    }, TICK * 1000);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      flush();
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, seen));
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** 3725 -> "1h 2m"; 45 -> "45s" */
export function fmtDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
