using System.Text.Json;

namespace SchoolErp.Api.Data;

/// <summary>
/// Every screen in the application. Sent to HR.MergeScreenCatalog on every API start, which fills
/// HR.ScreenMaster and gives default rights to the built-in roles for new screens.
/// The React app maps ScreenCode to a page; screens with Implemented = false show a "coming soon" page.
/// </summary>
public static class ScreenCatalog
{
    /// <param name="Teacher">Default Teacher rights: "none", "view" or "full".</param>
    /// <param name="Student">Default Student rights: "none", "view" or "full".</param>
    public record Item(string Code, string Name, string Module, bool Implemented, string Teacher = "none", string Student = "none");

    public const string Administration = "Administration";
    public const string Academic = "Academic Management";
    public const string StudentMgmt = "Student Management";
    public const string StaffMgmt = "Staff Management";
    public const string HostelMgmt = "Hostel Management";
    public const string TransportMgmt = "Transport Management";
    public const string FeesMgmt = "Fees & Billing";

    public static readonly Item[] All =
    [
        new("DASHBOARD", "Dashboard", Administration, true, "view", "view"),
        new("USERS", "User Management", Administration, true),
        new("SCREEN_RIGHTS", "Screen Rights / Access Control", Administration, true),
        new("SCHOOL_PROFILE", "School Profile & Logo", Administration, true),
        new("STAFF_ROLE", "Staff Roles", Administration, true),
        new("STAFF_PASSWORD", "Staff Password Management", Administration, true),
        new("USAGE_REPORT", "Application Usage Time", Administration, true),
        new("API_MONITOR", "API Monitor", Administration, true),
        new("IP_CONTROL", "IP Control", Administration, true),
        new("OTP_SECURITY", "OTP Security", Administration, true),
        new("ACCESS_LOG", "Access Log", Administration, true),
        new("SUGGESTION", "User Suggestions", Administration, true, "full", "full"),
        // Admin only by default; give the Principal (or any staff role) View on Screen Rights to let them use it
        new("ASK_AI", "Ask AI", Administration, true),

        new("ACADEMIC_YEAR", "Academic Year", Academic, true, "view"),
        new("CLASS", "Class", Academic, true, "view"),
        new("SECTION", "Section", Academic, true, "view"),
        new("CLASS_SECTION", "Class-Section Allotment", Academic, true, "view"),
        new("CLASS_TEACHER", "Class Teacher Assignment", Academic, true, "view"),
        new("SUBJECT_TYPE", "Subject Type", Academic, true),
        new("SUBJECT", "Subject", Academic, true, "view"),
        new("CLASS_SUBJECT", "Class-Subject Allocation", Academic, true, "view"),
        new("ROOM_TYPE", "Room Type Master", Academic, true),
        new("ROOM", "Room Master", Academic, true, "view"),
        new("PERIOD", "Period Master", Academic, true, "view"),
        new("TEACHER_SUBJECT", "Teacher-Subject Allotment", Academic, true, "view"),
        new("TIMETABLE", "Timetable Planner", Academic, true, "view", "view"),
        // lock a class-section's timetable for a date range (no change or delete until it ends)
        // Subject Mark List, Student Report Card, Class Mark Sheet: print, PDF, Excel
        new("EXAM_REPORTS", "Exam Reports", Academic, true, "view"),
        new("TIMETABLE_FINALIZE", "Timetable Finalization", Academic, true, "view"),
        // special / extra / remedial classes and urgent arrangements, with notices to parents
        new("SPECIAL_CLASS", "Special Classes", Academic, true, "view"),
        new("ALT_TIMETABLE", "Alternative Timetable", Academic, true, "view"),
        new("ATTENDANCE", "Student Attendance", Academic, true, "full"),
        new("MEDICAL_REGISTER", "Medical Register", Academic, true, "full"),
        new("LESSON_PLAN", "Lesson Plan / Notes of Lessons", Academic, true, "full"),
        new("TEST", "Test Creation", Academic, true, "view"),
        new("GRADE", "Grade Creation", Academic, true, "view"),
        new("MARK_SCHEME", "Internal / External Marks", Academic, true, "view"),
        new("TEST_SCHEDULE", "Test Date Scheduling", Academic, true, "view", "view"),
        new("RETEST_SCHEDULE", "Re-Test Scheduling", Academic, true, "view", "view"),
        // exam seating: room desk layouts, seating plans (patterns, desk labels), printable seating reports
        new("EXAM_ROOM_LAYOUT", "Exam Room Layout", Academic, true, "view"),
        new("EXAM_SEATING", "Seating Allocation", Academic, true, "view"),
        new("EXAM_SEATING_REPORTS", "Seating Reports", Academic, true, "view"),
        new("ASSIGNMENT", "Assignment Management", Academic, true, "full", "view"),
        new("CIRCULAR", "Circular Management", Academic, true, "view", "view"),
        new("ANNOUNCEMENT", "Announcement Management", Academic, true, "view", "view"),
        new("MARK_ENTRY", "Mark Entry", Academic, true, "full"),
        new("MARK_VERIFY", "Mark Verification", Academic, true),
        new("GRADE_CARD", "Grade Card Generation", Academic, true, "view", "view"),
        new("FACILITY", "Facility Management", Academic, true),
        new("ROOM_FACILITY", "Room-Facility Mapping", Academic, true, "view"),
        new("SUBJECT_COMPONENT", "Subject Component Mapping", Academic, true, "view"),
        new("ELECTIVE_ALLOCATION", "Elective Subject Allocation", Academic, true, "view"),
        new("STUDENT_ELECTIVE", "Student Elective Subject Mapping", Academic, true, "view"),
        new("CALENDAR", "Calendar Management", Academic, true, "view", "view"),
        new("EVENT", "Event Management", Academic, true, "view", "view"),
        new("HOMEWORK", "Homework Management", Academic, true, "full", "view"),
        new("HOMEWORK_SUBMISSION", "Homework Submission", Academic, true, "full", "full"),

        new("STUDENT_APPLICATION", "Student Application Form", StudentMgmt, true),
        new("STUDENT_ADMISSION", "Student Admission", StudentMgmt, true),
        // admission fast-track (35_AdmissionFastTrack.sql): many applications at once, walk-ins in one step, what is still missing
        new("STUDENT_ADMISSION_BULK", "Bulk Admit", StudentMgmt, true),
        new("STUDENT_QUICK_ADMISSION", "Quick Admission (walk-in)", StudentMgmt, true),
        new("STUDENT_ADMISSION_CHECKLIST", "Admission Checklist", StudentMgmt, true),
        new("CLASS_PROMOTION", "Class Promotion", StudentMgmt, true),
        new("CLASS_DEMOTION", "Class Demotion", StudentMgmt, true),
        new("STUDENT_DISCONTINUE", "Student Discontinuation", StudentMgmt, true),
        new("TRANSFER_CERTIFICATE", "Transfer Certificate (TC)", StudentMgmt, true),
        new("PREVIOUS_SCHOOL", "Previous School Records (mid-year joining)", StudentMgmt, true),
        new("STUDENT_RECORD", "Student Records", StudentMgmt, true, "view"),
        new("STUDENT_LEAVE", "Student Leave", StudentMgmt, true, "full", "full"),
        new("STUDENT_DOCUMENT", "Student Documents", StudentMgmt, true, "view"),
        new("ROLL_NUMBER", "Roll Number Generation", StudentMgmt, true),
        new("ID_CARD", "Student ID Cards", StudentMgmt, true, "view"),
        new("ALUMNI", "Alumni Details", StudentMgmt, true, "view"),
        new("DOCUMENT_TYPE", "Document Type Master", StudentMgmt, true),
        new("MY_PROFILE", "My Profile", StudentMgmt, true, "none", "view"),
        // the child's school bus, route and stops, and route / stop change requests (student login)
        new("MY_TRANSPORT", "My Transport", StudentMgmt, true, "none", "full"),
        // hostel notices for parents (absent at roll call, went out / came back, not back on time), student login
        new("MY_ALERTS", "My Alerts", StudentMgmt, true, "none", "full"),
        // the child's fees: pay online through the school's gateway, download receipts (38_FeesOnlinePayment.sql)
        new("MY_FEES", "My Fees", StudentMgmt, true, "none", "full"),
        new("MY_EXAM_SEAT", "My Exam Seat", StudentMgmt, true, "none", "full"),

        new("STAFF", "Staff Details", StaffMgmt, true),
        new("STAFF_PROFILE", "Staff Profile", StaffMgmt, true, "view"),
        new("STAFF_ATTENDANCE", "Staff Attendance", StaffMgmt, true, "view"),
        // QR attendance: the gate screen shows a changing code (give View to the gate tablet's login); staff scan it with their phone
        new("STAFF_QR_GATE", "Attendance QR (Gate Screen)", StaffMgmt, true),
        new("STAFF_QR_SCAN", "Scan Attendance QR", StaffMgmt, true, "view"),
        new("LEAVE", "Leave Request", StaffMgmt, true, "full"),
        new("LEAVE_APPROVAL", "Leave Approval", StaffMgmt, true),
        new("LEAVE_TYPE", "Leave Types", StaffMgmt, true),
        new("LETTER_TEMPLATE", "Joining Letter Templates", StaffMgmt, true),

        new("CERTIFICATE", "Certificates", StudentMgmt, true),
        // school-made certificate formats (students or staff) with placeholders, layout and design; issue and register
        new("CERT_DESIGNER", "Certificate Designer", StudentMgmt, true),

        // Hostel Management (phase 1). Admin by default; give the Hostel Admin / Warden roles rights in Screen Rights.
        new("HOSTEL_DASHBOARD", "Hostel Dashboard", HostelMgmt, true),
        new("HOSTEL", "Hostel Master", HostelMgmt, true),
        new("HOSTEL_ROOM_TYPE", "Hostel Room Types", HostelMgmt, true),
        new("HOSTEL_ROOM", "Hostel Rooms", HostelMgmt, true),
        new("HOSTEL_ALLOCATION", "Student Room Allocation", HostelMgmt, true),
        new("HOSTEL_STUDENTS", "Hostel Students", HostelMgmt, true),
        new("HOSTEL_BEDS", "Bed Availability", HostelMgmt, true),
        // phase 2: wardens and hostel staff. Leave approval: give it only to the Hostel Admin role.
        new("HOSTEL_SHIFT", "Warden Shifts", HostelMgmt, true),
        new("HOSTEL_WARDEN", "Wardens & Hostel Staff", HostelMgmt, true),
        new("HOSTEL_STAFF_ATTENDANCE", "Hostel Staff Attendance", HostelMgmt, true),
        new("HOSTEL_WARDEN_LEAVE", "Warden Leave Request", HostelMgmt, true),
        new("HOSTEL_LEAVE_APPROVAL", "Warden Leave Approval", HostelMgmt, true),
        new("HOSTEL_DUTY", "Warden Duty Roster", HostelMgmt, true),
        // school Admin only: logins with the Warden Admin role (full rights on the hostel screens)
        new("HOSTEL_WARDEN_ADMIN", "Warden Admin Accounts", HostelMgmt, true),
        // phase 3: daily operations. Students may raise maintenance requests and hostel leave for themselves (only their own).
        new("HOSTEL_ATTENDANCE", "Hostel Student Attendance", HostelMgmt, true),
        new("HOSTEL_STUDENT_LEAVE", "Student Hostel Leave", HostelMgmt, true, "none", "full"),
        new("HOSTEL_GATE", "Hostel Check-in / Check-out", HostelMgmt, true),
        new("HOSTEL_VISITOR", "Hostel Visitor Log", HostelMgmt, true),
        new("HOSTEL_MAINTENANCE", "Hostel Maintenance Requests", HostelMgmt, true, "none", "full"),
        new("HOSTEL_REPORTS", "Hostel Reports", HostelMgmt, true),
        // the notices parents get in the student login, and which events send one
        new("HOSTEL_PARENT_ALERT", "Parent Alerts", HostelMgmt, true),

        // Transport Management (phase 1). Admin by default; give a Transport role rights in Screen Rights.
        new("TRANSPORT_DASHBOARD", "Transport Dashboard", TransportMgmt, true),
        new("TRANSPORT_ROUTE", "Routes", TransportMgmt, true),
        new("TRANSPORT_STOP", "Pickup / Drop Points", TransportMgmt, true),
        new("TRANSPORT_VEHICLE", "Vehicles", TransportMgmt, true),
        new("TRANSPORT_DRIVER", "Drivers", TransportMgmt, true),
        new("TRANSPORT_ASSIGNMENT", "Vehicle Assignment", TransportMgmt, true),
        new("TRANSPORT_STUDENT", "Student Transport", TransportMgmt, true),
        new("TRANSPORT_SCHEDULE", "Route Schedule", TransportMgmt, true),
        // phase 2: fuel, vehicle expenses and maintenance, running cost
        new("TRANSPORT_FUEL", "Fuel & Refuelling", TransportMgmt, true),
        new("TRANSPORT_EXPENSE", "Vehicle Expenses & Maintenance", TransportMgmt, true),
        new("TRANSPORT_COST", "Vehicle Running Cost", TransportMgmt, true),
        // phase 3: driver attendance, leave (entered by the transport office), approval with the substitute driver
        // (bus attendants share these three screens: a Drivers / Attendants switch)
        new("TRANSPORT_DRIVER_ATTENDANCE", "Driver & Attendant Attendance", TransportMgmt, true),
        new("TRANSPORT_DRIVER_LEAVE", "Driver & Attendant Leave", TransportMgmt, true),
        new("TRANSPORT_LEAVE_APPROVAL", "Driver & Attendant Leave Approval", TransportMgmt, true),
        // phase 4: GPS live tracking (OpenStreetMap) and its setup (device keys, pickup point locations, school location)
        new("TRANSPORT_LIVE_MAP", "Live Vehicle Tracking", TransportMgmt, true),
        new("TRANSPORT_GPS_SETUP", "GPS Setup", TransportMgmt, true),
        // GPS from the driver's phone: the "Driver" role (made with the first driver login, GPS Setup > Driver phones) sees only this screen
        new("TRANSPORT_MY_TRIP", "My Trip (Driver)", TransportMgmt, true),
        // accident / incident register (drivers report from My Trip with its own right)
        new("TRANSPORT_INCIDENT", "Accident & Incident Register", TransportMgmt, true),
        // bus attendants / conductors (linked to Staff), with the bus run they ride
        new("TRANSPORT_ATTENDANT", "Bus Attendants", TransportMgmt, true),
        // route / stop change requests from parents (My Transport) or entered by the office
        new("TRANSPORT_ROUTE_REQUEST", "Route / Stop Change Requests", TransportMgmt, true),

        // Fees & Billing (phase 1, 33_Fees.sql): hostel and transport fees are not part of it
        new("FEE_DASHBOARD", "Fees Dashboard", FeesMgmt, true),
        new("FEE_YEAR", "Financial Year", FeesMgmt, true),
        new("FEE_HEAD", "Fees & Sub-fees", FeesMgmt, true),
        new("FEE_STRUCTURE", "Fee Structure", FeesMgmt, true),
        new("FEE_COUNTER", "Cash Counters", FeesMgmt, true),
        new("FEE_DEMAND", "Fee Demands", FeesMgmt, true),
        new("FEE_COLLECTION", "Fee Collection", FeesMgmt, true),
        new("FEE_SESSION", "Counter Open / Day Close", FeesMgmt, true),
        new("FEE_RECEIPTS", "Receipts & Cancellation", FeesMgmt, true),
        new("FEE_REPORTS", "Collection Reports", FeesMgmt, true),
        new("FEE_OUTSTANDING", "Fee Outstanding", FeesMgmt, true),
        new("FEE_FINE", "Fine Management", FeesMgmt, true),
        new("FEE_SCHOLARSHIP", "Scholarships & Concessions", FeesMgmt, true),
        new("FEE_SCHOLARSHIP_APPROVE", "Scholarship Approval", FeesMgmt, true),
        new("FEE_DUE_REPORTS", "Due Reports", FeesMgmt, true),
        // hostel & transport fees (36_FeesHostelTransport.sql) and the billing gaps (37_FeesBillingGaps.sql)
        new("FEE_SERVICE_RATES", "Hostel & Transport Fees", FeesMgmt, true),
        new("FEE_SERVICE_STATUS", "Hostel & Transport Fee Status", FeesMgmt, true),
        new("FEE_ADVANCE_REFUND", "Advance & Refunds", FeesMgmt, true),
        new("FEE_CHEQUE_BOUNCE", "Cheque Bounce", FeesMgmt, true),
        new("FEE_CARRY_FORWARD", "Year-end Carry Forward", FeesMgmt, true),
        // phase 3D: online payments made in My Fees, with their receipts, and the ones the office must look at
        new("FEE_ONLINE_PAYMENTS", "Online Payments", FeesMgmt, true),
    ];

    /// <summary>The catalog as the JSON that HR.MergeScreenCatalog expects.</summary>
    public static string ToJson() => JsonSerializer.Serialize(All.Select((s, i) => new
    {
        ScreenCode = s.Code,
        ScreenName = s.Name,
        ModuleName = s.Module,
        DisplayOrder = (i + 1) * 10,
        IsImplemented = s.Implemented,
        s.Teacher,
        s.Student,
    }));
}
