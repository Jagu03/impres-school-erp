/**
 * Sidebar folders. Each module's screens are grouped into folders (sub-menus). Only screens the signed-in role can
 * open are shown; a folder with one screen shows as a plain item; screens not listed here go to "More".
 */
export const MENU_TREE = {
  'Administration': [
    { screens: ['DASHBOARD'] },
    { screens: ['ASK_AI'] },
    { screens: ['SCHOOL_PROFILE'] },
    { name: 'Users & Access', icon: 'shield', screens: ['STAFF_ROLE', 'STAFF_PASSWORD', 'USERS', 'SCREEN_RIGHTS', 'USAGE_REPORT'] },
    { name: 'Security & Monitoring', icon: 'shield', screens: ['API_MONITOR', 'IP_CONTROL', 'ACCESS_LOG', 'OTP_SECURITY'] },
    { screens: ['SUGGESTION'] },
  ],
  'Academic Management': [
    { name: 'Academic Setup', icon: 'setup', screens: ['ACADEMIC_YEAR', 'CLASS', 'SECTION', 'CLASS_SECTION', 'CLASS_TEACHER'] },
    { name: 'Subjects', icon: 'book', screens: ['SUBJECT_TYPE', 'SUBJECT', 'CLASS_SUBJECT', 'SUBJECT_COMPONENT', 'ELECTIVE_ALLOCATION', 'STUDENT_ELECTIVE'] },
    { name: 'Room Master', icon: 'room', screens: ['ROOM_TYPE', 'ROOM', 'FACILITY', 'ROOM_FACILITY'] },
    { name: 'Timetable', icon: 'clock', screens: ['PERIOD', 'TEACHER_SUBJECT', 'TIMETABLE', 'TIMETABLE_FINALIZE', 'ALT_TIMETABLE', 'SPECIAL_CLASS'] },
    { name: 'Attendance', icon: 'check', screens: ['ATTENDANCE'] },
    { screens: ['MEDICAL_REGISTER'] },
    { name: 'Teaching', icon: 'pen', screens: ['LESSON_PLAN', 'HOMEWORK', 'HOMEWORK_SUBMISSION', 'ASSIGNMENT'] },
    { name: 'Examinations', icon: 'exam', screens: ['GRADE', 'MARK_SCHEME', 'TEST', 'TEST_SCHEDULE', 'RETEST_SCHEDULE', 'MARK_ENTRY', 'MARK_VERIFY', 'GRADE_CARD', 'EXAM_REPORTS', 'EXAM_ROOM_LAYOUT', 'EXAM_SEATING', 'EXAM_SEATING_REPORTS'] },
    { name: 'Communication', icon: 'mega', screens: ['CIRCULAR', 'ANNOUNCEMENT'] },
    { name: 'Calendar & Events', icon: 'cal', screens: ['CALENDAR', 'EVENT'] },
  ],
  'Student Management': [
    { screens: ['MY_PROFILE'] },
    { screens: ['MY_TRANSPORT'] },
    { screens: ['MY_ALERTS'] },
    { screens: ['MY_FEES'] },
    { screens: ['MY_EXAM_SEAT'] },
    { screens: ['STUDENT_LEAVE'] },
    { name: 'Admissions', icon: 'door', screens: ['STUDENT_APPLICATION', 'STUDENT_ADMISSION', 'STUDENT_ADMISSION_BULK', 'STUDENT_QUICK_ADMISSION', 'STUDENT_ADMISSION_CHECKLIST', 'PREVIOUS_SCHOOL'] },
    { name: 'Student Records', icon: 'students', screens: ['STUDENT_RECORD', 'ROLL_NUMBER', 'STUDENT_DOCUMENT', 'DOCUMENT_TYPE', 'ID_CARD', 'CERTIFICATE', 'CERT_DESIGNER'] },
    { name: 'Student Movement', icon: 'move', screens: ['CLASS_PROMOTION', 'CLASS_DEMOTION', 'STUDENT_DISCONTINUE', 'TRANSFER_CERTIFICATE', 'ALUMNI'] },
  ],
  'Staff Management': [
    { name: 'Staff', icon: 'staff', screens: ['STAFF', 'STAFF_PROFILE', 'LETTER_TEMPLATE'] },
    { name: 'Staff Attendance', icon: 'clock', screens: ['STAFF_ATTENDANCE', 'STAFF_QR_SCAN', 'STAFF_QR_GATE'] },
    { name: 'Leave', icon: 'cal', screens: ['LEAVE', 'LEAVE_APPROVAL', 'LEAVE_TYPE'] },
  ],
  'Hostel Management': [
    { screens: ['HOSTEL_DASHBOARD'] },
    { name: 'Hostel Setup', icon: 'room', screens: ['HOSTEL', 'HOSTEL_ROOM_TYPE', 'HOSTEL_ROOM'] },
    { name: 'Hostel Students', icon: 'students', screens: ['HOSTEL_ALLOCATION', 'HOSTEL_STUDENTS', 'HOSTEL_BEDS'] },
    { name: 'Daily Operations', icon: 'check', screens: ['HOSTEL_ATTENDANCE', 'HOSTEL_STUDENT_LEAVE', 'HOSTEL_GATE', 'HOSTEL_VISITOR', 'HOSTEL_MAINTENANCE', 'HOSTEL_PARENT_ALERT'] },
    { screens: ['HOSTEL_REPORTS'] },
    { name: 'Wardens & Staff', icon: 'staff', screens: ['HOSTEL_WARDEN_ADMIN', 'HOSTEL_WARDEN', 'HOSTEL_SHIFT', 'HOSTEL_DUTY', 'HOSTEL_STAFF_ATTENDANCE', 'HOSTEL_WARDEN_LEAVE', 'HOSTEL_LEAVE_APPROVAL'] },
  ],
  'Transport Management': [
    { screens: ['TRANSPORT_DASHBOARD'] },
    { screens: ['TRANSPORT_MY_TRIP'] },
    { name: 'GPS Tracking', icon: 'route', screens: ['TRANSPORT_LIVE_MAP', 'TRANSPORT_GPS_SETUP'] },
    { name: 'Transport Setup', icon: 'bus', screens: ['TRANSPORT_ROUTE', 'TRANSPORT_STOP', 'TRANSPORT_VEHICLE', 'TRANSPORT_DRIVER', 'TRANSPORT_ATTENDANT'] },
    { name: 'Assignments', icon: 'route', screens: ['TRANSPORT_ASSIGNMENT', 'TRANSPORT_STUDENT', 'TRANSPORT_SCHEDULE', 'TRANSPORT_ROUTE_REQUEST'] },
    { name: 'Fuel & Maintenance', icon: 'fuel', screens: ['TRANSPORT_FUEL', 'TRANSPORT_EXPENSE', 'TRANSPORT_COST'] },
    { name: 'Driver & Attendant Duty', icon: 'wheel', screens: ['TRANSPORT_DRIVER_ATTENDANCE', 'TRANSPORT_DRIVER_LEAVE', 'TRANSPORT_LEAVE_APPROVAL'] },
    { screens: ['TRANSPORT_INCIDENT'] },
  ],
  'Fees & Billing': [
    { screens: ['FEE_DASHBOARD'] },
    { screens: ['FEE_COLLECTION'] },
    { name: 'Fee Counter', icon: 'cash', screens: ['FEE_SESSION', 'FEE_RECEIPTS', 'FEE_ADVANCE_REFUND', 'FEE_CHEQUE_BOUNCE', 'FEE_ONLINE_PAYMENTS'] },
    { name: 'Fee Setup', icon: 'setup', screens: ['FEE_YEAR', 'FEE_HEAD', 'FEE_STRUCTURE', 'FEE_COUNTER', 'FEE_DEMAND', 'FEE_SERVICE_RATES', 'FEE_CARRY_FORWARD'] },
    { name: 'Fines & Concessions', icon: 'school', screens: ['FEE_FINE', 'FEE_SCHOLARSHIP', 'FEE_SCHOLARSHIP_APPROVE'] },
    { name: 'Fee Reports', icon: 'exam', screens: ['FEE_REPORTS', 'FEE_OUTSTANDING', 'FEE_DUE_REPORTS', 'FEE_SERVICE_STATUS'] },
  ],
};

