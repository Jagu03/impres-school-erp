// Builds the bulk demo data of school SCH00002 as SQL files (made-up names, example.com mail, 90000xxxxx numbers).
//   node generate.mjs <columns.json> <output folder> [today]
// Fixed random seed: the same input always gives the same data. Workflow steps are done later by workflow.mjs through the API.
import fs from 'node:fs';
import path from 'node:path';

const [, , colFile, outDir, todayArg] = process.argv;
const COLS = JSON.parse(fs.readFileSync(colFile, 'utf8'));
const TODAY = todayArg || '2026-12-10';
fs.mkdirSync(outDir, { recursive: true });

// ------------------------------------------------------------------ helpers
let seed = 20261210;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const pad = (n, w = 2) => String(n).padStart(w, '0');
const D = (s) => new Date(s + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dow = (s) => ((D(s).getUTCDay() + 6) % 7) + 1; // 1 = Monday
const range = (a, b) => { const r = []; for (let x = a; x <= b; x = addDays(x, 1)) r.push(x); return r; };
const hm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}:00`;
const inr = (n) => Math.round(n * 100) / 100;

const files = []; let cur = null;
const file = (name) => { cur = []; files.push([name, cur]); };
const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'boolean' ? (v ? '1' : '0') : typeof v === 'number' ? String(v)
  : `N'${String(v).replace(/'/g, "''")}'`;
