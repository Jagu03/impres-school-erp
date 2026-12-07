using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record FeeSettingRequest(decimal ApprovalLimit, bool FinesOnCollect);
public record FineRuleRequest(int FineRuleId, string? RuleName, int? FeeHeadId, short GraceDays, string? FineType, decimal Amount, decimal? MaxAmount, bool IsActive);
public record FineApplyRequest(DateOnly? AsOn, int? ClassId);
public record FineManualRequest(int StudentId, decimal Amount, string? Reason, DateOnly? DueDate);
public record FineWaiveRequest(decimal WaivedAmount, string? Reason);
public record ScholarshipRequest(int ScholarshipId, string? Name, string? Kind, string? Sponsor, string? CalcType, decimal Value, List<int>? FeeHeadIds,
    string? Description, bool IsActive);
public record ScholarshipAwardRequest(int StudentId, short FinYearId, short ScholarshipId, string? Remarks);
public record ScholarshipDecisionRequest(bool Approve, string? Remarks);

/// <summary>
/// Fees &amp; Billing, phase 2: fine management (late fee rules, charging late fees, other fines), scholarships and
/// concessions with approval above the limit, due reports / due notices and the student fee ledger. Rules live in
/// 34_FeesFinesScholarships.sql; this controller checks screen rights and passes the signed-in user.
/// </summary>
[ApiController, Authorize, Route("api/fees")]
public class FeesPhase2Controller(SchoolDb db, RightsService rights) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static DateTime? D(DateOnly? d) => d is { } v ? Dt.Of(v) : null;
    private DynamicParameters P(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        return p;
    }
    private async Task<bool> AnyOf(RightType right, params string[] screens)
    {
        foreach (var s in screens) if (await rights.HasAsync(User, s, right)) return true;
        return false;
    }
    private async Task<bool> CanApprove() => User.IsAdmin() || await rights.HasAsync(User, "FEE_SCHOLARSHIP_APPROVE", RightType.Edit);

    // ------------------------------------------------------------------------------------------------------ settings
    [HttpGet("settings")]
    public async Task<IActionResult> Settings()
    {
        if (!await AnyOf(RightType.View, "FEE_FINE", "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE", "FEE_COLLECTION")) return RightsService.Forbidden(RightType.View);
        var s = await db.FetchOneAsync("Fees.FetchFeeSetting");
        return Ok(new { settings = s, canApprove = await CanApprove() });
    }

    /// <summary>Saves the settings. Changing the approval limit needs the right to approve scholarships.</summary>
    [HttpPost("settings")]
    public async Task<IActionResult> SaveSettings(FeeSettingRequest req)
    {
        var current = await db.FetchOneAsync("Fees.FetchFeeSetting");
        var limitNow = current?["ApprovalLimit"] is decimal l ? l : 5000m;
        if (req.ApprovalLimit != limitNow && !await CanApprove()) return RightsService.Forbidden(RightType.Edit);
        if (!await AnyOf(RightType.Edit, "FEE_FINE", "FEE_SCHOLARSHIP_APPROVE") && !User.IsAdmin()) return RightsService.Forbidden(RightType.Edit);
        return Done(await db.MergeAsync("Fees.MergeFeeSetting", P(new { req.ApprovalLimit, req.FinesOnCollect })));
    }

    // --------------------------------------------------------------------------------------------------------- fines
    [HttpGet("fines/rules"), ScreenRight("FEE_FINE", Right = RightType.View)]
    public async Task<IActionResult> FineRules() => Ok(await db.FetchAsync("Fees.FetchFineRule"));

    [HttpPost("fines/rules"), ScreenRight("FEE_FINE", Right = RightType.View)]
    public async Task<IActionResult> SaveFineRule(FineRuleRequest req)
    {
        if (!await rights.HasAsync(User, "FEE_FINE", req.FineRuleId > 0 ? RightType.Edit : RightType.Add)) return RightsService.Forbidden(req.FineRuleId > 0 ? RightType.Edit : RightType.Add);
        return Done(await db.MergeAsync("Fees.MergeFineRule", P(new
        {
            EditId = (short)Math.Clamp(req.FineRuleId, 0, short.MaxValue), RuleName = Clip(req.RuleName, 80), FeeHeadId = req.FeeHeadId is > 0 ? req.FeeHeadId : null,
            req.GraceDays, FineType = Clip(req.FineType, 10), req.Amount, MaxAmount = req.MaxAmount is > 0 ? req.MaxAmount : null, req.IsActive,
        })));
    }

    /// <summary>Overdue fee lines that earn a late fee by the date, with the fine and what would be added.</summary>
    [HttpGet("fines/preview"), ScreenRight("FEE_FINE", Right = RightType.View)]
    public async Task<IActionResult> FinePreview([FromQuery] DateOnly? asOn, [FromQuery] int? classId)
        => Ok(await db.FetchAsync("Fees.FetchFinePreview", new { AsOn = D(asOn), ClassId = classId is > 0 ? classId : null, StudentId = (int?)null }));

    [HttpPost("fines/apply"), ScreenRight("FEE_FINE", Right = RightType.Add)]
    public async Task<IActionResult> ApplyFines(FineApplyRequest req)
    {
        var p = P(new { AsOn = D(req.AsOn), ClassId = req.ClassId is > 0 ? req.ClassId : null, StudentId = (int?)null });
        p.Add("Added", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeFineApply", p);
        return r.Ok ? Ok(new { message = r.Message, added = r.Get<int?>("Added") ?? 0 }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("fines"), ScreenRight("FEE_FINE", Right = RightType.View)]
    public async Task<IActionResult> Fines([FromQuery] short finYearId, [FromQuery] int? classId, [FromQuery] bool openOnly = false)
        => Ok(await db.FetchAsync("Fees.FetchFines", new { FinYearId = finYearId, ClassId = classId is > 0 ? classId : null, OpenOnly = openOnly }));

    [HttpPost("fines/manual"), ScreenRight("FEE_FINE", Right = RightType.Add)]
    public async Task<IActionResult> ManualFine(FineManualRequest req)
        => Done(await db.MergeAsync("Fees.MergeFineManual", P(new { req.StudentId, req.Amount, Reason = Clip(req.Reason, 300), DueDate = D(req.DueDate) })));

    [HttpPost("fines/{demandId:int}/waive"), ScreenRight("FEE_FINE", Right = RightType.Edit)]
    public async Task<IActionResult> WaiveFine(int demandId, FineWaiveRequest req)
        => Done(await db.MergeAsync("Fees.MergeFineWaive", P(new { DemandId = demandId, req.WaivedAmount, Reason = Clip(req.Reason, 300) })));

    /// <summary>
    /// Called by Fee Collection when a student is picked: charges the late fee earned up to today for that student
    /// (only when "charge late fee at the counter" is on), so the cashier collects the right amount.
    /// </summary>
    [HttpPost("students/{studentId:int}/apply-fines"), ScreenRight("FEE_COLLECTION", Right = RightType.Add)]
    public async Task<IActionResult> ApplyStudentFines(int studentId)
    {
        var s = await db.FetchOneAsync("Fees.FetchFeeSetting");
        if (s is null || s["FinesOnCollect"] is not true || s["ActiveRules"] is 0) return Ok(new { message = "", added = 0 });
        var p = P(new { AsOn = (DateTime?)null, ClassId = (int?)null, StudentId = studentId });
        p.Add("Added", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeFineApply", p);
        var added = r.Get<int?>("Added") ?? 0;
        return Ok(new { message = r.Ok && added > 0 ? r.Message : "", added });
    }

    // -------------------------------------------------------------------------------------------------- scholarships
    [HttpGet("scholarships")]
    public async Task<IActionResult> Scholarships([FromQuery] bool activeOnly = false)
    {
        if (!await AnyOf(RightType.View, "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE")) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("Fees.FetchScholarship", new { ActiveOnly = activeOnly }));
    }

    [HttpPost("scholarships"), ScreenRight("FEE_SCHOLARSHIP", Right = RightType.View)]
    public async Task<IActionResult> SaveScholarship(ScholarshipRequest req)
    {
        var need = req.ScholarshipId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, "FEE_SCHOLARSHIP", need)) return RightsService.Forbidden(need);
        var heads = (req.FeeHeadIds ?? []).Where(i => i > 0).Distinct().Take(30).ToList();
        return Done(await db.MergeAsync("Fees.MergeScholarship", P(new
        {
            EditId = (short)Math.Clamp(req.ScholarshipId, 0, short.MaxValue), Name = Clip(req.Name, 100), Kind = Clip(req.Kind, 12), Sponsor = Clip(req.Sponsor, 120),
            CalcType = Clip(req.CalcType, 8), req.Value, FeeHeadIdsJson = heads.Count > 0 ? JsonSerializer.Serialize(heads) : null,
            Description = Clip(req.Description, 300), req.IsActive,
        })));
    }

    /// <summary>How the scholarship would reduce the student's fee lines of the year.</summary>
    [HttpGet("scholarships/preview"), ScreenRight("FEE_SCHOLARSHIP", Right = RightType.View)]
    public async Task<IActionResult> ScholarshipPreview([FromQuery] int studentId, [FromQuery] short finYearId, [FromQuery] short scholarshipId)
    {
        var lines = await db.FetchAsync("Fees.FetchScholarshipPreview", new { StudentId = studentId, FinYearId = finYearId, ScholarshipId = scholarshipId });
        var s = await db.FetchOneAsync("Fees.FetchFeeSetting");
        return Ok(new { lines, approvalLimit = s?["ApprovalLimit"], canApprove = await CanApprove() });
    }

    [HttpPost("scholarships/award"), ScreenRight("FEE_SCHOLARSHIP", Right = RightType.Add)]
    public async Task<IActionResult> Award(ScholarshipAwardRequest req)
    {
        var p = P(new { req.StudentId, req.FinYearId, req.ScholarshipId, Remarks = Clip(req.Remarks, 300), CanApprove = await CanApprove() });
        p.Add("AwardId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("Status", dbType: DbType.String, size: 10, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeScholarshipAward", p);
        return r.Ok ? Ok(new { message = r.Message, awardId = r.Get<int?>("AwardId"), status = r.Get<string>("Status") }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("scholarships/awards")]
    public async Task<IActionResult> Awards([FromQuery] short? finYearId, [FromQuery] string? status, [FromQuery] int? studentId, [FromQuery] short? scholarshipId)
    {
        if (!await AnyOf(RightType.View, "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE")) return RightsService.Forbidden(RightType.View);
        var st = status is "Pending" or "Approved" or "Rejected" or "Cancelled" ? status : null;
        return Ok(await db.FetchAsync("Fees.FetchScholarshipAwards", new { FinYearId = finYearId, Status = st, StudentId = studentId, ScholarshipId = scholarshipId }));
    }

    [HttpGet("scholarships/awards/{awardId:int}/lines")]
    public async Task<IActionResult> AwardLines(int awardId)
    {
        if (!await AnyOf(RightType.View, "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE")) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("Fees.FetchScholarshipAwardLines", new { AwardId = awardId }));
    }

    [HttpPost("scholarships/awards/{awardId:int}/decide"), ScreenRight("FEE_SCHOLARSHIP_APPROVE", Right = RightType.Edit)]
    public async Task<IActionResult> Decide(int awardId, ScholarshipDecisionRequest req)
        => Done(await db.MergeAsync("Fees.MergeScholarshipDecision", P(new { AwardId = awardId, req.Approve, Remarks = Clip(req.Remarks, 300) })));

    [HttpPost("scholarships/awards/{awardId:int}/cancel"), ScreenRight("FEE_SCHOLARSHIP", Right = RightType.Delete)]
    public async Task<IActionResult> CancelAward(int awardId, FeeCancelRequest req)
        => Done(await db.MergeAsync("Fees.MergeScholarshipCancel", P(new { AwardId = awardId, Reason = Clip(req.Reason, 300) })));

    // --------------------------------------------------------------------------------------------------- due reports
    /// <summary>Dues of a year by Class / Fee / Month, the Defaulters list (with ageing) or Upcoming dues.</summary>
    [HttpGet("due-report"), ScreenRight("FEE_DUE_REPORTS", Right = RightType.View)]
    public async Task<IActionResult> DueReport([FromQuery] short finYearId, [FromQuery] string? view, [FromQuery] DateOnly? asOn, [FromQuery] int? classId, [FromQuery] int? days)
    {
        var v = view is "Class" or "Fee" or "Month" or "Defaulters" or "Upcoming" ? view : "Class";
        return Ok(await db.FetchAsync("Fees.FetchFeeDueReport", new
        {
            FinYearId = finYearId, View = v, AsOn = D(asOn), ClassId = classId is > 0 ? classId : null, Days = Math.Clamp(days ?? 0, 0, 3650),
        }));
    }

    /// <summary>Fee lines for due notice letters (every open year), for a class or chosen students.</summary>
    [HttpGet("due-notices"), ScreenRight("FEE_DUE_REPORTS", Right = RightType.View)]
    public async Task<IActionResult> DueNotices([FromQuery] int? classId, [FromQuery] string? studentIds, [FromQuery] DateOnly? asOn, [FromQuery] int? aheadDays,
        [FromQuery] bool overdueOnly = true)
    {
        var ids = (studentIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(s => int.TryParse(s, out var i) ? i : 0).Where(i => i > 0).Distinct().Take(500).ToList();
        return Ok(await db.FetchAsync("Fees.FetchFeeDueNotices", new
        {
            ClassId = classId is > 0 ? classId : null, StudentIdsJson = ids.Count > 0 ? JsonSerializer.Serialize(ids) : null,
            AsOn = D(asOn), AheadDays = Math.Clamp(aheadDays ?? 0, 0, 365), OverdueOnly = overdueOnly,
        }));
    }

    // -------------------------------------------------------------------------------------------------------- ledger
    /// <summary>A student's fee statement: fees and fines (debit); concessions, waivers and receipts (credit).</summary>
    [HttpGet("students/{studentId:int}/ledger")]
    public async Task<IActionResult> Ledger(int studentId, [FromQuery] short? finYearId)
    {
        if (!await AnyOf(RightType.View, "FEE_RECEIPTS", "FEE_COLLECTION", "FEE_DUE_REPORTS", "FEE_DEMAND")) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("Fees.FetchStudentLedger", new { StudentId = studentId, FinYearId = finYearId }));
    }
}
