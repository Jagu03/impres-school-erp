using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record AdmissionSettingRequest(string? SectionMode, bool AutoRollNo, bool AutoLogin, bool AutoFeeDemand);
public record BulkAdmitRow(int ApplicationId, int? ClassSectionAllotmentId, string? StudentType, short? RollNo, bool NeedsTransport, int? TransportStopId);
public record BulkAdmitRequest(DateOnly? AdmissionDate, string? SectionMode, bool AutoRollNo, bool AutoLogin, bool AutoFeeDemand, List<BulkAdmitRow>? Rows);
public record QuickAdmissionRequest(byte AcadYearId, int ApplyingClassId, string? FirstName, string? MiddleName, string? LastName, DateOnly? Dob, string? Gender,
    string? FatherName, string? FatherMobileNo, string? MotherName, string? MotherMobileNo, string? Email, string? Address, string? PreviousSchool,
    int? ClassSectionAllotmentId, string? StudentType, short? RollNo, DateOnly? AdmissionDate, bool AutoLogin, bool NeedsTransport, int? TransportStopId);
public record AdmissionPrintedRequest(List<int>? StudentIds, string? What);
public record AdmissionTransportNeedRequest(bool NeedsTransport, int? TransportStopId);

/// <summary>
/// Admission fast-track (phase 3A): Bulk Admit, Quick Admission for walk-ins and the Admission Checklist. The rules live
/// in 35_AdmissionFastTrack.sql, which admits through the existing SchoolAcad.MergeStudentAdmission. Student logins get a
/// random one-time password (returned once, for the admission slip; never stored in clear or logged).
/// </summary>
[ApiController, Authorize, Route("api/admission-fast")]
public class AdmissionFastTrackController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Bulk = "STUDENT_ADMISSION_BULK", Quick = "STUDENT_QUICK_ADMISSION", Check = "STUDENT_ADMISSION_CHECKLIST";
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private async Task<bool> AnyOf(RightType right, params string[] screens)
    {
        foreach (var s in screens) if (await rights.HasAsync(User, s, right)) return true;
        return false;
    }

    // ------------------------------------------------------------------------------------------------- lookups
    [HttpGet("setup")]
    public async Task<IActionResult> Setup()
    {
        if (!await AnyOf(RightType.View, Bulk, Quick, Check)) return RightsService.Forbidden(RightType.View);
        return Ok(new
        {
            settings = await db.FetchOneAsync("SchoolAcad.FetchAdmissionSetting"),
            stops = await db.FetchAsync("Transport.FetchStop", new { ActiveOnly = true }),
            canEditSettings = User.IsAdmin() || await rights.HasAsync(User, Bulk, RightType.Edit),
        });
    }

    [HttpPost("settings"), ScreenRight(Bulk, Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(AdmissionSettingRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeAdmissionSetting", new DynamicParameters(new
        {
            SectionMode = req.SectionMode == "Fill" ? "Fill" : "Even", req.AutoRollNo, req.AutoLogin, req.AutoFeeDemand,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("pending"), ScreenRight(Bulk, Right = RightType.View)]
    public async Task<IActionResult> Pending() => Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionApplication", new { ApplicationStatus = "Pending" }));

    [HttpGet("seats")]
    public async Task<IActionResult> Seats([FromQuery] byte? acadYearId, [FromQuery] int? classId)
    {
        if (!await AnyOf(RightType.View, Bulk, Quick)) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionSeats", new { AcadYearId = acadYearId is > 0 ? acadYearId : null, ClassId = classId is > 0 ? classId : null }));
    }

    [HttpGet("siblings"), ScreenRight(Quick, Right = RightType.View)]
    public async Task<IActionResult> Siblings([FromQuery] string? q) => Ok(await db.FetchAsync("SchoolAcad.FetchSiblingLookup", new { Q = Clip(q, 100) }));

    // ------------------------------------------------------------------------------------------------ bulk admit
    /// <summary>
    /// Admits the chosen applications. With AutoLogin each admitted student gets a login (username = admission no.)
    /// with a random password that must be changed at the first sign-in; the passwords come back once, for the slips.
    /// </summary>
    [HttpPost("bulk-admit"), ScreenRight(Bulk, Right = RightType.Add)]
    public async Task<IActionResult> BulkAdmit(BulkAdmitRequest req)
    {
        var rows = (req.Rows ?? []).Where(r => r.ApplicationId > 0).GroupBy(r => r.ApplicationId).Select(g => g.First()).Take(300).ToList();
        if (rows.Count == 0) return BadRequest(new { message = "Tick the applications to admit." });
        var passwords = new Dictionary<int, string>();
        var json = JsonSerializer.Serialize(rows.Select(r =>
        {
            string? hash = null;
            if (req.AutoLogin) { var pw = PasswordRules.Generate(); passwords[r.ApplicationId] = pw; hash = PasswordHasher.Hash(pw); }
            return new
            {
                r.ApplicationId, ClassSectionAllotmentId = r.ClassSectionAllotmentId is > 0 ? r.ClassSectionAllotmentId : null,
                StudentType = r.StudentType == "Hosteller" ? "Hosteller" : "Day Scholar", RollNo = r.RollNo is > 0 ? r.RollNo : null,
                PasswordHash = hash, r.NeedsTransport, TransportStopId = r.TransportStopId is > 0 ? r.TransportStopId : null,
            };
        }));
        var result = await db.FetchAsync("SchoolAcad.MergeAdmissionBulk", new
        {
            RowsJson = json, AdmissionDate = req.AdmissionDate is { } d ? Dt.Of(d) : (DateTime?)null,
            SectionMode = req.SectionMode == "Fill" ? "Fill" : "Even", req.AutoRollNo, req.AutoFeeDemand,
            BatchNo = (string?)null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        return Ok(WithPasswords(result, passwords));
    }

    // ----------------------------------------------------------------------------------------- quick admission
    [HttpPost("quick-admit"), ScreenRight(Quick, Right = RightType.Add)]
    public async Task<IActionResult> QuickAdmit(QuickAdmissionRequest req)
    {
        if (req.Dob is null) return BadRequest(new { message = "Date of birth is required." });
        string? pw = req.AutoLogin ? PasswordRules.Generate() : null;
        var setting = await db.FetchOneAsync("SchoolAcad.FetchAdmissionSetting");
        var result = await db.FetchAsync("SchoolAcad.MergeQuickAdmission", new
        {
            req.AcadYearId, req.ApplyingClassId, FirstName = Clip(req.FirstName, 100), MiddleName = Clip(req.MiddleName, 100), LastName = Clip(req.LastName, 100),
            Dob = Dt.Of(req.Dob.Value), Gender = Clip(req.Gender, 10), FatherName = Clip(req.FatherName, 100), FatherMobileNo = Clip(req.FatherMobileNo, 15),
            MotherName = Clip(req.MotherName, 100), MotherMobileNo = Clip(req.MotherMobileNo, 15), Email = Clip(req.Email, 150), Address = Clip(req.Address, 500),
            PreviousSchool = Clip(req.PreviousSchool, 200), ClassSectionAllotmentId = req.ClassSectionAllotmentId is > 0 ? req.ClassSectionAllotmentId : null,
            StudentType = req.StudentType == "Hosteller" ? "Hosteller" : "Day Scholar", RollNo = req.RollNo is > 0 ? req.RollNo : null,
            AdmissionDate = req.AdmissionDate is { } d ? Dt.Of(d) : (DateTime?)null, PasswordHash = pw is null ? null : PasswordHasher.Hash(pw),
            req.NeedsTransport, TransportStopId = req.TransportStopId is > 0 ? req.TransportStopId : null,
            SectionMode = setting?["SectionMode"] as string ?? "Even", AutoRollNo = setting?["AutoRollNo"] is not false, AutoFeeDemand = setting?["AutoFeeDemand"] is not false,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var row = result.FirstOrDefault();
        if (row is null) return BadRequest(new { message = "Could not admit." });
        if (row["Ok"] is not true) return BadRequest(new { message = row["Message"] as string ?? "Could not admit." });
        if (pw is not null && row["ApplicationId"] is int appId) return Ok(WithPasswords(result, new() { [appId] = pw }).First());
        return Ok(WithPasswords(result, []).First());
    }

    /// <summary>Adds the one-time password to the admitted rows that got a login (for the slip, shown once).</summary>
    private List<Dictionary<string, object?>> WithPasswords(List<Dictionary<string, object?>> rows, Dictionary<int, string> passwords)
    {
        Response.Headers.CacheControl = "no-store";
        foreach (var row in rows)
            row["Password"] = row["HasLogin"] is true && row["ApplicationId"] is int id && passwords.TryGetValue(id, out var pw) ? pw : null;
        return rows;
    }

    // -------------------------------------------------------------------------------------------------- checklist
    [HttpGet("checklist"), ScreenRight(Check, Right = RightType.View)]
    public async Task<IActionResult> Checklist([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int? classId, [FromQuery] string? batchNo, [FromQuery] string? studentIds)
    {
        var ids = (studentIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(s => int.TryParse(s, out var i) ? i : 0).Where(i => i > 0).Distinct().Take(500).ToList();
        return Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionChecklist", new
        {
            FromDate = from is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = to is { } t ? Dt.Of(t) : (DateTime?)null,
            ClassId = classId is > 0 ? classId : null, BatchNo = Clip(batchNo, 30), StudentIdsJson = ids.Count > 0 ? JsonSerializer.Serialize(ids) : null,
        }));
    }

    [HttpGet("batches")]
    public async Task<IActionResult> Batches()
    {
        if (!await AnyOf(RightType.View, Bulk, Check)) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("SchoolAcad.FetchAdmissionBatches"));
    }

    [HttpPost("printed")]
    public async Task<IActionResult> Printed(AdmissionPrintedRequest req)
    {
        if (!await AnyOf(RightType.View, Bulk, Quick, Check)) return RightsService.Forbidden(RightType.View);
        var ids = (req.StudentIds ?? []).Where(i => i > 0).Distinct().Take(500).ToList();
        var r = await db.MergeAsync("SchoolAcad.MergeAdmissionPrinted", new DynamicParameters(new
        {
            StudentIdsJson = JsonSerializer.Serialize(ids), What = req.What == "IdCard" ? "IdCard" : "Slip", CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("students/{studentId:int}/transport-need"), ScreenRight(Check, Right = RightType.Edit)]
    public async Task<IActionResult> TransportNeed(int studentId, AdmissionTransportNeedRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeAdmissionTransportNeed", new DynamicParameters(new
        {
            StudentId = studentId, req.NeedsTransport, TransportStopId = req.TransportStopId is > 0 ? req.TransportStopId : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
