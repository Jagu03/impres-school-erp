using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>Finding a student by name, admission number or class (certificates).</summary>
[ApiController, Authorize, Route("api/pick")]
public class PickController(SchoolDb db, RightsService rights) : ControllerBase
{
    [HttpGet("students")]
    public async Task<IActionResult> Students([FromQuery] string? q)
    {
        if (User.IsStudent() || !await rights.HasAsync(User, "CERTIFICATE", RightType.View)) return RightsService.Forbidden(RightType.View);
        return (q?.Trim().Length ?? 0) < 2 ? Ok(Array.Empty<object>()) : Ok(await db.FetchAsync("SchoolAcad.FetchStudentPick", new { Q = q!.Trim() }));
    }
}

public record CancelReasonRequest(string? Reason);
public record CertificateRequest(int StudentId, string CertificateType, string Purpose, string? Conduct, DateOnly IssueDate);

[ApiController, Authorize, Route("api/certificates"), ScreenRight("CERTIFICATE")]
public class CertificatesController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(await db.FetchAsync("SchoolAcad.FetchCertificateIssue"));

    [HttpPost]
    public async Task<IActionResult> Issue(CertificateRequest q)
    {
        var p = new DynamicParameters(new { q.StudentId, q.CertificateType, q.Purpose, q.Conduct, IssueDate = Dt.Of(q.IssueDate), CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("CertificateIssueId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeCertificateIssue", p);
        return r.Ok ? Ok(new { message = r.Message, certificateIssueId = r.Get<int?>("CertificateIssueId") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{id:int}/cancel"), ScreenRight("CERTIFICATE", Right = RightType.Delete)]
    public async Task<IActionResult> Cancel(int id, CancelReasonRequest q)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeCertificateCancel", new DynamicParameters(new { CertificateIssueId = id, q.Reason, CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