/**
 * Sidebar sections that hold whole modules: each module inside opens and closes like a folder, with its own folders inside.
 * Only the menu changes; screen rights stay per module (Screen Rights screen).
 */
export const MODULE_GROUPS = {
  Operations: { icon: '🧭', modules: ['Hostel Management', 'Transport Management'] },
};
export const MODULE_EMOJI = { 'Hostel Management': '🏨', 'Transport Management': '🚌', 'Fees & Billing': '💰' };
/** The section a module is shown in, or null when it has its own section. */
export const groupOf = (module) => Object.entries(MODULE_GROUPS).find(([, g]) => g.modules.includes(module))?.[0] ?? null;

/** Icon used when a screen shows on its own (not inside an open folder). */
export const SCREEN_ICON = {
  DASHBOARD: 'home', FEE_DASHBOARD: 'home', FEE_COLLECTION: 'cash', USERS: 'shield', ATTENDANCE: 'check', STUDENT_RECORD: 'students', STAFF: 'staff', SCHOOL_PROFILE: 'school', MY_PROFILE: 'staff', STUDENT_LEAVE: 'cal', SUGGESTION: 'mega',
};

const PATHS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  setup: 'M4 6h16M4 12h16M4 18h10',
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  room: 'M3 21V8l9-5 9 5v13M9 21v-6h6v6',
  school: 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  check: 'M4 12l5 5L20 6',
  pen: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  exam: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2',
  mega: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  door: 'M5 21V4h10l4 2v15M12 12h.01',
  students: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 0 0 0-6M21 20a6 6 0 0 0-4-5.6',
  move: 'M7 7h10l-3-3M17 17H7l3 3',
  staff: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  bus: 'M5 17V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11zM5 11h14M8 20v-3M16 20v-3M8 14h.01M16 14h.01',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3',
  // steering wheel: rim, hub and three spokes (Driver & Attendant Duty)
  wheel: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM3.4 10.4l6.1 1.1M20.6 10.4l-6.1 1.1M12 14.6V21M5.6 7.2a8 8 0 0 1 12.8 0',
  // banknote: note, centre coin and corner marks (Fees & Billing)
  cash: 'M3 7h18v10H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 10v.01M18 14v.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  dot: 'M12 12h.01',
};