const count = {};
function put(table, rows, { by = 1 } = {}) {
  if (!rows.length) return;
  const meta = COLS[table]; if (!meta) throw new Error('No table ' + table);
  const all = meta.c.split(',');
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  for (const k of keys) if (!all.includes(k)) throw new Error(`${table} has no column ${k}`);
  for (const r of rows) {
    if (all.includes('CreatedUserId') && r.CreatedUserId === undefined) r.CreatedUserId = by;
    if (all.includes('LoginId') && r.LoginId === undefined) r.LoginId = 0;
  }
  // a column left out of some rows would become NULL instead of its default: group the rows by their columns
  const groups = new Map();
  for (const r of rows) { const k = all.filter((c) => r[c] !== undefined).join(','); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const idn = meta.i && rows[0][meta.i] !== undefined;
  for (const [k, g] of groups) {
    const cs = k.split(',');
    for (let i = 0; i < g.length; i += 500) {
      cur.push((idn ? `SET IDENTITY_INSERT ${table} ON;\n` : '') + `INSERT INTO ${table} (${cs.map((c) => `[${c}]`).join(', ')}) VALUES\n`
        + g.slice(i, i + 500).map((r) => '(' + cs.map((c) => lit(r[c])).join(',') + ')').join(',\n') + ';' + (idn ? `\nSET IDENTITY_INSERT ${table} OFF;` : ''));
    }
  }
  count[table] = (count[table] || 0) + rows.length;
}
const sql = (s) => cur.push(s);

// ------------------------------------------------------------------ names
const BOYS = 'Aadhavan Aakash Abinav Adhithya Ajay Akilan Anbu Aravind Arjun Arul Ashwin Balaji Barath Bhuvan Charan Deepak Dharun Dinesh Eshwar Ezhil Ganesh Gautham Gokul Guru Hari Hemanth Ilango Inian Jagan Jayanth Jeeva Kabilan Karthik Kathir Kavin Kishore Krishna Lokesh Madhan Manoj Mithran Mohan Mukilan Nakul Naveen Nikhil Nithish Praveen Pranav Prasanna Raghav Rahul Rajesh Ramesh Rithik Rohan Sanjay Santhosh Sarvesh Selvan Siddharth Sivaraman Sriram Sudhan Surya Tamizh Tharun Thiru Udhay Varun Vasanth Vetri Vignesh Vikram Vimal Vishnu Yashwanth Yuvan'.split(' ');
const GIRLS = 'Aadhira Abinaya Aishwarya Akshaya Amudha Ananya Anitha Anjali Archana Bhavana Bhavya Brindha Charulatha Deepika Dharani Dharshini Divya Gayathri Harini Hemalatha Indhu Iswarya Janani Jayashree Jothi Kanimozhi Karthika Kavipriya Kavya Keerthana Kirthika Lakshana Lavanya Madhumitha Mahalakshmi Malini Meena Megha Monisha Mythili Nandhini Narmadha Nila Nisha Nivetha Oviya Padma Pavithra Pooja Poorani Preethi Priyanka Ragavi Ramya Ranjani Revathi Rithika Roshini Sandhiya Sangeetha Saranya Shalini Sindhu Sivaranjani Sneha Sowmya Sruthi Subhashini Suganya Swathi Tamilselvi Thamarai Thenmozhi Ushanandhini Vaishnavi Varsha Vidhya Yazhini'.split(' ');
const MEN = 'Anandan Arumugam Baskaran Chandran Chinnasamy Dhanasekar Durairaj Elango Ganesan Gopalakrishnan Ilayaraja Jagadeesan Jeyakumar Kalaiselvan Kandasamy Kannan Karuppasamy Kumaravel Mahendran Manikandan Maran Marimuthu Mathiazhagan Murugesan Muthukumar Nagarajan Natarajan Palanisamy Pandian Paramasivam Parthiban Periyasamy Ponnusamy Prabhakaran Raghupathy Rajendran Ramalingam Ramasamy Ravichandran Sakthivel Saravanan Sekar Selvaraj Senthilkumar Shanmugam Sivakumar Subramanian Sundaram Suresh Thangavel Thirumalai Vadivel Velmurugan Venkatesan Vijayakumar Viswanathan'.split(' ');
const WOMEN = 'Amsaveni Andal Banumathi Chitra Dhanalakshmi Eswari Geetha Gomathi Hema Indirani Jayanthi Kalaivani Kalpana Kamala Kanchana Kokila Lalitha Latha Maheswari Malarvizhi Manimegalai Mallika Nirmala Parameswari Parvathi Prema Punitha Radha Rajeswari Rani Rukmani Santhi Saraswathi Sarojini Selvi Shanthi Sudha Sumathi Susila Thilagavathi Uma Usha Valarmathi Vanitha Vasantha Vijayalakshmi Vimala'.split(' ');
const INITIALS = 'A B C D E G J K L M N P R S T V'.split(' ');
const STREETS = ['Gandhi Street', 'Nehru Street', 'Bharathiyar Road', 'Kamarajar Road', 'Temple Street', 'Lake View Road', 'School Street', 'Market Road', 'Park Avenue', 'Anna Street', 'Valluvar Street', 'Garden Road'];
const AREAS = ['Peelamedu', 'Ganapathy', 'Saibaba Colony', 'RS Puram', 'Singanallur', 'Ramanathapuram', 'Vadavalli', 'Kovaipudur', 'Saravanampatti', 'Kuniyamuthur', 'Sundarapuram', 'Thudiyalur', 'Ondipudur', 'Sulur', 'Kalapatti', 'Podanur'];
const JOBS = ['Farmer', 'Business', 'Engineer', 'Bank Officer', 'Teacher', 'Driver', 'Electrician', 'Accountant', 'Shop Owner', 'Government Employee', 'Software Engineer', 'Tailor', 'Mechanic', 'Doctor', 'Nurse'];
const BLOOD = ['O+', 'O+', 'O+', 'B+', 'B+', 'A+', 'A+', 'AB+', 'O-', 'A-', 'B-'];
let phoneNo = 0; const phone = () => '90000' + pad(++phoneNo, 5);
const address = () => `${ri(1, 180)}, ${pick(STREETS)}, ${pick(AREAS)}, Coimbatore`;

// ------------------------------------------------------------------ calendar
const YEARS = [[1, '2024-25', '2024-06-01', '2025-04-30'], [2, '2025-26', '2025-06-01', '2026-04-30'], [3, '2026-27', '2026-06-01', '2027-04-30'], [4, '2027-28', '2027-06-01', '2028-04-30']];
const Y = 3, YP = 2;
const HOLIDAYS = new Set(['2026-11-09']);
const schoolDays = range('2026-11-01', TODAY).filter((d) => dow(d) <= 5 && !HOLIDAYS.has(d));

// =================================================================== 01 masters
file('01_masters.sql');
put('SchoolAcad.AcademicYear', YEARS.map(([i, n, f, t]) => ({ AcadYearId: i, YearName: n, FromDate: f, ToDate: t, IsActive: i === Y })));
const CLASSES = range0(1, 12); function range0(a, b) { return Array.from({ length: b - a + 1 }, (_, i) => a + i); }
const SEC = ['A', 'B', 'C', 'D'];
put('SchoolAcad.ClassMaster', CLASSES.map((c) => ({ ClassId: c, ClassName: 'Class ' + c, DisplayOrder: c, IsActive: true, Remarks: c <= 5 ? 'Primary' : c <= 8 ? 'Middle' : c <= 10 ? 'Secondary' : 'Higher Secondary' })));
put('SchoolAcad.SectionMaster', SEC.map((s, i) => ({ SectionId: i + 1, SectionName: s, IsActive: true })));
put('SchoolAcad.PeriodMaster', [['Period 1', 570, 615], ['Period 2', 615, 660], ['Morning Break', 660, 670, 1], ['Period 3', 670, 715], ['Period 4', 715, 760], ['Lunch Break', 760, 810, 1],
  ['Period 5', 810, 855], ['Period 6', 855, 900], ['Evening Break', 900, 910, 1], ['Period 7', 910, 955]].map(([n, a, b, k], i) => ({ PeriodId: i + 1, PeriodNo: i + 1, PeriodName: n, StartTime: hm(a), EndTime: hm(b), IsBreak: !!k, IsActive: true })));
const TEACH = [1, 2, 4, 5, 7, 8, 10];

// subject: id, name, code, elective, components, order
const SUBJ = [[1, 'Tamil', 'TAM', 1, 0], [2, 'English', 'ENG', 0, 0], [3, 'Mathematics', 'MAT', 0, 0], [4, 'Science', 'SCI', 0, 1], [5, 'Social Science', 'SOC', 0, 0], [6, 'Physics', 'PHY', 0, 1], [7, 'Chemistry', 'CHE', 0, 1],
  [8, 'Biology', 'BIO', 1, 1], [9, 'Computer Science', 'CSC', 1, 1], [10, 'Zoology', 'ZOO', 1, 1], [11, 'French', 'FRE', 1, 0], [12, 'Hindi', 'HIN', 1, 0], [13, 'Drawing', 'DRW', 1, 1], [14, 'Music', 'MUS', 1, 1],
  [15, 'Physical Education', 'PED', 0, 0], [16, 'General Knowledge', 'GKN', 0, 0], [17, 'Information Technology', 'INT', 0, 1]];
const SN = Object.fromEntries(SUBJ.map((s) => [s[0], s[1]]));
put('SchoolAcad.SubjectTypeMaster', [{ SubjectTypeId: 5, SubjectTypeName: 'Internal Assessment', DisplayOrder: 5, IsActive: true }, { SubjectTypeId: 6, SubjectTypeName: 'Activity', DisplayOrder: 6, IsActive: true }]);
put('SchoolAcad.SubjectMaster', SUBJ.map((s) => ({ SubjectId: s[0], SubjectName: s[1], SubjectCode: s[2], IsElective: !!s[3], HasComponents: !!s[4], DisplayOrder: s[0], IsActive: true })));
const comp = []; const C = (s, t, m, p) => comp.push({ SubjectId: s, SubjectTypeId: t, MaxMarks: m, PassMarks: p, DisplayOrder: comp.filter((x) => x.SubjectId === s).length + 1, IsActive: true });
C(4, 1, 80, 28); C(4, 2, 20, 7); for (const s of [6, 7, 8, 10]) { C(s, 1, 70, 25); C(s, 2, 30, 10); }
C(9, 1, 70, 25); C(9, 2, 20, 7); C(9, 3, 10, 3); C(13, 2, 80, 28); C(13, 6, 20, 7); C(14, 2, 80, 28); C(14, 4, 20, 7); C(17, 1, 50, 18); C(17, 2, 50, 17);
for (const s of [1, 2, 3, 11, 12]) { C(s, 1, 90, 31); C(s, 5, 10, 4); } C(5, 1, 80, 28); C(5, 3, 20, 7);
put('SchoolAcad.SubjectComponentMapping', comp);
sql("UPDATE SchoolAcad.SubjectMaster SET HasComponents = 1 WHERE SubjectId IN (SELECT SubjectId FROM SchoolAcad.SubjectComponentMapping);");
const G = { LANG: 1, ARTS: 2, OPT: 3 };
const GOPT = { 1: [1, 11, 12], 2: [13, 14], 3: [8, 9, 10] };
put('SchoolAcad.ElectiveGroupMaster', [[1, 'Language (Tamil / French / Hindi)'], [2, 'Arts (Drawing / Music)'], [3, 'Higher Secondary Optional (Biology / Computer Science / Zoology)']].map(([i, n]) => ({ ElectiveGroupId: i, GroupName: n, Remarks: 'Each student picks one', IsActive: true })));
put('SchoolAcad.ElectiveGroupSubject', Object.entries(GOPT).flatMap(([g, ss]) => ss.map((s) => ({ ElectiveGroupId: +g, SubjectId: s, IsActive: true }))));

// periods a week: [subject or group key, n]
const planOf = (c) => c <= 5 ? [[1, 7], [2, 7], [3, 7], [4, 5], [5, 4], ['ARTS', 2], [15, 2], [16, 1]]
  : c <= 8 ? [[1, 6], [2, 6], [3, 7], [4, 6], [5, 5], ['ARTS', 2], [15, 2], [16, 1]]
    : c <= 10 ? [['LANG', 6], [2, 6], [3, 7], [4, 7], [5, 6], [15, 2], [17, 1]]
      : [['LANG', 5], [2, 5], [3, 6], [6, 6], [7, 6], ['OPT', 6], [15, 1]];
put('SchoolAcad.ClassSubjectAllotment', [Y, YP].flatMap((y) => CLASSES.flatMap((c) => planOf(c).map(([s, n]) => ({
  AcadYearId: y, ClassId: c, ...(G[s] ? { ElectiveGroupId: G[s] } : { SubjectId: s }), PeriodsPerWeek: n, IsCompulsory: !G[s], IsActive: true })))));
const OLDT = new Set([1, 2, 3, 11, 12]);
put('SchoolAcad.SubjectMarkScheme', [11, 12].flatMap((c) => [1, 2, 3, 11, 12, 6, 7, 8, 9, 10].map((s) => ({ AcadYearId: Y, ClassId: c, SubjectId: s, InternalMax: OLDT.has(s) ? 10 : 30, ExternalMax: OLDT.has(s) ? 90 : 70 }))));

// ------------------------------------------------------------------ rooms
const RT = ['Music Room', 'Drawing Room', 'PT Room', 'Staff Room', "Principal's Room", 'Chemistry Lab', 'Physics Lab', 'Biology Lab', 'Language Room', 'Office', 'Medical Room', 'Examination Hall', 'Conference Room', 'Store Room'];
put('SchoolAcad.RoomTypeMaster', RT.map((n, i) => ({ RoomTypeId: 6 + i, RoomTypeName: n, IsActive: true })));
const rt = { Classroom: 1, 'Science Lab': 2, 'Computer Lab': 3, Auditorium: 5, ...Object.fromEntries(RT.map((n, i) => [n, 6 + i])) };
const rooms = []; const R = (no, name, type, block, floor, cap, status = 'Available') => { rooms.push({ RoomId: rooms.length + 1, RoomNo: no, RoomName: name, RoomTypeId: rt[type], BuildingName: block, FloorNo: floor, Capacity: cap, RoomStatus: status, IsActive: true, _t: type }); return rooms.length; };
const BL = ['Primary Block (A)', 'Middle Block (B)', 'Senior Block (C)'];
const home = {}; // "c|s" -> room id
for (const c of CLASSES) for (let s = 0; s < 4; s++) {
  const b = Math.floor((c - 1) / 4), f = (c - 1) % 4 + 1;
  home[c + '|' + s] = R('ABC'[b] + f + '0' + (s + 1), `Class ${c}-${SEC[s]}`, 'Classroom', BL[b], f, 40);
}
const DB = 'Science & Activity Block (D)', EB = 'Administration Block (E)';
const roomFor = {}; // special room of a teacher (option subjects), filled below by subject
const special = (subj, n, type, label, floor, cap) => { roomFor[subj] = range0(1, n).map((i) => R(`D${floor}${pad(i + (special.k[floor] || 0))}`, n > 1 ? `${label} ${i}` : label, type, DB, floor, cap)); special.k[floor] = (special.k[floor] || 0) + n; };
special.k = {};
special('PHYLAB', 2, 'Physics Lab', 'Physics Lab', 1, 40); special('CHELAB', 2, 'Chemistry Lab', 'Chemistry Lab', 1, 40); special(8, 2, 'Biology Lab', 'Biology Lab', 1, 40); special(10, 2, 'Biology Lab', 'Zoology Lab', 1, 40); special('SCI', 1, 'Science Lab', 'Middle School Science Lab', 1, 40);
special(9, 2, 'Computer Lab', 'Computer Lab', 2, 40); special(17, 1, 'Computer Lab', 'IT Lab', 2, 40); special(11, 4, 'Language Room', 'French Room', 2, 40); special(12, 4, 'Language Room', 'Hindi Room', 2, 40);
special(13, 3, 'Drawing Room', 'Drawing Room', 3, 40); special(14, 3, 'Music Room', 'Music Room', 3, 40); special(15, 4, 'PT Room', 'PT Hall', 0, 80);
const eRooms = [['E001', "Principal's Room", "Principal's Room", 0, 10], ['E002', "Vice Principal's Room", "Principal's Room", 0, 8], ['E003', 'School Office', 'Office', 0, 15], ['E004', 'Accounts Office', 'Office', 0, 10], ['E005', 'Transport Office', 'Office', 0, 10], ['E006', 'Medical Room', 'Medical Room', 0, 6],
  ['E101', 'Staff Room - Primary', 'Staff Room', 1, 30], ['E102', 'Staff Room - Middle', 'Staff Room', 1, 30], ['E103', 'Staff Room - Senior', 'Staff Room', 1, 30], ['E104', 'Conference Room', 'Conference Room', 1, 25], ['E201', 'Examination Hall 1', 'Examination Hall', 2, 144], ['E202', 'Examination Hall 2', 'Examination Hall', 2, 144], ['E203', 'Store Room', 'Store Room', 2, 5, 'UnderMaintenance'], ['E301', 'Main Auditorium', 'Auditorium', 3, 500]].map((r) => R(r[0], r[1], r[2], EB, r[3], r[4], r[5]));
put('SchoolAcad.RoomMaster', rooms.map(({ _t, ...r }) => r));
const FAC = ['Smart Board', 'Projector', 'White Board', 'CCTV Camera', 'Ceiling Fan', 'Air Conditioner', 'Desk and Bench', 'Teacher Table', 'Computer System', 'Lab Workbench', 'Fume Hood', 'Microscope', 'Musical Instruments', 'Drawing Boards', 'Sports Kit', 'First Aid Box', 'Fire Extinguisher', 'Sound System', 'Water Purifier', 'Printer', 'Wall Clock', 'Notice Board'];
put('SchoolAcad.FacilityMaster', FAC.map((n, i) => ({ FacilityId: i + 1, FacilityName: n, IsActive: true })));
const F = (n) => FAC.indexOf(n) + 1;
const facOf = { Classroom: [['White Board', 1], ['Desk and Bench', 20], ['Ceiling Fan', 4], ['Teacher Table', 1], ['Notice Board', 1]], 'Computer Lab': [['Computer System', 40], ['Air Conditioner', 2], ['Projector', 1], ['Printer', 1]], 'Physics Lab': [['Lab Workbench', 10], ['Fire Extinguisher', 2], ['White Board', 1]],
  'Chemistry Lab': [['Lab Workbench', 10], ['Fume Hood', 2], ['Fire Extinguisher', 2], ['First Aid Box', 1]], 'Biology Lab': [['Lab Workbench', 10], ['Microscope', 15], ['First Aid Box', 1]], 'Science Lab': [['Lab Workbench', 8], ['Microscope', 8], ['Projector', 1]], 'Language Room': [['White Board', 1], ['Sound System', 1], ['Desk and Bench', 20]],
  'Drawing Room': [['Drawing Boards', 40], ['White Board', 1]], 'Music Room': [['Musical Instruments', 12], ['Sound System', 1]], 'PT Room': [['Sports Kit', 10], ['First Aid Box', 1], ['Water Purifier', 1]], 'Staff Room': [['Water Purifier', 1], ['Computer System', 4], ['Notice Board', 2]], "Principal's Room": [['Air Conditioner', 1], ['Computer System', 1], ['Printer', 1]],
  Office: [['Computer System', 5], ['Printer', 2], ['Air Conditioner', 1]], 'Medical Room': [['First Aid Box', 3], ['Water Purifier', 1]], 'Examination Hall': [['Desk and Bench', 48], ['Ceiling Fan', 16], ['Sound System', 1]], 'Conference Room': [['Projector', 1], ['Air Conditioner', 2], ['Sound System', 1]], 'Store Room': [['Fire Extinguisher', 1]], Auditorium: [['Sound System', 2], ['Projector', 2], ['Air Conditioner', 6], ['Fire Extinguisher', 4]] };
put('SchoolAcad.RoomFacilityMapping', rooms.flatMap((r) => [...facOf[r._t], ['CCTV Camera', 1], ['Wall Clock', 1], ...(r._t === 'Classroom' && r.RoomId % 3 === 0 ? [['Smart Board', 1]] : r._t === 'Classroom' && r.RoomId % 3 === 1 ? [['Projector', 1]] : [])].map(([n, q]) => ({ RoomId: r.RoomId, FacilityId: F(n), Quantity: q, IsActive: true }))));
// exam layouts: three to a desk in the Primary / Middle blocks and the halls, two to a desk in the Senior block
const layouts = rooms.filter((r) => r._t === 'Classroom' || r._t === 'Examination Hall').map((r) => {
  const hall = r._t !== 'Classroom', three = hall || r.RoomNo[0] !== 'C';
  const dmg = r.RoomId % 3 === 0, seat = r.RoomId % 4 === 1;
  return { RoomId: r.RoomId, DeskRows: hall ? 8 : 5, DeskColumns: hall ? 6 : 4, SeatsPerDesk: three ? 3 : 2, BlockedDesks: dmg ? String(ri(5, 19)) : null, BlockedSeats: seat ? `${ri(1, 4)}-${three ? 3 : 2}` : null,
    Remarks: dmg ? 'One desk is broken: carpenter informed' : seat ? 'One seat is damaged' : null };
});
put('SchoolAcad.ExamRoomLayout', layouts);

// =================================================================== 02 staff
file('02_staff.sql');
const staff = []; const S = (first, last, g, type, desig, dept, qual, exp, join) => { const id = staff.length + 1;
  staff.push({ StaffId: id, StaffCode: 'STF' + pad(id, 4), FirstName: first, LastName: last, Gender: g, Dob: `${2026 - 24 - exp - ri(0, 6)}-${pad(ri(1, 12))}-${pad(ri(1, 28))}`, DateOfJoining: join || `${2026 - Math.max(1, Math.min(exp, ri(1, 12)))}-06-0${ri(1, 5)}`, StaffType: type, Designation: desig, Department: dept, Qualification: qual, ExperienceYears: exp,
    MobileNo: phone(), Email: `${first}.${last}${id}@example.com`.toLowerCase(), BloodGroup: pick(BLOOD), EmergencyContactNo: phone(), Address: address(), IsActive: true }); return id; };
const used = new Set(); const pn = (g) => { for (; ;) { const f = pick(g === 'M' ? MEN : WOMEN), l = pick(INITIALS); if (!used.has(f + l)) { used.add(f + l); return [f, l, g === 'M' ? 'Male' : 'Female']; } } };
S(...pn('F'), 'Non-Teaching', 'Principal', 'Administration', 'M.Sc., M.Ed., Ph.D.', 24, '2012-06-01');
S(...pn('M'), 'Non-Teaching', 'Vice Principal', 'Administration', 'M.A., M.Ed.', 19, '2014-06-02');
const T = {}; // subject -> [teacher per class or pool]
const teacher = (key, desig, dept, qual) => { const id = S(...pn(rnd() < 0.62 ? 'F' : 'M'), 'Teaching', desig, dept, qual, ri(2, 18)); (T[key] ||= []).push(id); return id; };
const grade = (c) => c <= 5 ? 'Primary Teacher' : c <= 10 ? 'BT Assistant' : 'PG Assistant';
for (const c of CLASSES) { teacher('1|' + c, grade(c), 'Tamil', c > 10 ? 'M.A. (Tamil), B.Ed.' : 'B.A. (Tamil), B.Ed.'); teacher('2|' + c, grade(c), 'English', c > 10 ? 'M.A. (English), B.Ed.' : 'B.A. (English), B.Ed.'); teacher('3|' + c, grade(c), 'Mathematics', c > 10 ? 'M.Sc. (Maths), B.Ed.' : 'B.Sc. (Maths), B.Ed.'); }
for (const c of range0(1, 10)) { teacher('4|' + c, grade(c), 'Science', 'B.Sc., B.Ed.'); teacher('5|' + c, grade(c), 'Social Science', 'B.A. (History), B.Ed.'); }
for (const c of [11, 12]) { teacher('6|' + c, 'PG Assistant', 'Physics', 'M.Sc. (Physics), B.Ed.'); teacher('7|' + c, 'PG Assistant', 'Chemistry', 'M.Sc. (Chemistry), B.Ed.'); teacher('8|' + c, 'PG Assistant', 'Biology', 'M.Sc. (Botany), B.Ed.'); teacher('9|' + c, 'PG Assistant', 'Computer Science', 'M.C.A., B.Ed.'); teacher('10|' + c, 'PG Assistant', 'Zoology', 'M.Sc. (Zoology), B.Ed.'); }
for (const c of [9, 10, 11, 12]) { teacher('11|' + c, 'Language Teacher', 'Languages', 'M.A. (French)'); teacher('12|' + c, 'Language Teacher', 'Languages', 'M.A. (Hindi), B.Ed.'); }
for (let i = 0; i < 3; i++) { teacher('13', 'Drawing Master', 'Fine Arts', 'B.F.A.'); teacher('14', 'Music Teacher', 'Fine Arts', 'B.Music'); }
for (let i = 0; i < 4; i++) teacher('15', 'Physical Education Teacher', 'Physical Education', 'B.P.Ed.');
teacher('17', 'Computer Instructor', 'Computer Science', 'M.Sc. (IT), B.Ed.');
const NTEACH = staff.length;
const teacherIds = staff.filter((s) => s.StaffType === 'Teaching').map((s) => s.StaffId);
const office = [['Office Superintendent', 'F'], ['Accountant', 'M'], ['Cashier', 'F'], ['Admission Officer', 'F'], ['Office Assistant', 'M'], ['Transport In-charge', 'M'], ['School Nurse', 'F'], ['Lab Assistant', 'M']].map(([d, g]) => S(...pn(g), 'Non-Teaching', d, 'Office', d === 'School Nurse' ? 'B.Sc. (Nursing)' : 'B.Com.', ri(3, 16)));
const wardenAdmins = [S(...pn('M'), 'Non-Teaching', 'Warden Administrator (Boys)', 'Hostel', 'M.S.W.', 14), S(...pn('F'), 'Non-Teaching', 'Warden Administrator (Girls)', 'Hostel', 'M.S.W.', 12)];
const wardenStaff = range0(0, 11).map((i) => S(...pn(i < 6 ? 'M' : 'F'), 'Non-Teaching', ['Warden', 'Assistant Warden', 'Hostel Staff'][i % 3], 'Hostel', i % 3 < 2 ? 'B.A.' : 'Higher Secondary', ri(2, 15)));
const driverStaff = range0(1, 32).map(() => S(...pn('M'), 'Non-Teaching', 'Driver', 'Transport', 'SSLC', ri(4, 22)));
const attStaff = range0(1, 24).map((i) => S(...pn(i % 3 ? 'F' : 'M'), 'Non-Teaching', i % 3 ? 'Bus Attendant' : 'Bus Conductor', 'Transport', 'SSLC', ri(1, 12)));
put('Staff.BasicInfo', staff);
put('Staff.PreviousEmployment', teacherIds.filter((_, i) => i % 4 === 0).map((id) => { const s = staff[id - 1]; const j = +s.DateOfJoining.slice(0, 4); return { StaffId: id, InstitutionName: pick(['Sunrise Matriculation School', 'Green Valley School', 'St. Marys School', 'Bharathi Vidyalaya', 'Lotus Public School']), Designation: 'Teacher', SubjectsTaught: s.Department, FromDate: `${j - 3}-06-01`, ToDate: `${j}-04-30`, ReasonForLeaving: 'Career growth', IsActive: true }; }));
const nm = (id) => staff[id - 1].FirstName + ' ' + staff[id - 1].LastName;

// class-sections and teachers
const csaId = (y, c, s) => (y === Y ? 0 : 48) + (c - 1) * 4 + s + 1;
const tOf = (subj, c) => (T[subj + '|' + c] || [])[0];
const classTeacher = {};
const csaRows = [];
for (const y of [Y, YP]) for (const c of CLASSES) for (let s = 0; s < 4; s++) {
  const t = [tOf(3, c), tOf(2, c), c <= 10 ? tOf(4, c) : tOf(6, c), c <= 8 ? tOf(1, c) : c <= 10 ? tOf(5, c) : tOf(7, c)][s];
  if (y === Y) classTeacher[csaId(y, c, s)] = t;
  csaRows.push({ ClassSectionAllotmentId: csaId(y, c, s), AcadYearId: y, ClassId: c, SectionId: s + 1, ClassTeacherStaffId: t, HomeRoomId: home[c + '|' + s], MaxStrength: 40, IsActive: true });
}
put('SchoolAcad.ClassSectionAllotment', csaRows);
// lessons of a section: { subj[], staff[], n, group }
const lessons = {}; const tsa = [];
const poolRR = {}; const fromPool = (k, c, s) => { const p = T[k]; return p[(Math.floor(((c - 1) * 4 + s) / Math.ceil(48 / p.length))) % p.length]; };
const roomOfStaff = {};
for (const k of ['13', '14', '15', '17']) T[k].forEach((id, i) => { roomOfStaff[id] = roomFor[k][i]; });
for (const k of [11, 12]) [9, 10, 11, 12].forEach((c, i) => { roomOfStaff[tOf(k, c)] = roomFor[k][i]; });
for (const k of [8, 9, 10]) [11, 12].forEach((c, i) => { roomOfStaff[tOf(k, c)] = roomFor[k][i]; });
for (const c of CLASSES) for (let s = 0; s < 4; s++) {
  const id = csaId(Y, c, s); lessons[id] = [];
  for (const [k, n] of planOf(c)) {
    const subs = G[k] ? GOPT[G[k]] : [k];
    const st = subs.map((x) => x === 13 || x === 14 ? T[x][Math.min(2, Math.floor((c - 1) / 3))] : x === 15 ? T[15][Math.floor((c - 1) / 3)] : x === 17 ? T[17][0] : x === 16 ? tOf(5, c) : tOf(x, c));
    lessons[id].push({ subs, st, n, g: G[k] || null });
    subs.forEach((x, i) => tsa.push({ TeacherSubjectAllotmentId: tsa.length + 1, ClassSectionAllotmentId: id, SubjectId: x, StaffId: st[i], IsActive: true }));
  }
}
put('SchoolAcad.TeacherSubjectAllotment', tsa);
const staffFor = (csa, subj) => tsa.find((t) => t.ClassSectionAllotmentId === csa && t.SubjectId === subj).StaffId;

// =================================================================== 03 students
file('03_students.sql');
const SEC_N = 15; const students = []; const enr = []; const hist = []; const elect = []; const apps = []; const prevSchool = []; const prevMark = [];
const NAMEPOOL = new Set();
const sname = (g) => { for (; ;) { const f = pick(g === 'M' ? BOYS : GIRLS), l = pick(INITIALS) + (rnd() < 0.45 ? ' ' + pick(INITIALS) : ''); const k = f + l; if (!NAMEPOOL.has(k)) { NAMEPOOL.add(k); return [f, l]; } } };
let adm = { 2025: 0, 2026: 0 };
function student(c0, yr, g, extra = {}) { // c0 = class in the admission year
  const [f, l] = sname(g); const fa = pick(MEN), mo = pick(WOMEN); const id = students.length + 1;
  const born = yr - 5 - c0; // Class 1 at age 6
  const rel = rnd() < 0.82 ? 1 : pick([2, 3, 3, 6]);
  const st = { StudentId: id, AdmissionNo: `ADM${yr}-${pad(++adm[yr], 4)}`, AdmissionDate: extra.adm || (yr === 2025 ? `2025-06-0${ri(2, 6)}` : `2026-06-0${ri(1, 5)}`), AdmissionAcadYearId: yr === 2025 ? YP : Y, AdmissionClassId: c0, FirstName: f, LastName: l, Dob: `${born - 1}-${pad(ri(6, 12))}-${pad(ri(1, 28))}`, Gender: g === 'M' ? 'Male' : 'Female',
    BloodGroup: pick(BLOOD), ReligionId: rel, CommunityId: ri(1, 7), MotherTongue: rnd() < 0.85 ? 'Tamil' : pick(['Telugu', 'Malayalam', 'Kannada', 'Hindi']), Nationality: 'Indian', FatherName: `${fa} ${l[0]}`, FatherMobileNo: phone(), FatherEmail: `parent${id}@example.com`, FatherOccupation: pick(JOBS), MotherName: mo, MotherMobileNo: phone(), MotherOccupation: rnd() < 0.5 ? 'Home Maker' : pick(JOBS),
    Email: `student${id}@example.com`, CommunicationAddress: address(), StudentStatus: 'Active', IsActive: true, StudentType: 'Day Scholar' };
  students.push(st); return st;
}
const ability = {}; const cur26 = {}; // csa -> [students sorted by name]
const DEMO = []; // demoted (repeat the class)
for (const c of CLASSES) for (let s = 0; s < 4; s++) {
  const csa = csaId(Y, c, s); const list = [];
  for (let i = 0; i < SEC_N; i++) {
    const g = (i + s) % 2 ? 'F' : 'M';
    const midYear = c > 1 && i === SEC_N - 1 && s < 1;            // 11 students who joined in the middle of the year
    const repeat = c > 1 && c < 12 && i === SEC_N - 2 && s === 1 && c % 2 === 0;  // 5 students who repeat the class
    const st = c === 1 ? student(1, 2026, g) : midYear ? student(c, 2026, g, { adm: pick(['2026-08-24', '2026-08-31', '2026-10-05']) }) : student(repeat ? c : c - 1, 2025, g);
    st._c = c; st._s = s; st._csa = csa; st._mid = midYear; st._repeat = repeat; list.push(st);
  }
  list.sort((a, b) => (a.FirstName + a.LastName).localeCompare(b.FirstName + b.LastName)).forEach((st, i) => { st._roll = i + 1; });
  cur26[csa] = list;
  const ab = list.map(() => Math.max(0.36, Math.min(0.95, 0.68 + 0.14 * gauss()))); ab[ri(0, 6)] = 0.955; ab[ri(7, 11)] = 0.30; ab[ri(12, 14)] = 0.93;
  list.forEach((st, i) => { ability[st.StudentId] = ab[i]; });
}
// students who left in 2026-27 and the batch that passed out in April 2026
const left = []; for (let i = 0; i < 12; i++) { const c = 2 + (i % 11); const st = student(c - 1, 2025, i % 2 ? 'F' : 'M'); Object.assign(st, { _c: c, _s: i % 4, _csa: csaId(Y, c, i % 4), _roll: 16, _out: 'Discontinued' }); left.push(st); }
for (let i = 0; i < 12; i++) { const c = 2 + ((i * 3) % 11); const st = student(c - 1, 2025, i % 2 ? 'M' : 'F'); Object.assign(st, { _c: c, _s: (i + 2) % 4, _csa: csaId(Y, c, (i + 2) % 4), _roll: 17, _out: 'TC' }); left.push(st); }
const passed = []; for (let i = 0; i < 24; i++) { const st = student(12, 2025, i % 2 ? 'F' : 'M'); Object.assign(st, { _c: 12, _s: i % 4, _roll: Math.floor(i / 4) + 1, _out: 'PassedOut' }); passed.push(st); }
const outReason = ['Family moved to Chennai', 'Father transferred to Bengaluru', 'Long-term illness', 'Parents opted for home schooling', 'Moved to a school near the new house', 'Family moved abroad', 'Financial reasons', 'Joined a residential sports school'];
let eid = 0;
const addE = (st, y, csa, roll, isCur) => enr.push({ StudentClassEnrollmentId: ++eid, StudentId: st.StudentId, AcadYearId: y, ClassSectionAllotmentId: csa, RollNo: roll, IsCurrent: isCur });
const H = (st, t, from, to, d, why) => hist.push({ StudentId: st.StudentId, ChangeType: t, FromClassSectionAllotmentId: from, ToClassSectionAllotmentId: to, ChangeDate: d, Reason: why });
for (const st of students) {
  if (st._out === 'PassedOut') { const k = csaId(YP, 12, st._s); addE(st, YP, k, st._roll, true); H(st, 'Admission', null, k, st.AdmissionDate, 'New admission'); st.StudentStatus = 'PassedOut'; continue; }
  const y25 = st.AdmissionAcadYearId === YP;
  if (y25) {
    const pc = st._repeat ? st._c : st._c - 1; const k = csaId(YP, pc, st._s);
    addE(st, YP, k, st._roll, false); H(st, 'Admission', null, k, st.AdmissionDate, 'New admission');
    H(st, st._repeat ? 'Demotion' : 'Promotion', k, st._csa, '2026-06-01', st._repeat ? 'Did not clear the annual examination; repeats the class' : 'Passed the annual examination 2025-26');
  } else H(st, 'Admission', null, st._csa, st.AdmissionDate, st._mid ? 'Joined in the middle of the year from another school' : 'New admission');
  addE(st, Y, st._csa, st._roll, true);
  if (st._out) { st.StudentStatus = st._out; st._left = addDays('2026-07-06', ri(0, 80)); while (dow(st._left) > 5) st._left = addDays(st._left, 1); st._why = pick(outReason); H(st, 'Discontinued', st._csa, null, st._left, st._out === 'TC' ? 'TC issued. ' + st._why : st._why); }
}
// five demotions inside the year (moved to a lower class after a placement test)
// hostellers: classes 6-12
const active = students.filter((s) => !s._out);
const hostPool = (g) => shuffle(active.filter((s) => s._c >= 6 && s.Gender === g && !s._mid)).slice(0, 38);
const hBoys = hostPool('Male'), hGirls = hostPool('Female'); for (const s of [...hBoys, ...hGirls]) s.StudentType = 'Hosteller';
// applications: every Class 1 student, the mid-year joiners, then pending and rejected ones
const app = (o) => { apps.push({ ApplicationId: apps.length + 1, ApplicationNo: 'APP2026-' + pad(apps.length + 1, 4), AcadYearId: Y, IsActive: true, ...o }); return apps.length; };
for (const st of active.filter((s) => s.AdmissionAcadYearId === Y)) {
  const d = st._mid ? addDays(st.AdmissionDate, -10) : `2026-0${ri(3, 5)}-${pad(ri(1, 28))}`;
  st.ApplicationId = app({ ApplicationDate: d, ApplyingClassId: st._c, FirstName: st.FirstName, LastName: st.LastName, Dob: st.Dob, Gender: st.Gender, FatherName: st.FatherName, FatherMobileNo: st.FatherMobileNo, MotherName: st.MotherName, MotherMobileNo: st.MotherMobileNo, Email: st.FatherEmail, Address: st.CommunicationAddress, PreviousSchool: st._c === 1 ? 'Little Flower Kindergarten' : 'Green Valley School, Tiruppur', ApplicationStatus: 'Approved', StatusRemarks: 'Admitted', CreatedDateTime: d + 'T10:30:00' });
}
const why = ['Age criteria not met', 'Seats are full in the class applied for', 'Entrance test not cleared', 'Documents not submitted in time'];
for (let i = 0; i < 38; i++) {
  const g = i % 2 ? 'F' : 'M', c = i < 26 ? 1 + (i % 9) : 1 + (i % 11), [f, l] = sname(g), p = i < 26; const d = p ? `2026-${i < 13 ? '11' : '12'}-${pad(i < 13 ? ri(16, 28) : ri(1, 9))}` : `2026-0${ri(3, 6)}-${pad(ri(1, 28))}`;
  app({ ApplicationDate: d, ApplyingClassId: c, FirstName: f, LastName: l, Dob: `${2020 - c}-${pad(ri(6, 12))}-${pad(ri(1, 28))}`, Gender: g === 'M' ? 'Male' : 'Female', FatherName: `${pick(MEN)} ${l[0]}`, FatherMobileNo: phone(), MotherName: pick(WOMEN), MotherMobileNo: phone(), Email: `applicant${i + 1}@example.com`, Address: address(), PreviousSchool: c === 1 ? 'Rainbow Play School' : 'Sunrise Matriculation School', ApplicationStatus: p ? 'Pending' : 'Rejected', StatusRemarks: p ? null : pick(why), CreatedDateTime: d + 'T11:00:00' });
}
put('SchoolAcad.AdmissionApplication', apps);
put('SchoolAcad.StudAdmnInfo', students.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k[0] !== '_'))));
put('SchoolAcad.StudentClassEnrollment', enr);
put('SchoolAcad.StudentStatusHistory', hist);
for (const st of active) {
  const M = (g, s) => elect.push({ AcadYearId: Y, ClassId: st._c, StudentId: st.StudentId, ElectiveGroupId: g, SubjectId: s, IsActive: true });
  if (st._c <= 8) M(2, GOPT[2][(st._roll + st._s) % 2]);
  else M(1, st._roll % 5 < 2 ? 1 : st._roll % 5 < 4 ? (st._roll % 2 ? 12 : 11) : pick([1, 11, 12]));
  if (st._c >= 11) M(3, GOPT[3][st._roll % 3]);
}
put('SchoolAcad.StudentElectiveSubjectMapping', elect);
const optOf = {}; for (const e of elect) optOf[e.StudentId + '|' + e.ElectiveGroupId] = e.SubjectId;
const takes = (st, subj) => { if (subj === 1 && st._c <= 8) return true; for (const g of [1, 2, 3]) if (GOPT[g].includes(subj)) return optOf[st.StudentId + '|' + g] === subj; return true; };

