using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

[ApiController, Authorize, Route("api/users"), ScreenRight("USERS")]
public class UsersController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(await db.FetchAsync("HR.FetchUsers"));

    /// <summary>Saves a login. UserId 0 adds one. The password is hashed here; blank on edit keeps the old one.</summary>
    [HttpPost, ScreenRight("USERS", Right = RightType.View)]   // Add/Edit checked below once the key is known
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        var editId = body.TryGetProperty("userId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var rights = HttpContext.RequestServices.GetRequiredService<RightsService>();
        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, "USERS", right)) return RightsService.Forbidden(right);

        var password = body.TryGetProperty("password", out var pw) ? pw.GetString() : null;
        if (editId == 0 && (password?.Length ?? 0) < 8 || editId != 0 && !string.IsNullOrEmpty(password) && password.Length < 8)
            return BadRequest(new { message = "Password must be at least 8 characters." });

        var server = User.Audit();
        server["EditId"] = editId;
        server["PasswordHash"] = string.IsNullOrEmpty(password) ? null : PasswordHasher.Hash(password);
        var r = await db.MergeAsync("HR.MergeUsers", await db.BindAsync("HR.MergeUsers", body, server));
        if (editId != 0) guard.Forget(User.SchoolCode()!, (short)editId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

[ApiController, Authorize, Route("api/screen-rights"), ScreenRight("SCREEN_RIGHTS")]
public class ScreenRightsController(SchoolDb db) : ControllerBase
{
    [HttpGet("roles")]
    public async Task<IActionResult> Roles() => Ok(await db.FetchAsync("HR.FetchRoleMaster", new { ActiveOnly = false }));

    [HttpPost("roles")]
    public async Task<IActionResult> SaveRole([FromBody] JsonElement body)
    {
        var server = User.Audit();
        server["EditId"] = body.TryGetProperty("roleId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var r = await db.MergeAsync("HR.MergeRoleMaster", await db.BindAsync("HR.MergeRoleMaster", body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Staff logins (not Admin / Student) with whether they follow their role or have their own screens.</summary>
    [HttpGet("users")]
    public async Task<IActionResult> StaffUsers() => Ok(await db.FetchAsync("HR.FetchRightsUsers"));

    [HttpGet("users/{userId:int}")]
    public async Task<IActionResult> UserRights(int userId) => Ok(await db.FetchAsync("HR.FetchUserScreenRights", new { UserId = userId }));

    public record UserRightsRequest(bool Custom, JsonElement? Rows);

    /// <summary>Custom = true: the login gets only the screens in Rows. false: it follows its role again.</summary>
    [HttpPut("users/{userId:int}")]
    public async Task<IActionResult> SaveUserRights(int userId, UserRightsRequest req)
    {
        var p = new DynamicParameters(new { UserId = userId, req.Custom, RightsJson = req.Rows?.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        var r = await db.MergeAsync("HR.MergeUserScreenRights", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("{roleId:int}")]
    public async Task<IActionResult> Get(int roleId) => Ok(await db.FetchAsync("HR.FetchRoleScreenRights", new { RoleId = roleId }));

    [HttpPut("{roleId:int}")]
    public async Task<IActionResult> Save(int roleId, [FromBody] JsonElement rows)
    {
        var p = new DynamicParameters(new { RoleId = roleId, RightsJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        var r = await db.MergeAsync("HR.MergeRoleScreenRights", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

[ApiController, Authorize, Route("api/dashboard"), ScreenRight("DASHBOARD")]
public class DashboardController(SchoolDb db) : ControllerBase
{
    /// <summary>
    /// Everything the dashboard shows, in one call: counts, class-wise strength, top students, the attendance trend
    /// and upcoming events. Students do not get other students' names (top students).
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var student = User.IsStudent();
        var today = DateTime.Today;
        var events = await db.FetchAsync("SchoolAcad.FetchAcademicCalendarEvent", new
        {
            ActiveOnly = true, FromDate = today, ToDate = today.AddDays(60),
            ActingStaffId = User.ActingStaffId(), ViewerStudentId = student ? User.StudentId() ?? -1 : (int?)null,
        });
        return Ok(new
        {
            counts = await db.FetchOneAsync("SchoolAcad.FetchDashboardCounts"),
            classWise = await db.FetchAsync("SchoolAcad.FetchDashboardClassWise"),
            topStudents = student ? [] : await db.FetchAsync("SchoolAcad.FetchDashboardTopStudents", new { Top = 5 }),
            attendanceTrend = await db.FetchAsync("SchoolAcad.FetchDashboardAttendanceTrend", new { Days = 10 }),
            upcomingEvents = events.Take(5),
            // today's and the next 7 days' birthdays of students and staff (staff dashboards only)
            birthdays = student ? [] : await db.FetchAsync("SchoolAcad.FetchBirthdays", new { Days = 7 }),
        });
    }

    /// <summary>The signed-in student's or staff member's own birthday wish: { isBirthday, name, age }.</summary>
    [HttpGet("my-birthday")]
    public async Task<IActionResult> MyBirthday()
    {
        var (type, id) = User.IsStudent() ? ("Student", User.StudentId()) : ("Staff", User.StaffId());
        if (id is null) return Ok(new { isBirthday = false });
        var me = (await db.FetchAsync("SchoolAcad.FetchBirthdays", new { Days = 0 }))
            .FirstOrDefault(b => (string?)b["PersonType"] == type && Equals(b["PersonId"], id.Value));
        return Ok(me is null ? new { isBirthday = false, name = (object?)null, isStudent = false }
                             : new { isBirthday = true, name = me["PersonName"], isStudent = type == "Student" });
    }

    private static int DayOfWeekToday() => ((int)DateTime.Today.DayOfWeek + 6) % 7 + 1;   // 1 = Monday

    /// <summary>
    /// Teacher dashboard: today's periods (with substitutions), the week's timetable for teaching hours, the class
    /// they are class teacher of with today's attendance, homework to check, assignments, lesson plans, test papers,
    /// upcoming events and announcements.
    /// </summary>
    [HttpGet("teacher")]
    public async Task<IActionResult> Teacher()
    {
        if (User.StaffId() is not int staffId) return Ok(new { linked = false });
        var today = DateTime.Today;
        var dateArg = today;

        var profile = await db.FetchOneAsync("Staff.FetchBasicInfo", new { StaffId = staffId });
        var alt = await db.FetchAsync("SchoolAcad.FetchAlternateTimetable", new { AlternateDate = dateArg });
        // class teacher of: this academic year only (last year's sections keep the same class teacher)
        var currentYear = (await db.FetchAsync("SchoolAcad.FetchAllAcadYear", new { }))
            .FirstOrDefault(y => y["IsActive"] is true)?["AcadYearId"];
        var classTeacherOf = (await db.FetchAsync("SchoolAcad.FetchClassSectionAllotment", new { ActiveOnly = true }))
            .Where(c => c["ClassTeacherStaffId"] is int s && s == staffId && Equals(c["AcadYearId"], currentYear)).ToList();

        var myClasses = new List<object>();
        foreach (var c in classTeacherOf)
        {
            var students = await db.FetchAsync("SchoolAcad.FetchStudentAttendance", new { ClassSectionAllotmentId = c["ClassSectionAllotmentId"], AttendanceDate = dateArg });
            myClasses.Add(new
            {
                classSectionAllotmentId = c["ClassSectionAllotmentId"], classSectionName = c["ClassSectionName"], strength = students.Count,
                marked = students.Count(s => s["AttendanceStatus"] is not null),
                fullDay = students.Count(s => s["AttendanceStatus"] is "P"), halfDay = students.Count(s => s["AttendanceStatus"] is "H"),
                absent = students.Count(s => s["AttendanceStatus"] is "A" or "L"),
            });
        }

        return Ok(new
        {
            linked = true,
            today = DateOnly.FromDateTime(today),
            dayOfWeek = DayOfWeekToday(),
            profile,
            periods = await db.FetchAsync("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true }),
            week = await db.FetchAsync("SchoolAcad.FetchMyTimetable", new { StaffId = staffId }),
            // my periods today that someone else covers, and periods I cover for someone else
            coveredForMe = alt.Where(a => a["StaffId"] is int s && s == staffId && a["SubstituteStaffId"] is not null),
            iAmCovering = alt.Where(a => a["SubstituteStaffId"] is int s && s == staffId),
            myClasses,
            homework = await db.FetchAsync("SchoolAcad.FetchHomework", new { StaffId = staffId }),
            assignments = await db.FetchAsync("SchoolAcad.FetchAssignment", new { ActiveOnly = true, ActingStaffId = staffId }),
            lessonPlans = await db.FetchAsync("SchoolAcad.FetchLessonPlan", new { TeacherStaffId = staffId }),
            papers = (await db.FetchAsync("SchoolAcad.FetchTestSchedule", new { ActiveOnly = true, ActingStaffId = staffId })),
            events = (await db.FetchAsync("SchoolAcad.FetchAcademicCalendarEvent", new
            {
                ActiveOnly = true, FromDate = today, ToDate = today.AddDays(30), ActingStaffId = staffId,
            })).Take(6),
            announcements = (await db.FetchAsync("SchoolAcad.FetchAnnouncement", new { ActiveOnly = true, ActingStaffId = staffId })).Take(5),
        });
    }

    /// <summary>
    /// Student dashboard: profile, attendance (FN / AN history), rank and marks in the latest test, timetable,
    /// homework, assignments, upcoming tests, events and announcements. Only for the signed-in student.
    /// </summary>
    [HttpGet("student")]
    public async Task<IActionResult> Student()
    {
        if (User.StudentId() is not int studentId) return Ok(new { linked = false });
        var today = DateTime.Today;
        var profile = await db.FetchOneAsync("SchoolAcad.FetchStudAdmnInfo", new { StudentId = studentId });
        var csa = profile?["ClassSectionAllotmentId"] as int?;

        // rank: the most recent test in which this student has marks; rank among the class-section by total marks
        object? result = null;
        if (csa is not null)
        {
            var tests = (await db.FetchAsync("SchoolAcad.FetchTestMaster", new { ActiveOnly = true }))
                .OrderByDescending(t => t["StartDate"] as DateOnly? ?? DateOnly.MinValue);
            foreach (var t in tests)
            {
                var rows = await db.FetchAsync("SchoolAcad.FetchGradeCard", new { TestId = t["TestId"], ClassSectionAllotmentId = csa });
                if (!rows.Any(r => r["StudentId"] is int s && s == studentId && r["FinalMarks"] is not null)) continue;
                var totals = rows.GroupBy(r => (int)r["StudentId"]!).Select(g => new
                {
                    StudentId = g.Key,
                    Total = g.Sum(r => r["FinalMarks"] is decimal m ? m : 0m),
                    Max = g.Where(r => r["FinalMarks"] is not null || r["IsAbsent"] is true).Sum(r => (decimal)r["MaxMarks"]!),
                }).OrderByDescending(x => x.Max == 0 ? 0 : x.Total / x.Max).ToList();
                var mine = totals.First(x => x.StudentId == studentId);
                var rank = 1 + totals.Count(x => x.Max > 0 && mine.Max > 0 && x.Total / x.Max > mine.Total / mine.Max);
                result = new
                {
                    testName = t["TestName"], rank, outOf = totals.Count, total = mine.Total, max = mine.Max,
                    percent = mine.Max == 0 ? (decimal?)null : Math.Round(mine.Total * 100 / mine.Max, 1),
                    subjects = rows.Where(r => r["StudentId"] is int s && s == studentId).Select(r => new
                    {
                        subjectName = r["SubjectName"], marks = r["FinalMarks"], maxMarks = r["MaxMarks"], gradeName = r["GradeName"],
                        isPass = r["IsPass"], isAbsent = r["IsAbsent"], markStatus = r["MarkStatus"],
                    }),
                };
                break;
            }
        }

        return Ok(new
        {
            linked = true,
            today = DateOnly.FromDateTime(today),
            dayOfWeek = DayOfWeekToday(),
            profile,
            attendance = await db.FetchAsync("SchoolAcad.FetchStudentAttendanceHistory", new { StudentId = studentId }),
            result,
            periods = await db.FetchAsync("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true }),
            week = await db.FetchAsync("SchoolAcad.FetchMyTimetable", new { StudentId = studentId }),
            homework = await db.FetchAsync("SchoolAcad.FetchStudentHomework", new { StudentId = studentId }),
            assignments = await db.FetchAsync("SchoolAcad.FetchAssignment", new { ActiveOnly = true, ViewerStudentId = studentId }),
            tests = (await db.FetchAsync("SchoolAcad.FetchTestSchedule", new { ActiveOnly = true, ViewerStudentId = studentId }))
                .Where(p => p["TestDate"] is DateOnly d && d >= DateOnly.FromDateTime(today)).OrderBy(p => p["TestDate"]).Take(6),
            events = (await db.FetchAsync("SchoolAcad.FetchAcademicCalendarEvent", new
            {
                ActiveOnly = true, FromDate = today, ToDate = today.AddDays(45), ViewerStudentId = studentId,
            })).Take(6),
            announcements = (await db.FetchAsync("SchoolAcad.FetchAnnouncement", new { ActiveOnly = true, ViewerStudentId = studentId })).Take(5),
        });
    }
}

/// <summary>Staff Details: staff master with an optional login per staff member (Staff.MergeBasicInfo).</summary>
[ApiController, Authorize, Route("api/staff"), ScreenRight("STAFF")]
public class StaffController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] bool? active, [FromQuery] string? type, [FromQuery] string? q)
        => Ok(await db.FetchAsync("Staff.FetchBasicInfo", new
        {
            ActiveOnly = active,
            StaffType = string.IsNullOrWhiteSpace(type) ? null : type,
            Search = string.IsNullOrWhiteSpace(q) ? null : q.Trim(),
        }));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
        => await db.FetchOneAsync("Staff.FetchBasicInfo", new { StaffId = id }) is { } row ? Ok(row) : NotFound();

    [HttpGet("suggestions")]
    public async Task<IActionResult> Suggestions()
    {
        var rows = await db.FetchAsync("Staff.FetchStaffSuggestions");
        return Ok(new
        {
            designations = rows.Where(r => (string)r["Kind"]! == "Designation").Select(r => r["Value"]),
            departments = rows.Where(r => (string)r["Kind"]! == "Department").Select(r => r["Value"]),
        });
    }

    [HttpPost, ScreenRight("STAFF", Right = RightType.View)]   // Add/Edit checked below once the key is known
    public async Task<IActionResult> Save([FromBody] JsonElement body, [FromServices] RightsService rights)
    {
        var editId = body.TryGetProperty("staffId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, "STAFF", right)) return RightsService.Forbidden(right);

        var createLogin = body.TryGetProperty("createLogin", out var cl) && cl.ValueKind == JsonValueKind.True;
        var password = body.TryGetProperty("password", out var pw) ? pw.GetString() : null;
        if (createLogin && (password?.Length ?? 0) < 8)
            return BadRequest(new { message = "Login password must be at least 8 characters." });

        var server = User.Audit();
        server["EditId"] = editId;
        server["PasswordHash"] = createLogin ? PasswordHasher.Hash(password!) : null;
        var r = await db.MergeAsync("Staff.MergeBasicInfo", await db.BindAsync("Staff.MergeBasicInfo", body, server));
        return r.Ok ? Ok(new { message = r.Message, staffCode = r.Get<string>("StaffCode") }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Application usage time. The browser posts a heartbeat about once a minute while the tab is visible and the user
/// is active; the seconds are added per user, day and screen (HR.UserUsageDaily). Admins see the report.
/// </summary>
[ApiController, Authorize, Route("api/usage")]
public class UsageController(SchoolDb db) : ControllerBase
{
    public record Beat(string? ScreenCode, int Seconds);

    [HttpPost("beat")]
    public async Task<IActionResult> Heartbeat(Beat beat)
    {
        var p = new Dapper.DynamicParameters(new
        {
            UserId = User.UserId(), beat.ScreenCode, Seconds = Math.Clamp(beat.Seconds, 0, 120), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("HR.MergeUserUsage", p);
        return r.Ok ? NoContent() : BadRequest(new { message = r.Message });
    }

    /// <summary>The signed-in user's own time: today and the last 7 days.</summary>
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var today = DateTime.Today;
        var days = await db.FetchAsync("HR.FetchUsageByDay", new { FromDate = today.AddDays(-6), ToDate = today, UserId = User.UserId() });
        return Ok(new { days });
    }

    [HttpGet("report"), ScreenRight("USAGE_REPORT")]
    public async Task<IActionResult> Report([FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] short? userId)
    {
        if (to < from) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        if (to.DayNumber - from.DayNumber > 366) return BadRequest(new { message = "Pick a range of one year or less." });
        var args = new { FromDate = from.ToDateTime(TimeOnly.MinValue), ToDate = to.ToDateTime(TimeOnly.MinValue), UserId = userId };
        return Ok(new
        {
            users = await db.FetchAsync("HR.FetchUsageSummary", args),
            days = await db.FetchAsync("HR.FetchUsageByDay", args),
            screens = await db.FetchAsync("HR.FetchUsageByScreen", args),
        });
    }
}
