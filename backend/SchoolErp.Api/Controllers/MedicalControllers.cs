using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Medical Register (MEDICAL_REGISTER, database/School/42_MedicalRegister.sql): injuries and illness of students during
/// school hours, with treatment, outcome, parent informed and follow-up. A student's records are their history.
/// </summary>
[ApiController, Authorize, Route("api/medical")]
public class MedicalController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Screen = "MEDICAL_REGISTER";

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int? studentId, [FromQuery] bool openOnly = false)
    {
        if (User.IsStudent()) return RightsService.Forbidden(RightType.View);
        var f = from ?? DateOnly.FromDateTime(DateTime.Today.AddDays(-30));
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        if (studentId is null && t.DayNumber - f.DayNumber > 400) return BadRequest(new { message = "Choose up to about a year at a time." });
        return Ok(await db.FetchAsync("SchoolAcad.FetchMedicalIncident", new
        {
            FromDate = studentId is null ? Dt.Of(f) : (DateTime?)null, ToDate = studentId is null ? Dt.Of(t) : (DateTime?)null, StudentId = studentId, OpenOnly = openOnly,
        }));
    }

    /// <summary>Students by name, admission number or class (2 letters or more).</summary>
    [HttpGet("students"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Students([FromQuery] string? q)
    {
        if (User.IsStudent()) return RightsService.Forbidden(RightType.View);
        var s = q?.Trim() ?? "";
        return s.Length < 2 ? Ok(Array.Empty<object>()) : Ok(await db.FetchAsync("SchoolAcad.FetchCertificatePeople", new { AppliesTo = "Student", Q = s[..Math.Min(s.Length, 100)] }));
    }

    [HttpPost]
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        var id = body.TryGetProperty("medicalIncidentId", out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : 0;
        var right = id == 0 ? RightType.Add : RightType.Edit;
        if (User.IsStudent() || !await rights.HasAsync(User, Screen, right)) return RightsService.Forbidden(right);
        var server = User.Audit();
        server["EditId"] = id;
        server["Remove"] = false;
        var r = await db.MergeAsync("SchoolAcad.MergeMedicalIncident", await db.BindAsync("SchoolAcad.MergeMedicalIncident", body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpDelete("{id:int}"), ScreenRight(Screen, Right = RightType.Delete)]
    public async Task<IActionResult> Remove(int id)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeMedicalIncident", new DynamicParameters(new { EditId = id, Remove = true, CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