// =================================================================== 04 timetable
file('04_timetable.sql');
{
  const ids = Object.keys(lessons).map(Number); const grid = {}; const busy = {}; // busy[staff][slot]
  const B = (t) => (busy[t] ||= new Int16Array(35));
  for (const id of ids) { const l = []; for (const x of lessons[id]) for (let i = 0; i < x.n; i++) l.push(x); if (l.length !== 35) throw new Error('35 periods expected, got ' + l.length); shuffle(l); grid[id] = l; l.forEach((x, k) => x.st.forEach((t) => B(t)[k]++)); }
  const dayCost = (g, d) => { let c = 0; const seen = new Map(); for (let p = 0; p < 7; p++) { const x = g[d * 7 + p]; const n = (seen.get(x) || 0) + 1; seen.set(x, n); if (n > Math.ceil(x.n / 5)) c += 1; } return c; };
  const clash = (x, k) => x.st.reduce((a, t) => a + (B(t)[k] > 1 ? 6 : 0), 0);
  let temp = 1.5;
  for (let it = 0; it < 4e6; it++) {
    const id = ids[Math.floor(rnd() * ids.length)], g = grid[id]; const a = Math.floor(rnd() * 35), b = Math.floor(rnd() * 35); const x = g[a], y = g[b]; if (x === y) continue;
    const da = Math.floor(a / 7), db = Math.floor(b / 7);
    const before = clash(x, a) + clash(y, b) + dayCost(g, da) + (da !== db ? dayCost(g, db) : 0);
    x.st.forEach((t) => { B(t)[a]--; B(t)[b]++; }); y.st.forEach((t) => { B(t)[b]--; B(t)[a]++; }); g[a] = y; g[b] = x;
    const after = clash(x, b) + clash(y, a) + dayCost(g, da) + (da !== db ? dayCost(g, db) : 0);
    temp = Math.max(0.05, 1.5 * (1 - it / 3.2e6));
    if (after > before && rnd() > Math.exp((before - after) / temp)) { x.st.forEach((t) => { B(t)[b]--; B(t)[a]++; }); y.st.forEach((t) => { B(t)[a]--; B(t)[b]++; }); g[a] = x; g[b] = y; }
  }
  let bad = 0, rep = 0; for (const t in busy) for (const v of busy[t]) if (v > 1) bad++; for (const id of ids) for (let d = 0; d < 5; d++) rep += dayCost(grid[id], d);
  console.log('timetable: clashes', bad, 'same-day repeats', rep, 'max load', Math.max(...Object.values(busy).map((b) => b.reduce((a, c) => a + c, 0))));
  if (bad) throw new Error('timetable has clashes');
  const rows = [];
  for (const id of ids) { const c = Math.floor((id - 1) / 4) + 1, s = (id - 1) % 4; grid[id].forEach((x, k) => x.subs.forEach((sub, i) => rows.push({ ClassTimetableId: rows.length + 1, ClassSectionAllotmentId: id, DayOfWeek: Math.floor(k / 7) + 1, PeriodId: TEACH[k % 7], SubjectId: sub, StaffId: x.st[i], RoomId: roomOfStaff[x.st[i]] || home[c + '|' + s], ElectiveGroupId: x.g, EffectiveFrom: '2026-06-01', IsActive: true }))); }
  put('SchoolAcad.ClassTimetable', rows);
}

