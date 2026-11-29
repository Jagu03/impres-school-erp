using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record AdmitRequest(int ClassSectionAllotmentId, DateOnly? AdmissionDate, int? RollNo, bool CreateLogin, string? Password, string? StudentType = null);
public record RejectRequest(string? StatusRemarks);

/// <summary>Student Admission: approve a pending application into a section (SchoolAcad.MergeStudentAdmission) or reject it.</summary>
[ApiController, Authorize, Route("api/admissions"), ScreenRight("STUDENT_ADMISSION")]
public class AdmissionsController(SchoolDb db) : ControllerBase
{
    [HttpGet("pending")]
    public async Task<IActionResult> Pending()
        => Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionApplication", new { ApplicationStatus = "Pending" }));

    [HttpGet("{applicationId:int}/sections")]
    public async Task<IActionResult> Sections(int applicationId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionSections", new { ApplicationId = applicationId }));

    [HttpPost("{applicationId:int}/admit")]
    public async Task<IActionResult> Admit(int applicationId, AdmitRequest req)
    {
        if (req.CreateLogin && (req.Password?.Length ?? 0) < 6)
            return BadRequest(new { message = "Student login password must be at least 6 characters." });

        var p = new DynamicParameters(new
        {
            ApplicationId = applicationId, req.ClassSectionAllotmentId,
            AdmissionDate = req.AdmissionDate?.ToDateTime(TimeOnly.MinValue), req.RollNo, req.CreateLogin,
            StudentType = req.StudentType == "Hosteller" ? "Hosteller" : "Day Scholar",
            PasswordHash = req.CreateLogin ? PasswordHasher.Hash(req.Password!) : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("AdmissionNo", dbType: System.Data.DbType.String, size: 30, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeStudentAdmission", p);
        return r.Ok ? Ok(new { message = r.Message, admissionNo = r.Get<string>("AdmissionNo") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{applicationId:int}/reject"), ScreenRight("STUDENT_ADMISSION", Right = RightType.Edit)]
    public async Task<IActionResult> Reject(int applicationId, RejectRequest req)
    {
        var p = new DynamicParameters(new
        {
            ApplicationId = applicationId, req.StatusRemarks, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeApplicationReject", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Student Records (SchoolAcad.StudAdmnInfo): search and edit personal details.</summary>
[ApiController, Authorize, Route("api/students"), ScreenRight("STUDENT_RECORD")]
public class StudentsController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Search([FromQuery] string? q, [FromQuery] int? classSectionAllotmentId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchStudAdmnInfo", new
        {
            Search = string.IsNullOrWhiteSpace(q) ? null : q.Trim(),
            ClassSectionAllotmentId = classSectionAllotmentId,
        }));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
        => await db.FetchOneAsync("SchoolAcad.FetchStudAdmnInfo", new { StudentId = id }) is { } row ? Ok(row) : NotFound();

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] JsonElement body)
    {
        var server = User.Audit();
        server["EditId"] = id;
        var proc = "SchoolAcad.MergeStudAdmnInfo";
        var r = await db.MergeAsync(proc, await db.BindAsync(proc, body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
