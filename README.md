# School ERP

Multi-school ERP for academic and student management.

| Layer    | Technology                                              | Folder                  |
|----------|---------------------------------------------------------|-------------------------|
| Frontend | React 19 + Vite, React Router, Axios                    | `frontend/`             |
| Backend  | ASP.NET Core Web API (.NET 10), Dapper                  | `backend/SchoolErp.Api` |
| Database | Microsoft SQL Server, stored procedures (Fetch / Merge) | `database/` |

## How it fits together

```
            React app ──/api──► ASP.NET Core API ──Dapper──► stored procedures
                                   │
              ┌────────────────────┴─────────────────────┐
              ▼                                          ▼
   SchoolErp_Central                         SchoolErp_SCH00001, SchoolErp_SCH00002 …
   Central.SchoolMaster: code, name,         one database per school, schemas
   database name / connection string         HR · Staff · SchoolAcad · Academic
```

**The API never writes SQL against tables.** Every read goes through a `Fetch…` procedure and every save through a
`Merge…` procedure, in the format of `D:\ImpresSchool\Database`:

* tables `SchoolAcad.ClassMaster`, `SchoolAcad.ClassSectionAllotment` … with keys `ClassId`, `AcadYearId` …
* audit columns on every table: `CreatedUserId`, `CreatedDateTime`, `ModifiedUserId`, `ModifiedDateTime`, `LoginId`
* constraint names `PK__Table__Column`, `UK__…`, `FK__…`, `CK__…`
* `Merge<X> @EditId = 0 → insert, @EditId > 0 → update`, with `@CreatedUserId`, `@LoginId` and a `@Result` message
* procedures are created as a stub when missing, then `ALTER`ed, so every script can be run again

Each Merge procedure **returns 1 and stops after a validation error**, so nothing is saved, and returns 0 on success.
The screen shows the `@Result` message either way. `@CreatedUserId` and `@LoginId` always come from the signed-in
user's token, never from the browser. `LoginId` is the row created in `HR.UserLoginLog` at sign-in.

### Scripts

| File | Contents |
|---|---|
| `database/Central/01_Central.sql` | `Central.SchoolMaster` + `Central.FetchSchoolByCode`, `FetchActiveSchools`, `MergeSchoolRegistration`, `MergeSchoolStatus` |
| `database/School/01_Schemas.sql` | `HR`, `Staff`, `SchoolAcad`, `Academic` schemas |
| `database/School/02_Tables.sql` | All 39 school tables |
| `database/School/03_FetchProcedures.sql` | Fetch procedures (grids, dropdowns, timetable, attendance, reports) |
| `database/School/04_MergeProcedures.sql` | Merge procedures (all saves) |
| `database/School/05_SecurityProcedures.sql` | Login, menu, screen rights, users, roles, default masters |
| `database/School/06_MigrateFromVersion1.sql` | One-time copy of logins and staff from the first (EF Core) version |
| `database/Maintenance/Drop_Version1_dbo_Objects.sql` | **Optional, run by hand**: removes the first version's `dbo` tables and procedures |

The API runs every script in `database/School` on **every school database at each start**, then sends the screen
list (`HR.MergeScreenCatalog`) and fills empty lookup masters (`SchoolAcad.MergeDefaultMasters`). A new table or
a changed procedure therefore reaches every school by restarting the API. The scripts also run fine by hand in SSMS.

Examples in SSMS:

```sql
USE SchoolErp_SCH00001;
EXEC SchoolAcad.FetchClassMaster @ActiveOnly = 0;
EXEC SchoolAcad.FetchClassSectionAllotment @AcadYearId = NULL, @ActiveOnly = 0;

DECLARE @r NVARCHAR(350), @rc INT;
EXEC @rc = SchoolAcad.MergeSectionMaster @EditId = 0, @SectionName = N'C', @IsActive = 1,
           @CreatedUserId = 1, @LoginId = 0, @Result = @r OUTPUT;
SELECT @rc AS ReturnCode, @r AS Result;   -- 0, 'The SectionName saved successfully.'
```

### Changes made to the sample format

* The Merge procedures `RETURN 1` after each validation error. The samples `MergeAcademicYears`,
  `MergeClassMaster` and `MergeSectionMaster` set `@Result` but carried on and saved anyway.
* `ClassSubjectAllotment.SubjectId` is NULL for elective-group rows, with a check that exactly one of
  `SubjectId` / `ElectiveGroupId` is set. The sample had `NOT NULL` but its Merge procedure inserted NULL.
* `FetchClassSubjectAllotment` uses `LEFT JOIN`s. The sample's `INNER JOIN` to `ElectiveGroupMaster` hid every
  compulsory subject.
* `HomeworkSubmission.StudentId` points to `SchoolAcad.StudAdmnInfo`, the table that exists.
* Tables added in the same format: `HR.RoleMaster`, `HR.Users`, `HR.UserLoginLog`, `HR.ScreenMaster`,
  `HR.RoleScreenRights`, `Staff.BasicInfo`, `SchoolAcad.AdmissionApplication`, `SchoolAcad.StudentClassEnrollment`,
  `SchoolAcad.StudentStatusHistory`, `SchoolAcad.StudentAttendance`, `SchoolAcad.AlternateTimetable`,
  `Academic.ReligionMaster`, `Academic.CommunityMaster`. `StudAdmnInfo` gets one extra column,
  `CommunicationAddress`, so the address from the application is kept.

## Registration and login

**Registration** (`POST /api/registration`): `Central.MergeSchoolRegistration` adds the school and returns the
School Code (`SCH` + 5 digits). The API then creates `SchoolErp_<SchoolCode>`, runs the school scripts and creates
the first admin (`HR.MergeFirstAdmin`). If any step fails, the database and the central row are removed again.

**Login** (`POST /api/auth/login`): School Code + username + password. `Central.FetchSchoolByCode` finds the
school, `HR.FetchUserForLogin` the user, and the password is checked (PBKDF2-SHA256). `HR.MergeUserLogin` writes the
login log, and its `LoginId` goes into the token. Every later request is routed to that school's database.

**Roles and screen rights**: `Admin`, `Teacher` and `Student` are built in, and more can be added in Screen Rights.
Each role has View / Add / Edit / Delete per screen (`HR.RoleScreenRights`). The API checks them on every
request (`HR.FetchScreenRight`). Admin always has full rights. Records are never deleted: untick Active instead.

**Cloud or on-premises**: `"Hosting": { "Mode": "Cloud" | "OnPremises", "AllowRegistration": true | false }` in
`appsettings.json`. A school's database can live on another server: put a full connection string in
`Central.SchoolMaster.ConnectionString`.

## What is built

| Area | Screens | Status |
|------|---------|--------|
| Administration | Dashboard, User Management, Screen Rights / Access Control | ✅ |
| Academic masters | Academic Year, Class, Section, Class-Section Allotment, Subject Type, Subject, Class-Subject Allocation, Room Type, Room | ✅ |
| Timetable | Period Master, Teacher-Subject Allotment, Timetable Planner, Alternative Timetable | ✅ |
| Electives & components | Subject Component Mapping, Elective Subject Allocation, Student Elective Subject Mapping | ✅ |
| Teaching | Lesson Plan / Notes of Lessons, Homework Management, Homework Submission | ✅ |
| Attendance | Student Attendance (day-wise + report) | ✅ |
| Student | Student Application Form, Student Admission, Student Records | ✅ |
| Staff | Staff Details (with optional login) | ✅ |
| Facilities | Facility Management, Room-Facility Mapping | ✅ |
| Assessment | Grade Creation, Test Creation, Test Date Scheduling, Re-Test Scheduling, Mark Entry, Mark Verification, Grade Card Generation | ✅ |
| Communication & calendar | Assignment, Circular, Announcement, Calendar Management (month view + event categories), Event Management | ✅ |
| Student movement | Class Promotion, Class Demotion, Student Discontinuation | ✅ |
| Not built yet | Study Material (table exists), file uploads | 🟡 |

### Rules worth knowing

* **Academic year**: the *active* year is the current year; making one active makes the others inactive.
* **Teacher-Subject Allotment** comes before the timetable. The subject must be allotted to the class
  (Class-Subject Allocation), and the teacher must be active teaching staff.
* **Timetable Planner**: Monday–Saturday × periods per class-section. A cell takes one teacher-subject pair and a
  room. Refused when the teacher or the room already has another class at that day and period, or in a break.
* **Alternative Timetable**: per date. A substitute is refused when they have their own class in that period, or
  already cover another one. Remove sets the substitution inactive.
* **Attendance**: P / A / L / H, one row per student per day, saved again = updated. Future dates and dates outside
  the class's academic year are refused. Half day = 0.5 present in the report; below 75% is highlighted.
  **Teachers** only see and mark classes where they are class teacher, have timetable periods, or substitute that
  day. The procedures (`FetchStaffClassSections`, `MergeStudentAttendance @RestrictToStaffId`) enforce it.
  Holidays come from `AcademicCalendarEvent` with an `IsHoliday` category.
* **Subject Component Mapping**: splits a subject (with *Has components* ticked) into Theory / Practical / Project …
  with their own max and pass marks; pass marks can't exceed max, and a type appears once per subject. The grid shows
  the subject's total.
* **Elective Subject Allocation**: groups such as "Second Language" and their option subjects (only subjects marked
  *Elective*). An option that students have chosen can't be stopped until they are moved. A class gets the group in
  Class-Subject Allocation (pick the group instead of a subject); Teacher-Subject Allotment accepts its option subjects.
* **Student Elective Subject Mapping**: per class-section and group, one choice per student per year
  (`UK__StudentElectiveMap_OnePerGroup`). Changing Tamil to Hindi updates the student's row, so they disappear from the
  Tamil roster (`FetchStudentsForElectiveSubject`). Saved in one call by `MergeStudentElectiveBulk`; the single-student
  `MergeStudentElectiveSubjectMapping` from the sample is kept for other callers. Report: `FetchStudentElectiveSubjectMapping`.
* In schools created before these screens existed, teachers have no rights on them yet: grant View in Screen Rights.
* **Lesson Plan** (`SchoolAcad.LessonPlan`): Draft → Submitted → Approved / Rejected → Completed
  (`MergeLessonPlan`, `MergeLessonPlanStatus @Action`). A plan is per class + subject, and the teacher must have a
  Teacher-Subject Allotment for it; dates must be inside the academic year. Only Draft / Rejected plans can be edited,
  and editing a rejected plan returns it to Draft. Teachers see and change only their own plans. Reviewers are
  non-teacher roles with Edit rights; nobody reviews their own plan, and a rejection needs a reason
  (`ReviewRemarks`, a column added to your table). Click a row for the full plan.
* **Homework** (`SchoolAcad.Homework`): set per class-section + subject by the allotted teacher, optionally linked to
  a lesson plan. **Publishing** creates a Pending `HomeworkSubmission` row for each current student. For an
  **elective** subject only students who chose it get one. After someone has submitted, the class, subject and
  published status are locked.
* **Homework Submission**: students see their homework (also under Homework) and hand in an answer and/or a link;
  after the due date it is marked **Late**. Teachers check each student: **Checked** with marks (≤ max marks) and
  remarks, or **Not submitted**. A checked homework can't be resubmitted. File upload is not built yet; students
  paste a link.
* **Admission** creates the `StudAdmnInfo` row, the `StudentClassEnrollment` row, a `StudentStatusHistory` row and
  (optionally) a student login whose username is the admission number, in one transaction. A full section
  (`MaxStrength`) or a used roll number is refused.
* **Staff**: staff code `STF0001` … is generated. A login can be created with the record; teaching staff default to
  the Teacher role. The login's name, email, mobile and active status follow the staff record.
* **Tests**: Test Creation (per year, default max / pass marks) → Test Date Scheduling (one paper per class-section +
  subject, chosen through a Teacher-Subject Allotment; class-section, room and invigilator clashes are refused) →
  Mark Entry by the subject teacher (on/after the test date; Absent allowed) → **Submit** (every student needs a mark)
  → Mark Verification **Verify** (locks) or **Return** with a reason. Students who sit a paper come from
  `SchoolAcad.fnTestScheduleStudents` (enrolment, electives, re-test rules).
* **Re-Test**: for a submitted/verified paper with failed or absent students; only they sit it. The grade card uses
  the better of the original and re-test marks. **Grades** are percentage bands (defaults A1 … E are added to a new school).