// =================================================================== 05 leave + attendance
file('05_attendance.sql');
const leaveReq = []; const onLeave = new Set();
const LWHY = { Medical: ['Fever, doctor advised rest', 'Viral fever and cold', 'Dental treatment', 'Eye check-up', 'Stomach upset'], Family: ['Sister\'s wedding', 'Grandfather\'s function at the native place', 'House warming ceremony', 'Family temple festival'], Other: ['State-level chess tournament', 'Passport office appointment', 'Attending a scholarship interview'] };
const lrStatuses = ['Approved', 'Approved', 'Approved', 'Rejected', 'Approved', 'Pending', 'Approved', 'Cancelled'];
shuffle(active.filter((s) => !s._mid)).slice(0, 72).forEach((st, i) => {
  const status = lrStatuses[i % 8], cat = pick(Object.keys(LWHY)); let from = status === 'Pending' ? pick(['2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16']) : pick(schoolDays.slice(0, -3)); const days = ri(1, 3); let to = from; for (let k = 1; k < days; k++) to = addDays(to, 1);
  const raised = addDays(from, status === 'Pending' ? -ri(1, 2) - (D(from) - D('2026-12-11')) / 864e5 : -ri(1, 2));
  leaveReq.push({ StudentId: st.StudentId, LeaveCategory: cat, FromDate: from, ToDate: to, DaySession: 'Full', Reason: pick(LWHY[cat]), Status: status, CreatedDateTime: raised + 'T18:10:00', ...(status === 'Pending' || status === 'Cancelled' ? {} : { DecidedStaffId: classTeacher[st._csa], DecidedUserId: 1, DecidedDateTime: raised + 'T20:15:00', DecisionRemarks: status === 'Approved' ? 'Approved. Please complete the missed work.' : 'Please avoid leave during the test week.' }) });
  if (status === 'Approved') for (const d of range(from, to)) onLeave.add(st.StudentId + '|' + d);
});
put('SchoolAcad.StudentLeaveRequest', leaveReq);
const att = [];
for (const d of schoolDays) for (const st of active) {
  const x = rnd(); let a = 'P', f = 'P', n = 'P', rem = null;
  if (onLeave.has(st.StudentId + '|' + d)) { a = f = n = 'L'; rem = 'Leave approved by the class teacher'; } else if (x < 0.035) a = f = n = 'A'; else if (x < 0.047) { f = 'O'; n = rnd() < 0.5 ? 'O' : 'P'; rem = pick(['On duty: inter-school sports meet', 'On duty: science exhibition', 'On duty: NCC camp']); } else if (x < 0.057) { a = 'H'; n = 'A'; rem = 'Left after the forenoon'; } else if (x < 0.063) a = f = n = 'L';
  att.push({ AttendanceDate: d, ClassSectionAllotmentId: st._csa, StudentId: st.StudentId, AttendanceStatus: a, ForenoonStatus: f, AfternoonStatus: n, Remarks: rem });
}
put('SchoolAcad.StudentAttendance', att);

// staff leave + attendance
const sLeave = []; const sOn = new Map();
const SWHY = ['Personal work', 'Fever', 'Family function', 'Medical check-up', 'Child\'s school meeting', 'Native place visit', 'House shifting'];
shuffle(staff.filter((s) => s.StaffId > 2).map((s) => s.StaffId)).slice(0, 48).forEach((id, i) => {
  const status = ['Approved', 'Approved', 'Rejected', 'Approved', 'Cancelled', 'Pending'][i % 6]; const from = status === 'Pending' ? pick(['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18']) : pick(schoolDays.slice(0, -2)); const two = rnd() < 0.35 && dow(from) < 5; const to = two ? addDays(from, 1) : from; const half = !two && rnd() < 0.2; const raised = status === 'Pending' ? `2026-12-0${ri(7, 9)}` : addDays(from, -ri(1, 4));
  sLeave.push({ StaffId: id, LeaveTypeId: pick([1, 1, 1, 2, 2, 3, 4]), AcadYearId: Y, FromDate: from, ToDate: to, DaySession: half ? 'FN' : 'Full', TotalDays: two ? 2 : half ? 0.5 : 1, Reason: pick(SWHY), Status: status, CreatedDateTime: raised + 'T09:20:00', ...(status === 'Approved' || status === 'Rejected' ? { ApproverUserId: 1, ApprovedDateTime: raised + 'T16:00:00', ApproverRemarks: status === 'Approved' ? 'Approved. Substitute arranged.' : 'Too many staff are on leave that day.' } : {}) });
  if (status === 'Approved') for (const d of range(from, to)) sOn.set(id + '|' + d, half ? 'Half' : 'Full');
});
put('Staff.LeaveRequest', sLeave);
const sAtt = []; const statusOfDay = new Map();
for (const d of schoolDays) for (const { StaffId: id } of staff) {
  const l = sOn.get(id + '|' + d); const x = rnd(); let st = l === 'Full' ? 'Leave' : l === 'Half' ? 'Half Day' : x < 0.012 ? 'Absent' : x < 0.022 ? 'On Duty' : x < 0.03 ? 'Half Day' : 'Present';
  const drv = driverStaff.includes(id) || attStaff.includes(id); let inn = null, out = null;
  if (st === 'Present' || st === 'On Duty') { inn = (drv ? 375 : 522) + ri(0, rnd() < 0.06 ? 45 : 17); out = drv ? ri(1065, 1090) : ri(990, 1020); } else if (st === 'Half Day') { inn = l ? 790 : ri(525, 538); out = l ? 995 : ri(745, 770); }
  if (d === TODAY) out = null;
  statusOfDay.set(id + '|' + d, [st, inn, out]);
  sAtt.push({ StaffId: id, AttendanceDate: d, Status: st, CheckInTime: inn && hm(inn), CheckOutTime: out && hm(out), WorkedMinutes: inn && out ? out - inn : null, LateMinutes: inn && inn > 550 && !l ? inn - 540 : 0, EarlyMinutes: out && out < 980 ? 990 - out : 0, Source: 'Office', Remarks: st === 'On Duty' ? 'Outside duty' : null });
}
put('Staff.StaffAttendance', sAtt);