export function MenuIcon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.dot} />
    </svg>
  );
}

/**
 * The signed-in user's menu as [{ module, entries: [{ key, name, icon, items: [menu rows] }] }].
 * `menu` is the server's menu (screens with View rights), already in display order.
 */
export function buildMenu(menu, role) {
  const byModule = new Map();
  // "My Profile" and "My Transport" are the student's own pages; staff see students in Student Records / the transport screens
  for (const m of menu.filter((x) => !['MY_PROFILE', 'MY_TRANSPORT', 'MY_ALERTS', 'MY_FEES', 'MY_EXAM_SEAT'].includes(x.screenCode) || role === 'Student')) {
    if (!byModule.has(m.moduleName)) byModule.set(m.moduleName, []);
    byModule.get(m.moduleName).push(m);
  }
  return [...byModule.entries()].map(([module, rows]) => {
    const byCode = new Map(rows.map((r) => [r.screenCode, r]));
    const used = new Set();
    const entries = [];
    for (const f of MENU_TREE[module] ?? []) {
      const items = f.screens.map((c) => byCode.get(c)).filter(Boolean);
      items.forEach((i) => used.add(i.screenCode));
      if (items.length) entries.push({ key: `${module}/${f.name ?? items[0].screenCode}`, name: f.name, icon: f.icon, items });
    }
    const rest = rows.filter((r) => !used.has(r.screenCode));
    if (rest.length) entries.push({ key: `${module}/More`, name: 'More', icon: 'more', items: rest });
    return { module, entries };
  });
}
