using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Anthropic.Models.Messages;
using SchoolErp.Api.Controllers;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;

namespace SchoolErp.Api.Services.Assistant;

/// <summary>
/// The read-only lookups Ask AI may use. Each one calls the same Fetch procedures the screens use, checks the asker's
/// Screen Rights first (and the same "own classes only" rule a teacher has on the screens), and sends back only the
/// columns needed to answer: never date of birth, phone, address, Aadhaar, photos, documents, marks or remarks.
/// Nothing here can add, change or delete a record.
/// </summary>
public sealed class AssistantTools(SchoolDb db, RightsService rights, ClaimsPrincipal user)
{
    private const int MaxRows = 60;
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = false };
    private const int NoStaff = -1;

    /// <summary>Names of the lookups used for one question, for the log.</summary>
    public List<string> Used { get; } = [];

    // ------------------------------------------------------------------ definitions (sent to Claude)

    private static Dictionary<string, JsonElement> Props(params (string Name, string Type, string Description)[] p)
        => p.ToDictionary(x => x.Name, x => JsonSerializer.SerializeToElement(new { type = x.Type, description = x.Description }));

    private static Tool Def(string name, string description, Dictionary<string, JsonElement> props, params string[] required) => new()
    {
        Name = name,
        Description = description,
        InputSchema = new() { Properties = props, Required = required },
    };

    private const string DateHelp = "Date as yyyy-MM-dd.";

    public static readonly IReadOnlyList<Tool> Definitions =
    [
        Def("find_staff", "Find active staff by name or staff code. Returns StaffId, code, name, designation and staff type. Use it to get a StaffId before asking for a staff timetable, leave or attendance. Leave 'name' empty to list everyone.",
            Props(("name", "string", "Part of the staff name or code, e.g. 'Suresh'. Optional."))),
        Def("find_class_section", "Find class-sections of the current academic year by class or section name, e.g. 'Class 1', '10 A', 'LKG'. Returns ClassSectionAllotmentId, the class-section name, class teacher and strength. Use it to get the id other lookups need. Leave 'name' empty to list all.",
            Props(("name", "string", "Class or class-section name. Optional."))),
        Def("staff_timetable", "The periods one staff member teaches on a date, with times and rooms, plus any substitutions that date (periods given to someone else, and extra periods taken for others).",
            Props(("staff_id", "integer", "StaffId from find_staff."), ("date", "string", DateHelp)), "staff_id", "date"),
        Def("class_timetable", "The timetable of one class-section: subject, teacher and room for each period. Give a date for one day, or leave it out for the whole week.",
            Props(("class_section_id", "integer", "ClassSectionAllotmentId from find_class_section."), ("date", "string", DateHelp + " Optional.")), "class_section_id"),
        Def("class_attendance", "Day-wise student attendance totals of one class-section between two dates (at most 62 days): students, full day, half day, absent, leave, on duty and present percent. A day with no row has not been marked.",
            Props(("class_section_id", "integer", "ClassSectionAllotmentId."), ("from_date", "string", DateHelp), ("to_date", "string", DateHelp)), "class_section_id", "from_date", "to_date"),
        Def("absent_students", "The students of one class-section who were absent, on leave or half day on a date, with roll numbers and session (forenoon / afternoon) status. Also says whether attendance was marked.",
            Props(("class_section_id", "integer", "ClassSectionAllotmentId."), ("date", "string", DateHelp)), "class_section_id", "date"),
        Def("school_attendance", "Student attendance of every class-section the asker may see on one date: students, present, absent, leave and present percent per class-section, and whether each was marked.",
            Props(("date", "string", DateHelp)), "date"),
        Def("school_strength", "Class-wise enrolment of the school: sections, capacity, enrolled, boys, girls.", Props()),
        Def("staff_on_leave", "Staff whose leave (approved or pending) covers a date, with leave type, from / to dates, session and status.",
            Props(("date", "string", DateHelp)), "date"),
        Def("staff_attendance", "Staff check-in / check-out and status (present, absent, late...) on a date. Give staff_id for one person.",
            Props(("date", "string", DateHelp), ("staff_id", "integer", "StaffId. Optional.")), "date"),
        Def("homework", "Homework given: class-section, subject, teacher, title, assigned and due dates, and how many students submitted. Filter by class-section, teacher and a due-date range.",
            Props(("class_section_id", "integer", "Optional."), ("staff_id", "integer", "Optional."), ("due_from", "string", DateHelp + " Optional."), ("due_to", "string", DateHelp + " Optional."))),
        Def("events", "School calendar events and holidays between two dates (title, category, holiday or not, dates, times, venue, classes).",
            Props(("from_date", "string", DateHelp), ("to_date", "string", DateHelp)), "from_date", "to_date"),
        Def("test_schedule", "Scheduled tests (papers) between two dates: test, class-section, subject, date, time, room, invigilator and mark entry status. Optionally for one class-section.",
            Props(("from_date", "string", DateHelp), ("to_date", "string", DateHelp), ("class_section_id", "integer", "Optional.")), "from_date", "to_date"),
        Def("birthdays", "Students and staff whose birthday is today or in the next few days (name, class or department, date, days away).",
            Props(("days", "integer", "0 = today only, up to 30. Default 0."))),
        Def("school_overview", "Whole-school figures from the Dashboard: active students (boys, girls, hostel, day scholars), staff (teaching / non-teaching), new admissions, pending applications, and the latest day's student attendance totals (date, present, absent, leave, half day, sections marked of all sections, present %, year %). Best first lookup for 'today's attendance', 'how many absent today', 'how many students / staff'. Check attendanceDate: it is the latest day marked, which may not be today.",
            Props()),
        Def("fee_summary", "This financial year's fee position: total raised (demand), collected, balance, overdue amount, students with overdue fees, and today's collection with receipt count and payment modes.",
            Props()),
        Def("fee_collection", "Fees collected between two dates (at most 366 days), grouped by Day, Mode (cash, UPI, card...), Class or Fee (fee head). Each row: label, receipts, students, amount.",
            Props(("from_date", "string", DateHelp), ("to_date", "string", DateHelp), ("group_by", "string", "Day, Mode, Class or Fee. Default Day.")), "from_date", "to_date"),
        Def("fee_pending", "Students with fees still to pay this financial year: count, total balance and overdue, and the students with the largest balance (name, admission no, class-section, balance, overdue, days overdue, next due date). Optionally one class (e.g. 'Class 5') and overdue only.",
            Props(("class_name", "string", "Class name, e.g. 'Class 5' or 'LKG'. Optional."), ("overdue_only", "boolean", "Only students whose due date has passed. Optional."))),
    ];

    // ------------------------------------------------------------------ run

    /// <summary>Runs one lookup and returns its answer as JSON text (an "error" field when it cannot).</summary>
    public async Task<string> RunAsync(string name, IReadOnlyDictionary<string, JsonElement> input)
    {
        Used.Add(name);
        try
        {
            object result = name switch
            {
                "find_staff" => await FindStaffAsync(Str(input, "name")),
                "find_class_section" => await FindClassSectionAsync(Str(input, "name")),
                "staff_timetable" => await StaffTimetableAsync(Int(input, "staff_id"), Date(input, "date")),
                "class_timetable" => await ClassTimetableAsync(Int(input, "class_section_id"), DateOpt(input, "date")),
                "class_attendance" => await ClassAttendanceAsync(Int(input, "class_section_id"), Date(input, "from_date"), Date(input, "to_date")),
                "absent_students" => await AbsentStudentsAsync(Int(input, "class_section_id"), Date(input, "date")),
                "school_attendance" => await SchoolAttendanceAsync(Date(input, "date")),
                "school_strength" => await SchoolStrengthAsync(),
                "staff_on_leave" => await StaffOnLeaveAsync(Date(input, "date")),
                "staff_attendance" => await StaffAttendanceAsync(Date(input, "date"), IntOpt(input, "staff_id")),
                "homework" => await HomeworkAsync(IntOpt(input, "class_section_id"), IntOpt(input, "staff_id"), DateOpt(input, "due_from"), DateOpt(input, "due_to")),
                "events" => await EventsAsync(Date(input, "from_date"), Date(input, "to_date")),
                "test_schedule" => await TestScheduleAsync(Date(input, "from_date"), Date(input, "to_date"), IntOpt(input, "class_section_id")),
                "birthdays" => await BirthdaysAsync(IntOpt(input, "days") ?? 0),
                "school_overview" => await SchoolOverviewAsync(),
                "fee_summary" => await FeeSummaryAsync(),
                "fee_collection" => await FeeCollectionAsync(Date(input, "from_date"), Date(input, "to_date"), Str(input, "group_by")),
                "fee_pending" => await FeePendingAsync(Str(input, "class_name"), Bool(input, "overdue_only")),
                _ => Error("This lookup does not exist."),
            };
            return JsonSerializer.Serialize(result, Json);
        }
        catch (BadInput ex) { return JsonSerializer.Serialize(Error(ex.Message), Json); }
    }

    // ------------------------------------------------------------------ the lookups

    private async Task<object> FindStaffAsync(string? name)
    {
        if (!await AnyAsync("STAFF", "TIMETABLE", "STAFF_ATTENDANCE", "LEAVE_APPROVAL")) return NoRight("staff details");
        var rows = await db.FetchAsync("Staff.FetchActiveStaffList");
        var q = name?.Trim();
        if (!string.IsNullOrEmpty(q))
            rows = rows.Where(r => Has(r, "StaffName", q) || Has(r, "StaffCode", q)).ToList();
        return Rows(rows, "StaffId", "StaffCode", "StaffName", "Designation", "StaffType");
    }

    private async Task<object> FindClassSectionAsync(string? name)
    {
        if (!await AnyAsync("CLASS_SECTION", "TIMETABLE", "ATTENDANCE", "HOMEWORK", "TEST_SCHEDULE")) return NoRight("class-sections");
        // this academic year only (last year's sections stay active for records), as the dashboard does
        var currentYear = (await db.FetchAsync("SchoolAcad.FetchAllAcadYear", new { })).FirstOrDefault(y => y["IsActive"] is true)?["AcadYearId"];
        var rows = (await db.FetchAsync("SchoolAcad.FetchClassSectionAllotment", new { ActiveOnly = true }))
            .Where(r => currentYear is null || Equals(r["AcadYearId"], currentYear)).ToList();
        var q = Norm(name);
        if (q.Length > 0)
        {
            // "Class 1" must find Class 1 A / 1 B, not Class 10 or 11: an exact class name wins over a part match
            var exact = rows.Where(r => Norm(S(r, "ClassName")) == q || Norm(S(r, "ClassSectionName")) == q).ToList();
            rows = exact.Count > 0 ? exact : rows.Where(r => Norm(S(r, "ClassSectionName")).Contains(q) || Norm(S(r, "ClassName")).Contains(q)).ToList();
        }
        return Rows(rows, "ClassSectionAllotmentId", "ClassSectionName", "ClassName", "SectionName", "YearName", ("ClassTeacher", "StaffName"), "Strength", "MaxStrength");
    }

    private async Task<object> StaffTimetableAsync(int staffId, DateTime date)
    {
        if (!await rights.HasAsync(user, "TIMETABLE", RightType.View)) return NoRight("the timetable");
        var day = DayNo(date);
        var periods = await PeriodsAsync();
        var week = day == 0 ? [] : await db.FetchAsync("SchoolAcad.FetchMyTimetable", new { StaffId = staffId });
        var alt = await db.FetchAsync("SchoolAcad.FetchAlternateTimetable", new { AlternateDate = date });
        var holiday = await db.FetchOneAsync("SchoolAcad.FetchHolidayOnDate", new { OnDate = date, ClassSectionAllotmentId = (int?)null });
        return new
        {
            date = Iso(date), dayName = date.ToString("dddd", CultureInfo.InvariantCulture),
            holiday = holiday?["EventTitle"],
            note = day == 0 ? "Sunday: no timetable." : null,
            periods = week.Where(r => Convert.ToInt32(r["DayOfWeek"]) == day)
                .OrderBy(r => PeriodOrder(periods, r["PeriodId"]))
                .Select(r => new
                {
                    period = PeriodLabel(periods, r["PeriodId"]),
                    subjectOrClass = r["Title"], detail = r["Subtitle"], room = r["RoomName"], elective = r["ElectiveGroupName"], note = r["Note"],
                }).ToList(),
            givenToSubstitute = alt.Where(r => Same(r["StaffId"], staffId) && r["SubstituteStaffId"] is not null)
                .Select(r => new { period = r["PeriodName"], start = r["StartTime"], classSection = r["ClassSectionName"], subject = r["SubjectName"], substitute = r["SubstituteStaffName"] }).ToList(),
            extraPeriodsAsSubstitute = alt.Where(r => Same(r["SubstituteStaffId"], staffId))
                .Select(r => new { period = r["PeriodName"], start = r["StartTime"], classSection = r["ClassSectionName"], subject = r["SubstituteSubjectName"] ?? r["SubjectName"], insteadOf = r["StaffName"] }).ToList(),
        };
    }

    private async Task<object> ClassTimetableAsync(int csa, DateTime? date)
    {
        if (!await rights.HasAsync(user, "TIMETABLE", RightType.View)) return NoRight("the timetable");
        var periods = await PeriodsAsync();
        var rows = await db.FetchAsync("SchoolAcad.FetchClassTimetable", new { ClassSectionAllotmentId = csa });
        if (date is { } d)
        {
            var day = DayNo(d);
            rows = rows.Where(r => Convert.ToInt32(r["DayOfWeek"]) == day
                && (r["EffectiveFrom"] is not DateOnly f || f <= DateOnly.FromDateTime(d))
                && (r["EffectiveTo"] is not DateOnly t || t >= DateOnly.FromDateTime(d))).ToList();
        }
        return new
        {
            date = date is { } x ? Iso(x) : null,
            entries = rows.OrderBy(r => Convert.ToInt32(r["DayOfWeek"])).ThenBy(r => PeriodOrder(periods, r["PeriodId"])).Take(MaxRows * 2)
                .Select(r => new
                {
                    day = DayName(Convert.ToInt32(r["DayOfWeek"])), period = PeriodLabel(periods, r["PeriodId"]),
                    subject = r["SubjectName"], teacher = r["StaffName"], room = r["RoomNo"] ?? r["RoomName"], elective = r["ElectiveGroupName"],
                }).ToList(),
        };
    }

    private async Task<object> ClassAttendanceAsync(int csa, DateTime from, DateTime to)
    {
        if (to < from) return Error("'to_date' must be on or after 'from_date'.");
        if ((to - from).TotalDays > 62) return Error("Ask for at most 62 days at a time.");
        if (await AttendanceDeniedAsync(csa, DateTime.Today) is { } no) return no;
        var rows = await db.FetchAsync("SchoolAcad.FetchAttendanceDaily", new { ClassSectionAllotmentId = csa, FromDate = from, ToDate = to });
        return new
        {
            from = Iso(from), to = Iso(to),
            days = Rows(rows, "AttendanceDate", "Students", "FullDay", "HalfDay", "Absent", "Leave", "OnDuty", "PresentPercent"),
            note = "Days with no row were not marked (or were holidays / Sundays).",
        };
    }

    private async Task<object> AbsentStudentsAsync(int csa, DateTime date)
    {
        if (await AttendanceDeniedAsync(csa, date) is { } no) return no;
        var rows = await db.FetchAsync("SchoolAcad.FetchStudentAttendance", new { ClassSectionAllotmentId = csa, AttendanceDate = date });
        var marked = rows.Any(r => r["AttendanceStatus"] is not null);
        bool Away(object? s) => s is string v && v is "A" or "L";
        var notPresent = rows.Where(r => Away(r["ForenoonStatus"]) || Away(r["AfternoonStatus"]) || Away(r["AttendanceStatus"])).ToList();
        return new
        {
            date = Iso(date), marked, totalStudents = rows.Count,
            codes = "P = present, A = absent, L = leave, O = on duty (counts as present)",
            students = notPresent.Take(MaxRows).Select(r => new
            {
                name = r["StudentName"], rollNo = r["RollNo"], forenoon = r["ForenoonStatus"], afternoon = r["AfternoonStatus"], leave = r["LeaveSession"],
            }).ToList(),
            more = notPresent.Count > MaxRows ? notPresent.Count - MaxRows : 0,
        };
    }

    private async Task<object> SchoolAttendanceAsync(DateTime date)
    {
        if (!await rights.HasAsync(user, "ATTENDANCE", RightType.View)) return NoRight("student attendance");
        // a teacher sees only the classes the Attendance screen shows them that day
        var sections = await db.FetchAsync("SchoolAcad.FetchStaffClassSections", new { StaffId = RestrictTo, OnDate = date });
        var list = new List<object>();
        foreach (var s in sections.Take(80))
        {
            var csa = Convert.ToInt32(s["ClassSectionAllotmentId"]);
            var d = await db.FetchOneAsync("SchoolAcad.FetchAttendanceDaily", new { ClassSectionAllotmentId = csa, FromDate = date, ToDate = date });
            list.Add(new
            {
                classSection = s.TryGetValue("ClassSectionName", out var n) ? n : csa,
                marked = d is not null,
                students = d?["Students"], fullDay = d?["FullDay"], halfDay = d?["HalfDay"], absent = d?["Absent"], leave = d?["Leave"], onDuty = d?["OnDuty"], presentPercent = d?["PresentPercent"],
            });
        }
        return new { date = Iso(date), classSections = list, onlyYourClasses = RestrictTo is not null };
    }

    private async Task<object> SchoolStrengthAsync()
    {
        if (!await rights.HasAsync(user, "DASHBOARD", RightType.View) || user.IsTeacher()) return NoRight("the school strength");
        return Rows(await db.FetchAsync("SchoolAcad.FetchDashboardClassWise"), "ClassName", "Sections", "Capacity", "Enrolled", "Boys", "Girls", "Others");
    }

    private async Task<object> StaffOnLeaveAsync(DateTime date)
    {
        if (!await rights.HasAsync(user, "LEAVE_APPROVAL", RightType.View) && !await rights.HasAsync(user, "STAFF_ATTENDANCE", RightType.Edit))
            return NoRight("staff leave");
        var day = DateOnly.FromDateTime(date);
        var rows = (await db.FetchAsync("Staff.FetchLeaveRequests", new { Status = (string?)null }))
            .Where(r => r["FromDate"] is DateOnly f && r["ToDate"] is DateOnly t && f <= day && t >= day
                        && r["Status"] is string st && (st.Equals("Approved", StringComparison.OrdinalIgnoreCase) || st.Equals("Pending", StringComparison.OrdinalIgnoreCase)))
            .ToList();
        // the reason is left out: it can be medical or personal
        return new { date = Iso(date), staff = Rows(rows, "StaffName", "StaffCode", "Designation", "LeaveTypeName", "FromDate", "ToDate", "DaySession", "TotalDays", "Status") };
    }

    private async Task<object> StaffAttendanceAsync(DateTime date, int? staffId)
    {
        if (!await rights.HasAsync(user, "STAFF_ATTENDANCE", RightType.View)) return NoRight("staff attendance");
        // without Edit rights the Staff Attendance screen shows only one's own days
        if (!await rights.HasAsync(user, "STAFF_ATTENDANCE", RightType.Edit))
        {
            if (user.StaffId() is not int own) return NoRight("other staff members' attendance");
            if (staffId is not null && staffId != own) return NoRight("other staff members' attendance");
            staffId = own;
        }
        var rows = await db.FetchAsync("Staff.FetchStaffAttendance", new { FromDate = date, ToDate = date, StaffId = staffId });
        return new
        {
            date = Iso(date),
            staff = Rows(rows, "StaffName", "StaffCode", "Designation", "Status", "CheckInTime", "CheckOutTime", "LateMinutes", "EarlyMinutes"),
            note = "Staff with no row have no attendance entry for the date.",
        };
    }

    private async Task<object> HomeworkAsync(int? csa, int? staffId, DateTime? dueFrom, DateTime? dueTo)
    {
        if (!await rights.HasAsync(user, "HOMEWORK", RightType.View)) return NoRight("homework");
        if (user.ActingStaffId() is int own) staffId = own;   // a teacher sees only their own homework, as on the screen
        var rows = await db.FetchAsync("SchoolAcad.FetchHomework", new { ClassSectionAllotmentId = csa, StaffId = staffId });
        rows = rows.Where(r => r["IsActive"] is not false
                && (dueFrom is null || r["DueDate"] is DateOnly a && a >= DateOnly.FromDateTime(dueFrom.Value))
                && (dueTo is null || r["DueDate"] is DateOnly b && b <= DateOnly.FromDateTime(dueTo.Value)))
            .OrderByDescending(r => r["DueDate"] as DateOnly?).ToList();
        return Rows(rows, "ClassSectionName", "SubjectName", "StaffName", "Title", "AssignedDate", "DueDate", "IsPublished", "TotalStudents", "SubmittedCount", "CheckedCount");
    }

    private async Task<object> EventsAsync(DateTime from, DateTime to)
    {
        if (!await AnyAsync("CALENDAR", "EVENT")) return NoRight("the school calendar");
        if (to < from) return Error("'to_date' must be on or after 'from_date'.");
        var rows = await db.FetchAsync("SchoolAcad.FetchAcademicCalendarEvent", new
        {
            ActiveOnly = true, FromDate = from, ToDate = to, ActingStaffId = user.ActingStaffId(), ViewerStudentId = (int?)null,
        });
        return Rows(rows, "EventTitle", "CategoryName", "IsHoliday", "StartDate", "EndDate", "StartTime", "EndTime", "Venue", "IsForAllClasses", "ClassNames", "IsPublished");
    }

    private async Task<object> TestScheduleAsync(DateTime from, DateTime to, int? csa)
    {
        if (!await rights.HasAsync(user, "TEST_SCHEDULE", RightType.View)) return NoRight("the test schedule");
        if (to < from) return Error("'to_date' must be on or after 'from_date'.");
        var f = DateOnly.FromDateTime(from); var t = DateOnly.FromDateTime(to);
        var rows = (await db.FetchAsync("SchoolAcad.FetchTestSchedule", new { ActiveOnly = true, ClassSectionAllotmentId = csa, ActingStaffId = user.ActingStaffId() }))
            .Where(r => r["TestDate"] is DateOnly d && d >= f && d <= t)
            .OrderBy(r => (DateOnly)r["TestDate"]!).ToList();
        return Rows(rows, "TestName", "TestType", "ClassSectionName", "SubjectName", "TestDate", "StartTime", "EndTime", "RoomNo", "InvigilatorName", "TeacherName", "MaxMarks", "MarkStatus", "IsRetest");
    }

    private async Task<object> BirthdaysAsync(int days)
    {
        if (!await rights.HasAsync(user, "DASHBOARD", RightType.View)) return NoRight("birthdays");
        days = Math.Clamp(days, 0, 30);
        // the date of birth and age are left out: only the coming birthday is sent
        return Rows(await db.FetchAsync("SchoolAcad.FetchBirthdays", new { Days = (byte)days }), "PersonType", "PersonName", "Detail", "ClassName", "SectionName", "Department", "NextBirthday", "DaysAway");
    }

    private async Task<object> SchoolOverviewAsync()
    {
        if (!await rights.HasAsync(user, "DASHBOARD", RightType.View) || user.IsTeacher()) return NoRight("the whole-school figures");
        var c = await db.FetchOneAsync("SchoolAcad.FetchDashboardCounts") ?? new Dictionary<string, object?>();
        object? V(string k) => c.TryGetValue(k, out var v) ? v : null;
        decimal N(string k) => V(k) is { } v ? Convert.ToDecimal(v, CultureInfo.InvariantCulture) : 0;
        var marked = N("PresentCount") + N("AbsentCount") + N("LeaveCount") + N("HalfDayCount");
        return new
        {
            academicYear = V("CurrentYearName"),
            students = new { active = V("ActiveStudents"), boys = V("MaleStudents"), girls = V("FemaleStudents"), other = V("OtherGenderStudents"), hostel = V("HostelStudents"), dayScholars = V("DayScholarStudents"), discontinued = V("DiscontinuedStudents"), tc = V("TcStudents"), newAdmissionsThisYear = V("NewAdmissions"), pendingApplications = V("PendingApplications") },
            staff = new { total = V("TotalStaff"), teaching = V("TeachingStaff"), nonTeaching = V("NonTeachingStaff") },
            attendance = new
            {
                attendanceDate = V("AttendanceDate"), isToday = V("AttendanceDate") is DateOnly d && d == DateOnly.FromDateTime(DateTime.Today),
                present = V("PresentCount"), absent = V("AbsentCount"), leave = V("LeaveCount"), halfDay = V("HalfDayCount"), studentsMarked = marked,
                sectionsMarked = V("SectionsMarked"), sectionsTotal = V("ClassSections"),
                presentPercent = marked > 0 ? Math.Round((N("PresentCount") + 0.5m * N("HalfDayCount")) * 100 / marked, 1) : (decimal?)null,
                yearPresentPercent = V("YearAttendancePercent"),
            },
            work = new { openHomework = V("OpenHomework"), upcomingTestPapers = V("UpcomingPapers"), lessonPlansToReview = V("LessonPlansToReview"), marksToVerify = V("MarksToVerify") },
        };
    }

    private async Task<object> FeeSummaryAsync()
    {
        if (!await AnyAsync("FEE_DASHBOARD", "FEE_REPORTS")) return NoRight("the fee figures");
        var t = await db.FetchOneAsync("Fees.FetchFeeDashboard", new { FinYearId = (short?)null }) ?? new Dictionary<string, object?>();
        var today = DateTime.Today;
        var modes = await db.FetchAsync("Fees.FetchFeeCollectionSummary", new { FromDate = today, ToDate = today, GroupBy = "Mode" });
        object? V(string k) => t.TryGetValue(k, out var v) ? v : null;
        return new
        {
            financialYear = V("YearName"),
            raised = V("Demand"), collected = V("Collected"), balance = V("Balance"), overdue = V("Overdue"), studentsWithOverdue = V("OverdueStudents"),
            today = new { date = Iso(today), collected = V("TodayCollected"), receipts = V("TodayReceipts"), byMode = Rows(modes, "Label", "Receipts", "Amount") },
            openCounters = V("OpenCounters"),
            currency = "INR (Rs)",
        };
    }

    private async Task<object> FeeCollectionAsync(DateTime from, DateTime to, string? groupBy)
    {
        if (!await AnyAsync("FEE_DASHBOARD", "FEE_REPORTS")) return NoRight("fee collection");
        if (to < from) return Error("'to_date' must be on or after 'from_date'.");
        if ((to - from).TotalDays > 366) return Error("Ask for at most one year at a time.");
        var g = (groupBy ?? "Day").Trim().ToLowerInvariant() switch { "mode" => "Mode", "class" => "Class", "fee" or "head" or "feehead" => "Fee", _ => "Day" };
        var rows = await db.FetchAsync("Fees.FetchFeeCollectionSummary", new { FromDate = from, ToDate = to, GroupBy = g });
        return new
        {
            from = Iso(from), to = Iso(to), groupBy = g,
            total = rows.Sum(r => r["Amount"] is { } a ? Convert.ToDecimal(a, CultureInfo.InvariantCulture) : 0),
            receipts = g is "Day" or "Mode" ? rows.Sum(r => r["Receipts"] is { } x ? Convert.ToInt32(x) : 0) : (int?)null,
            groups = Rows(rows, "Label", "Receipts", "Students", "Amount"),
            note = g == "Day" ? "Days with no row had no collection." : null,
        };
    }

    private async Task<object> FeePendingAsync(string? className, bool overdueOnly)
    {
        if (!await rights.HasAsync(user, "FEE_OUTSTANDING", RightType.View)) return NoRight("pending fees");
        var t = await db.FetchOneAsync("Fees.FetchFeeDashboard", new { FinYearId = (short?)null });
        if (t?["FinYearId"] is not { } fy) return Error("No current financial year is set up for fees.");
        var rows = await db.FetchAsync("Fees.FetchFeeOutstanding", new { FinYearId = Convert.ToInt16(fy), ClassId = (int?)null, OverdueOnly = overdueOnly });
        var q = Norm(className);
        if (q.Length > 0)
        {
            var exact = rows.Where(r => Norm(S(r, "ClassName")) == q).ToList();
            rows = exact.Count > 0 ? exact : rows.Where(r => Norm(S(r, "ClassName")).Contains(q) || Norm(S(r, "ClassSectionName")).Contains(q)).ToList();
        }
        decimal Sum(string k) => rows.Sum(r => r[k] is { } v ? Convert.ToDecimal(v, CultureInfo.InvariantCulture) : 0);
        // parent phone numbers, gender and photos are left out
        var top = rows.OrderByDescending(r => r["Balance"] is { } b ? Convert.ToDecimal(b, CultureInfo.InvariantCulture) : 0).ToList();
        return new
        {
            financialYear = t["YearName"], className = className, overdueOnly,
            students = rows.Count, totalBalance = Sum("Balance"), totalOverdue = Sum("Overdue"),
            studentsOverdue = rows.Count(r => r["Overdue"] is { } o && Convert.ToDecimal(o, CultureInfo.InvariantCulture) > 0),
            largest = Rows(top, "StudentName", "AdmissionNo", "ClassSectionName", "Balance", "Overdue", "DaysOverdue", "NextDue"),
            currency = "INR (Rs)",
        };
    }

    // ------------------------------------------------------------------ rights helpers

    private int? RestrictTo => user.IsTeacher() ? user.StaffId() ?? NoStaff : null;

    private async Task<object?> AttendanceDeniedAsync(int csa, DateTime date)
    {
        if (!await rights.HasAsync(user, "ATTENDANCE", RightType.View)) return NoRight("student attendance");
        if (RestrictTo is null) return null;
        var mine = await db.FetchAsync("SchoolAcad.FetchStaffClassSections", new { StaffId = RestrictTo, OnDate = date });
        return mine.Any(r => Convert.ToInt32(r["ClassSectionAllotmentId"]) == csa) ? null
            : Error("This class-section is not one of your classes, so its attendance cannot be shown to you.");
    }

    private async Task<bool> AnyAsync(params string[] screens)
    {
        foreach (var s in screens) if (await rights.HasAsync(user, s, RightType.View)) return true;
        return false;
    }

    private static object NoRight(string what) => Error($"The person asking does not have rights to see {what} (Screen Rights). Tell them to ask the administrator.");
    private static object Error(string message) => new { error = message };

    // ------------------------------------------------------------------ shaping

    /// <summary>Only the named columns (a tuple renames one), at most <see cref="MaxRows"/> rows.</summary>
    private static object Rows(List<Dictionary<string, object?>> rows, params object[] columns)
    {
        var cols = columns.Select(c => c is ValueTuple<string, string> t ? (Out: t.Item1, In: t.Item2) : (Out: (string)c, In: (string)c)).ToArray();
        return new
        {
            count = rows.Count,
            rows = rows.Take(MaxRows).Select(r => cols.ToDictionary(c => c.Out, c => r.TryGetValue(c.In, out var v) ? v : null)).ToList(),
            more = rows.Count > MaxRows ? $"{rows.Count - MaxRows} more rows not shown; ask a narrower question." : null,
        };
    }

    private static readonly string[] Days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    private static string DayName(int day) => day is >= 1 and <= 6 ? Days[day] : day.ToString();
    private static int DayNo(DateTime d) => d.DayOfWeek == DayOfWeek.Sunday ? 0 : (int)d.DayOfWeek;   // 1 = Monday … 6 = Saturday
    private static string Iso(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private async Task<List<Dictionary<string, object?>>> PeriodsAsync() => await db.FetchAsync("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true });
    private static Dictionary<string, object?>? Period(List<Dictionary<string, object?>> periods, object? id) => periods.FirstOrDefault(p => Equals(Convert.ToInt32(p["PeriodId"]), Convert.ToInt32(id)));
    private static int PeriodOrder(List<Dictionary<string, object?>> periods, object? id) => Period(periods, id)?["PeriodNo"] is { } n ? Convert.ToInt32(n) : 99;
    private static string PeriodLabel(List<Dictionary<string, object?>> periods, object? id)
        => Period(periods, id) is { } p ? $"{p["PeriodName"]} ({p["StartTime"]}-{p["EndTime"]})" : $"Period {id}";

    private static bool Same(object? a, int b) => a is not null && Convert.ToInt32(a) == b;
    private static string S(Dictionary<string, object?> r, string k) => r.TryGetValue(k, out var v) ? v?.ToString() ?? "" : "";
    private static bool Has(Dictionary<string, object?> r, string k, string q) => S(r, k).Contains(q, StringComparison.OrdinalIgnoreCase);
    private static string Norm(string? s) => string.Join(' ', (s ?? "").ToLowerInvariant().Replace("class", " ").Replace("-", " ").Replace("std", " ")
        .Split(' ', StringSplitOptions.RemoveEmptyEntries));

    // ------------------------------------------------------------------ reading the input Claude sent

    private sealed class BadInput(string message) : Exception(message);

    private static string? Str(IReadOnlyDictionary<string, JsonElement> i, string k)
        => i.TryGetValue(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static int? IntOpt(IReadOnlyDictionary<string, JsonElement> i, string k)
    {
        if (!i.TryGetValue(k, out var v) || v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n)) return n;
        if (v.ValueKind == JsonValueKind.String && int.TryParse(v.GetString(), out n)) return n;
        throw new BadInput($"'{k}' must be a whole number.");
    }

    private static bool Bool(IReadOnlyDictionary<string, JsonElement> i, string k)
        => i.TryGetValue(k, out var v) && (v.ValueKind == JsonValueKind.True || (v.ValueKind == JsonValueKind.String && bool.TryParse(v.GetString(), out var b) && b));

    private static int Int(IReadOnlyDictionary<string, JsonElement> i, string k) => IntOpt(i, k) ?? throw new BadInput($"'{k}' is needed.");

    private static DateTime? DateOpt(IReadOnlyDictionary<string, JsonElement> i, string k)
    {
        var s = Str(i, k);
        if (string.IsNullOrWhiteSpace(s)) return null;
        return DateTime.TryParseExact(s.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && d.Year is > 2000 and < 2100
            ? d : throw new BadInput($"'{k}' must be a date as yyyy-MM-dd.");
    }

    private static DateTime Date(IReadOnlyDictionary<string, JsonElement> i, string k) => DateOpt(i, k) ?? throw new BadInput($"'{k}' is needed (yyyy-MM-dd).");
}