// =================================================================== 06 teaching
file('06_teaching.sql');
const UNIT = { 1: ['Iyal 1 - Mozhi', 'Iyal 2 - Iyarkai', 'Iyal 3 - Panpadu'], 2: ['Prose: The Kind Neighbour', 'Grammar: Tenses', 'Writing: Letters and Reports'], 3: ['Numbers and Operations', 'Measurement', 'Data Handling'], 4: ['Matter Around Us', 'Plants and Animals', 'Force and Motion'], 5: ['Our Rivers', 'The Freedom Struggle', 'Maps and Directions'], 6: ['Laws of Motion', 'Electrostatics', 'Ray Optics'], 7: ['Atomic Structure', 'Chemical Bonding', 'Solutions'], 8: ['Cell Biology', 'Plant Physiology', 'Genetics'], 9: ['Functions and Scope', 'Python Lists and Strings', 'Database Concepts'], 10: ['Animal Kingdom', 'Digestion and Absorption', 'Body Fluids and Circulation'], 11: ['Les salutations', 'La famille', 'Les verbes'], 12: ['Varnamala', 'Sangya aur Sarvanam', 'Kahani lekhan'] };
const TOPIC = { 3: (c) => c <= 2 ? ['Addition with carrying', 'Subtraction with borrowing', 'Reading a pictograph'] : c <= 5 ? ['Multiplying two-digit numbers', 'Perimeter of a rectangle', 'Drawing a bar graph'] : c <= 8 ? ['Integers and their properties', 'Area of a trapezium', 'Mean, median and mode'] : c <= 10 ? ['Quadratic equations', 'Surface area and volume', 'Probability'] : ['Matrices and determinants', 'Limits and continuity', 'Integration by parts'] };
const topicOf = (s, c, u) => s === 3 ? TOPIC[3](c)[u] : UNIT[s][u];
const mainSubj = (c) => c <= 10 ? [2, 3, 4, 5, 1] : [2, 3, 6, 7, 9];
const LP = []; const LPS = ['Completed', 'Completed', 'Approved', 'Submitted', 'Draft', 'Rejected'];
for (const c of CLASSES) mainSubj(c).forEach((s, i) => range0(0, 2).forEach((u) => {
  const st = u === 0 ? 'Completed' : u === 1 ? (i % 2 ? 'Approved' : 'Completed') : ['Approved', 'Submitted', 'Approved', 'Draft', 'Rejected'][(i + c) % 5];
  const a = ['2026-08-03', '2026-10-12', '2026-11-30'][u], b = ['2026-08-21', '2026-11-06', '2026-12-18'][u]; const t = topicOf(s, c, u);
  LP.push({ LessonPlanId: LP.length + 1, AcadYearId: Y, ClassId: c, SubjectId: s, TeacherStaffId: tOf(s, c), UnitName: `Unit ${u * 2 + 1}`, TopicTitle: `${t}`, Objectives: `Students can explain the main ideas of "${t}" in their own words, solve the exercise questions and give two examples from daily life.`, TeachingMethod: pick(['Activity-based learning with group work', 'Demonstration followed by guided practice', 'Discussion, chart work and board practice', 'Smart-board presentation and worksheet']), ResourcesRequired: pick(['Textbook, charts, worksheet', 'Textbook, smart board, models', 'Textbook, flash cards, notebook', 'Textbook, lab kit, projector']), AssessmentPlan: pick(['Oral questions and a ten-mark class test', 'Worksheet and peer review', 'Short quiz at the end of the unit']),
    PlannedStartDate: a, PlannedEndDate: b, PeriodsRequired: ri(6, 14), PlanStatus: st, IsActive: true, CreatedDateTime: addDays(a, -12) + 'T17:00:00', ...(st === 'Draft' ? {} : { SubmittedDateTime: addDays(a, -10) + 'T17:30:00' }), ...(['Approved', 'Completed', 'Rejected'].includes(st) ? { ApprovedUserId: 1, ApprovedDateTime: addDays(a, -8) + 'T11:00:00', ReviewRemarks: st === 'Rejected' ? 'Add a hands-on activity and the assessment questions, then submit again.' : 'Good plan. Go ahead.' } : {}), ...(st === 'Completed' ? { ActualCompletionDate: addDays(b, -ri(0, 3)) } : {}) });
}));
put('SchoolAcad.LessonPlan', LP);
const HW = [], HS = [];
const hwT = (s, t) => ({ 1: ['Write the summary in Tamil', `Write a one-page summary of "${t}" in your Tamil notebook.`], 2: ['Reading and writing practice', `Read the lesson "${t}" and answer the five book-back questions.`], 3: ['Exercise problems', `Solve problems 1 to 10 of "${t}" and show every step.`], 4: ['Observation note', `Write your observations on "${t}" with a neat labelled diagram.`], 5: ['Map and short answers', `Mark the places from "${t}" on the map and write short answers.`], 6: ['Numerical problems', `Solve the five numerical problems of "${t}".`], 7: ['Equations and reasons', `Write the balanced equations from "${t}" and give reasons.`], 9: ['Program practice', `Write and test two programs on "${t}".`] }[s]);
const hwDates = [['2026-11-16', '2026-11-18', 1], ['2026-11-30', '2026-12-02', 1], ['2026-12-07', '2026-12-10', 2], ['2026-12-09', '2026-12-14', 3]];
for (const csa of Object.keys(lessons).map(Number)) {
  const c = Math.floor((csa - 1) / 4) + 1, s0 = (csa - 1) % 4;
  hwDates.forEach(([a, b, mode], i) => {
    let s = mainSubj(c)[(i + s0) % 5]; if (s === 1 && c > 8) s = 2; if (s === 9) s = 3; const u = i < 1 ? 1 : 2; const t = topicOf(s, c, u), [ti, de] = hwT(s, t); const id = HW.length + 1;
    HW.push({ HomeworkId: id, ClassSectionAllotmentId: csa, SubjectId: s, StaffId: staffFor(csa, s), LessonPlanId: LP.find((l) => l.ClassId === c && l.SubjectId === s && l.TopicTitle === t).LessonPlanId, Title: `${ti}: ${t}`, Description: de, AssignedDate: a, DueDate: b, MaxMarks: 10, IsPublished: true, IsActive: true, CreatedDateTime: a + 'T15:30:00' });
    for (const st of cur26[csa]) {
      const x = rnd(); if (mode === 3 && x > 0.3) continue; if (mode === 2 && x > 0.85) continue;
      const base = { HomeworkId: id, StudentId: st.StudentId, IsActive: true }; const late = x < 0.08; const sub = (late ? addDays(b, 1) : b) + 'T' + pad(ri(16, 20)) + ':' + pad(ri(0, 59)) + ':00';
      if (mode === 1 && x > 0.94) HS.push({ ...base, SubmissionStatus: 'NotSubmitted', TeacherRemarks: 'Not handed in. Please submit soon.', CheckedUserId: 1, CheckedDateTime: addDays(b, 2) + 'T10:00:00' });
      else if (mode === 1) HS.push({ ...base, SubmissionStatus: 'Checked', SubmittedDateTime: sub, StudentRemarks: 'Completed all the questions', MarksObtained: Math.max(3, Math.min(10, Math.round(ability[st.StudentId] * 10 + gauss()))), TeacherRemarks: pick(['Good work', 'Neat and complete', 'Check the last answer', 'Improve your handwriting', 'Excellent']), CheckedUserId: 1, CheckedDateTime: addDays(b, 2) + 'T10:00:00' });
      else HS.push({ ...base, SubmissionStatus: mode === 2 && late && TODAY > b ? 'Late' : 'Submitted', SubmittedDateTime: (mode === 3 ? '2026-12-09' : addDays(b, -1)) + 'T' + pad(ri(17, 20)) + ':' + pad(ri(0, 59)) + ':00', StudentRemarks: pick(['Finished', 'Please check question 4', 'Done in the notebook']) });
    }
  });
}
put('SchoolAcad.Homework', HW); put('SchoolAcad.HomeworkSubmission', HS);
const AS = []; const asT = { 2: ['Book review', 'Read a story book of your choice and write a review of two pages.', 'Individual'], 3: ['Maths around us', 'Find ten examples of this topic at home or in a shop and present them with photos or drawings.', 'Project'], 4: ['Working model', 'Make a simple working model on the current unit and explain how it works.', 'Group'], 5: ['Heritage album', 'Prepare an album of five heritage places in Tamil Nadu with short notes.', 'Project'], 1: ['Tamil speech', 'Prepare and give a three-minute speech in Tamil on a poet you like.', 'Presentation'], 6: ['Physics investigatory project', 'Choose an experiment, record the readings and submit the report.', 'Project'], 7: ['Salt analysis record', 'Complete the salt analysis record with the observation tables.', 'Individual'], 9: ['Mini software project', 'Build a small menu-driven program with file handling.', 'Group'] };
for (const csa of Object.keys(lessons).map(Number)) {
  const c = Math.floor((csa - 1) / 4) + 1, s0 = (csa - 1) % 4;
  [['2026-10-26', '2026-11-13'], ['2026-11-16', '2026-12-04'], ['2026-12-01', '2026-12-21']].forEach(([a, b], i) => { let s = mainSubj(c)[(i * 2 + s0) % 5]; if (s === 1 && c > 8) s = 4; AS.push({ ClassSectionAllotmentId: csa, SubjectId: s, StaffId: staffFor(csa, s), Title: `${asT[s][0]} - Class ${c}`, AssignmentType: asT[s][2], Description: asT[s][1], AssignedDate: a, DueDate: b, MaxMarks: 25, IsPublished: !(i === 2 && s0 === 3), IsActive: true }); });
}
put('SchoolAcad.Assignment', AS);

// communication + calendar
const CIRC = [['2026-06-01', 'School reopening for 2026-27', 'The school reopens on Monday, 1 June 2026. Students should report by 9:15 am in full uniform.', 'All'], ['2026-06-15', 'Parent orientation meeting', 'An orientation for the parents of Class 1 is held on 20 June 2026 at 10 am in the Main Auditorium.', 'Parents', 1], ['2026-07-01', 'Unit Test 1 schedule', 'Unit Test 1 runs from 13 to 20 July 2026. The portions are in the school diary.', 'Parents'], ['2026-07-20', 'Bus route timings', 'The revised bus timings are in force from 27 July 2026. Please be at the stop five minutes early.', 'Parents'], ['2026-08-05', 'Independence Day celebration', 'Students taking part in the march past practise at 4 pm every day from 6 August.', 'Students'], ['2026-09-01', 'First Mid-Term examination', 'The First Mid-Term examination is from 14 to 21 September 2026.', 'All'], ['2026-09-25', 'Distribution of grade cards', 'Grade cards of the First Mid-Term are given on 3 October 2026 between 10 am and 1 pm.', 'Parents'], ['2026-10-12', 'Staff meeting', 'All teaching staff attend the review meeting on 17 October 2026 at 10 am in the Conference Room.', 'Staff'], ['2026-10-26', 'Class 10 board registration', 'Parents of Class 10 check the names and dates of birth for the board registration before 6 November 2026.', 'Parents', 10], ['2026-11-02', 'Deepavali holidays', 'The school is closed on 9 November 2026 for Deepavali. Please celebrate safely.', 'All'], ['2026-11-10', 'Second Term examination', 'The Second Term examination is from 16 to 23 November 2026. The hall and seat are in My Exam Seat.', 'All'], ['2026-11-25', 'Class 12 practical training', 'Extra practical sessions for Physics and Chemistry start on 28 November 2026.', 'Students', 12], ['2026-12-01', 'Half-Yearly examination', 'The Half-Yearly examination is from 14 to 21 December 2026. Classes 9 to 12 write in the morning and Classes 1 to 8 in the afternoon.', 'All'], ['2026-12-04', 'Mark entry deadline', 'Teachers enter the Second Term marks and submit them for verification before 9 December 2026.', 'Staff'], ['2026-12-08', 'Christmas and New Year holidays', 'The school is closed from 24 December 2026 to 1 January 2027 and reopens on 4 January 2027.', 'All']];
put('SchoolAcad.Circular', CIRC.map((c, i) => ({ CircularNo: 'CIR2026-' + pad(i + 1, 4), CircularDate: c[0], Subject: c[1], Content: c[2], Audience: c[3], ClassId: c[4] || null, IsPublished: true, IsActive: true })));
const ANN = [['Half-Yearly examination from 14 December', 'Check your hall and seat in My Exam Seat before you come to school.', 'All', null, 'High', '2026-12-07', '2026-12-21'], ['Annual sports day', 'The annual sports day is on 9 January 2027. House captains meet the PE teacher.', 'All', null, 'Normal', '2026-12-08', '2027-01-09'], ['Submit the Second Term marks', 'Mark entry for the Second Term closes on 9 December.', 'Staff', null, 'Urgent', '2026-12-04', '2026-12-11'], ['Revision class on Saturday', 'Class 10 revision class is on Saturday, 12 December, 9:30 am.', 'Students', 37, 'High', '2026-12-09', '2026-12-12'], ['Science exhibition entries', 'Give your names for the science exhibition to the science teacher by 18 December.', 'Students', null, 'Normal', '2026-12-07', '2026-12-18'], ['Heavy rain alert', 'Buses may run 15 minutes late this week because of rain.', 'All', null, 'Urgent', '2026-12-07', '2026-12-11'], ['Hostel fee reminder', 'Hostel students pay the January fee before 5 January.', 'Students', null, 'Normal', '2026-12-10', '2027-01-05'], ['Uniform check', 'Wear the full uniform and ID card every day.', 'Students', null, 'Normal', '2026-12-01', '2026-12-31'], ['Parent-teacher meeting', 'The parent-teacher meeting is on 5 December, 10 am to 1 pm.', 'All', null, 'High', '2026-11-28', '2026-12-05'], ['Children\'s Day', 'Children\'s Day programme in the Main Auditorium at 10 am.', 'All', null, 'Normal', '2026-11-10', '2026-11-14'], ['Training for new software', 'All class teachers attend the attendance training in Computer Lab 1.', 'Staff', null, 'Normal', '2026-11-02', '2026-11-06'], ['Tamil elocution contest', 'Names for the elocution contest are taken till 16 December.', 'Students', null, 'Normal', '2026-12-08', '2026-12-16']];
for (const c of CLASSES) if (c !== 10) ANN.push([`Class ${c}: bring the activity kit`, `Class ${c}-A students bring the activity kit on Friday.`, 'Students', csaId(Y, c, 0), 'Normal', '2026-12-09', '2026-12-11']);
put('SchoolAcad.Announcement', ANN.map((a) => ({ Title: a[0], Message: a[1], Audience: a[2], ClassSectionAllotmentId: a[3], Priority: a[4], StartDate: a[5], EndDate: a[6], IsPublished: true, IsActive: true })));
put('SchoolAcad.EventCategoryMaster', [{ EventCategoryId: 6, CategoryName: 'Science Exhibition', ColorCode: '#0E7C86', IsHoliday: false, DisplayOrder: 6, IsActive: true }, { EventCategoryId: 7, CategoryName: 'Field Trip', ColorCode: '#8A5A00', IsHoliday: false, DisplayOrder: 7, IsActive: true }]);
const EV = [['School reopening', 5, '2026-06-01', '2026-06-01', 'School ground'], ['Unit Test 1', 2, '2026-07-13', '2026-07-20', 'Classrooms'], ['Weekly Test 1', 2, '2026-08-10', '2026-08-17', 'Classrooms'], ['Independence Day', 1, '2026-08-15', '2026-08-15', 'School ground'], ['Teachers\' Day', 5, '2026-09-05', '2026-09-05', 'Main Auditorium'], ['First Mid-Term examination', 2, '2026-09-14', '2026-09-21', 'Examination rooms'], ['Gandhi Jayanthi', 1, '2026-10-02', '2026-10-02', null], ['Ayudha Puja and Vijayadashami', 1, '2026-10-19', '2026-10-20', null], ['Deepavali', 1, '2026-11-08', '2026-11-09', null], ['Children\'s Day', 5, '2026-11-14', '2026-11-14', 'Main Auditorium'], ['Second Term examination', 2, '2026-11-16', '2026-11-23', 'Examination rooms'], ['Field trip to the science centre', 7, '2026-11-28', '2026-11-28', 'Regional Science Centre', [6, 7, 8]], ['Parent-teacher meeting', 4, '2026-12-05', '2026-12-05', 'Classrooms'], ['Half-Yearly examination', 2, '2026-12-14', '2026-12-21', 'Examination rooms'], ['Christmas and New Year holidays', 1, '2026-12-24', '2027-01-01', null], ['Annual sports day', 3, '2027-01-09', '2027-01-09', 'School ground'], ['Pongal holidays', 1, '2027-01-14', '2027-01-17', null], ['Republic Day', 1, '2027-01-26', '2027-01-26', 'School ground'], ['Science exhibition', 6, '2027-01-30', '2027-01-30', 'Main Auditorium', [6, 7, 8, 9, 10, 11, 12]], ['Primary cultural day', 5, '2027-02-06', '2027-02-06', 'Main Auditorium', [1, 2, 3, 4, 5]], ['Class 12 farewell', 5, '2027-02-20', '2027-02-20', 'Main Auditorium', [11, 12]], ['Annual examination', 2, '2027-03-08', '2027-03-15', 'Examination rooms']];
put('SchoolAcad.AcademicCalendarEvent', EV.map((e, i) => ({ EventId: i + 1, AcadYearId: Y, EventCategoryId: e[1], EventTitle: e[0], StartDate: e[2], EndDate: e[3], Venue: e[4], Description: `${e[0]}: details are given in the school circular.`, IsForAllClasses: !e[5], IsPublished: true, IsActive: true })));
put('SchoolAcad.AcademicCalendarEventClass', EV.flatMap((e, i) => (e[5] || []).map((c) => ({ EventId: i + 1, ClassId: c }))));

