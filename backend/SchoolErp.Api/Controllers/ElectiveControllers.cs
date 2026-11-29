using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Elective Subject Allocation: the options inside an elective group (Tamil / Hindi / French under
/// "Second Language"). The groups themselves are saved through /api/data/ELECTIVE_ALLOCATION.
/// </summary>
[ApiController, Authorize, Route("api/elective-groups"), ScreenRight("ELECTIVE_ALLOCATION")]
public class ElectiveGroupsController(SchoolDb db) : ControllerBase
{
    [HttpGet("{groupId:int}/subjects")]
    public async Task<IActionResult> Options(int groupId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchElectiveGroupSubject", new { ElectiveGroupId = groupId, ActiveOnly = false }));

    /// <summary>Adds an option (ElectiveGroupSubjectId 0) or changes / deactivates one.</summary>
    [HttpPost("{groupId:int}/subjects"), ScreenRight("ELECTIVE_ALLOCATION", Right = RightType.View)]
    public async Task<IActionResult> SaveOption(int groupId, [FromBody] JsonElement body, [FromServices] RightsService rights)
    {
        var editId = body.TryGetProperty("electiveGroupSubjectId", out var idEl) && ProcDb.Convert(idEl, "int") is long id ? id : 0;
        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, "ELECTIVE_ALLOCATION", right)) return RightsService.Forbidden(right);

        var server = User.Audit();
        server["EditId"] = editId;
        server["ElectiveGroupId"] = groupId;
        const string proc = "SchoolAcad.MergeElectiveGroupSubject";
        var r = await db.MergeAsync(proc, await db.BindAsync(proc, body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Student Elective Subject Mapping: each student's choice within an elective group, per class-section.</summary>
[ApiController, Authorize, Route("api/student-electives"), ScreenRight("STUDENT_ELECTIVE")]
public class StudentElectivesController(SchoolDb db) : ControllerBase
{
    /// <summary>Elective groups allotted to the class of this class-section, each with its options.</summary>
    [HttpGet("{csa:int}/groups")]
    public async Task<IActionResult> Groups(int csa)
    {
        var groups = await db.FetchAsync("SchoolAcad.FetchClassElectiveGroups", new { ClassSectionAllotmentId = csa });
        var result = new List<object>();
        // the procedure returns one row per option subject (the timetable uses that): one entry per group here
        foreach (var g in groups.DistinctBy(r => r["ElectiveGroupId"]))
        {
            var options = await db.FetchAsync("SchoolAcad.FetchElectiveGroupSubject", new { ElectiveGroupId = g["ElectiveGroupId"], ActiveOnly = true });
            result.Add(new { electiveGroupId = g["ElectiveGroupId"], groupName = g["GroupName"], options });
        }
        return Ok(result);
    }

    [HttpGet("{csa:int}/groups/{groupId:int}")]
    public async Task<IActionResult> Choices(int csa, int groupId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchStudentElectiveChoices", new { ClassSectionAllotmentId = csa, ElectiveGroupId = groupId }));

    /// <summary>Saves the whole list. Body: [{ "StudentId": 1, "SubjectId": 5 }, ...]; SubjectId null clears a choice.</summary>
    [HttpPut("{csa:int}/groups/{groupId:int}"), ScreenRight("STUDENT_ELECTIVE", Right = RightType.Edit)]
    public async Task<IActionResult> Save(int csa, int groupId, [FromBody] JsonElement choices)
    {
        var p = new DynamicParameters(new
        {
            ClassSectionAllotmentId = csa, ElectiveGroupId = groupId, ChoicesJson = choices.GetRawText(),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeStudentElectiveBulk", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Who is doing what: current year, optionally one class and/or group.</summary>
    [HttpGet("report")]
    public async Task<IActionResult> Report([FromQuery] int acadYearId, [FromQuery] int? classId, [FromQuery] int? electiveGroupId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchStudentElectiveSubjectMapping",
            new { AcadYearId = acadYearId, ClassId = classId, ElectiveGroupId = electiveGroupId }));
}
