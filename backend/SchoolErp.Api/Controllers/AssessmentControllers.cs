using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Mark Entry (MARK_ENTRY) and Mark Verification (MARK_VERIFY) of test papers.
/// Open → (teacher enters marks, submits) → Submitted → (verifier) → Verified, or Return → Open.
/// A teacher works only on papers of their own class-section + subject.
/// </summary>
[ApiController, Authorize, Route("api/marks")]
public class MarksController(SchoolDb db, RightsService rights) : ControllerBase
{
    private async Task<bool> CanVerifyAsync()
        => !User.IsTeacher() && !User.IsStudent() && await rights.HasAsync(User, "MARK_VERIFY", RightType.Edit);

    private async Task<bool> CanSeeAsync()
        => !User.IsStudent() && (await rights.HasAsync(User, "MARK_ENTRY", RightType.View) || await rights.HasAsync(User, "MARK_VERIFY", RightType.View));

    /// <summary>Papers for the grid. A teacher gets only the papers whose subject they teach.</summary>
    private async Task<List<Dictionary<string, object?>>> PapersAsync(int? testScheduleId = null, string? markStatus = null)
    {
        var staff = User.ActingStaffId();
        var rows = await db.FetchAsync("SchoolAcad.FetchTestSchedule", new
        {
            ActiveOnly = true, TestScheduleId = testScheduleId,
            MarkStatus = string.IsNullOrWhiteSpace(markStatus) ? null : markStatus, ActingStaffId = staff,
        });
        return staff is null ? rows : rows.Where(r => r["TeacherStaffId"] is int s && s == staff).ToList();
    }

    [HttpGet("papers")]
    public async Task<IActionResult> Papers([FromQuery] string? markStatus)
    {
        if (!await CanSeeAsync()) return RightsService.Forbidden(RightType.View);
        return Ok(new { papers = await PapersAsync(null, markStatus), canVerify = await CanVerifyAsync(), isTeacher = User.IsTeacher() });
    }

    [HttpGet("{testScheduleId:int}")]
    public async Task<IActionResult> Get(int testScheduleId)
    {
        if (!await CanSeeAsync()) return RightsService.Forbidden(RightType.View);
        var paper = (await PapersAsync(testScheduleId)).FirstOrDefault();
        if (paper is null) return NotFound(new { message = "Test paper not found, or it is not your subject." });
        return Ok(new { paper, students = await db.FetchAsync("SchoolAcad.FetchStudentMark", new { TestScheduleId = testScheduleId }) });
    }

    /// <summary>Every step a paper must pass before marks can be entered: what is done, what blocks, and how to fix it.</summary>
    [HttpGet("{testScheduleId:int}/checks")]
    public async Task<IActionResult> Checks(int testScheduleId)
    {
        if (!await CanSeeAsync()) return RightsService.Forbidden(RightType.View);
        var p = (await db.FetchAsync("SchoolAcad.FetchTestSchedule", new { ActiveOnly = true, TestScheduleId = testScheduleId })).FirstOrDefault();
        if (p is null) return NotFound(new { message = "Test paper not found." });
        var teacher = p["TeacherStaffId"] as int?;
        var acting = User.ActingStaffId();
        var mine = acting is null || (await db.FetchAsync("SchoolAcad.FetchMarkReadiness", new { StaffId = acting }))
            .Any(a => Equals(a["ClassSectionAllotmentId"], p["ClassSectionAllotmentId"]) && Equals(a["SubjectId"], p["SubjectId"]));
        var date = DateOnly.Parse(Convert.ToString(p["TestDate"], System.Globalization.CultureInfo.InvariantCulture)!, System.Globalization.CultureInfo.InvariantCulture);
        var students = Convert.ToInt32(p["StudentCount"]);
        var status = (string)p["MarkStatus"]!;
        var canEdit = await rights.HasAsync(User, "MARK_ENTRY", RightType.Edit);
        return Ok(new
        {
            paper = p, canEdit, isMine = mine,
            teacherOk = teacher is not null, dateOk = date <= DateOnly.FromDateTime(DateTime.Today), studentsOk = students > 0, statusOk = status == "Open",
            canEnter = canEdit && mine && date <= DateOnly.FromDateTime(DateTime.Today) && students > 0 && status == "Open",
        });
    }

    /// <summary>Why a subject is (not) in Mark Entry: the teacher's own subjects, or every subject for the office.</summary>
    [HttpGet("readiness")]
    public async Task<IActionResult> Readiness()
        => await CanSeeAsync() ? Ok(await db.FetchAsync("SchoolAcad.FetchMarkReadiness", new { StaffId = User.ActingStaffId() })) : RightsService.Forbidden(RightType.View);

