import { useEffect, useState } from 'react';
import { api } from '../api.js';

/*
 * The school's profile (address, contacts, logo) for letterheads: grade cards, the sidebar, printouts.
 * Loaded once per session and shared; School Profile calls refreshSchoolProfile() after saving.
 */
let cache = null;
let pending = null;
const listeners = new Set();

function load(force = false) {
  if (cache && !force) return Promise.resolve(cache);
  if (pending && !force) return pending;
  pending = api.get('/school-profile')
    .then((r) => { cache = r.data; listeners.forEach((fn) => fn(cache)); return cache; })
    .catch(() => cache ?? {})
    .finally(() => { pending = null; });
  return pending;
}

/** For exports: the profile once, {} when it cannot be read. */
export const loadSchoolProfile = () => load();
export const refreshSchoolProfile = () => load(true);
export const forgetSchoolProfile = () => { cache = null; };

export function useSchoolProfile() {
  const [profile, setProfile] = useState(cache);
  useEffect(() => {
    listeners.add(setProfile);
    load().then(setProfile);
    return () => { listeners.delete(setProfile); };
  }, []);
  return profile;
}

/** The school logo, or a crest with the school's initials when there is no logo. */
export function SchoolLogo({ profile, name, size = 64, className = '' }) {
  const schoolName = name ?? profile?.schoolName ?? '';
  if (profile?.logoData) {
    return <img src={profile.logoData} alt={`${schoolName} logo`} className={`school-logo ${className}`} style={{ width: size, height: size }} />;
  }
  const initials = schoolName.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 3).map((w) => w[0]).join('').toUpperCase() || 'S';
  return (
    <span className={`school-logo crest ${className}`} style={{ width: size, height: size, fontSize: size * 0.32 }} aria-label={`${schoolName} crest`}>
      {initials}
    </span>
  );
}