// =================================================================== 07 exams
file('07_exams.sql');
const TESTS = [[1, 'Unit Test 1', 'Unit Test', 50, 18, 10, '2026-07-13', 'V'], [2, 'Weekly Test 1', 'Other', 25, 9, 5, '2026-08-10', 'V'], [3, 'First Mid-Term', 'Mid Term', 100, 35, 15, '2026-09-14', 'V'], [4, 'Second Term', 'Term Exam', 100, 35, 20, '2026-11-16', 'S'], [5, 'Half-Yearly', 'Term Exam', 100, 35, 20, '2026-12-14', ''], [6, 'Annual Exam', 'Annual Exam', 100, 35, 30, '2027-03-08', '']];
const workdays = (a, n) => { const r = []; for (let d = a; r.length < n; d = addDays(d, 1)) if (dow(d) <= 5) r.push(d); return r; };
put('SchoolAcad.TestMaster', TESTS.map((t) => ({ TestId: t[0], AcadYearId: Y, TestName: t[1], TestType: t[2], MaxMarks: t[3], PassMarks: t[4], Weightage: t[5], StartDate: t[6], EndDate: workdays(t[6], 6)[5], Description: `${t[1]} for Classes 1 to 12`, IsActive: true })));
const papersOf = (c) => c <= 8 ? [[1], [2], [3], [4], [5]] : c <= 10 ? [[1, 11, 12], [2], [3], [4], [5]] : [[1, 11, 12], [2], [3], [6], [7], [8, 9, 10]];
const TS = []; const SM = []; let hundreds = 0, fails = 0;
for (const [tid, tname, , max, pass, , start, state] of TESTS) {
  const days = workdays(start, 6);
  days.forEach((d, di) => { let inv = di * 7; // invigilators go round, one room each in a session
    const duty = { m: new Set(), a: new Set() };
    for (const csa of Object.keys(lessons).map(Number)) {
      const c = Math.floor((csa - 1) / 4) + 1, s0 = (csa - 1) % 4, papers = papersOf(c)[di]; if (!papers) continue; const morning = c >= 9; const st0 = morning ? 570 : 810; const len = max === 100 ? 150 : max === 50 ? 90 : 45;
      for (const s of papers) {
        const own = staffFor(csa, s); const set = duty[morning ? 'm' : 'a']; let who; do { who = teacherIds[inv++ % teacherIds.length]; } while (who === own || set.has(who)); set.add(who);
        const sc = c >= 11 && max === 100; const im = sc ? (OLDT.has(s) ? 10 : 30) : null; const id = TS.length + 1;
        const sub2 = state === 'S' && (c === 5 || c === 8) && s0 >= 2; const ms = !state ? 'Open' : sub2 ? 'Submitted' : 'Verified';
        TS.push({ TestScheduleId: id, TestId: tid, ClassSectionAllotmentId: csa, SubjectId: s, TestDate: d, StartTime: hm(st0), EndTime: hm(st0 + len), RoomId: s === papers[0] && !roomOfStaff[own] ? home[c + '|' + s0] : roomOfStaff[own] || home[c + '|' + s0], InvigilatorStaffId: who, MaxMarks: max, PassMarks: pass, Syllabus: `${SN[s]}: lessons taught till the test`, IsRetest: false, MarkStatus: ms, IsActive: true, InternalMax: im, ExternalMax: im && 100 - im,
          ...(ms === 'Open' ? {} : { SubmittedUserId: 1, SubmittedDateTime: addDays(d, 3) + 'T16:00:00' }), ...(ms === 'Verified' ? { VerifiedUserId: 1, VerifiedDateTime: addDays(d, 5) + 'T11:00:00', VerifyRemarks: 'Checked with the answer scripts' } : {}) });
        if (!state) continue;
        for (const st of cur26[csa]) {
          if (!takes(st, s) || st.AdmissionDate > d) continue;
          const ab = ability[st.StudentId]; const top = ab > 0.952; let p = Math.max(0.05, Math.min(top ? 1 : 0.97, ab + gauss() * (top ? 0.02 : 0.07) + (tid >= 3 ? 0.01 : 0)));
          if (top && rnd() < 0.12) p = 1; const absent = rnd() < 0.012; const row = { TestScheduleId: id, StudentId: st.StudentId, IsAbsent: absent, MarksObtained: null, InternalMarks: null, ExternalMarks: null, Remarks: null };
          if (im) { row.InternalMarks = Math.min(im, Math.round(im * Math.min(1, p + 0.08))); if (!absent) { row.ExternalMarks = Math.round((100 - im) * p); row.MarksObtained = row.InternalMarks + row.ExternalMarks; } } else if (!absent) row.MarksObtained = Math.round(max * p);
          if (absent) row.Remarks = 'Absent'; else if (row.MarksObtained < pass) { row.Remarks = 'Needs remedial classes'; fails++; } else if (row.MarksObtained === max) { row.Remarks = 'Outstanding'; hundreds++; }
          SM.push(row); st._fail ||= {}; if (absent || row.MarksObtained < pass) (TS[id - 1]._f ||= []).push(st);
        }
      }
    }
  });
}
// re-tests: First Mid-Term papers (done) and Second Term papers (Saturday 12 December, marks open)
const reT = []; const invig = [0, 0];
for (const [tid, d0, done] of [[3, '2026-10-03', true], [4, '2026-12-12', false]]) {
  const cand = TS.filter((t) => t.TestId === tid && t._f && t.MarkStatus !== 'Open'); const perC = {}; let slot = 0;
  for (const t of cand) {
    if ((perC[t.ClassSectionAllotmentId] || 0) >= 1) continue; perC[t.ClassSectionAllotmentId] = 1; const k = slot++; if (k >= (done ? 30 : 24)) break;
    const id = TS.length + reT.length + 1; const st0 = k % 2 ? 690 : 570;
    reT.push({ TestScheduleId: id, TestId: tid, ClassSectionAllotmentId: t.ClassSectionAllotmentId, SubjectId: t.SubjectId, TestDate: d0, StartTime: hm(st0), EndTime: hm(st0 + 90), RoomId: home[(Math.floor((t.ClassSectionAllotmentId - 1) / 4) + 1) + '|' + ((t.ClassSectionAllotmentId - 1) % 4)], InvigilatorStaffId: teacherIds[k], MaxMarks: t.MaxMarks, PassMarks: t.PassMarks, Syllabus: 'Same portion as the original paper', IsRetest: true, ParentTestScheduleId: t.TestScheduleId, MarkStatus: done ? 'Verified' : 'Open', IsActive: true, InternalMax: t.InternalMax, ExternalMax: t.ExternalMax, ...(done ? { SubmittedUserId: 1, SubmittedDateTime: '2026-10-06T16:00:00', VerifiedUserId: 1, VerifiedDateTime: '2026-10-08T11:00:00', VerifyRemarks: 'Re-test checked' } : {}) });
    if (done) for (const st of t._f) { const m = ri(33, 58); const im = t.InternalMax; const i1 = im ? Math.round(im * 0.6) : null; SM.push({ TestScheduleId: id, StudentId: st.StudentId, IsAbsent: false, MarksObtained: im ? i1 + Math.round((100 - im) * m / 100) : m, InternalMarks: i1, ExternalMarks: im ? Math.round((100 - im) * m / 100) : null, Remarks: 'Re-test' }); }
  }
}
const strip = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => k[0] !== '_'));
put('SchoolAcad.TestSchedule', TS.map(strip)); put('SchoolAcad.TestSchedule', reT); put('SchoolAcad.StudentMark', SM);
console.log('marks', SM.length, 'full marks', hundreds, 'failures', fails, 're-tests', reT.length);

// =================================================================== 08 records
file('08_records.sql');
const mids = active.filter((s) => s._mid);
put('SchoolAcad.StudentPreviousSchool', mids.map((st, i) => ({ StudentId: st.StudentId, AcadYearId: Y, SchoolName: pick(['Green Valley School', 'Sunrise Matriculation School', 'Bharathi Vidyalaya', 'Lotus Public School']), SchoolAddress: pick(['Tiruppur', 'Erode', 'Salem', 'Madurai', 'Karur']), Board: pick(['State Board', 'CBSE', 'Matriculation']), MediumOfInstruction: pick(['English', 'Tamil']), ClassStudied: 'Class ' + st._c, FromDate: '2026-06-01', LeavingDate: addDays(st.AdmissionDate, -7), TcNo: 'OLD/2026/' + pad(101 + i, 3), TcDate: addDays(st.AdmissionDate, -5), WorkingDays: 55, DaysPresent: ri(45, 55), Remarks: 'Records checked by the office' })));
put('SchoolAcad.StudentPreviousMark', mids.flatMap((st) => papersOf(st._c).flat().filter((s) => takes(st, s)).map((s) => ({ StudentId: st.StudentId, TestId: 1, SubjectId: s, MaxMarks: 50, MarksObtained: Math.round(50 * Math.min(1, ability[st.StudentId])), IsAbsent: false, Remarks: 'From the previous school', IsActive: true }))));
put('SchoolAcad.TransferCertificate', left.filter((s) => s._out === 'TC').map((st, i) => ({ TcNo: 'TC/2026-27/' + pad(i + 1, 4), StudentId: st.StudentId, AcadYearId: Y, ClassSectionAllotmentId: st._csa, ClassAtLeaving: `Class ${st._c} - ${SEC[st._s]}`, IssueDate: addDays(st._left, 2), LeavingDate: st._left, ReasonForLeaving: st._why, LastExamTaken: 'Annual Examination 2025-26', ExamResult: 'Pass', QualifiedForPromotion: `Yes, studying in Class ${st._c}`, SubjectsStudied: 'Tamil, English, Mathematics, Science, Social Science', MediumOfInstruction: 'English', WorkingDays: 60, DaysPresent: ri(48, 60), Conduct: pick(['Good', 'Very Good']), FeeDuesCleared: true, PrintCount: 1, IsCancelled: false })));
const COLL = ['Lotus Engineering College', 'City Arts and Science College', 'Coastal Medical College', 'Green Agricultural College', 'National Institute of Design Studies', 'Sunrise Polytechnic']; const COURSE = ['B.E. Computer Science', 'B.Sc. Mathematics', 'M.B.B.S.', 'B.Sc. Agriculture', 'B.Com.', 'B.E. Mechanical', 'B.A. English', 'B.Des.'];
put('SchoolAcad.StudentAlumni', [...passed.map((st, i) => ({ StudentId: st.StudentId, StudentName: `${st.FirstName} ${st.LastName}`, RollNo: st._roll, AdmissionNo: st.AdmissionNo, LastClass: `Class 12 - ${SEC[st._s]}`, PassedOutYear: 2026, CollegeName: COLL[i % 6], Course: COURSE[i % 8], HigherEducation: 'Under graduation', Skills: pick(['Public speaking, coding', 'Music, drawing', 'Football, leadership', 'Writing, debate']), Email: `alumni${i + 1}@example.com`, MobileNo: phone(), Achievements: pick(['School topper in Mathematics', 'State-level athlete', 'Best outgoing student', 'Winner of the science fair', null]), IsEmployed: false, IsActive: true })),
  ...range0(1, 6).map((i) => { const [f, l] = sname(i % 2 ? 'M' : 'F'); return { StudentName: `${f} ${l}`, RollNo: i, LastClass: 'Class 12 - ' + SEC[i % 4], PassedOutYear: 2017 + (i % 3), CollegeName: COLL[i % 6], Course: COURSE[i % 8], Email: `oldstudent${i}@example.com`, MobileNo: phone(), IsEmployed: true, Employer: pick(['Orbit Software', 'Sunrise Hospital', 'Metro Bank']), JobTitle: pick(['Software Engineer', 'Nurse', 'Officer', 'Analyst']), WorkLocation: pick(['Chennai', 'Bengaluru', 'Coimbatore']), IsActive: true }; })]);
put('SchoolAcad.DocumentTypeMaster', [['Passport Size Photo', 0, 0], ['Vaccination Record', 0, 0], ['Nativity Certificate', 0, 1]].map(([n, m, d], i) => ({ DocumentTypeId: 11 + i, DocumentTypeName: n, IsMandatory: !!m, NeedsDocumentNo: !!d, DisplayOrder: 11 + i, IsActive: true })));
put('SchoolAcad.IdCardTemplate', [{ TemplateName: 'Senior Students 2026-27', Orientation: 'Landscape', PrimaryColor: '#0F4C81', AccentColor: '#F2A900', TitleText: 'STUDENT IDENTITY CARD', Fields: 'AdmissionNo,ClassSection,RollNo,Dob,BloodGroup,FatherName,MobileNo', ValidityText: 'Valid till April 2027', SignatureLabel: 'Principal', PrintBack: true, BackText: 'If found, please return this card to the school office.', IsDefault: false, IsActive: true }]);