* **Grade Card**: per test and class-section, with totals, grade, rank, pass/fail, "provisional" until every paper is
  verified, and Print. Students see only their own card.
* **Circular / Announcement / Event**: published items reach their audience (teachers: All/Staff; students: All/
  Students/Parents and their own class). Events with a Holiday category stop attendance on those days.
* **Promotion**: to a higher class in a later year (new enrolment row). **Demotion**: to a lower class, or the same class
  in a later year (detained); reason required. **Discontinuation**: Discontinue / TC closes the student's login;
  Rejoin reopens it. Every change is kept in `StudentStatusHistory`.

## Run it locally

Prerequisites: .NET 10 SDK, Node.js 20+, SQL Server reachable with Windows authentication. To use another
server, change `ConnectionStrings:CentralDb` and `Tenancy:TenantConnectionTemplate` in `appsettings.json`.

```bash
dotnet run --project backend/SchoolErp.Api --launch-profile http
```

```bash
npm --prefix frontend install
```

```bash
npm --prefix frontend run dev
```

Open http://localhost:5173. To point the frontend at an API on another port: set `API_URL=http://localhost:5051`
before `npm run dev`.

### Moving from the first version

The first start of this version upgraded every existing school database **without deleting anything**:

* `Central.SchoolMaster` was filled from the old `dbo.Schools`.
* In each school database the new schemas were created next to the old `dbo` tables, and `06_MigrateFromVersion1.sql`
  copied the logins (same usernames and passwords) and staff. Teacher logins without a staff record got one,
  marked "Created from the version 1 teacher login".
* Classes, sections, students and attendance from the first version were **not** copied.

When everything looks right, the old objects can be removed per database with
`database/Maintenance/Drop_Version1_dbo_Objects.sql`. It only prints the DROP statements until you uncomment the last line.
Take a backup first.

### Demo data (SCH00001 – Demo Public School)

`database/Seed/Seed-DemoData.ps1` registers a school and fills every screen (at least 5 rows each) through the API,
for academic year 2026-27. With the API running:

```bash
powershell -ExecutionPolicy Bypass -File "database/Seed/Seed-DemoData.ps1" -ApiUrl http://localhost:5041/api
```

Test logins (development only): admin `admin` / `Admin@123`; teachers `kavitha` and `suresh` / `Teach@123`.

## Bootstrap and Tailwind CSS

Both are installed in the frontend (`bootstrap` 5.3, `tailwindcss` 4 with `@tailwindcss/vite`) and loaded by
`frontend/src/vendor.css` and `main.jsx`. They are set up so the existing screens look exactly as before:

* **Order of priority:** the app's `styles.css` > Tailwind utilities > Bootstrap (CSS cascade layers).
* **Bootstrap:** use its classes as usual in new screens, e.g. `btn btn-primary`, `card` + `card-body`,
  `alert alert-success`, `table table-striped`, `badge`, `row` / `col-md-6`, `d-flex`, `modal`. Its JavaScript is loaded, so
  `data-bs-toggle="modal" | "dropdown" | "collapse"` work. The app's own plain `btn`, `card` and `alert` (without a
  `btn-…`, `card-…` or `alert-…` class) keep the app's look. Form fields keep the app's input style.
* **Tailwind:** utilities only, always with the **`tw:` prefix** so they never clash: `tw:flex tw:gap-4 tw:mt-2
  tw:text-sm tw:md:grid-cols-3`. Tailwind's reset (preflight) is not loaded. Only classes used in the code are generated.

```jsx
<div className="tw:flex tw:gap-3 tw:items-center">
  <button className="btn btn-success btn-sm" data-bs-toggle="modal" data-bs-target="#demo">Open</button>
  <span className="badge text-bg-warning">Pending</span>
</div>
```

## Colour indicators, filters and paging

Shared pieces live in `frontend/src/components/ui.jsx`:

* **Yes / No** (`YesNo` in grids, `YesNoToggle` in forms) – colours by field: Active green / red, Published green /
  amber, Elective purple, Has components teal, Holiday red, Break amber, anything else blue / grey. Every checkbox field
  of a master screen uses them automatically.
* **Type pills** (`TypeBadge`) – fixed colours for Theory, Practical, Project, Viva, Internal Assessment, Short Break,
  Lunch Break, test types, assignment types, audiences, priorities and statuses. A new name automatically gets a stable
  colour. In `screens.jsx` a field opts in with `kind: 'type'` (`colorFrom: 'colorCode'` uses a stored colour, e.g. event
  categories; `typeWhen: (row) => …` limits it to some rows).
* **Days** – Monday … Sunday each have a colour (`dayColour`) in the timetable, alternative timetable and calendar.
* **Calendar** – days with events are tinted in the category colour, events are coloured chips (multi-day events are
  joined), holidays are red with ★, and the list below has a colour stripe.
* **Grids** – `useGrid(rows, columns)` adds a filter under every column (text box, or a drop-down for Yes/No, options
  and look-ups) and paging: "Showing 1–10 of 28 records · Page 1 of 3", rows per page 10 / 25 / 50 / 100. Used by every
  master screen and by User Management, Staff Details, Student Records, Student Admission, Lesson Plan, Homework and
  the Promotion / Demotion / Discontinuation history.

## Look & feel, menu, exports, alerts

* **Customize** (gear, top right; saved per browser): Mode Light / Dark / System, Accent colour (8 presets + any colour),
  Sidebar style Dark / Light / Accent, Density Comfortable / Compact. The moon/sun button switches dark mode quickly.
  `src/theme.jsx` sets `data-theme`, `data-sidebar`, `data-density` and `--primary` on `<html>`; `index.html` applies the
  saved choice before the page draws. Bootstrap follows via `data-bs-theme`.
* **Sidebar folders** (`src/menuTree.jsx`): each module's screens are grouped into folders, e.g. *Room Master* → Room
  Type Master, Room Master, Facility Management, Room-Facility Mapping. Only screens the role can open appear; a folder
  with one screen shows as a plain item; the folder of the open screen opens by itself; search lists matches with their
  folder. The ☰ button hides the sidebar on desktop. The top bar shows Module › Folder › Screen.
* **Grids** (`GridTable` + `useGrid` in `components/ui.jsx`): **Columns** picks which columns show (remembered per
  screen, at least one stays), and **Excel / Word / PDF** export the visible columns and every filtered row (all pages),
  with title, school and date (`components/exporters.js`: ExcelJS, docx, jsPDF + AutoTable, loaded only when clicked).
* **SweetAlert2** (`components/alerts.jsx`): saves show a success pop-up, refused saves a "Please check" warning, server
  failures an error; Remove / Reject / Submit / making a record inactive / discarding a form / signing out ask first.
* **Sign in / Register** (`components/AuthShell.jsx`): split screen with brand panel, icon fields, show/hide password,
  Caps Lock warning, Remember School Code, light/dark switch; the School Code of a new school is shown in a pop-up.

## Dashboard

`GET /api/dashboard` returns everything in one call from `SchoolAcad.FetchDashboardCounts`, `FetchDashboardClassWise`,
`FetchDashboardTopStudents`, `FetchDashboardAttendanceTrend` and the next 60 days of events. The page
(`frontend/src/pages/Dashboard.jsx`, Tailwind `tw:` classes) shows:

* cards: total students, boys, girls, discontinued + TC, new admissions, staff
* capacity (enrolled vs section strength), boys / girls split, attendance breakdown of the latest day
  (present / absent / on leave / half day, sections marked, year %)
* students by stage: Pre-Primary (KG), Primary (I–V), Middle (VI–VIII), Secondary (IX–X), Senior (XI–XII), total
  sections and seats; the stage comes from the class name ("LKG", "Class 7", "VII" …)
* class-wise distribution (boys / girls bars against capacity), top 5 students (photo or initials, marks %, grade,
  attendance %), attendance trend of the last 10 days, work needing attention, upcoming events
* Students do not see the top-students list. Hover any bar for exact numbers; the trend has a table view.

The dashboard depends on the role: Admin sees the page above, Teacher and Student get their own.

**Teacher** (`GET /api/dashboard/teacher`, `pages/TeacherDashboard.jsx`): quick actions (mark attendance, create
homework / assignment, lesson plan, enter marks, calendar); today's schedule as a timeline (my classes, free periods,
breaks, periods someone covers for me, periods I cover); upcoming classes; teaching hours per day and per week
(period length × periods); attendance today for the class I am class teacher of; homework to check; open assignments;
test papers (marks to enter, upcoming, invigilation); events for the next 30 days; announcements.

**Student / parent** (`GET /api/dashboard/student`, `pages/StudentDashboard.jsx`): mobile first, with a bottom tab bar
on phones — Home (attendance %, class rank, homework, assignments, today's classes), Attendance (year %, full / half
days, month by month, day by day with FN / AN), Timetable (week, day picker), Homework (homework and assignments),
Results (rank in the latest test, total, %, marks per subject, upcoming tests).

## Student login (roll number + date of birth)

`/student-login` (linked from the normal login page): two tabs — **Roll number** or **Admission number** — plus the
School Code and date of birth (the chosen tab is remembered on the device). The page sends `mode` = `Roll` /
`Admission`; `HR.FetchStudentForDobLogin @Mode` then matches only that number, so a roll number can never be read as
an admission number or the other way round. `POST /api/auth/student-login` calls `HR.FetchStudentForDobLogin`; if two students in different
sections share the roll number and date of birth the API answers 409 and the page asks which class. The first sign-in
creates the student's `HR.Users` row (`HR.MergeStudentLoginUser`: username = admission number, role Student, random
password). A closed (inactive) login is refused.

A date of birth is not a secret. Turn this off with `"Hosting": { "AllowStudentDobLogin": false }` in
`appsettings.json` if the school does not want it; the login is rate-limited like the normal one.

## Attendance: FN and AN sessions

Attendance is marked per session: forenoon (FN) and afternoon (AN), each P / A / L
(`SchoolAcad.StudentAttendance.ForenoonStatus` / `AfternoonStatus`). A present session counts as 0.5 day, so both
present = 1, one = 0.5, none = 0. The day status is derived: P (both present), H (one present), L (both leave),
A (otherwise). The Attendance screen has FN and AN columns with "All present", "AN same as FN" and per-column all
P / all A buttons, and a Day column (1 / ½ / 0). The report shows full days, half days, absent, leave, sessions
P / A / L and days present. Old rows were backfilled (H → FN present, AN absent).

**On Duty (OD).** A fourth session status, `O`, is for a student who is away *for the school* (another school's
function, a competition, an exhibition). It counts as present (½ day per session), the day summary treats it as P, and
the report and student dashboard show it separately. Each student row has a Remarks box (where the student went, or
the reason for leave), saved in `StudentAttendance.Remarks`.

