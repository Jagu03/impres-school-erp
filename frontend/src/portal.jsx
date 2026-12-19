import { useEffect, useState } from 'react';

/** Product name and the institution, shown in the header of the start page and the sign-in pages. */
export const BRAND = 'EduSchool';
export const INSTITUTION = 'GBS Educational Institutions';
export const DESIGNER = 'Generic Business Solutions';

/**
 * Modules a user can sign in to. The choice only filters the menu: screen rights stay with the role (Screen Rights screen).
 * modules: menu sections (HR.ScreenMaster.ModuleName) shown; extra: screens of other sections everyone keeps (own leave, suggestions).
 */
export const PORTALS = [
  {
    key: 'academics', title: 'School Academics', short: 'Academics', color: '#2457c5', color2: '#7c3aed', home: 'DASHBOARD',
    modules: ['Administration', 'Academic Management', 'Student Management', 'Staff Management'], extra: [],
    text: 'Classes, timetable, attendance, exams, students and staff.',
    points: ['Admissions and student records', 'Timetable and attendance', 'Tests, marks and grade cards', 'Staff, leave and circulars'],
    smart: 'Academics', features: [['Student Records', 'Admissions, profiles and documents', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 0 0 0-6M21 20a6 6 0 0 0-4-5.6'], ['Timetable & Attendance', 'Plan periods and mark attendance easily', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'], ['Exams & Grade Cards', 'Tests, marks and report cards', 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2'], ['Reports & Analytics', 'Insightful reports for better decisions', 'M5 20V10M12 20V4M19 20v-7']],
    art: ['M2 9l10-5 10 5-10 5z', 'M6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5', 'M22 9v6'],
  },
  {
    key: 'transport', title: 'Transport', short: 'Transport', color: '#d97706', color2: '#dc2626', home: 'TRANSPORT_DASHBOARD',
    modules: ['Transport Management'], extra: ['LEAVE', 'SUGGESTION'],
    text: 'Routes, buses, drivers, student transport and trips.',
    points: ['Routes, stops and vehicles', 'Drivers and attendants', 'Fuel, expenses and incidents', 'Live map of the buses'],
    smart: 'Transport', features: [['Routes & Stops', 'Plan routes, stops and pick-up times', 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'], ['Vehicles & Drivers', 'Buses, drivers and attendants', 'M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2zM3 11h18M7 19.5a1.5 1.5 0 1 0 0-3M17 19.5a1.5 1.5 0 1 0 0-3'], ['Fuel & Expenses', 'Track fuel, service and incidents', 'M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M4 11h11M15 8l3 3v7a2 2 0 0 0 4 0V9l-3-3'], ['Reports & Analytics', 'Insightful reports for better decisions', 'M5 20V10M12 20V4M19 20v-7']],
    art: ['M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2z', 'M3 11h18', 'M7 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M8 7.5h8'],
  },
  {
    key: 'hostel', title: 'Hostel', short: 'Hostel', color: '#0d9488', color2: '#2563eb', home: 'HOSTEL_DASHBOARD',
    modules: ['Hostel Management'], extra: ['LEAVE', 'SUGGESTION'],
    text: 'Rooms, beds, residents, wardens and daily hostel work.',
    points: ['Rooms, beds and residents', 'Attendance, gate and visitors', 'Wardens, shifts and duty', 'Parent alerts and maintenance'],
    smart: 'Hostel', features: [['Rooms & Residents', 'Rooms, beds and allotments', 'M3 20V10l9-6 9 6v10M7 20v-5h10v5'], ['Attendance & Gate', 'Daily attendance, gate pass and visitors', 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9'], ['Wardens & Duty', 'Wardens, shifts and duty rosters', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0'], ['Reports & Analytics', 'Insightful reports for better decisions', 'M5 20V10M12 20V4M19 20v-7']],
    art: ['M3 20V10l9-6 9 6v10', 'M7 20v-5h10v5', 'M7 15v-1.5a1.5 1.5 0 0 1 1.5-1.5H11v3', 'M3 20h18'],
  },
  {
    key: 'billing', title: 'Billing', short: 'Billing', color: '#16a34a', color2: '#0d9488', home: 'FEE_DASHBOARD',
    modules: ['Fees & Billing'], extra: ['LEAVE', 'SUGGESTION'],
    text: 'Fee setup, collection, receipts, dues and reports.',
    points: ['Fee heads and structures', 'Counter collection and receipts', 'Fines, concessions and refunds', 'Dues and fee reports'],
    smart: 'Billing', features: [['Fee Structures', 'Fee heads, terms and structures', 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2'], ['Collection & Receipts', 'Counter and online collection', 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18'], ['Concessions & Refunds', 'Fines, concessions and refunds', 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5'], ['Reports & Analytics', 'Dues and collection reports', 'M5 20V10M12 20V4M19 20v-7']],
    art: ['M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 9.5h18', 'M9 12.5h6M9 14.5h6M10 12.5c3 0 3 4 0 4l3 3'],
  },
];

export const portalByKey = (key) => PORTALS.find((p) => p.key === key) ?? null;

const KEY = 'erp.portal';
export const getPortalKey = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
/** '' = all modules (the plain /login page and "All modules" in the switch). */
export function setPortalKey(key) {
  try { if (key) sessionStorage.setItem(KEY, key); else sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event('portal-change'));
}

/** The module chosen at sign-in, or null for all modules. Students always see their own menu. */
export function usePortal(role) {
  const [key, setKey] = useState(getPortalKey);
  useEffect(() => {
    const on = () => setKey(getPortalKey());
    window.addEventListener('portal-change', on);
    return () => window.removeEventListener('portal-change', on);
  }, []);
  return role === 'Student' ? null : portalByKey(key);
}

/** Menu rows (from /auth/me) that belong to a module. */
export const portalMenu = (menu, portal) => (!portal ? (menu ?? [])
  : (menu ?? []).filter((m) => portal.modules.includes(m.moduleName) || portal.extra.includes(m.screenCode)));

/** Modules this login has at least one screen in. */
export const myPortals = (menu) => PORTALS.filter((p) => (menu ?? []).some((m) => p.modules.includes(m.moduleName)));

/** Drawn picture of a module: a rounded gradient tile with a white line icon. */
export function PortalArt({ portal, size = 64 }) {
  const id = `pa-${portal.key}-${size}`;
  return (
    <svg className="pt-art" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={portal.color} /><stop offset="1" stopColor={portal.color2} /></linearGradient></defs>
      <rect width="24" height="24" rx="6.5" fill={`url(#${id})`} />
      <g transform="translate(4.2 4.2) scale(0.65)" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{portal.art.map((d) => <path key={d} d={d} />)}</g>
    </svg>
  );
}