// =================================================================== 09 hostel
file('09_hostel.sql');
put('Hostel.RoomType', [['2-Sharing AC', 2, 1, 1], ['3-Sharing', 3, 0, 1], ['4-Sharing', 4, 0, 1], ['4-Sharing with Balcony', 4, 0, 1], ['Single (Guest)', 1, 1, 1]].map(([n, b, ac, w], i) => ({ HostelRoomTypeId: i + 1, RoomTypeName: n, Configuration: `${b} bed(s), study table and cupboard for each student`, BedCount: b, HasAC: !!ac, HasWifi: !!w, HasTV: i === 4, HasStudyDesk: true, HasWardrobe: true, HasAttachedBathroom: i !== 1, IsActive: true })));
const HOST = [['Kaveri Boys Hostel', 'Boys'], ['Vaigai Boys Hostel', 'Boys'], ['Bhavani Girls Hostel', 'Girls'], ['Thamirabarani Girls Hostel', 'Girls']];
const beds = []; const hrooms = [];
HOST.forEach((h, hi) => range0(0, 7).forEach((i) => { const ty = [3, 3, 2, 3, 4, 3, 2, 1][i]; const cap = [0, 2, 3, 4, 4][ty]; const id = hrooms.length + 1; const fl = i < 4 ? 1 : 2; hrooms.push({ HostelRoomId: id, HostelId: hi + 1, RoomNo: `${fl}0${i % 4 + 1}`, BlockFloor: fl === 1 ? 'First Floor' : 'Second Floor', HostelRoomTypeId: ty, Capacity: cap, RoomDetails: 'Windows on two sides, cross ventilation', Facilities: 'Fan, light, study table, cupboard', RoomStatus: hi === 1 && i === 6 ? 'Maintenance' : 'Available', IsActive: true }); for (let b = 1; b <= cap; b++) beds.push({ BedId: beds.length + 1, HostelRoomId: id, BedNo: b, IsActive: true }); }));
put('Hostel.HostelMaster', HOST.map((h, i) => ({ HostelId: i + 1, HostelName: h[0], HostelType: h[1], HostelDetails: 'Hostel inside the campus with mess, study hall and playground', WardenStaffId: wardenStaff[i * 3], BlockFloorInfo: 'First Floor, Second Floor', Capacity: hrooms.filter((r) => r.HostelId === i + 1).reduce((a, r) => a + r.Capacity, 0), Facilities: 'Mess, study hall, hot water, Wi-Fi, CCTV, sick room', IsActive: true })));
put('Hostel.Room', hrooms); put('Hostel.Bed', beds);
const alloc = []; const stay = new Map();
for (const [list, hs] of [[hBoys, [1, 2]], [hGirls, [3, 4]]]) { const free = beds.filter((b) => { const r = hrooms[b.HostelRoomId - 1]; return hs.includes(r.HostelId) && r.RoomStatus === 'Available'; }); list.forEach((st, i) => { const b = free[i]; const r = hrooms[b.HostelRoomId - 1]; alloc.push({ AllocationId: alloc.length + 1, StudentId: st.StudentId, BedId: b.BedId, CheckInDate: '2026-06-0' + ri(3, 8), Status: 'Allocated', Remarks: 'Allotted for 2026-27' }); stay.set(st.StudentId, [r.HostelId, r]); }); }
put('Hostel.StudentAllocation', alloc);
const freeBeds = beds.filter((b) => !alloc.some((a) => a.BedId === b.BedId) && hrooms[b.HostelRoomId - 1].RoomStatus === 'Available');
put('Hostel.BedReservation', freeBeds.slice(0, 5).map((b, i) => ({ BedId: b.BedId, ReservedFor: ['New admission, Class 8', 'New admission, Class 9', 'Guest lecturer', 'New admission, Class 11', 'Sports camp student'][i], ReservedUntil: '2026-12-31', Reason: 'Seat kept till the admission is complete', Status: 'Active' })));
const ward = wardenStaff.map((id, i) => ({ WardenId: i + 1, StaffId: id, StaffRole: ['Warden', 'Assistant Warden', 'Hostel Staff'][i % 3], HostelId: Math.floor(i / 3) + 1, BlockFloor: i % 3 === 1 ? 'Second Floor' : 'First Floor', ShiftId: i % 3 + 1, ContactNumber: staff[id - 1].MobileNo, ExperienceYears: staff[id - 1].ExperienceYears, IsActive: true }));
put('Hostel.Warden', ward);
const wl = []; const wOff = new Map(); const wDec = (s) => s === 'Approved' ? 'Approved. Hand over the keys to the substitute.' : 'Another warden is already on leave.';
[['Approved', '2026-11-04', 2], ['Approved', '2026-11-12', 1], ['Rejected', '2026-11-14', 2], ['Approved', '2026-11-19', 1], ['Cancelled', '2026-11-21', 1], ['Approved', '2026-11-25', 2], ['Rejected', '2026-11-27', 1], ['Approved', '2026-12-01', 1], ['Approved', '2026-12-03', 2], ['Cancelled', '2026-12-05', 1], ['Rejected', '2026-12-08', 1], ['Approved', '2026-12-18', 2], ['Pending', '2026-12-16', 1], ['Pending', '2026-12-19', 2], ['Pending', '2026-12-21', 1], ['Pending', '2026-12-28', 3]].forEach(([s, f, n], i) => {
  const w = i % 12 + 1, sub = w % 3 === 0 ? w - 2 : w + 1, to = addDays(f, n - 1); const raised = s === 'Pending' || f > TODAY ? '2026-12-08' : addDays(f, -3);
  wl.push({ WardenLeaveId: i + 1, WardenId: w, FromDate: f, ToDate: to, Reason: pick(SWHY), Status: s, CreatedDateTime: raised + 'T09:00:00', ...(s === 'Approved' ? { SubstituteWardenId: sub } : {}), ...(s === 'Approved' || s === 'Rejected' ? { DecidedUserId: 1, DecidedDateTime: raised + 'T15:00:00', DecisionRemarks: wDec(s) } : {}) });
  if (s === 'Approved') for (const d of range(f, to)) wOff.set(w + '|' + d, sub);
});
put('Hostel.WardenLeave', wl);
const duty = [], hsa = []; const SHIFT = [[360, 840], [840, 1320], [1320, 1439]];
for (const d of range('2026-11-01', '2026-12-31')) { const wk = Math.floor((D(d) - D('2026-11-02')) / 6048e5) + 3; for (const w of ward) { const sh = (w.ShiftId - 1 + wk) % 3; const sub = wOff.get(w.WardenId + '|' + d);
  if (!sub) duty.push({ DutyDate: d, HostelId: w.HostelId, ShiftId: sh + 1, WardenId: w.WardenId, BlockFloor: w.BlockFloor, DutyNotes: dow(d) === 7 ? 'Visitors day: check the ID proof' : null }); else duty.push({ DutyDate: d, HostelId: w.HostelId, ShiftId: sh + 1, WardenId: sub, BlockFloor: w.BlockFloor, DutyNotes: 'Substitute for ' + nm(w.StaffId) });
  if (d <= TODAY) { const x = rnd(); const st = sub ? 'Leave' : x < 0.015 ? 'Absent' : x < 0.03 ? 'Half Day' : x < 0.04 ? 'On Duty' : 'Present'; const [a, b] = SHIFT[sh]; hsa.push({ WardenId: w.WardenId, AttendanceDate: d, Status: st, CheckInTime: st === 'Leave' || st === 'Absent' ? null : hm(a + ri(-8, 6) + (sh ? 0 : 9)), CheckOutTime: st === 'Leave' || st === 'Absent' || d === TODAY ? null : hm(Math.min(1439, st === 'Half Day' ? Math.min(1439, a + 100) : b)) }); } } }
put('Hostel.DutyRoster', duty); put('Hostel.StaffAttendance', hsa);
const hostellers = [...hBoys, ...hGirls]; const hl = [], mv = []; const hOff = new Map();
const HWHY = ['Going home for the weekend', 'Family function', 'Medical treatment at home', 'Festival at the native place', 'Passport verification'];
shuffle([...hostellers]).slice(0, 32).forEach((st, i) => {
  const s = ['Approved', 'Approved', 'Approved', 'Pending', 'Rejected', 'Approved', 'Cancelled', 'Approved'][i % 8]; const f = s === 'Pending' ? pick(['2026-12-12', '2026-12-18', '2026-12-23']) : addDays('2026-11-01', ri(2, 34)); const n = ri(1, 3), to = addDays(f, n); const raised = s === 'Pending' ? '2026-12-09' : addDays(f, -2); const hid = stay.get(st.StudentId)[0];
  hl.push({ StudentLeaveId: i + 1, StudentId: st.StudentId, HostelId: hid, FromDateTime: f + 'T16:30:00', ToDateTime: to + 'T18:00:00', Reason: pick(HWHY), GoingWith: pick(['Father', 'Mother', 'Uncle', 'Brother']), ContactNumber: st.FatherMobileNo, Status: s, RaisedBy: 'Office', CreatedDateTime: raised + 'T19:00:00', ...(s === 'Approved' || s === 'Rejected' ? { DecidedUserId: 1, DecidedDateTime: addDays(raised, 1) + 'T10:00:00', DecisionRemarks: s === 'Approved' ? 'Approved. The parent confirmed by phone.' : 'Examinations are near; leave is not possible.' } : {}) });
  if (s === 'Approved' && to < TODAY) { const late = i % 5 === 0; mv.push({ MovementId: mv.length + 1, StudentId: st.StudentId, HostelId: hid, StudentLeaveId: i + 1, Purpose: 'Leave', OutTime: f + 'T16:45:00', ExpectedReturn: to + 'T18:00:00', InTime: to + (late ? 'T19:40:00' : 'T17:35:00'), Remarks: late ? 'Bus was late' : null, OutUserId: 1, InUserId: 1 }); for (const d of range(f, addDays(to, -1))) hOff.set(st.StudentId + '|' + d, 'Leave'); }
});
shuffle([...hostellers]).slice(0, 30).forEach((st, i) => { const hid = stay.get(st.StudentId)[0]; const open = i >= 27; const d = open ? TODAY : addDays('2026-11-02', ri(0, 36)); if (hOff.has(st.StudentId + '|' + d)) return; const p = pick(['Outing', 'Outing', 'Hospital', 'Other']); const a = open ? 8 : 16; const late = i % 6 === 0; mv.push({ MovementId: mv.length + 1, StudentId: st.StudentId, HostelId: hid, Purpose: p, OutTime: `${d}T${pad(a)}:${pad(ri(5, 40))}:00`, ExpectedReturn: `${d}T19:00:00`, InTime: open ? null : `${d}T${late ? '20:05' : '18:30'}:00`, Remarks: p === 'Hospital' ? 'With the assistant warden' : null, OutUserId: 1, ...(open ? {} : { InUserId: 1 }) }); });
put('Hostel.StudentLeave', hl); put('Hostel.StudentMovement', mv);
const ha = []; for (const d of range('2026-11-01', TODAY)) for (const st of hostellers) { const o = hOff.get(st.StudentId + '|' + d); const x = rnd(); const s = o || (x < 0.014 ? 'Absent' : 'Present'); ha.push({ StudentId: st.StudentId, AttendanceDate: d, HostelId: stay.get(st.StudentId)[0], Status: s, Remarks: s === 'Absent' ? pick(['Was in the sick room with a fever', 'Not in the room at roll call', 'Came back after the roll call']) : null }); }
put('Hostel.StudentAttendance', ha);
put('Hostel.Visitor', range0(0, 39).map((i) => { const st = hostellers[(i * 7) % hostellers.length]; const rel = pick(['Father', 'Mother', 'Guardian', 'Brother', 'Sister', 'Relative']); const d = addDays('2026-11-01', i < 37 ? i : 39); const h = ri(10, 16); return { VisitorName: rel === 'Father' ? st.FatherName : rel === 'Mother' ? st.MotherName : pick(MEN) + ' ' + pick(INITIALS), StudentId: st.StudentId, HostelId: stay.get(st.StudentId)[0], Relationship: rel, ContactNumber: st.FatherMobileNo, Purpose: pick(['Weekend visit', 'Brought books and clothes', 'Health check on the child', 'Took the child for lunch']), IdProofType: pick(['Aadhaar', 'Driving Licence', 'Voter ID']), IdProofLast4: pad(ri(0, 9999), 4), CheckInTime: `${d}T${pad(h)}:${pad(ri(0, 50))}:00`, CheckOutTime: i >= 37 ? null : `${d}T${pad(h + 1)}:${pad(ri(0, 59))}:00` }; }));
const MT = [['Water Tap', 'The tap in the bathroom is leaking'], ['Room Light', 'The tube light does not work'], ['Fan', 'The fan makes a loud noise'], ['Bathroom', 'The bathroom door latch is broken'], ['Door Lock', 'The room door does not lock'], ['Furniture', 'One chair is broken'], ['Electrical', 'The plug point sparks'], ['Water Supply', 'No water on the second floor in the morning'], ['Plumbing', 'The wash basin is blocked'], ['Other', 'The window glass is cracked']];
put('Hostel.MaintenanceRequest', range0(0, 29).map((i) => { const st = hostellers[(i * 5 + 2) % hostellers.length]; const [h, r] = stay.get(st.StudentId); const s = ['Completed', 'In Progress', 'Pending', 'Completed', 'Pending', 'Completed', 'In Progress', 'Completed', 'Rejected', 'Completed'][i % 10]; const d = addDays(s === 'Pending' ? '2026-12-04' : '2026-11-02', ri(0, s === 'Pending' ? 5 : 30)); const m = MT[i % 10]; return { StudentId: st.StudentId, HostelId: h, HostelRoomId: r.HostelRoomId, Category: m[0], Description: m[1], Status: s, CreatedDateTime: d + 'T08:15:00', ...(s === 'Pending' ? {} : { AssignedWardenId: (h - 1) * 3 + 2, StaffRemarks: s === 'Completed' ? 'Repaired and checked' : s === 'Rejected' ? 'Same request is already registered' : 'Technician called' }), ...(s === 'Completed' ? { CompletedDateTime: addDays(d, 2) + 'T17:00:00' } : {}) }; }));
// notices to parents are made by the system from the real events since this date
sql("UPDATE Hostel.ParentAlertSetting SET StartFrom = '2026-11-01' WHERE SettingId = 1;");