**Holidays and exam holidays.** A calendar event whose category is a holiday (`EventCategoryMaster.IsHoliday = 1`),
for every class or for chosen classes, closes attendance for those classes that day: the screen shows a banner instead
of the grid and `MergeStudentAttendance` refuses to save ("No attendance on 18/11/2026: it is a holiday for this
class …"). For study leave before exams, create an **Exam Holiday** category (holiday = Yes) and an event for the
classes and dates. Days without attendance are simply not in any percentage.

## Timetable: elective split (parallel periods)

Some periods divide the class: in Std XI, Computer Science students go to the Computer Lab while Biology students go to
the Biology Lab, at the same time. Set this up in this order:

1. **Subject**: both subjects marked *Elective*.
2. **Elective Subject Allocation**: a group (e.g. *XI Science Elective*) with both subjects as options.
3. **Class-Subject Allocation**: the group allocated to the class.
4. **Teacher-Subject Allotment**: a teacher for each option in the class-section.
5. **Student Elective Subject Mapping**: each student's choice.
6. **Timetable Planner**: click the period → **Elective split** → pick the group, then a teacher and a room / lab for each
   option. The cell shows both options (⇄); clashes are checked per teacher and room, and two options can't share a room.

`ClassTimetable` stores one row per option with `ElectiveGroupId` set. Teachers see their own option; a student's
timetable (`FetchMyTimetable`) shows only the option they chose. `Seed-Class11Electives.ps1` builds this example
(Class 11 - A, 6 split periods a week) plus OD attendance, exam holidays and the school profile:

    powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-Class11Electives.ps1" -SchoolCode SCH00001

## Dates, times, school profile, grade card

* **Dates show as DD/MM/YYYY and times as 12-hour with AM / PM** on every screen, grid, export and dashboard
  (`src/format.js`). Date fields (`DateInput`) accept typed DD/MM/YYYY with a calendar button; time fields (`TimeInput`)
  are hour / minute / AM-PM. The API still sends and receives ISO values (yyyy-mm-dd, HH:mm:ss).
* **School Profile & Logo** (Administration): logo (PNG / JPG / WEBP / SVG, resized to 512 px, max ~480 KB), address,
  phone, email, website, affiliation, motto and principal's name, in `SchoolAcad.SchoolProfile`. The logo shows in the
  sidebar and on the grade card letterhead.
* **Grade card**: letterhead with logo, student panel (DOB as DD/MM/YYYY, parents), marks table with grade colours,
  totals, rank, the year's attendance up to the test, result, grading scale and signature lines with the principal's
  name; prints one card per A4 page.
* The sidebar shows the number of screens in each folder as an aligned badge.

## Student and staff photos

Student Records and Staff Details have a photo panel (upload, change, remove, or drag a file onto it) and a photo
column in the list. Photos are JPG / PNG, 30 KB – 2 MB (your `CK_StudAdmnInfo_PhotoSize` rule; staff got the same four
columns). The browser resizes big phone photos to 800 px before uploading.

Files are stored **outside wwwroot** under `Storage:UploadRoot` (appsettings.json, default `D:\ERP School\uploads`):
`<SchoolCode>/students/<id>-<ticks>.jpg`, `<SchoolCode>/staff/...`. The tables keep only the relative path.
`GET /api/photos/student/{id}` and `/api/photos/staff/{id}` serve them to signed-in users only (a student sees only
their own photo). Photos also show on the dashboards, the grade card and the TC. Back up the uploads folder with the
databases.

## Application forms parents fill in (PDF / Excel import)

Student Application Form → **Application forms**:

1. **Download PDF form** – a fillable A4 form with the school letterhead (logo if PNG/JPG). Parents type into it on a
   phone or computer (Chrome, Edge, Adobe Reader), save, and send the file back (email / WhatsApp). It can also be
   printed and filled by hand (then type it in with Add).
   **Download Excel template** – one student per row, with drop-down lists for class, year and gender.
2. **Choose files** – pick any number of filled PDFs and / or Excel files. Every row is checked (class and year exist,
   date of birth DD/MM/YYYY, gender, mobile, email, duplicates against existing applications) and listed; only rows
   marked *ready* are saved, as Pending applications. Approve them in Student Admission as usual.

A scanned paper form has no form fields, so it cannot be read automatically; it is flagged for typing in.

## Transfer Certificate (TC) and the TC register

Student Movement → **Transfer Certificate**:

* **Issue TC** – pick the class and the student → *Prepare TC*. The certificate is filled in from the records: name,
  parents, nationality / religion / community, DOB in figures and words, admission no and date, class at leaving,
  subjects studied, last exam and result, attendance this year up to the leaving date (plus the previous school's days
  for a mid-year joiner), and promotion: a student leaving **during the year** gets *"Not applicable – left during the
  academic year"* (promotion is decided at the annual exam); at year end *"Yes, to Class 5"*. Edit anything, then
  **Issue TC**: it gets the number `TC/2026-27/0001`, the student becomes *TC* and their login is closed.
* **Print** – A4 certificate with letterhead, logo, photo and signatures. The second print onwards is stamped
  **DUPLICATE**; the print count is kept.
* **Correct details** or **Cancel TC** (with a reason; it stays in the register as cancelled).
* **TC register** – TCs issued between two dates with totals (issued, left during the year, at year end, cancelled,
  by class). Export it with Excel / Word / PDF. Student Discontinuation's *Issue TC* button opens this screen.

## Joining in the middle of the year (previous school)

Example: a student studied Std III elsewhere till the half-yearly exam and joins after it.

1. **Application → Admission** into the class with the real **admission (joining) date**. Attendance lists show the
   student only from that date, and saving attendance for an earlier date is refused.
2. Admissions → **Previous School Records** → pick the student:
   * the previous school (name, board, medium, class, dates, their TC no / date) and the **attendance there this year**
     (working days / days present) – added to the year's attendance on the grade card and the TC, shown in the
     attendance report;
   * the **marks** of this class's exams written before the joining date, out of what the previous school's paper was
     (e.g. 42 / 50). The grade card scales them to this school's paper (42 / 50 → 84 / 100) and notes "previous school".
3. From the joining date on, attendance, mark entry and grade cards work as for every other student. Exams written
   before the joining date leave the student out of mark entry (they did not sit them).

Demo: `Seed-RecordsDemo.ps1` adds Kaviya M (joined Class 1 - A on 02/11/2026 from St. Mary's, Tiruppur, with her
attendance and Unit Test 1 / Quarterly marks there) and TCs for two students who left.

    powershell -ExecutionPolicy Bypass -File "D:\ERP School\database\Seed\Seed-RecordsDemo.ps1" -SchoolCode SCH00001

## Validation on every form

`src/components/validation.js` checks each field from its type and name before anything is sent: required fields
(marked `*`), length, whole numbers / limits, email, Indian mobile numbers (10 digits starting 6–9), person names,
codes, Aadhaar last 4, PIN code, dates (DD/MM/YYYY, no future joining date, date of birth by age: students 2–25,
staff 18–80) and pairs (From ≤ To, Start < End, Assigned ≤ Due, Pass ≤ Max marks, Min % ≤ Max %, days present ≤
working days). The message appears under the field (red) and in a pop-up, and the cursor jumps to the first problem.
Master screens also refuse duplicates (`unique: true` fields such as class, section, subject, room, period, grade)
and grade ranges that overlap. The procedures still validate again on save.

## Timetable: details & weekly hours

Timetable Planner → **Details & hours**: totals (teaching hours per week, periods filled, periods declared), a table
of each subject's declared periods per week (Class-Subject Allocation) against the periods / hours scheduled with a
status (*Matches / N short / N extra*), and every period with day, From – To time, hours, class, subject, teacher,
room and **student count** (the class, or for an elective split only the students who chose it). Grid cells show the
student count too.

## Student "My Profile"

Student / parent logins get **My Profile** (screen `MY_PROFILE`): photo, personal details, school details, parents
and guardian with tap-to-call numbers. Read-only; the office edits it in Student Records.

## Homework, grades, attendance analytics

* **Homework Management**: summary tiles (due today, past due, to check, upcoming, drafts, % handed in), status
  chips, class / subject filters and search, cards with due-date countdown and hand-in / checked progress (or the
  table view), and a two-column form with quick due-date buttons.
* **Grade Creation**: a 0–100 % colour bar of the scale (with gaps flagged) and a table of Grade · Grade point (out of
  10) · Mark range (min / max) · Academic details · Created by · Last updated. The grade card prints the same scale.
* **Student Attendance → Report**: below the table, analytics for the same dates: class average, best / lowest day,
  students below 75 %, on-duty days; day-by-day stacked bars; forenoon vs afternoon; student-wise bars against 75 %;
  and a student × day timeline (FN / AN halves).

## Student documents (TC, birth certificate, Aadhaar …)

* **Document Type Master** (`DOCUMENT_TYPE`, table `SchoolAcad.DocumentTypeMaster`): the documents collected. Ten
  are created for a new school: Birth Certificate and Aadhaar Card (required), Previous School TC, Previous Mark
  Sheet, Community, Income and Medical Certificates, Parent ID Proof, Address Proof, Other. Each one can be marked
  *required* and *ask for the document number*.
* **Student Documents** (`STUDENT_DOCUMENT`): pick a class-section to see every student × document (✓ verified,
  • uploaded, ! required but missing) with tiles for *all required received / required missing / waiting for
  verification*. **Upload / view** opens the student's checklist: one card per document with its own **Upload**,
  **View**, **Replace / edit**, **Verify** and **Remove**. The same checklist is at the bottom of Student Records, and
  the student sees their own (read-only) under My Profile → My documents.
* Files: PDF, JPG or PNG up to 5 MB (large phone photos are shrunk in the browser). They are stored outside the web
  root in `uploads/<SchoolCode>/documents/<StudentId>/` and only served through the API to signed-in users (a
  student only gets their own). Uploading again replaces the file and clears "verified". Table
  `SchoolAcad.StudentDocument` (one active row per student and type); procedures `FetchStudentDocuments`,
  `FetchStudentDocumentStatus`, `MergeStudentDocument`, `MergeStudentDocumentStatus`; API `/api/student-documents`.
  An Aadhaar number must be 12 digits; the issued date cannot be in the future.

## Elective mapping, lesson plans, test scheduling

* **Student Elective Subject Mapping**: one tab per elective group; a card per option subject with its count and share
  (click to show only those students); each student row has one-click subject buttons; tick several students to
  assign them together, or *Fill not chosen with …*; unsaved rows are highlighted and a save bar shows the changes
  with *Undo all*.
* **Lesson Plan**: status tiles (draft, waiting review, approved, completed, rejected, overdue), a **Board** view (one
  column per status, colour-coded subject cards) or the **List** table, a detail panel with the Draft → Submitted →
  Approved → Completed steps, and a sectioned form (topic · objectives · method with quick picks · dates with the
  number of days · periods).
* **Test Date Scheduling**: chips for each test (starts on the one running now or next), tiles for papers / upcoming
  / today / marks open · submitted · verified, a **Date-wise** exam timetable (papers per day with time, room,
  invigilator, marks, portions) and a **Class × date** grid. A class with two papers on one day is flagged. The form
  now also checks end time after start, pass ≤ max marks, and room / invigilator / class clashes before saving.

## Admissions, records, allotments, substitutes, marks

* **Student Application Form**: tiles for all / waiting / admitted / rejected, class chips with counts, and application
  cards (age, parent, mobile, previous school) or the table. Pending cards link straight to Student Admission.
* **Student Admission**: tiles, class chips, search, and cards with Admit / Reject. Admit opens a panel with the
  applicant on the left and the class-sections as cards with a strength bar and free seats (full ones disabled; the
  emptiest is preselected), then admission date, roll no and the optional login. Dates are checked before saving.
* **Student Records**: tiles (students, boys, girls, without photo), status chips (Active / Discontinued / TC …),
  photo cards or the table. The record opens with a photo header and tabs: Student · Parents / guardian · Contact ·
  Documents. A field with an error switches to its tab and the tab shows the error count; Save is enabled only after a
  change.
* **Teacher-Subject Allotment**: **By class** (each class-section with subject → teacher) or **By teacher** (each
  teacher's classes and subjects with a load bar, busiest first); current-year and inactive toggles.
* **Alternative Timetable**: previous / next day buttons, tiles, a chip per teacher teaching that day (the absent
  teacher), and the periods grouped by period. The substitute list shows *Free in this period* first and *Busy* after
  (a teacher replaced anywhere that day counts as absent); quick reasons (On leave, Sick leave, On duty …).
* **Mark Entry**: papers grouped by test (opens on a paper that can be entered now), a paper header with the
  Entering → Submitted → Verified steps, live tiles (entered, passed, below pass, absent, average, highest),
  filters, Present / Absent buttons, a marks box with a live % bar and Pass / Fail, Enter / ↓ to move to the next
  student, out-of-range marks flagged, and a save bar with Undo.
* **Re-Test Scheduling**: the same date-wise / class × date board as Test Date Scheduling, each card naming the
  original paper.

## Birthdays, usage time, bulk attendance

* **Birthday wishes** (admin dashboard): students (active, with a current class) and active staff whose birthday is
  today appear on a "Happy Birthday!" banner with balloons, confetti and sparkles — photo, class and roll or
  designation, and the age they turn. Birthdays in the next 7 days are listed below it. A 29 February birthday is
  shown on 28 February in other years. Procedure `SchoolAcad.FetchBirthdays`; part of `GET /api/dashboard`.
  The animation stops when the device asks for reduced motion.
* **Application Usage Time** (`USAGE_REPORT`, Administration → Users & Access): every signed-in page counts active
  time — the tab is visible and the user used the mouse / keyboard / screen in the last 5 minutes — in 15-second
  steps per screen, and sends it about once a minute (`POST /api/usage/beat`, at most 120 s per call; idle or hidden
  tabs are not counted). Table `HR.UserUsageDaily` (user × day × screen). The report shows total time, active users,
  averages, time per day, most used screens, and a ranking of users (time, days, average per day, last active) with
  Today / 7 days / 30 days or any range up to a year.
* **Bulk attendance** (Student Attendance → Mark attendance), besides *All present* and the column all P / all A:
  1. **Ticked students** — tick students in the list (top box = everyone), pick P / A / L / OD and whole day, FN or
     AN, optional remarks, *Apply*, then *Save attendance*.
  2. **By roll numbers** — type only the absentees (`3, 7, 12-15`); they get the chosen mark and, with "everyone
     else present", the rest are marked present. Unknown roll numbers are reported. Then *Save attendance*.
  3. **Several days** — for ticked students away for a few days (sports meet, medical leave): pick From / To (up to a
     month) and it is saved straight away for each school day; Sundays and calendar holidays are skipped, other
     students' marks are not touched, and Leave / On duty need a reason.
  The panel has a "How does it work?" guide.

## Birthdays for large schools (students and staff shown separately)

With 500 students and 50 staff a school has on average 1–2 student birthdays and 0–1 staff birthday a day, but
some dates (1 June, 1 January, common "official" birth dates) can bring 15–20 at once. The dashboard therefore:

* shows one **celebration header** with today's counts ("Today we celebrate 4 students and 1 staff member") and a
  **Copy wishes** button that puts a ready greeting on the clipboard (for WhatsApp, an announcement, the assembly);
* splits today's birthdays into two panels: **Students** (photo, name, *class*, *section*, roll, "7th birthday")
  and **Staff** (photo, name, *designation*, department), each sorted by class / section / roll;
* shows at most **6 cards per panel**; "View all" opens a side panel with search and grouping by class-section
  (students) or department (staff), and copies the wishes of just that group;
* lists **this week's** coming birthdays under Students / Staff tabs, grouped by day;
* when nobody has a birthday it collapses to one line ("No birthdays today · Next: … on …").

Sample (what the dashboard shows on 20 November):

| Panel | Name | Shown as |
|---|---|---|
| Students | Aarav R | Class 2 · Section A · Roll 1 · 7th birthday |
| Students | Meera S | Class 5 · Section B · Roll 12 · 10th birthday |
| Staff | Lakshmi Narayanan | BT Assistant · Tamil · 43rd birthday |
| Staff | Ravi Shankar | PG Assistant · Physics |

Only active students with a current class and active staff are included. The data comes from
`SchoolAcad.FetchBirthdays` (it also returns class, section and department) as part of `GET /api/dashboard`.

## AMC (Annual Maintenance Contract) access control

All AMC checks run on the server; the browser only shows the message the server sends.

| Days to expiry | What users see |
|---|---|
| more than 30 | nothing |
| 30 … 8 | staff: yellow **renewal reminder** banner (can be hidden for the day) |
| 7 … 0 | staff: red **renewal warning** banner ("only 5 days left"; cannot be hidden) |
| after the expiry date | every request is refused (403, `AMC_EXPIRED`), sign-in too; everyone sees the lock page "Your AMC has expired on 20/11/2027. Please contact the administrator to renew your AMC." |

* **Database** (central `SchoolErp_Central`): `Central.SchoolAmc` keeps every AMC period (licence no., purchase /
  start / expiry dates, payment status, invoice, amount, remarks, the signed licence, `IsCurrent`). Procedures
  `Central.FetchSchoolAmc`, `Central.MergeSchoolAmc`, `Central.MergeSchoolAmcClock`.
* **Signed licence**: access is decided only from a licence signed with the vendor's private key (ECDSA P-256).
  The API checks it with the public key built into the program (`Services/Amc.cs`), so changing the dates in the
  database or in appsettings does not extend access. A server clock moved back by more than two days is refused.
* **Backend**: `AmcService` works out the status (cached 10 minutes, 1 minute while blocked); `AmcMiddleware` refuses
  every API call of a blocked school; the sign-in endpoints check it too; `GET /api/amc/notice` gives staff the
  reminder / warning text. There is no screen or API to change an AMC.
* **Frontend**: `components/Amc.jsx` — `AmcBanner` (reminder / warning) and `AmcLock` (full-screen page shown
  whenever the server answers `AMC_EXPIRED`, with *Check again*).
* **Renewal** (vendor, after the payment is cleared) — the new expiry date applies within 10 minutes (an expired
  school within a minute), the warning disappears and access opens again:
  `SchoolErp.Api.exe amc issue --school SCH00001 --purchase 2026-11-20 --start 2027-11-21 --expiry 2028-11-20 --key amc-private.pem --invoice INV-102 --amount 15000`
  A renewal whose payment is not cleared can be recorded with `amc pending …` (no effect on access);
  `amc status --school SCH00001` lists the history. Details: deploy/DEPLOY.md → "AMC".
* Demo school SCH00001 has the AMC 20/11/2026 – 20/11/2027.

### Centralized AMC console (Super Admin, all schools)

* **Who**: vendor Super Admins in `Central.SuperAdmin` (not school users). Separate sign-in page
  `/amc-console`, separate token audience (`SchoolErp.Console`): a school login's token is refused by the console
  API and a Super Admin token is refused by every school screen. 5 wrong passwords lock the account 15 minutes;
  every sign-in, AMC change and payment confirmation is written to `Central.AmcAudit` (shown on "Activity log").
* **Where**: only on the vendor's console server. `Vendor:ConsoleEnabled = true` turns it on (off by default, so on
  every school server `/api/vendor/*` and `/amc-console` answer 404); `Vendor:AllowedIps` can restrict it to office
  IPs; `Vendor:AmcPrivateKeyPath` points to the signing key (without it the console can only record pending
  renewals). The page is built only by `npm run build:console`; the normal `npm run build` (school servers) does not
  contain it or any reference to the console API.
* **Screen**: tiles (all schools, active, renewal due ≤ 30 days, expiring ≤ 7 days, blocked, payment pending), search,
  and one row per school — AMC start / expiry, a period bar with days left, status, payment — with **Renew / Add AMC**
  (start defaults to the day after the current expiry, expiry one year later; preview of when the school sees the
  reminder, warning and block), **Confirm payment** for a pending renewal, **Remove pending**, and **History**.
* **Example** — each school keeps its own dates and status:

  | School | AMC start | AMC expiry | On 20/11/2027 |
  |---|---|---|---|
  | ABC School | 20-11-2026 | 20-11-2027 | warning ("expires today"), still working |
  | XYZ School | 15-12-2026 | 15-12-2027 | reminder (25 days left) |
  | PQR School | 01-01-2027 | 01-01-2028 | active, nothing shown |

  On 21/11/2027 only ABC School is blocked; XYZ and PQR keep working. When ABC's renewal is saved with *Payment
  confirmed* (or its pending renewal is confirmed), ABC's access opens again at once on the console server's API
  (other servers within 10 minutes, a blocked one within a minute).
* **Sign-in flow (school users)**: School Code → `Central.SchoolMaster` (which school and which database) →
  username / password checked in that school's database → only then that school's AMC (`Central.SchoolAmc`, signed
  licence) → token. Expired: 403 `AMC_EXPIRED` with the message, no token. After sign-in every API call is checked
  again (`AmcMiddleware`), so a school that expires during the day is stopped at its next click.
* **Billing, invoices and payments (v2)** — per school, in the console (**Manage**):
  1. **AMC period** (new or renewal): start / expiry date, AMC amount, GST rate, tax type — **CGST + SGST** when the
     school's state code is the seller's, **IGST** otherwise (suggested automatically). CGST, SGST, IGST and the total
     are calculated (on screen and again in `Central.MergeAmcRecord`), never typed. Overlaps with the period in force
     or an open renewal are refused. Saved as *Draft*; access does not change.
  2. **Generate invoice** → number `AMC/2026-27/0001` (prefix / financial year / sequence), due date from the payment
     terms; the seller and buyer details are frozen with the invoice. **View / Download PDF**, **Share** (the
     device's share sheet with the PDF, or download + Email / WhatsApp with the text). Dates and amounts are locked
     while an invoice is issued; *Cancel* keeps the number as cancelled in the invoice history.
  3. **Upload document** — payment receipt, invoice copy, purchase order (PDF / JPG / PNG ≤ 5 MB, kept in
     `uploads/_vendor/amc/<school>/`). A receipt moves the period to *Payment Received* — **access still unchanged**.
  4. **Verify payment** (date, mode, UTR / cheque reference, amount received; warns when no receipt is uploaded or
     the amount is short) → licence signed, *Paid + Confirmed*, the school's access opens or extends at once.
  Renewal status: Draft → Invoiced → Payment Received → Confirmed (or Cancelled with a reason). Payment status:
  Pending → Received → Paid.
* **School details**: school name, billing name, address, GSTIN (checked; must start with the state code), state,
  state code, contact person, email, mobile. **Invoice settings**: your company, address, GSTIN, PAN, state code, bank,
  IFSC, UPI, invoice prefix, default GST rate, SAC code, default AMC amount, payment terms, notes — an invoice cannot be
  generated until the company name is filled in.
* **Reports** (CSV export): pending payments (with days overdue), overdue invoices + blocked schools, renewals due in
  90 days (with renewal progress), collections for a date range (AMC, CGST, SGST, IGST, total, received), renewal
  history. **Invoices** tab: every invoice of every school with status filters. **Activity log**: every action.
* Tables `Central.VendorProfile`, `Central.SchoolBilling`, `Central.AmcInvoice`, `Central.AmcDocument` and new columns on
  `Central.SchoolAmc`; procedures `MergeAmcRecord`, `MergeAmcInvoice`, `MergeAmcDocument`, `MergeAmcVerifyPayment`,
  `MergeAmcCancel`, `MergeSchoolDetails`, `MergeVendorProfile` and their Fetch procedures. Page files in
  `frontend/src/amcconsole/` (`invoicePdf.js` makes the PDF).
* **Super Admin accounts**: `SchoolErp.Api.exe amc admin-add --user superadmin --name "Vendor Admin" --password <10+ chars>`
  (same command resets a password). The local development account is in `vendor-only/dev-superadmin.txt`.
* Procedures: `Central.FetchAmcOverview`, `Central.MergeSchoolAmc`, `Central.MergeSchoolAmcPayment`,
  `Central.FetchSuperAdminForLogin`, `Central.MergeSuperAdminLogin`, `Central.MergeSuperAdmin`, `Central.MergeAmcAudit`,
  `Central.FetchAmcAudit`. API: `Controllers/VendorControllers.cs`. Page: `frontend/amc-console.html`, `src/amcconsole/`.

## Suggestions, roll numbers, reports, alumni, staff leave & attendance, ID cards, joining letters

All tables are in `database/School/02_Tables.sql` (sections R–W), procedures in `03_FetchProcedures.sql` /
`04_MergeProcedures.sql`, default leave types and templates in `MergeDefaultMasters` (`05_SecurityProcedures.sql`).
API: `Controllers/StaffAndStudentModules.cs`; master screens go through `/api/data/{SCREEN}`.

| Screen (code) | Where | What it does |
|---|---|---|
| **User Suggestions** (`SUGGESTION`) | Administration | Anyone suggests (category, screen, priority). The author can **update / delete** while it is Open; the admin can update any (status, response) and delete any. Every update stamps `ModifiedUserId / ModifiedDateTime`, every delete is a soft delete stamping `DeletedUserId / DeletedDateTime`, and both write a row to `SchoolAcad.UserSuggestionAudit` with the old and new values (JSON). "History" shows the old → new changes; the admin can show deleted suggestions. |
| **Roll Number Generation** (`ROLL_NUMBER`) | Student Records | Generate a section's roll numbers in an order (name, admission no, admission date, girls / boys first, or keep and number the rest) from a start number — preview first — or type them. Unique per section (1–999), saved with who / when (`SchoolAcad.MergeRollNumbers`). Student Admission suggests the section's next free roll number. |
| Monthly register | Student Attendance → Monthly register | Student × day grid for a month: P, AB, H (holiday), OD, L, and P/AB when FN and AN differ (½ day). Total days in the month, working days (days marked, holidays excluded), present days (P and OD, ½ per session) and %. Print (A4 landscape) and CSV. `GET /api/reports/attendance-month/{csa}?year&month`. |
| Promotion summary | Class Promotion | Academic year, eligible, promoted, failed / detained, not decided, success % (promoted ÷ decided) and the same per class-section (`SchoolAcad.FetchPromotionStats`). |
| Elective Subject Allocation | Subjects | Redesigned: group cards, option-subject cards with the number of students who chose each, side-panel form, confirmation before stopping an option. |
| **Alumni Details** (`ALUMNI`) | Student Movement | Pick a student (name, roll, admission no and last class are filled in) or type the name for old batches; college, course, higher education, skills, email, mobile, LinkedIn / Instagram / Facebook / other links, achievements, current employment. Shown as cards. |
| **Leave Request** (`LEAVE`) | Leave | Staff login: balance tiles (total, taken, remaining, unpaid) and one card per type (CL 12, ML 10, PL 15, LOP unlimited by default), apply (full day / FN / AN), cancel. Sundays and school holidays are not counted; overlapping requests and requests beyond the balance are refused. |
| **Leave Approval** (`LEAVE_APPROVAL`) | Leave | Principal / Admin: pending queue, approve (balance re-checked) or reject (reason required), the staff member's balance on hand. Nobody decides their own leave. **Leave Types** (`LEAVE_TYPE`) sets the days per year. |
| **Staff Attendance** (`STAFF_ATTENDANCE`) | Staff Attendance | Every staff login: Check in / Check out (server time), today's late / early minutes and hours, and a month calendar. Office (Edit right): daily register (check-in / out, status, remarks; "mark the rest present"), monthly report (present days, hours, late and early counts; print / CSV) and **Timings** (start / end, grace minutes, minutes for full / half day). Approved leave shows automatically. |
| **Staff Profile** (`STAFF_PROFILE`) | Staff | Details, dashboard (subjects, classes, weekly teaching hours from the timetable, years of service, last login), classes & subjects, documents (resume, joining letter, certificates, ID proof — PDF / JPG / PNG ≤ 5 MB), previous institutions, leave balance and this month's attendance. Bank, PAN, salary, address and social links in a side panel (bank and PAN shown masked). Teachers see only their own profile. |
| **Joining Letter Templates** (`LETTER_TEMPLATE`) | Staff | Subject, letter text with placeholders (`{{StaffName}}`, `{{Designation}}`, `{{Department}}`, `{{DateOfJoining}}`, `{{MonthlySalary}}`, `{{PayScale}}`, `{{ProbationMonths}}`, `{{ReportingTo}}` …), `**bold**`, terms (one per line), signatory. In Staff Profile → **Joining letter**: pick the template, date, reference, salary, probation; preview, **Download PDF** (school letterhead with logo) or **Save to documents**. |
| **Student ID Cards** (`ID_CARD`) | Student Records | Templates (portrait / landscape, colours, title, details to print, validity, signature label, back side text) with a live preview; then tick the students of a class and **Generate PDF**: CR80 cards (85.6 × 54 mm) on A4 with cut marks, photos cropped to fit (initials when there is none), the back side on the next page mirrored for double-sided printing. |

## Class / section delete, user-wise screens, student leave, birthday wish

* **Delete a class, section or class-section** (Delete right; Class, Section, Class-Section Allotment → Delete). The panel
  lists what is linked (`SchoolAcad.FetchDeleteImpact`). *Block*: marks, homework, assignments, TCs, lesson plans,
  applications, past-year enrolments … → make it inactive instead. *Move*: current students, their attendance and history
  go to another section of the same year (logins keep working; roll numbers are cleared). *Remove*: teacher allotments,
  timetable, substitutions, test dates without marks, announcements. `SchoolAcad.MergeDeleteClassSection` does it in one
  transaction and writes the rows, reason, user ID, date and time to `SchoolAcad.DeletedRecordLog` ("Deleted records").
* **User-wise screens** (Screen Rights → By staff member): a staff login follows its role, or "Assigned screens only"
  (`HR.Users.HasCustomRights`, `HR.UserScreenRights`). The menu and every API call use it (`HR.FetchUserMenu`,
  `HR.FetchScreenRight @UserId`). Dashboard always stays; Admin / Student logins and your own login cannot be changed.
  A screen added in a later version must be assigned to such logins.
* **Student Leave** (`STUDENT_LEAVE`): the student applies with up to 3 documents (PDF / JPG / PNG, 5 MB). Only the class
  teacher of the student's current class-section sees the request and documents and decides; subject teachers see nothing, the
  admin can look but not decide. A class without a class teacher cannot apply. Approval does not mark attendance.
* **Birthday wish**: on the birthday the student / staff member gets a pop-up (once that day) and a dashboard banner
  (`GET /api/dashboard/my-birthday`).
* **Sample alumni**: `database/Seed/Seed-AlumniDemo.sql` (names start with "Sample -"; removal command in the file).
* Staff Profile: bank account and PAN are masked by the API for logins without the Edit right.

## Internal / external marks, mark entry help, class teachers, roles, passwords, guides

* **Internal / External Marks** (`MARK_SCHEME`): per year and subject, for all classes or one class (its own wins). Copied to
  a paper (`TestSchedule.InternalMax / ExternalMax`) when the paper's max marks equal the total and no marks are entered
  (`SchoolAcad.MergeApplyMarkScheme`); papers with marks never change. Mark Entry then has two boxes, the server works out
  the total (`StudentMark.InternalMarks / ExternalMarks / MarksObtained`); one part alone is saved but not complete. A re-test
  follows its original paper and offers its internal marks. Pass marks are checked on the total. Grade card shows both parts.
* **Mark Entry steps** (i button, "Show the steps"): `GET /api/marks/{id}/checks` and `/api/marks/readiness`.
* **Class Teacher Assignment** (`CLASS_TEACHER`): every class-section of a year; history in `SchoolAcad.ClassTeacherHistory`.
* **Staff Roles** (`STAFF_ROLE`): role per login; "Add standard roles" adds Principal, Vice Principal, Office Staff when missing.
  Class teacher and subject teacher are duties, not roles. Only an Admin gives / removes Admin or changes an Admin login.
* **Staff Password Management** (`STAFF_PASSWORD`): set or generate (shown once); log in `HR.PasswordResetLog`. A reset or role
  change ends open sign-ins (`HR.Users.MinLoginId`, `SessionMiddleware`); `MustChangePassword` forces a new one. Everyone
  (not students) has Change password in the top bar.
* **Information button** (i, top bar): `src/guides.js` + `components/ScreenGuide.jsx`; add an entry for every new screen.
* **Staff Attendance**: daily register as cards (P / HD / A / OD / L), only changed staff are saved; monthly Summary / Day-wise.

## Certificates, icons, Class 11 example, simple staff register

* **Certificates** (`CERTIFICATE`, Student Records): bonafide / conduct / study, numbered register (`SchoolAcad.CertificateIssue`), PDF
  on the letterhead, cancel with a reason. API `Controllers/SchoolServicesControllers.cs`.
* **Student leave → attendance**: an approved leave is offered as L in Student Attendance on days not marked yet.
* **Internal / External Marks**: "Example: Class 11 / 12" fills the sample split; a class shows only its own subjects.
* **Mark Entry**: the reason and the fix show only when something blocks entry; the steps open from the i button.
* **Icons**: `src/icons.js` (screens, folders, and `iconFor(name)` for rooms, subjects, periods, breaks); add each new screen.
* **Not wanted in this application**: fees, library, visitor register, transport.

## One look across the app

* **Every master screen** (Academic Year, Class, Section, Subject, Room, Period, Test, Assignment, Circular, Event,
  Document Type …, all built on `MasterPage`): Total / Active / Inactive tiles that filter, **Cards** or **Table**
  view (remembered per screen in the browser), and the add / edit form in a **side panel** (`components/Drawer.jsx`)
  with the Yes/No options grouped, "last updated" details, Esc / Cancel to close, and a prompt only when something
  was changed. Save errors appear as a pop-up over the panel.
* **Users**: role tiles, user cards (role colour, last login), side-panel form with checks (username, email,
  mobile, password length).
* **Staff Details**: Teaching / Non-teaching / login / photo tiles, Active–Relieved chips, photo cards or table, and
  the full record in a wide side panel.
* **Class Promotion / Demotion / Discontinuation**: numbered steps (from → to → date → reason with quick reasons),
  student list with tick boxes and a save bar ("Promote 12 students"), a confirmation, History on demand, and the
  discontinue / TC / rejoin form in a side panel.
* **Mark Verification**: status chips, the paper header with its steps, result tiles, a verify panel (remarks are
  required to return; a warning when marks are missing) and % bars per student.
* **Homework Submission** (staff): homework header with a hand-in ring, tiles that filter (to check, checked, not
  handed in), To check / Checked / Not submitted buttons per student, "mark all handed-in as checked", save bar.
* **Screen Rights**: role pills, one card per module with switches, column switches and Full / View only / None
  presets, screen search, and a save bar with Undo.

## Production build

```bash
npm --prefix frontend run build
```

This writes the React app into `backend/SchoolErp.Api/wwwroot`, and the API serves both. Publish with
`dotnet publish backend/SchoolErp.Api -c Release` (the `database` scripts are copied into the output's `Database` folder).

**Hosting on a school PC / server (free, with Cloudflare Tunnel): see [deploy/DEPLOY.md](deploy/DEPLOY.md).**
`deploy\Publish.ps1` builds a ready-to-install zip; `Install-Server.ps1` installs it as the Windows service
"School ERP" with its own `appsettings.Production.json` (random `Jwt:Key`; outside Development the API refuses to start
with the sample key), SQL access and a nightly backup (`Backup-SchoolErp.ps1`). Behind the tunnel / IIS the API takes
the client IP from `X-Forwarded-For` (local proxies only), sends basic security headers, and caches `/assets/*` for a
year while `index.html` is always re-checked.

## Adding the next screen (example: Facility Management)

1. **Table**: in `database/School/02_Tables.sql`, in the same `IF OBJECT_ID … IS NULL CREATE TABLE` style (Facility already exists).
2. **Procedures**: `SchoolAcad.FetchFacilityMaster` exists; add `SchoolAcad.MergeFacilityMaster` to
   `database/School/04_MergeProcedures.sql` (`@EditId`, fields, `@CreatedUserId`, `@LoginId`, `@Result`, `RETURN 1` on errors).
3. **API**: one line in `MasterRegistry` (`Controllers/DataController.cs`):
   ```csharp
   ["FACILITY"] = new("SchoolAcad.FetchFacilityMaster", "SchoolAcad.MergeFacilityMaster", "FacilityId", AllRows),
   ```
   Parameters are matched by name, so nothing else is needed. Complex screens get their own controller.
4. **Screen**: add its fields to `masterConfigs` in `frontend/src/screens.jsx` (field names = column names in
   camelCase).
5. Set `Implemented: true` for the screen in `Data/ScreenCatalog.cs`, then restart the API.

To change an existing table, add an `IF COL_LENGTH(N'SchoolAcad.X', N'NewColumn') IS NULL ALTER TABLE …` block to
`database/School/02_Tables.sql` so existing schools get it on the next start.

## Project layout

```
backend/SchoolErp.Api
  Controllers/   Auth + Registration · Data (masters + lookups) · Admin (users, rights, staff, dashboard)
                 · Timetable (planner, alternative, attendance) · Student (admission, records)
  Data/          ProcDb (Dapper: Fetch / Merge, parameter binding) · SchemaRunner (runs the scripts) · ScreenCatalog
  Security/      ScreenRights (rights check, [ScreenRight] attribute)
  Services/      SchoolDirectory + TenantMiddleware · SchoolProvisioningService · TokenService · PasswordHasher
database/        the only copy of the SQL; the API build copies it to bin\…\Database\
  Central/       01_Central.sql
  School/        01_Schemas · 02_Tables · 03_FetchProcedures · 04_MergeProcedures · 05_SecurityProcedures · 06_Migrate…
  Maintenance/   Drop_Version1_dbo_Objects.sql (optional clean-up, run by hand)
frontend/src
  auth.jsx       session, login, rights
  screens.jsx    screen code → page; master screen field lists
  components/    MasterPage (generic grid + form over /api/data/{screen})
  pages/         Login, Register, Layout, Dashboard, Timetable, AltTimetable, Attendance, Admission,
                 StudentRecords, Staff, Users, ScreenRights …
```


## API gateway, API Monitor and IP Control

| Part | Where |
|---|---|
| Gateway (YARP) | `backend/SchoolErp.Gateway` |
| IP rules used by gateway and API | `backend/Shared/IpRules.cs` |
| Monitoring database `SchoolErp_Monitor` | `database/Monitor/01_Monitor.sql` (created when the API starts and `ConnectionStrings:MonitorDb` is set) |
| School screens | Administration > Security & Monitoring > **API Monitor**, **IP Control** |
| Every school | vendor console > **API monitor**, **IP control** |
| Server install | `deploy/Install-Gateway.ps1`, see `deploy/DEPLOY.md` |

**Monitor:** total, processing now, successful, failed (4xx), server errors (5xx), blocked, cancelled, average time; requests per
minute; latest 100 (every 4 seconds); history with filters (50 a page, export up to 50,000); IP addresses; slow requests.
Details are kept 30 days, totals 1 year (`Gateway:KeepDetailDays`, `KeepTotalDays`). Passwords, tokens, query strings and
form data are never stored. If the monitoring database stops, the application goes on: totals wait, details are counted as skipped.

**IP control order:** block list -> emergency unlock file -> console (approved addresses) -> Admin logins and admin screens
(approved addresses of that school) -> allowed. Modes Off / Test / Enforce; Test is the default and refuses nobody. Enforce is
refused unless your own address is approved. The API checks the school's rules again at sign-in. After a rule changes the gateway
follows within about 5 seconds. If the database is down, the last rules stay in force (local copy).

**Run on the development PC:** start the API (Visual Studio, port 5041) and `npm run dev` as usual; `npm run dev` starts the gateway on 5042 and sends the
screens through it. Build the gateway once (`dotnet build backend\SchoolErp.Gateway`). If it is not built, screens go straight to the API and nothing is recorded.

**Limits:** in-memory counters and rules belong to one gateway process; the gateway holds the same sign-in key as the API, so
protect its settings file equally. Mobile and home addresses change and are shared: block with an end date.

### Role rules, unauthorized access, access log, account lock

* **Roles** (IP Control): each role except Admin is *Anywhere* (default), *Test* or *Approved only*. Approve addresses for a role, for all roles
  except Admin, or for one user. Admin keeps its own mode. A role rule is checked at sign-in and on every request of the session.
* **Unauthorized access** (IP Control tab; vendor console for every school): refused or would-be-refused addresses with first / last attempt,
  user, what was tried, and Approve / Block. Refused pages are recorded too (60 details a minute per address; totals count all).
* **Access Log**: `HR.AccessLog` keeps every sign-in attempt for a year. A name that does not exist is never stored, only a keyed hash for counting.
* **Account lock**: 5 wrong attempts in 15 minutes from one address, or in all from addresses not used by the account in 30 days. Opens after
  15 minutes, by Unlock in Access Log (Edit right), or by a password reset. Attempts are counted before the password is checked.
* Files: `database/Monitor/02_RoleRules.sql`, `database/School/07_AccessLog.sql`, `backend/Shared/IpRules.cs`.

### One-time codes (OTP)

* Authenticator app (TOTP, RFC 6238): 6 digits, 30 seconds, each code works once. The shield button at the top sets it up (QR code or key); 10 recovery codes are shown once.
* Sign-in: the password gives only a 5-minute ticket (`/api/auth/otp`); the session starts after the code. Turning OTP on ends every other session of that login.
* **OTP Security** screen: Off / Optional / Required per role (default Optional for Admin and Principal), reset for a lost phone, history. Changes need the caller's password and code.
* Wrong codes count towards the account lock and appear in Access Log.
* The secret is stored encrypted (AES-GCM, bound to school and user) with a key made from `Otp:Key`, or `Jwt:Key` when that is empty. **Changing that key makes every OTP unreadable: reset them all first.**
* Nobody left who can reset? On the server, in the application folder: `$env:ASPNETCORE_ENVIRONMENT='Production'; .\SchoolErp.Api.exe otp-reset SCH00001 admin`
* An older copy of the API on the same databases does not ask for codes: never leave one running.
* Files: `database/School/08_Otp.sql`, `Services/OtpService.cs`, `Controllers/OtpControllers.cs`, `frontend/src/components/Otp.jsx`, `qr.js`.

### Delete on master screens

Delete (with a reason, and "Deleted records") on Subject Type, Subject, Class-Subject Allocation, Room Type, Room, Facility, Room-Facility Mapping, Period, Homework,
Grade, Test, Circular, Announcement and Event, for logins with Delete right (Screen Rights). Only a record nothing else uses is deleted; otherwise the panel lists what is linked
(every foreign key is checked, plus class-subject use, marks in a grade's range and handed-in homework). Teachers delete only their own homework.
The deleted row, reason, user and time stay in `SchoolAcad.DeletedRecordLog`; a deleted circular's number is not used again.
Files: `database/School/09_RecordDelete.sql`, `RecordDeleteController`, `components/ClassDelete.jsx`.

### Forgot password (e-mail code)

* Login page → **Forgot password?** → School Code + registered e-mail → 6-digit code by e-mail → new password twice.
* For every staff login, Admin included; students sign in with the date of birth. The e-mail must belong to exactly one active login of that school.
* The first step always gives the same answer, so nobody can learn which e-mails are registered. Code: works once, 10 minutes, 5 tries, at most 3 an hour; stored only as a hash.
* If OTP (authenticator) is on for the login, its code is asked too. IP Control applies. Wrong codes count towards the account lock.
* After the change: every session of the login ends, an alert e-mail is sent, and Access Log shows ResetSent / ResetVerified / ResetDone.

**Gmail set-up**
1. Gmail account → Manage your Google Account → Security → turn on 2-Step Verification.
2. Security → App passwords → create one named "School ERP" → copy the 16 letters.
3. Development PC: fill `backend/SchoolErp.Api/appsettings.Email.local.json` (UserName = the Gmail address, Password = the app password, FromAddress = the same address). This file is ignored by Git and never packed for a server.
4. School server: add the same `"Email"` section to `C:\SchoolERP\app\appsettings.Production.json`, then restart the service.
5. Without these settings the screen says that e-mail is not set up.

### Ask AI (assistant)

Staff ask questions about the school in plain words, e.g. "Show today's timetable for Suresh" or "How many students are present in Class 1 today?". Screen **Administration → Ask AI**, and the **✨ Ask AI** button in the top bar opens it as a side panel on any screen.

* **How it works:** the API sends the question to Claude (Anthropic) with 14 read-only lookups (`Services/Assistant/AssistantTools.cs`): find staff, find class-section, staff timetable (with substitutions), class timetable, class attendance, absent students, school attendance, class strength, staff on leave, staff attendance, homework, events, test schedule, birthdays. Claude picks the lookups, the API runs them with the asker's own login, and Claude writes the answer.
* **Read only:** no lookup can add, change or delete anything. Each one checks the asker's Screen Rights first; a teacher sees only their own classes and homework, as on the screens.
* **What is never sent to the AI:** date of birth (and age), phone, address, Aadhaar, photos, documents, marks, leave reasons, attendance remarks. Records are treated as data, never as instructions.
* **Who can use it:** Admin by default. Give the Principal (or another staff role) **View** on *Ask AI* in Screen Rights. Students cannot use it.
* **Limits:** 30 questions an hour per login and 2,000,000 tokens a month per school (settings below). Every question is logged in `HR.AssistantLog` (who, question, lookups used, tokens, time, result; not the answer), kept for one year; the administrator sees it on the Ask AI screen.

**Set-up**
1. Create an API key at console.anthropic.com (Settings → API keys) and add credit to the account.
2. Development PC: put the key in `backend/SchoolErp.Api/appsettings.Assistant.local.json` as `"Assistant": { "ApiKey": "..." }`. This file is ignored by Git and never packed for a server.
3. School server: add `"Assistant": { "ApiKey": "..." }` to `C:\SchoolERP\app\appsettings.Production.json` (or set the `ANTHROPIC_API_KEY` environment variable), then restart the service. Never put the key in `appsettings.json`.
4. Without a key the screen says Ask AI is not set up. The server needs outgoing internet access to `api.anthropic.com` (port 443).

**Settings** (section `"Assistant"` in `appsettings.json`, override in `appsettings.Production.json`):

| Setting | Default | Meaning |
|---|---|---|
| `Enabled` | `true` | `false` switches Ask AI off for every school on the server |
| `Model` | `claude-opus-5-5` | `claude-sonnet-5-5` or `claude-haiku-5-5` cost less per question |
| `MaxTokens` | `4000` | longest answer |
| `Effort` | (model default) | `low` / `medium` / `high`: less effort is faster and cheaper |
| `QuestionsPerHour` | `30` | per login |
| `MonthlyLimitTokens` | `2000000` | per school; `0` = no limit |
| `BaseUrl` | Anthropic | only for a company proxy in front of the Claude API |

### Hostel Management (phase 1)

Fifth module in the menu. Phase 1: **Hostel Dashboard, Hostel Master, Hostel Room Types, Hostel Rooms, Student Room Allocation, Hostel Students, Bed Availability.**
Code: `database/School/12_Hostel.sql` (schema `Hostel`), `Controllers/HostelControllers.cs`, `frontend/src/pages/Hostel.jsx`; the three masters are in `screens.jsx` and go through `/api/data` like other masters.

* **Rooms and beds:** a room's capacity creates its beds (Bed 1, Bed 2 …). "Occupied" shows by itself when every bed is taken; *Maintenance* stops new allocations.
* **Allocation:** pick the student (name / admission no.); class, roll no. and admission no. come from Student Records. Only free beds in hostels of the student's type are offered (Male → Boys, Female → Girls). Vacate and Transfer keep every stay in the history; Transfer closes the old bed and opens the new one in one step.
* **Rules (in the procedures, so no screen can skip them):** one active bed per student and one student per bed (also unique indexes), no allocation into a room under maintenance or an inactive room / hostel, room beds never more than the hostel capacity, no capacity below an occupied bed, hostel type and active flag cannot change while students stay, dates: check-out / transfer not before check-in, at most 30 days ahead.
* **Hostel Students** lists only students with a current allocation; day scholars and vacated students are not shown.
* **Rights:** Admin by default. Create a *Hostel Admin* (and later *Warden*) role in Staff Roles and give it rights on the Hostel screens in Screen Rights. Teachers and students have no hostel rights by default.
* **Delete:** not on the hostel masters in phase 1; untick *Active* instead (refused while students stay).
* **Next phases:** 2 — wardens, warden attendance / leave / approval, substitute warden, duty roster, shifts. 3 — maintenance requests, hostel visitor log, hostel attendance, student hostel leave and check-in / out, reports.

### Hostel Management (phase 2): wardens and hostel staff

Screens (menu folder *Wardens & Staff*): **Wardens & Hostel Staff, Warden Shifts, Warden Duty Roster, Hostel Staff Attendance, Warden Leave Request, Warden Leave Approval.**
Code: `database/School/13_HostelStaff.sql`, `Controllers/HostelStaffControllers.cs` (`/api/hostel-staff`), `frontend/src/pages/HostelStaff.jsx`; shifts and wardens are master screens in `screens.jsx`.

* **Wardens & Hostel Staff:** pick the person from Staff Details (employee ID, name and phone come from there). Role: Warden / Assistant Warden / Hostel Staff; hostel, block / floor, shift, contact (empty = mobile in Staff Details), experience. A person is in the list once. "On leave today" and today's substitute are shown.
* **Shifts:** Morning 06:00–14:00, Evening 14:00–22:00, Night 22:00–06:00 are created at set-up and can be changed. An end time before the start time ends the next morning.
* **Attendance:** daily register (Present / Half Day / Absent / Leave / On Duty, check-in / out, remarks); "Mark the rest present" uses the shift start time; people on approved leave start as Leave. No future dates, at most 60 days back; check-out before check-in only for night shifts. Month summary per person.
* **Leave:** the warden (login linked to their staff record, View + Add on *Warden Leave Request*) applies and can cancel while pending. **Only the Hostel Admin** decides: give *Warden Leave Approval* only to that role. Nobody decides on their own leave; a rejection needs a reason; no overlapping requests; at most 60 days.
* **Substitute warden:** chosen when approving or later; only active wardens / assistant wardens who are not on leave on those days are offered (same hostel first). A person who is standing in for someone cannot get leave on those days.
* **Duty roster:** per date, who is on duty in which hostel and shift (block / floor, notes). "Fill from staff list" and "Copy previous day" to start. Refused: a person on approved leave that day (the screen offers their substitute), the same person twice in a shift, dates outside 30 days back – 90 days ahead.

### Hostel Management (phase 3): daily operations, reports, new dashboard

Screens: folder *Daily Operations* — **Hostel Student Attendance, Student Hostel Leave, Hostel Check-in / Check-out, Hostel Visitor Log, Hostel Maintenance Requests**; and **Hostel Reports**.
Code: `database/School/14_HostelOps.sql`, `Controllers/HostelOpsControllers.cs` (`/api/hostel-ops`), `frontend/src/pages/HostelOps.jsx`; dashboard drawings in `frontend/src/components/HostelArt.jsx`.

* **Maintenance requests:** a hostel student raises a request for *their own* room (category: water tap, room light, fan, bathroom, water supply, electrical, door lock, furniture, other; description; optional JPG / PNG photo up to 3 MB). The office can also raise one for a student's room. The office assigns a person from Wardens & Hostel Staff and moves it Pending → In Progress → Completed, or Rejected (reason needed). Completed / Rejected are final. Students see only their own requests (default Student rights: full on this screen; the API limits them to their own).
* **Visitor log:** check-in (visitor, relationship, student — must stay in a hostel now — contact, purpose, ID proof type + number, optional JPG / PNG / PDF file), check-out. **Only the last 4 characters of the ID number are stored** (shown as XXXX1234). Photos and ID files are kept outside the website folder and served only to signed-in users with rights.
* **Hostel student attendance:** daily roll call (Present / Absent / Leave / Out) of the students whose stay covers the date; students on approved hostel leave start as Leave, students out at the gate as Out.
* **Student hostel leave:** students apply for themselves, or the office applies for them; approve / reject (reason) by the warden or Hostel Admin; no overlaps; at most 30 days.
* **Check-in / check-out (gate):** a student goes out (Leave needs an approved leave; Outing / Hospital / Home / Other with an expected return) and comes back; one open exit per student; *Overdue* when past the expected return.
* **Reports:** room occupancy, student allocation, visitor log, staff attendance, maintenance, check-in / check-out, student leave — filters and Excel / PDF export.
* **Hostel Dashboard:** occupancy ring, tiles with icons, one card per hostel with a **building drawing** (one storey per floor, one window per room: occupied / partly / free / maintenance hatch), **Boys' / Girls' badge** (person + ♂ / ♀ sign and the word), occupancy bar with legend, warden, today's duty, visitors inside, open maintenance, students out, roll call; and **floor plans** per block and floor (rooms with their beds). All drawn in SVG (no image files).
* **Sample data (demo school SCH00001):** 3 hostels (Boys A, Girls A, Boys B), 4 room types, 17 rooms, 24 students in hostels, 4 wardens / staff with shifts, attendance, leave and duty rosters, 8 maintenance requests, 5 visitors, 6 student leave requests, gate records and today's roll call.

### Hostel Management: UI refresh, Delete, Warden Admin accounts

* **Delete** on Hostel Master, Hostel Room Types, Hostel Rooms, Warden Shifts and Wardens & Hostel Staff (`/api/hostel-delete`, `database/School/15_HostelAdmin.sql`). Only records nothing uses can be deleted (a room's empty beds go with it); anything with stays, visitors, requests, attendance, leave or duty history is refused — make it inactive instead. Every delete is in *Deleted records* (same log as the other masters), with who, when and why.
* **Warden Admin Accounts** (Wardens & Staff folder, school Admin only): create a login for a staff member (username + generated password shown once, changed at first sign-in), or turn an existing staff login into a Warden Admin; new password; activate / deactivate. The *Warden Admin* role is created automatically with full rights on every Hostel screen (including Warden Leave Approval) and View on the Dashboard — but not on Warden Admin Accounts, so Warden Admins cannot create more. Admin logins are never changed here.
* **New look:** illustrated banners; Hostel Master as cards (building drawing with the real rooms, Boys / Girls badge, figures, facilities); Warden Shifts as cards with sunrise / sun / evening / moon pictures; Student Room Allocation as cards (student photo from Student Records or initials, ♂ / ♀ icon, Block / Floor picture, room / bed / type, check-in with a clock icon and days stayed; Table view kept); Hostel Student Attendance by room with photos, one-tap P / A / L / O, "All present" per room, progress ring and a sticky save bar; Warden Duty Roster as a hostel × shift board with person chips, day arrows and the list of people without a duty.
* **Menu:** the Hostel folders (Hostel Setup, Hostel Students, Daily Operations, Wardens & Staff) use gradient icon tiles instead of the folder emoji (`components/HostelArt.jsx`, one line in `pages/Layout.jsx`).

### Hostel Management: charts and visual refresh (2)

* **Charts** (`components/HostelCharts.jsx`, plain SVG, no chart library): stacked bars, horizontal bars, trend lines and per-person rows, with hover tooltips, legends and light / dark colours checked for colour-blind separation (attendance order: Present, Half day, Leave, On duty, Absent).
* **Hostel Staff Attendance → Charts** (first tab): today's tiles, daily stacked bars for This week / This month / Last 30 days, attendance-rate trend, this month by person. Data: `GET /api/hostel-staff/attendance/daily` (`Hostel.FetchStaffAttendanceDaily`).
* **Hostel Reports → Charts overview** (first tab): occupancy, roll call % and per day, staff attendance per day, maintenance by category (with pictures) and status, visitors per day and by relationship, gate exits by purpose, student leave by status. New report types `student-attendance-daily`, `staff-attendance-daily`.
* **Maintenance requests:** category pictures (water tap, fan, light bulb, electrical, plumbing, bathroom, water supply, door lock, furniture, other), new **Plumbing** category, request date DD/MM/YYYY with a calendar icon and time like 2:59 PM with a clock icon, a Pending → In Progress → Completed step bar, picture tiles to choose the category; Table view kept.
* **Visitor log:** "Inside now" cards with live time inside, relationship icons, masked ID; three-step check-in form; history table with date / time icons.
* **Room allocation:** one colour per room type on every screen (Double Sharing blue, Triple Sharing purple, Single AC teal, Single Non-AC amber), bed icon with the bed number, room-type legend; the free bed is picked from bed icons grouped by room.
* **Room types:** **Number of beds** (new column `Hostel.RoomType.BedCount`) and the facilities as icons (beds, AC / Non-AC, cupboard, study table, Wi-Fi, TV, attached bathroom) on cards.
* **Hostel Master / Dashboard:** Total capacity / rooms / beds / students as coloured icon tiles; facilities as colour-coded badges with icons (Mess, Wi-Fi, Study hall, RO water, Hot water, CCTV, Gym, Laundry, Security; others get a neutral badge).

### Transport Management (phase 1): routes, vehicles, drivers, assignments

* **Screens** (module *Transport Management*, Admin only by default; give a Transport role rights in Screen Rights): Transport Dashboard; folder **Transport Setup**: Routes, Pickup / Drop Points, Vehicles, Drivers; folder **Assignments**: Vehicle Assignment, Student Transport, Route Schedule.
* **Database:** `database/School/16_Transport.sql` (schema `Transport`: Route, Stop, Vehicle, Driver, Assignment, StudentTransport, with Fetch / Merge procedures). Runs at API start like the other scripts; safe to run again.
* **API:** masters through `/api/data/TRANSPORT_ROUTE | TRANSPORT_STOP | TRANSPORT_VEHICLE | TRANSPORT_DRIVER | TRANSPORT_ASSIGNMENT`; lookups `transport-routes`, `transport-vehicles`, `transport-drivers`; `Controllers/TransportControllers.cs`: `GET /api/transport/dashboard`, `GET /api/transport/schedule`, `GET /api/transport/students`, `GET /api/transport/options`, `GET /api/transport/candidates`, `POST /api/transport/students`, `POST /api/transport/students/{id}/end`.
* **Frontend:** `pages/Transport.jsx` (dashboard, student transport, route schedule, card views of the masters); configs in `screens.jsx`; menu in `menuTree.jsx`; styles `tp-*` in `styles.css`. Times show as 12-hour (7:10 AM).
* **Drivers are staff members:** add the person in Staff Details first (e.g. Non-Teaching, designation Driver), then pick them in Drivers. Contact and address come from the staff record when left empty.
* **Rules (in the procedures):** unique route code / name, registration no., chassis no., license no.; stop numbers unique per route; seats 1-90; the times needed by the route type (Morning, Evening or Both) and arrival after departure; a vehicle or driver cannot run two routes in the same session; a driver with an expired license cannot be assigned; seats are never over-filled; pickup / drop points must be on the route (no pickup on an evening-only run, no drop on a morning-only run); one active transport per student, ended ones are kept as history; a route, vehicle, driver, stop or assignment in use cannot be made inactive.
* **Sample data (demo school SCH00001):** 4 drivers (Murugan K, Selvam R, Rajesh P, Anbu S; Rajesh's license ends within 30 days), 3 routes (R1 Gandhipuram - Peelamedu, R2 Saibaba Colony - RS Puram, R3 Singanallur - Ramanathapuram) with 11 points, 4 vehicles (Bus 1, Bus 2, Mini Bus 1, Van 1), 4 runs (R3 has a morning mini bus and an evening van) and 6 day scholars assigned.
* **Not in this phase:** fuel / refuelling and vehicle expenses (phase 2), driver attendance, leave and substitute driver (phase 3), GPS live map with OpenStreetMap (phase 4; the GPS tracking ID is already stored per vehicle). Transport fees are not included.
### Transport Management (phase 2): fuel, vehicle expenses and maintenance, running cost

* **Screens** (folder **Fuel & Maintenance**, Admin only by default): Fuel & Refuelling (`TRANSPORT_FUEL`), Vehicle Expenses & Maintenance (`TRANSPORT_EXPENSE`), Vehicle Running Cost (`TRANSPORT_COST`). The Transport Dashboard now also shows this month's fuel and expenses and the services overdue / due soon.
* **Database:** `database/School/17_TransportCost.sql` (tables `Transport.FuelLog`, `Transport.VehicleExpense`; procedures FetchFuelLog, FetchFuelOptions, MergeFuelLog, FetchVehicleExpense, MergeVehicleExpense, MergeTransportCostRemove, CheckOdometer, FetchServiceDue, FetchVehicleCost, FetchCostMonthly, FetchCostTotals). Safe to run again.
* **API** (`Controllers/TransportCostControllers.cs`): `GET/POST /api/transport/fuel`, `GET /api/transport/fuel/options`, `POST /api/transport/fuel/{id}/remove`, `GET/POST /api/transport/expenses`, `POST /api/transport/expenses/{id}/remove`, `GET /api/transport/cost`, `GET /api/transport/cost/totals`. Date ranges are at most 3 years.
* **Frontend:** `pages/TransportCost.jsx`; styles `tc-*` in `styles.css`.
* **Fuel entry:** date, vehicle, driver (filled in from the vehicle's route), odometer reading, fuel type, litres, cost per litre, fuel station, bill no. The total cost is litres x cost per litre (worked out in the database). The list shows km since the last fill, mileage (km per litre, between two full-tank fills) and cost per km.
* **Expenses:** Service, Repair, Tyres, Battery, Spare Parts, Insurance, Road Tax / Permit, Fitness Certificate, Pollution Certificate, Cleaning, Other, with garage / vendor, bill no., odometer and amount. A next due date and / or km gives a reminder: Overdue, Due soon (within 15 days or 500 km) or Upcoming, from the latest entry of each type per vehicle.
* **Running cost:** per vehicle for the chosen dates: fuel, expenses, km run (from the odometer readings), average mileage, cost per km and cost per student on the vehicle now; charts per month (fuel / expenses) and by expense type.
* **Rules:** a vehicle's odometer readings (fuel and expenses together) must go up with the date; no future dates; litres and cost per litre above zero; next due date after the expense date; next due km needs the odometer reading. Entries are not deleted: **Remove** asks for a reason and keeps the entry ("Show removed" lists them). Remove needs the Delete right on the screen.
* **Sample data (SCH00001):** about 5 months of fuel fills for the 4 vehicles (69 fills, plus one removed test entry) and 14 expenses (services, tyres, clutch repair, battery, insurance, fitness, pollution certificate, permit, cleaning); one pollution certificate is overdue and one insurance is due soon.
### Transport Management (phase 3): driver attendance, leave, approval and substitute driver

* **Screens** (folder **Driver Duty**, Admin only by default): Driver Attendance (`TRANSPORT_DRIVER_ATTENDANCE`), Driver Leave (`TRANSPORT_DRIVER_LEAVE`), Driver Leave Approval (`TRANSPORT_LEAVE_APPROVAL`). The Transport Dashboard shows "Drivers today" (pending requests, approved leave without a substitute, which route is covered by whom) and the Route Schedule cards show today's substitute.
* **Database:** `database/School/18_TransportDriver.sql` (tables `Transport.DriverAttendance`, `Transport.DriverLeave`; functions RunBits, LeaveBits, CoverBits, AwayBits; procedures FetchDriverAttendance, FetchDriverAttendanceSummary, MergeDriverAttendance, FetchDriverLeave, FetchDriverLeaveHistory, FetchSubstituteDrivers, MergeDriverLeave, MergeDriverLeaveStatus, FetchDriverCover, FetchDriverLeaveCounts). Safe to run again.
* **API** (`Controllers/TransportDriverControllers.cs`, under `/api/transport/drivers`): `GET/PUT attendance`, `GET attendance/summary`, `GET leave`, `GET leave/history`, `GET leave/options`, `POST leave`, `POST leave/{id}/cancel`, `GET approval`, `GET approval/{id}/substitutes`, `POST approval/{id}` (Approve / Reject / Substitute), `GET cover`. `GET /api/transport/schedule` also returns today's cover.
* **Frontend:** `pages/TransportDriver.jsx`; styles `da-*`, `dl-*` in `styles.css`.
* **How it works:** drivers usually have no login, so the transport office enters the leave (driver, the school's leave type from Leave Types, Full Day / Morning / Evening, dates, reason). The approver approves with a substitute (or sets one later), or rejects with a reason. Morning or evening leave is half a day and needs a substitute only for that run; a driver on an evening-only route can cover a morning run.
* **Rules:** no two leaves of a driver on the same day and session; at most 60 days per request, entered up to 30 days late or 6 months ahead; a leave type with days per year cannot go over its allowance (pending requests count); reject needs a reason; nobody decides on their own leave; only a pending leave, or an approved one that has not started, can be cancelled. The substitute must be another active driver, with a license valid to the end of the leave, not on leave, not driving their own route in the same session and not already covering someone else then; a driver who is covering someone cannot be given leave for those days. Attendance: no future dates, at most 60 days back, check-in needed for Present / Half Day, check-out after check-in.
* **Sample data (SCH00001):** a spare driver Kannan V (no route of his own); Selvam R's 2-day sick leave 20 days ago covered by Kannan, and a rejected request; Rajesh P on leave today and tomorrow with Kannan covering R3 morning (the R3 evening van is not affected); Murugan K approved for a morning in 2 weeks with no substitute yet (flagged); pending requests from Murugan K (3 days) and Anbu S (one evening); attendance for the last 2 weeks.
### Transport Management (phase 4): GPS live tracking (OpenStreetMap)

* **Screens** (folder **GPS Tracking**, Admin only by default): Live Vehicle Tracking (`TRANSPORT_LIVE_MAP`) and GPS Setup (`TRANSPORT_GPS_SETUP`).
* **Database:** `database/School/19_TransportGps.sql`: new columns `Transport.Stop.Latitude / Longitude`; tables `GpsSetting` (school location, speed limit, offline minutes, arrival distance), `GpsDevice` (one device key per vehicle, **only its SHA-256 hash**), `GpsPoint` (positions, kept 90 days), `GpsLast` (latest per vehicle). Safe to run again.
* **API:** `Controllers/TransportGpsControllers.cs`.
  * Devices: `POST /api/gps/ping` (no sign-in). Header `X-Device-Key: <key>`; body `{ "schoolCode", "trackingId", "points": [{ "lat", "lng", "speedKmh", "heading", "time" }] }` (or one point at the top level). The school must be active and its **AMC valid**; at most 100 points per request and 1200 requests a minute per IP; points more than 5 minutes ahead or older than 7 days are skipped; the same time is saved once. Wrong school / tracking ID / key all answer the same "Device not recognised". The key is never logged.
  * Screens: `GET /api/transport/gps/live`, `GET /api/transport/gps/trail?vehicleId&date&session=Morning|Evening|All`, `GET /api/transport/gps/setup`, `POST .../setup/settings`, `POST .../setup/stops/{stopId}`, `POST .../setup/devices/{vehicleId}/key` (returns the new key once), `POST .../setup/devices/{vehicleId}/revoke`.
* **Frontend:** `components/OsmMap.jsx` (a small OpenStreetMap viewer, no new npm package: drag, wheel / +/− zoom, markers, route lines) and `pages/TransportGps.jsx`; styles `osm-*`, `gps-*`. Tiles come from `https://tile.openstreetmap.org` by default; for heavy use set `VITE_MAP_TILE_URL` (e.g. a paid tile provider) before `npm run build`. The © OpenStreetMap credit must stay on the map.
* **Live map:** refreshes every 10 seconds (only while the page is visible). Each vehicle shows Moving / Stopped / Offline (no position for the set minutes) / No signal, speed, heading arrow, "x s ago", nearest pickup point, route, driver (the substitute when the driver is on leave), students and times; red when over the speed limit.
* **Trip history:** vehicle + date + Morning / Evening / All day; trail on the map with Play / slider, distance, time, top and average speed, points over the limit (red dots) and **pickup points reached** with the time against the planned time (on time within 5 minutes, otherwise minutes late / early).
* **GPS Setup:** Device keys (Make key shows the key once with the address, school code, tracking ID and a sample body; New key replaces the old one at once; Revoke), Pickup point locations (pick route, Place on map, click), School & alerts (click the school gate; speed limit, offline minutes, arrival distance). A key can be made only when the vehicle has a GPS tracking ID (Vehicles) that no other vehicle uses.
* **Real devices:** most GPS trackers send to the vendor's own server in their own protocol; ask the vendor to forward positions to `/api/gps/ping` in the format above (HTTP JSON), or use a device / phone app that can post HTTP. When `Gateway:SharedKey` is set, devices must come through the gateway like every other call.
* **Simulator (testing without a device):** `tools/gps-simulator.mjs` acts as a device. Make a key for the vehicle in GPS Setup, then in PowerShell:

  ```powershell
  $env:GPS_DEVICE_KEY = "<key from GPS Setup>"
  node tools/gps-simulator.mjs --api http://localhost:5000 --school SCH00001 --tracking GPS-TN38-01 --path "11.0180,76.9665;11.0115,76.9860;11.0222,77.0005;11.0262,77.0128;11.0285,77.0175"
  ```

  Use the API address your app runs on. It drives to and fro along the points (pickup points then school), a position every 5 seconds, until Ctrl+C.
* **Sample data (SCH00001):** school location (Peelamedu area) and all 11 pickup points placed (approximate Coimbatore positions; move them to the real spots in GPS Setup); Van 1 got the tracking ID GPS-TN66-04; device keys exist for the 4 vehicles but were only used by the test, so **make new keys** in GPS Setup before connecting real devices or the simulator; yesterday's morning and evening runs and today's finished runs for every vehicle (Bus 2 yesterday morning has over-speed points and RS Puram 8 minutes late).
### Transport Management: GPS from the driver's phone (option B, alongside GPS devices)

* **Both ways feed the same map.** Option A: a GPS device in the vehicle posts to `/api/gps/ping` with its device key. Option B: the driver's phone shares its location on the **My Trip** screen. Every position is marked `Source` = Device or Phone (`Transport.GpsPoint`, `GpsLast`); the live map shows 📡 or 📱 and "Phone trip by <driver>".
* **Changes to existing code (approved):** `Program.cs` header `Permissions-Policy` now allows `geolocation=(self)` and `camera=(self)` (only this site may ask for the location and the camera: the driver's My Trip and Staff QR attendance, whose Scan Attendance QR page reads the gate QR with the phone camera; the microphone stays off). `App.jsx`: after sign-in a login without Dashboard rights (e.g. a Driver) opens its first allowed screen instead of "No access".
* **Database:** `database/School/20_TransportPhone.sql` (table `Transport.GpsTrip`; function `MyRuns`; procedures FetchMyTrip, MergeTripStart, MergeTripEnd, MergeTripPoints, CloseStaleTrips, FetchGpsTrips, MergeDriverRole, FetchDriverLogins, MergeDriverLogin). `19_TransportGps.sql` got the `Source` columns, `MergeGpsPoints @Source` and the phone trip on the live map.
* **API** (`Controllers/TransportPhoneControllers.cs`): driver: `GET /api/transport/my-trip`, `POST .../start`, `POST .../{tripId}/end`, `POST .../ping` (1-20 positions; 409 NO_TRIP tells the phone to stop); office: `GET /api/transport/gps/phones?date`, `POST .../logins`, `POST .../logins/{userId}/active`, `POST .../logins/{userId}/password`, `POST .../trips/{tripId}/end`.
* **Screens:** My Trip (`TRANSPORT_MY_TRIP`, `pages/TransportPhone.jsx`, made for a phone) and GPS Setup > **Driver phones** (driver logins and the phone trips of a day).
* **Driver logins:** GPS Setup > Driver phones > Create login: the username is suggested, a password is made and shown once, and the driver must change it at the first sign-in. The login gets the role **Driver**, which can open only My Trip (made with the first driver login). A driver who already has a login with another role: give that role View, Add and Edit on My Trip in Screen Rights.
* **How the driver uses it:** open the application's https address in Chrome on the phone (tip: Add to Home screen), sign in, press **Start trip** on today's run and allow location; keep the phone on the dashboard holder and charger with the screen on; press **End trip** at the end. The phone sends its position every 10 seconds; when the network is down it keeps up to about an hour of positions and sends them later. The screen is kept awake during the trip where the browser allows it.
* **Rules:** today's runs = the driver's own runs in sessions without approved leave, plus the runs covered as the substitute; a run can be started from 60 minutes before the departure until 60 minutes after the arrival, and ends by itself 90 minutes after the arrival (or after 4 hours); one running trip per driver and per vehicle; positions only while a trip runs, at most 30 requests a minute per login, positions with accuracy worse than 150 m dropped; an expired license cannot start a trip; the office can end a trip left running.
* **Limits of a phone:** the browser shares the location only on **https** (or localhost) and only while the page is open: if the phone locks or the driver switches apps, positions stop until the page is open again. A GPS device has no such limit, so keep devices where they are fitted.
* **Sample data:** logins `selvam.driver` and `kannan.driver` (role Driver) were made by the test with passwords nobody knows: use **Reset password** in GPS Setup > Driver phones before trying them. The test trips were removed.
### Hostel Management: new Warden Leave Approval, Hostel Students and Bed Availability screens; bed reservations

* **Warden Leave Approval** (`pages/HostelStaff.jsx`): tiles (waiting, on leave today, approved coming up, approved without a substitute); tabs Pending / Approved / All requests & history; request cards with calendar dates, days, reason, a warning when another warden of the same hostel is on leave then, Applied → Approved / Rejected steps with who and when, and the substitute; history table (Excel / PDF) with leave days per person this year. Approve / reject / substitute work as before.
* **Hostel Students** (`pages/Hostel.jsx`, `GET /api/hostel/residents`, `GET /api/hostel/residents/{studentId}`): cards or table; filters by hostel, block / floor, class and In hostel / Out now / Overdue / On leave today; each student shows the room and bed, check-in date and days stayed, gate status (back at / out since / due), leave today and roommates. Click a student for the room allocation, roommates, gate check-out / check-in history (with late returns), hostel leave and stay history.
* **Bed Availability** (`pages/Hostel.jsx`): tiles (total capacity, available, occupied, reserved, maintenance, occupancy %), a coloured bar, filters by hostel, block, floor, room / student and status; beds grouped Hostel → Block / Floor → Room. Click a bed: **Allocate** a student or **Reserve** it (available bed), **Allocate to the reserved student** or **Release** (reserved bed), **Vacate** (occupied bed); a Reservations tab lists active and past reservations. Allocate / vacate need rights on Student Room Allocation; reserve needs Add and release needs Edit on Bed Availability.
* **Bed reservations** (`Hostel.BedReservation` in `12_Hostel.sql`; procedures in `21_HostelViews.sql`): a free bed held for an admitted student (same gender as the hostel, no bed yet) or a named new admission, until a date at most 90 days ahead. Only that student can be given the bed (Hostel.CheckBedFor); giving the student any bed closes the reservation; past its date the bed is available again. One reservation per bed and per student. Reserved beds are left out of the bed picker of Student Room Allocation.
* **Screen Rights:** module logos for Hostel Management (🏨) and Transport Management (🚌).
* **Sample data:** two reservations (Kavin R, a new admission; Nila G) and one pending warden leave (Priya Sharma).