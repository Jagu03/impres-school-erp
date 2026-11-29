using System.Security.Claims;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public static class Teaching
{
    private const int NoStaff = -1;

    /// <summary>Teachers act only as themselves (their staff record); other staff roles act for anyone.</summary>
    public static int? ActingStaffId(this ClaimsPrincipal user) => user.IsTeacher() ? user.StaffId() ?? NoStaff : null;

    public static bool IsStudent(this ClaimsPrincipal user) => user.IsInRole(RoleNames.Student);

    /// <summary>Teacher-subject pairs the user may plan / set homework for (current year; a teacher's own only).</summary>
    public static async Task<List<Dictionary<string, object?>>> AllotmentsAsync(SchoolDb db, ClaimsPrincipal user)
        => (await db.FetchAsync("SchoolAcad.FetchTeacherSubjectAllotment", new { ActiveOnly = true, StaffId = user.ActingStaffId() }))
           .Where(r => r["IsCurrentYear"] is true).ToList();

    public static IActionResult Result(this ControllerBase c, MergeResult r)
        => r.Ok ? c.Ok(new { message = r.Message }) : c.BadRequest(new { message = r.Message });
}

/// <summary>
/// Lesson Plan / Notes of Lessons: Draft → Submitted → Approved / Rejected → Completed.
/// Teachers see and change only their own plans; reviewers (non-teacher roles with Edit rights) approve.
/// </summary>
[ApiController, Authorize, Route("api/lesson-plans"), ScreenRight("LESSON_PLAN")]
public class LessonPlansController(SchoolDb db, RightsService rights) : ControllerBase
{
    private async Task<bool> CanApproveAsync()
        => !User.IsTeacher() && !User.IsStudent() && await rights.HasAsync(User, "LESSON_PLAN", RightType.Edit);

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] int? classId, [FromQuery] int? subjectId, [FromQuery] int? teacherStaffId,
        [FromQuery] string? planStatus)
        => Ok(await db.FetchAsync("SchoolAcad.FetchLessonPlan", new
        {
            ClassId = classId, SubjectId = subjectId,
            TeacherStaffId = User.ActingStaffId() ?? teacherStaffId,
            PlanStatus = string.IsNullOrWhiteSpace(planStatus) ? null : planStatus,
        }));

    /// <summary>What the form needs: the user's teacher-subject allotments and whether they can approve.</summary>
    [HttpGet("options")]
    public async Task<IActionResult> Options() => Ok(new
    {
        allotments = await Teaching.AllotmentsAsync(db, User),
        canApprove = await CanApproveAsync(),
        isTeacher = User.IsTeacher(),
    });

    [HttpPost, ScreenRight("LESSON_PLAN", Right = RightType.View)]   // Add/Edit checked once the key is known
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        var editId = body.TryGetProperty("lessonPlanId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, "LESSON_PLAN", right)) return RightsService.Forbidden(right);

        var server = User.Audit();
        server["EditId"] = editId;
        server["ActingStaffId"] = User.ActingStaffId();
        const string proc = "SchoolAcad.MergeLessonPlan";
        return this.Result(await db.MergeAsync(proc, await db.BindAsync(proc, body, server)));
    }

    public record StatusRequest(string Action, string? ReviewRemarks, DateOnly? ActualCompletionDate);

    [HttpPost("{id:int}/status"), ScreenRight("LESSON_PLAN", Right = RightType.Edit)]
    public async Task<IActionResult> Status(int id, StatusRequest req)
    {
        var p = new DynamicParameters(new
        {
            LessonPlanId = id, req.Action, req.ReviewRemarks,
            ActualCompletionDate = req.ActualCompletionDate?.ToDateTime(TimeOnly.MinValue),
            ActingStaffId = User.ActingStaffId(), CanApprove = await CanApproveAsync(),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return this.Result(await db.MergeAsync("SchoolAcad.MergeLessonPlanStatus", p));
    }
}

/// <summary>Homework Management. Students who open this screen see their own homework.</summary>
[ApiController, Authorize, Route("api/homework"), ScreenRight("HOMEWORK")]
public class HomeworkController(SchoolDb db, RightsService rights) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] int? classSectionAllotmentId, [FromQuery] int? subjectId)
    {
        if (User.IsStudent())
            return Ok(User.StudentId() is int sid ? await db.FetchAsync("SchoolAcad.FetchStudentHomework", new { StudentId = sid }) : []);
        return Ok(await db.FetchAsync("SchoolAcad.FetchHomework", new
        {
            ClassSectionAllotmentId = classSectionAllotmentId, SubjectId = subjectId, StaffId = User.ActingStaffId(),
        }));
    }

    /// <summary>The user's teacher-subject allotments and lesson plans that homework can be linked to.</summary>
    [HttpGet("options")]
    public async Task<IActionResult> Options() => Ok(new
    {
        allotments = await Teaching.AllotmentsAsync(db, User),
        lessonPlans = (await db.FetchAsync("SchoolAcad.FetchLessonPlan", new { TeacherStaffId = User.ActingStaffId() }))
            .Where(p => p["PlanStatus"] is "Approved" or "Completed" or "Submitted" or "Draft"),
    });

    [HttpPost, ScreenRight("HOMEWORK", Right = RightType.View)]   // Add/Edit checked once the key is known
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        if (User.IsStudent()) return RightsService.Forbidden(RightType.Add);
        var editId = body.TryGetProperty("homeworkId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, "HOMEWORK", right)) return RightsService.Forbidden(right);

        var server = User.Audit();
        server["EditId"] = editId;
        server["ActingStaffId"] = User.ActingStaffId();
        const string proc = "SchoolAcad.MergeHomework";
        return this.Result(await db.MergeAsync(proc, await db.BindAsync(proc, body, server)));
    }
}