    /// <summary>Body: [{ "StudentId": 1, "MarksObtained": 42, "IsAbsent": false, "Remarks": "" }, ...]</summary>
    [HttpPut("{testScheduleId:int}"), ScreenRight("MARK_ENTRY", Right = RightType.Edit)]
    public async Task<IActionResult> Save(int testScheduleId, [FromBody] JsonElement marks)
    {
        var p = new DynamicParameters(new
        {
            TestScheduleId = testScheduleId, MarksJson = marks.GetRawText(), ActingStaffId = User.ActingStaffId(),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return this.Result(await db.MergeAsync("SchoolAcad.MergeStudentMark", p));
    }

    public record StatusRequest(string Action, string? Remarks);

    [HttpPost("{testScheduleId:int}/status")]
    public async Task<IActionResult> Status(int testScheduleId, StatusRequest req)
    {
        var screen = req.Action == "Submit" ? "MARK_ENTRY" : "MARK_VERIFY";
        if (User.IsStudent() || !await rights.HasAsync(User, screen, RightType.Edit)) return RightsService.Forbidden(RightType.Edit);
        var p = new DynamicParameters(new
        {
            TestScheduleId = testScheduleId, req.Action, req.Remarks, ActingStaffId = User.ActingStaffId(),
            CanVerify = await CanVerifyAsync(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return this.Result(await db.MergeAsync("SchoolAcad.MergeTestScheduleStatus", p));
    }
}

/// <summary>Grade Card Generation. Staff pick a test and class-section; a student sees only their own card.</summary>
[ApiController, Authorize, Route("api/grade-card"), ScreenRight("GRADE_CARD")]
public class GradeCardController(SchoolDb db) : ControllerBase
{
    [HttpGet("tests")]
    public async Task<IActionResult> Tests() => Ok(await db.FetchAsync("SchoolAcad.FetchTestMaster", new { ActiveOnly = true }));

    /// <summary>Active grade bands, for the overall grade.</summary>
    [HttpGet("grades")]
    public async Task<IActionResult> Grades() => Ok(await db.FetchAsync("SchoolAcad.FetchGradeMaster", new { ActiveOnly = true }));

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] int testId, [FromQuery] int? classSectionAllotmentId)
    {
        if (User.IsStudent())
            return Ok(User.StudentId() is int sid ? await db.FetchAsync("SchoolAcad.FetchGradeCard", new { TestId = testId, StudentId = sid }) : []);
        if (classSectionAllotmentId is null) return BadRequest(new { message = "Pick a class-section." });
        return Ok(await db.FetchAsync("SchoolAcad.FetchGradeCard", new { TestId = testId, ClassSectionAllotmentId = classSectionAllotmentId }));
    }
}

/// <summary>Class Promotion, Class Demotion and Student Discontinuation.</summary>
[ApiController, Authorize, Route("api/student-movement")]
public class StudentMovementController(SchoolDb db, RightsService rights) : ControllerBase
{
    private static readonly Dictionary<string, string> HistoryTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["CLASS_PROMOTION"] = "Promotion",
        ["CLASS_DEMOTION"] = "Demotion",
        ["STUDENT_DISCONTINUE"] = "Discontinued,Rejoined",
    };

    private async Task<IActionResult?> CheckAsync(string screen, RightType right)
    {
        if (!HistoryTypes.ContainsKey(screen)) return BadRequest(new { message = "Unknown screen." });
        if (User.IsStudent() || !await rights.HasAsync(User, screen, right)) return RightsService.Forbidden(right);
        return null;
    }

    [HttpGet("students")]
    public async Task<IActionResult> Students([FromQuery] string screen, [FromQuery] int classSectionAllotmentId)
        => await CheckAsync(screen, RightType.View)
           ?? Ok(await db.FetchAsync("SchoolAcad.FetchMovementStudents", new { ClassSectionAllotmentId = classSectionAllotmentId }));

    [HttpGet("history")]
    public async Task<IActionResult> History([FromQuery] string screen)
        => await CheckAsync(screen, RightType.View)
           ?? Ok(await db.FetchAsync("SchoolAcad.FetchStudentStatusHistory", new { ChangeTypes = HistoryTypes[screen] }));

    /// <summary>Body: { fromClassSectionAllotmentId, toClassSectionAllotmentId, studentIds: [1,2], changeDate, reason }</summary>
    [HttpPost("promote")]
    public Task<IActionResult> Promote([FromBody] JsonElement body) => MoveAsync("CLASS_PROMOTION", "Promotion", body);

    [HttpPost("demote")]
    public Task<IActionResult> Demote([FromBody] JsonElement body) => MoveAsync("CLASS_DEMOTION", "Demotion", body);

    private async Task<IActionResult> MoveAsync(string screen, string changeType, JsonElement body)
    {
        if (await CheckAsync(screen, RightType.Add) is { } denied) return denied;
        var server = User.Audit();
        server["ChangeType"] = changeType;
        const string proc = "SchoolAcad.MergeStudentPromotion";
        return this.Result(await db.MergeAsync(proc, await db.BindAsync(proc, body, server)));
    }

    /// <summary>Body: { studentId, action: "Discontinue" | "TC" | "Rejoin", changeDate, reason }</summary>
    [HttpPost("discontinue")]
    public async Task<IActionResult> Discontinue([FromBody] JsonElement body)
    {
        if (await CheckAsync("STUDENT_DISCONTINUE", RightType.Add) is { } denied) return denied;
        const string proc = "SchoolAcad.MergeStudentDiscontinue";
        return this.Result(await db.MergeAsync(proc, await db.BindAsync(proc, body, User.Audit())));
    }
}
