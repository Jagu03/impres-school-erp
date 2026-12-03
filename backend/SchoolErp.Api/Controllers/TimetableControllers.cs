using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public static class SchoolWeek
{
    /// <summary>Working days in the timetable: 1 = Monday … 6 = Saturday.</summary>
    public static readonly object[] Days =
    [
        new { day = 1, name = "Monday" }, new { day = 2, name = "Tuesday" }, new { day = 3, name = "Wednesday" },
        new { day = 4, name = "Thursday" }, new { day = 5, name = "Friday" }, new { day = 6, name = "Saturday" },
    ];
}

/// <summary>One option of an elective split: the subject-teacher pair and its room.</summary>
public record TimetableSplitEntry(int TeacherSubjectAllotmentId, int? RoomId);

/// <summary>
/// A timetable cell. Normal period: TeacherSubjectAllotmentId (+ RoomId); null clears the cell.
/// Elective split: ElectiveGroupId + Entries — the options run in parallel, each in its own room.
/// </summary>
public record TimetableCellRequest(int DayOfWeek, int PeriodId, int? TeacherSubjectAllotmentId, int? RoomId,
    int? ElectiveGroupId = null, List<TimetableSplitEntry>? Entries = null);

/// <summary>Timetable Planner (SchoolAcad.ClassTimetable): weekly grid per class-section.</summary>
[ApiController, Authorize, Route("api/timetable"), ScreenRight("TIMETABLE")]
public class TimetableController(SchoolDb db) : ControllerBase
{
    [HttpGet("{classSectionAllotmentId:int}")]
    public async Task<IActionResult> Get(int classSectionAllotmentId) => Ok(new
    {
        days = SchoolWeek.Days,
        periods = await db.FetchAsync("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true }),
        entries = await db.FetchAsync("SchoolAcad.FetchClassTimetable", new { ClassSectionAllotmentId = classSectionAllotmentId }),
        allotments = await db.FetchAsync("SchoolAcad.FetchTeacherSubjectAllotment", new { ActiveOnly = true, ClassSectionAllotmentId = classSectionAllotmentId }),
        rooms = await db.FetchAsync("SchoolAcad.FetchRoomMaster", new { ActiveOnly = true }),
        electiveGroups = await db.FetchAsync("SchoolAcad.FetchClassElectiveGroups", new { ClassSectionAllotmentId = classSectionAllotmentId }),
        // periods per week declared in Class-Subject Allocation vs placed in the timetable
        hours = await db.FetchAsync("SchoolAcad.FetchClassSubjectHours", new { ClassSectionAllotmentId = classSectionAllotmentId }),
        // finalized for a range that has not ended: the grid is read-only (Timetable Finalization)
        locked = await db.FetchOneAsync("SchoolAcad.FetchTimetableLock", new { ClassSectionAllotmentId = classSectionAllotmentId }),
    });

    /// <summary>Sets one cell. A null TeacherSubjectAllotmentId (and no ElectiveGroupId) clears it.</summary>
    [HttpPut("{classSectionAllotmentId:int}/cell"), ScreenRight("TIMETABLE", Right = RightType.Edit)]
    public async Task<IActionResult> SetCell(int classSectionAllotmentId, TimetableCellRequest req)
    {
        var split = req.ElectiveGroupId is not null;
        var p = new DynamicParameters(new
        {
            ClassSectionAllotmentId = classSectionAllotmentId, req.DayOfWeek, req.PeriodId,
            TeacherSubjectAllotmentId = split ? null : req.TeacherSubjectAllotmentId,
            RoomId = split ? null : req.RoomId,
            req.ElectiveGroupId,
            // OPENJSON paths are case-sensitive: PascalCase keys
            EntriesJson = split ? JsonSerializer.Serialize(req.Entries ?? []) : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeClassTimetable", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>A teacher's own periods, or a student's class timetable.</summary>
    [HttpGet("my")]
    public async Task<IActionResult> My()
    {
        var staffId = User.StaffId();
        var studentId = User.StudentId();
        var cells = staffId is null && studentId is null
            ? []
            : await db.FetchAsync("SchoolAcad.FetchMyTimetable", new { StaffId = studentId is null ? staffId : null, StudentId = studentId });
        return Ok(new
        {
            days = SchoolWeek.Days,
            periods = await db.FetchAsync("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true }),
            cells,
            title = studentId is not null ? "My class timetable" : staffId is not null ? "My teaching timetable"
                  : "Your login is not linked to a staff record",
        });
    }
}

/// <summary>Alternative Timetable (SchoolAcad.AlternateTimetable): substitutes for a date.</summary>
[ApiController, Authorize, Route("api/alt-timetable"), ScreenRight("ALT_TIMETABLE")]
public class AlternateTimetableController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> ForDate([FromQuery] DateOnly date, [FromQuery] int? staffId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchAlternateTimetable",
            new { AlternateDate = date.ToDateTime(TimeOnly.MinValue), StaffId = staffId }));

    /// <summary>Adds, changes or (IsActive = false) removes the substitution for one period on one date.</summary>
    [HttpPut, ScreenRight("ALT_TIMETABLE", Right = RightType.Edit)]
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        var proc = "SchoolAcad.MergeAlternateTimetable";
        var r = await db.MergeAsync(proc, await db.BindAsync(proc, body, User.Audit()));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Student Attendance. Teachers see and mark only their own classes (class teacher, timetable, or substitute that
/// day); the procedures enforce it. Admin and custom roles with Attendance rights use every class.
/// </summary>
[ApiController, Authorize, Route("api/attendance"), ScreenRight("ATTENDANCE")]
public class AttendanceController(SchoolDb db) : ControllerBase
{
    private const int NoStaff = -1;   // a teacher login without a staff record sees no classes
    private int? RestrictTo => User.IsTeacher() ? User.StaffId() ?? NoStaff : null;

    private async Task<bool> CanUseAsync(int csa, DateOnly date)
        => RestrictTo is null
           || (await db.FetchAsync("SchoolAcad.FetchStaffClassSections", new { StaffId = RestrictTo, OnDate = date.ToDateTime(TimeOnly.MinValue) }))
              .Any(r => (int)r["ClassSectionAllotmentId"]! == csa);

    private ObjectResult NotYourClass() => StatusCode(403, new
    {
        message = "You can take attendance only for classes you are class teacher of, teach in the timetable, or substitute in that day.",
    });

    [HttpGet("classes")]
    public async Task<IActionResult> Classes([FromQuery] DateOnly? date)
        => Ok(await db.FetchAsync("SchoolAcad.FetchStaffClassSections",
            new { StaffId = RestrictTo, OnDate = (date ?? DateOnly.FromDateTime(DateTime.Today)).ToDateTime(TimeOnly.MinValue) }));

    [HttpGet("{csa:int}")]
    public async Task<IActionResult> Get(int csa, [FromQuery] DateOnly date)
    {
        if (!await CanUseAsync(csa, date)) return NotYourClass();
        var d = date.ToDateTime(TimeOnly.MinValue);
        var students = await db.FetchAsync("SchoolAcad.FetchStudentAttendance", new { ClassSectionAllotmentId = csa, AttendanceDate = d });
        // a Holiday / Exam Holiday event for every class or for this class: no attendance that day
        var holiday = await db.FetchOneAsync("SchoolAcad.FetchHolidayOnDate", new { OnDate = d, ClassSectionAllotmentId = csa });
        return Ok(new
        {
            students,
            marked = students.Any(s => s["AttendanceStatus"] is not null),
            holiday = holiday?["EventTitle"],
            holidayCategory = holiday?["CategoryName"],
            holidayColor = holiday?["ColorCode"],
            isSunday = date.DayOfWeek == DayOfWeek.Sunday,
        });
    }

    /// <summary>
    /// Body: [{ "StudentId": 1, "ForenoonStatus": "P", "AfternoonStatus": "O", "Remarks": "..." }, ...] — each session
    /// P (present), A (absent), L (leave) or O (on duty: away for the school, counts as present).
    /// The day counts 1 when both sessions are present / on duty and 0.5 when one is. ("AttendanceStatus" alone still works.)
    /// </summary>
    [HttpPut("{csa:int}"), ScreenRight("ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> Save(int csa, [FromQuery] DateOnly date, [FromBody] JsonElement marks)
    {
        var p = new DynamicParameters(new
        {
            ClassSectionAllotmentId = csa, AttendanceDate = date.ToDateTime(TimeOnly.MinValue), AttendanceJson = marks.GetRawText(),
            RestrictToStaffId = RestrictTo, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeStudentAttendance", p);
        if (r.Ok) return Ok(new { message = r.Message });
        return r.Message.StartsWith("You can take attendance only") ? NotYourClass() : BadRequest(new { message = r.Message });
    }

    /// <summary>Day-wise totals for the analytics charts (present / half / absent / leave / on duty per day).</summary>
    [HttpGet("{csa:int}/daily")]
    public async Task<IActionResult> Daily(int csa, [FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        if (!await CanUseAsync(csa, DateOnly.FromDateTime(DateTime.Today))) return NotYourClass();
        var args = new { ClassSectionAllotmentId = csa, FromDate = from.ToDateTime(TimeOnly.MinValue), ToDate = to.ToDateTime(TimeOnly.MinValue) };
        return Ok(new
        {
            days = await db.FetchAsync("SchoolAcad.FetchAttendanceDaily", args),
            matrix = await db.FetchAsync("SchoolAcad.FetchAttendanceMatrix", args),   // student x day, for the timeline
        });
    }

    [HttpGet("{csa:int}/report")]
    public async Task<IActionResult> Report(int csa, [FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        if (!await CanUseAsync(csa, DateOnly.FromDateTime(DateTime.Today))) return NotYourClass();
        return Ok(await db.FetchAsync("SchoolAcad.FetchAttendanceReport", new
        {
            ClassSectionAllotmentId = csa, FromDate = from.ToDateTime(TimeOnly.MinValue), ToDate = to.ToDateTime(TimeOnly.MinValue),
        }));
    }
}