/// <summary>
/// Homework Submission. Students: list and hand in their own homework. Staff: check a homework's submissions
/// (teachers only their own homework).
/// </summary>
[ApiController, Authorize, Route("api/homework-submissions"), ScreenRight("HOMEWORK_SUBMISSION")]
public class HomeworkSubmissionsController(SchoolDb db) : ControllerBase
{
    [HttpGet("my")]
    public async Task<IActionResult> Mine()
        => Ok(User.StudentId() is int sid ? await db.FetchAsync("SchoolAcad.FetchStudentHomework", new { StudentId = sid }) : []);

    public record SubmitRequest(string? StudentRemarks, string? SubmissionFilePath);

    [HttpPost("my/{homeworkId:int}"), ScreenRight("HOMEWORK_SUBMISSION", Right = RightType.Add)]
    public async Task<IActionResult> Submit(int homeworkId, SubmitRequest req)
    {
        if (User.StudentId() is not int sid) return BadRequest(new { message = "Only students hand in homework." });
        var p = new DynamicParameters(new
        {
            HomeworkId = homeworkId, StudentId = sid, req.StudentRemarks, req.SubmissionFilePath,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return this.Result(await db.MergeAsync("SchoolAcad.MergeHomeworkSubmission", p));
    }

    /// <summary>Homework the user can check (a teacher's own; everything for other staff).</summary>
    [HttpGet("homework")]
    public async Task<IActionResult> Homework()
        => Ok((await db.FetchAsync("SchoolAcad.FetchHomework", new { StaffId = User.ActingStaffId() }))
              .Where(h => h["IsPublished"] is true));

    [HttpGet("{homeworkId:int}")]
    public async Task<IActionResult> Submissions(int homeworkId)
    {
        var hw = await db.FetchOneAsync("SchoolAcad.FetchHomework", new { HomeworkId = homeworkId, StaffId = User.ActingStaffId() });
        if (hw is null) return NotFound(new { message = "Homework not found, or it is not yours." });
        return Ok(new { homework = hw, students = await db.FetchAsync("SchoolAcad.FetchHomeworkSubmission", new { HomeworkId = homeworkId }) });
    }

    /// <summary>Body: [{ "StudentId": 1, "SubmissionStatus": "Checked", "MarksObtained": 8, "TeacherRemarks": "Good" }, ...]</summary>
    [HttpPut("{homeworkId:int}"), ScreenRight("HOMEWORK_SUBMISSION", Right = RightType.Edit)]
    public async Task<IActionResult> Check(int homeworkId, [FromBody] JsonElement checks)
    {
        var p = new DynamicParameters(new
        {
            HomeworkId = homeworkId, ChecksJson = checks.GetRawText(), ActingStaffId = User.ActingStaffId(),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return this.Result(await db.MergeAsync("SchoolAcad.MergeHomeworkCheck", p));
    }
}
