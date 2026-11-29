using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record StaffPasswordRequest(bool Generate, string? Password, bool MustChange = true);

/// <summary>Staff Password Management: reset or generate the password of a staff login. A generated one is returned once.</summary>
[ApiController, Authorize, Route("api/staff-passwords"), ScreenRight("STAFF_PASSWORD")]
public class StaffPasswordsController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(await db.FetchAsync("HR.FetchStaffLogins"));

    [HttpPost("{userId:int}"), ScreenRight("STAFF_PASSWORD", Right = RightType.Edit)]
    public async Task<IActionResult> Reset(short userId, StaffPasswordRequest req)
    {
        var password = req.Generate ? PasswordRules.Generate() : req.Password;
        if (PasswordRules.Check(password) is { } weak) return BadRequest(new { message = weak });
        var r = await db.MergeAsync("HR.MergeStaffPassword", new DynamicParameters(new
        {
            UserId = userId, PasswordHash = PasswordHasher.Hash(password!), Method = req.Generate ? "Generated" : "Typed", MustChange = req.Generate || req.MustChange,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        if (!r.Ok) return BadRequest(new { message = r.Message });
        guard.Forget(User.SchoolCode()!, userId);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { message = r.Message, password = req.Generate ? password : null });
    }
}

public record StaffRoleRequest(byte RoleId);

/// <summary>Staff Roles: who has which role, and changing it. Only an admin gives or removes the Admin role.</summary>
[ApiController, Authorize, Route("api/staff-roles"), ScreenRight("STAFF_ROLE")]
public class StaffRolesController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(new
    {
        staff = await db.FetchAsync("HR.FetchStaffRoles"),
        roles = (await db.FetchAsync("HR.FetchRoleMaster", new { ActiveOnly = true })).Where(r => (string?)r["RoleName"] != "Student"),
    });

    [HttpPut("{userId:int}")]
    public async Task<IActionResult> Change(short userId, StaffRoleRequest req)
    {
        var r = await db.MergeAsync("HR.MergeStaffRole", new DynamicParameters(new { UserId = userId, req.RoleId, CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        guard.Forget(User.SchoolCode()!, userId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("standard")]
    public async Task<IActionResult> Standard()
    {
        var r = await db.MergeAsync("HR.MergeStandardRoles", new DynamicParameters(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Class Teacher Assignment for every class-section of a year, with the change history.</summary>
[ApiController, Authorize, Route("api/class-teachers"), ScreenRight("CLASS_TEACHER")]
public class ClassTeachersController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] byte acadYearId) => Ok(await db.FetchAsync("SchoolAcad.FetchClassTeachers", new { AcadYearId = acadYearId }));

    [HttpGet("history")]
    public async Task<IActionResult> History([FromQuery] byte acadYearId) => Ok(await db.FetchAsync("SchoolAcad.FetchClassTeacherHistory", new { AcadYearId = acadYearId }));

    /// <summary>Body: [{ "ClassSectionAllotmentId": 1, "StaffId": 2 }] (StaffId null = none)</summary>
    [HttpPut]
    public async Task<IActionResult> Save([FromBody] JsonElement rows)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeClassTeachers", new DynamicParameters(new { RowsJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Internal / External marks of each subject (per year; for all classes or one class).</summary>
[ApiController, Authorize, Route("api/mark-scheme"), ScreenRight("MARK_SCHEME")]
public class MarkSchemeController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] byte acadYearId, [FromQuery] int? classId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchSubjectMarkScheme", new { AcadYearId = acadYearId, ClassId = classId }));

    /// <summary>Body: [{ "SubjectId": 17, "InternalMax": 30, "ExternalMax": 70 }] (both null removes the split)</summary>
    [HttpPut]
    public async Task<IActionResult> Save([FromQuery] byte acadYearId, [FromQuery] int? classId, [FromBody] JsonElement rows)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeSubjectMarkScheme", new DynamicParameters(new
        {
            AcadYearId = acadYearId, ClassId = classId, RowsJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