// =================================================================== 10 transport
file('10_transport.sql');
const PLACES = ['Peelamedu', 'Ganapathy', 'Saibaba Colony', 'RS Puram', 'Singanallur', 'Ramanathapuram', 'Vadavalli', 'Kovaipudur', 'Saravanampatti', 'Kuniyamuthur', 'Sundarapuram', 'Thudiyalur', 'Ondipudur', 'Sulur', 'Kalapatti', 'Podanur']; const SPOT = ['Bus Stand', 'Post Office', 'Park', 'Temple Corner', 'Water Tank', 'Market', 'Railway Gate', 'Petrol Bunk', 'Housing Unit', 'Hospital Road'];
put('Transport.Route', PLACES.map((p, i) => ({ RouteId: i + 1, RouteName: `${p} - School`, RouteCode: 'R' + pad(i + 1), DistanceKm: 9 + i, Description: `Covers ${p} and the nearby areas`, IsActive: true })));
const stops = []; PLACES.forEach((p, r) => SPOT.forEach((x, i) => stops.push({ StopId: stops.length + 1, RouteId: r + 1, StopName: `${p} ${x}`, StopOrder: i + 1, Landmark: `Near ${p} ${x}`, MorningTime: hm(450 + i * 7), EveningTime: hm(1060 - i * 7 + 20), DistanceKm: inr((9 + r) * (1 - i / 10)), IsActive: true })));
put('Transport.Stop', stops);
const MODEL = [['Bus', 'Ashok Leyland Lynx', 52], ['Bus', 'Tata Starbus', 50], ['Mini Bus', 'Force Traveller', 26], ['Van', 'Tata Winger', 15]];
const veh = range0(1, 24).map((i) => { const m = MODEL[i <= 16 ? i % 2 : i <= 22 ? 2 : 3]; return { VehicleId: i, VehicleName: `School ${m[0]} ${i}`, VehicleType: m[0], VehicleModel: m[1], ManufactureYear: 2015 + i % 10, RegistrationNo: `TN99X${pad(1000 + i, 4)}`, ChassisNo: `DEMOCHASSIS${pad(i, 5)}`, SeatingCapacity: m[2], GpsTrackingId: 'GPS-' + pad(i, 4), IsActive: true }; });
put('Transport.Vehicle', veh);
put('Transport.Driver', driverStaff.map((id, i) => ({ DriverId: i + 1, StaffId: id, LicenseNo: `TN99 2015${pad(i + 1, 7)}`, LicenseType: i < 24 ? 'HMV' : 'Transport', LicenseExpiry: i === 3 ? '2027-01-05' : `${2028 + i % 6}-0${1 + i % 9}-15`, BadgeNo: 'B' + pad(i + 1, 4), ContactNumber: staff[id - 1].MobileNo, Address: staff[id - 1].Address, ExperienceYears: staff[id - 1].ExperienceYears, IsActive: true })));
const asg = veh.map((v, i) => ({ AssignmentId: i + 1, VehicleId: v.VehicleId, DriverId: i + 1, RouteId: i % 16 + 1, RouteType: 'Both', MorningDeparture: '07:30:00', MorningArrival: '08:50:00', EveningDeparture: '16:20:00', EveningArrival: '17:45:00', EffectiveFrom: '2026-06-01', IsActive: true, Remarks: i >= 16 ? 'Second trip vehicle of the route' : null }));
put('Transport.Assignment', asg);
put('Transport.Attendant', attStaff.map((id, i) => ({ AttendantId: i + 1, StaffId: id, Role: (i + 1) % 3 ? 'Attendant' : 'Conductor', AssignmentId: i + 1, DutySession: 'Both', PoliceVerifiedOn: '2026-05-1' + i % 10, PoliceVerificationRef: 'PV/2026/' + pad(i + 1, 4), FirstAidTrained: i % 2 === 0, FirstAidValidTill: i % 2 === 0 ? '2028-05-31' : null, ContactNumber: staff[id - 1].MobileNo, IsActive: true })));
const bus = []; const riders = shuffle(active.filter((s) => s.StudentType === 'Day Scholar')).slice(0, 320); const tripOf = new Map();
riders.forEach((st, i) => { const a = asg[i % 16]; const extra = i % 16 < 8 && i >= 240 ? asg[16 + i % 8] : a; const sp = (extra.RouteId - 1) * 10 + ri(1, 10); tripOf.set(st.StudentId, [extra, sp]); });
// route / stop change requests: the approved ones are already applied
const rcr = []; const ended = [];
const RS = ['Pending', 'Approved', 'Rejected', 'Approved', 'Cancelled', 'Pending', 'Approved', 'Rejected', 'Approved', 'Pending'];
riders.slice(0, 20).forEach((st, i) => { const [a, sp] = tripOf.get(st.StudentId); const na = i % 3 === 0 ? a : asg[(a.AssignmentId + 4) % 16]; let ns = (na.RouteId - 1) * 10 + ri(1, 10); if (ns === sp) ns = ns % 10 ? ns + 1 : ns - 1; const s = RS[i % 10]; const eff = s === 'Pending' ? '2026-12-21' : addDays('2026-11-02', i * 2 - (i * 2) % 7); const raised = s === 'Pending' ? '2026-12-08' : addDays(eff, -5);
  rcr.push({ StudentId: st.StudentId, RequestType: 'Change', CurrentAssignmentId: a.AssignmentId, CurrentPickupStopId: sp, CurrentDropStopId: sp, RequestedAssignmentId: na.AssignmentId, RequestedPickupStopId: ns, RequestedDropStopId: ns, EffectiveFrom: eff, Reason: pick(['We moved to a new house', 'The new stop is closer to home', 'The child goes to grandparents after school']), NewAddress: address(), ContactNumber: st.FatherMobileNo, Status: s, RaisedBy: i % 2 ? 'Parent' : 'Office', CreatedDateTime: raised + 'T18:00:00', Applied: s === 'Approved', ...(s === 'Approved' ? { AppliedDateTime: eff + 'T06:00:00' } : {}), ...(s === 'Approved' || s === 'Rejected' ? { DecidedUserId: 1, DecidedDateTime: addDays(raised, 1) + 'T11:00:00', DecisionRemarks: s === 'Approved' ? 'Seat available. Approved.' : 'No seat is free on that bus now.' } : {}) });
  if (s === 'Approved') { ended.push({ StudentId: st.StudentId, AssignmentId: a.AssignmentId, PickupStopId: sp, DropStopId: sp, FromDate: '2026-06-03', ToDate: addDays(eff, -1), Status: 'Ended', Remarks: 'Changed on the parent\'s request' }); tripOf.set(st.StudentId, [na, ns, eff]); } });
for (const [id, [a, sp, from]] of tripOf) { const st = students[id - 1]; bus.push({ StudentId: id, AssignmentId: a.AssignmentId, PickupStopId: sp, DropStopId: sp, FromDate: from || (st.AdmissionDate > '2026-06-03' ? st.AdmissionDate : '2026-06-03'), Status: 'Active' }); }
put('Transport.StudentTransport', ended); put('Transport.StudentTransport', bus); put('Transport.RouteChangeRequest', rcr);
// drivers and attendants: leave, attendance (the same as the staff register)
const crew = (n, staffIds, tbl, key, subKey) => {
  const lv = [], rows = []; const off = new Map();
  const ST = ['Approved', 'Pending', 'Rejected', 'Approved', 'Cancelled', 'Approved'];
  for (let i = 0; i < n; i++) { const who = (i * 5) % staffIds.length + 1; const s = ST[i % 6]; const f = s === 'Pending' ? pick(['2026-12-14', '2026-12-16', '2026-12-18']) : schoolDays[(i * 3) % (schoolDays.length - 3)]; const raised = s === 'Pending' ? '2026-12-09' : addDays(f, -2); const sub = (who + 11) % staffIds.length + 1;
    if (s === 'Approved') off.set(who + '|' + f, 1);
    lv.push({ [key]: who, LeaveTypeId: pick([1, 1, 2, 4]), FromDate: f, ToDate: f, Session: 'Full Day', Reason: pick(SWHY), Status: s, CreatedDateTime: raised + 'T17:30:00', ...(s === 'Approved' ? { [subKey]: sub } : {}), ...(s === 'Approved' || s === 'Rejected' ? { DecidedUserId: 1, DecidedDateTime: addDays(raised, 1) + 'T10:00:00', DecisionRemarks: s === 'Approved' ? 'Approved. Substitute arranged.' : 'No substitute is free that day.' } : {}) }); }
  for (const d of schoolDays) staffIds.forEach((id, i) => { const [s, a, b] = statusOfDay.get(id + '|' + d); const o = off.has((i + 1) + '|' + d); const st = o ? 'Leave' : s === 'On Duty' ? 'Present' : s; rows.push({ [key]: i + 1, AttendanceDate: d, Status: st, CheckInTime: o ? null : a && hm(a), CheckOutTime: o ? null : b && hm(b) });
    if (o) sql(`UPDATE Staff.StaffAttendance SET Status = N'Leave', CheckInTime = NULL, CheckOutTime = NULL, WorkedMinutes = NULL, LateMinutes = 0, EarlyMinutes = 0 WHERE StaffId = ${id} AND AttendanceDate = '${d}';`); });
  put(`Transport.${tbl}Leave`, lv); put(`Transport.${tbl}Attendance`, rows);
};
crew(22, driverStaff, 'Driver', 'DriverId', 'SubstituteDriverId'); crew(20, attStaff, 'Attendant', 'AttendantId', 'SubstituteAttendantId');
const fuel = [], exp = []; const VEND = ['Sri Auto Works', 'Kovai Tyres', 'City Motors', 'Star Insurance Desk', 'Green Battery House'];
for (const v of veh) { let odo = 18000 + v.VehicleId * 2310; const kmpl = v.VehicleType === 'Bus' ? 4.6 : v.VehicleType === 'Mini Bus' ? 8 : 11;
  for (let d = addDays('2026-09-01', v.VehicleId % 9); d <= TODAY; d = addDays(d, ri(9, 12))) { const km = ri(320, 430); odo += km; const l = inr(km / (kmpl * (0.94 + rnd() * 0.12))); fuel.push({ VehicleId: v.VehicleId, DriverId: v.VehicleId, FillDate: d, OdometerKm: odo, FuelType: 'Diesel', Litres: l, CostPerLitre: inr(92.2 + rnd() * 1.6), FullTank: true, StationName: pick(['Highway Fuel Point', 'Avinashi Road Fuels', 'Trichy Road Fuels']), BillNo: 'F' + pad(fuel.length + 1, 5), IsActive: true }); }
  const E = (d, c, t, a, n, k) => exp.push({ VehicleId: v.VehicleId, ExpenseDate: d, Category: c, Description: t, VendorName: pick(VEND), BillNo: 'EX' + pad(exp.length + 1, 4), OdometerKm: odo - ri(100, 900), Amount: a, NextDueDate: n || null, NextDueKm: k || null, IsActive: true });
  E('2026-06-1' + v.VehicleId % 10, 'Insurance', 'Yearly vehicle insurance', ri(28, 62) * 1000, '2027-06-1' + v.VehicleId % 10); E(addDays('2026-09-10', v.VehicleId), 'Service', 'Oil change and general service', ri(45, 98) * 100, addDays('2026-12-10', v.VehicleId), odo + 2500); E(addDays('2026-10-05', v.VehicleId * 2), ...pick([['Tyres', 'Two rear tyres replaced', ri(18, 34) * 1000], ['Repair', 'Brake pads replaced', ri(35, 90) * 100], ['Battery', 'New battery', ri(80, 140) * 100], ['Spare Parts', 'Wiper and mirror replaced', ri(12, 30) * 100]])); if (v.VehicleId % 2) E(addDays('2026-11-03', v.VehicleId), 'Fitness Certificate', 'Yearly fitness certificate', 4500, addDays('2027-11-03', v.VehicleId)); else E(addDays('2026-11-05', v.VehicleId), 'Cleaning', 'Full wash and cleaning', 1200); }
put('Transport.FuelLog', fuel); put('Transport.VehicleExpense', exp);

// ------------------------------------------------------------------ write
for (const [name, parts] of files) fs.writeFileSync(path.join(outDir, name), 'SET NOCOUNT ON; SET XACT_ABORT ON;\nGO\n' + parts.join('\nGO\n') + '\nGO\n', 'ascii');
// what workflow.mjs needs to know
fs.writeFileSync(path.join(outDir, 'map.json'), JSON.stringify({
  wardenAdmins, wardenStaff, office, principal: 1, vicePrincipal: 2, teacherIds, classTeacher, tOf: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v[0]])), homeRooms: home, halls: [eRooms[10], eRooms[11]], drivers: driverStaff.slice(0, 2),
  sections: Object.fromEntries(Object.entries(cur26).map(([k, l]) => [k, l.map((s) => s.StudentId)])), tests: TESTS.map((t) => ({ id: t[0], name: t[1], days: workdays(t[6], 6) })), passed: passed.map((s) => s.StudentId), today: TODAY }));
console.log(count);
