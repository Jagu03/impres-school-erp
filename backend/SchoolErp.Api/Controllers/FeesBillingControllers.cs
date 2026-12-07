using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record AdvanceReceiptRequest(int StudentId, List<FeePayment>? Payments, string? Remarks);
public record AdvanceAdjustRequest(int StudentId, List<FeeAlloc>? Allocations);
public record RefundRequest(int StudentId, string? RefundType, int? DemandId, int? ReceiptId, decimal Amount, decimal Deduction, string? PayMode,
    string? Reference, DateOnly? RefundDate, string? Reason);
public record RefundCancelRequest(string? Reason);
public record ChequeBounceRequest(DateOnly? BounceDate, string? Reason, decimal BankCharge);
public record CarryForwardRequest(short FromFinYearId, short ToFinYearId, List<int>? StudentIds);

/// <summary>
/// Fees &amp; Billing phase 3C (FEE_ADVANCE_REFUND, FEE_CHEQUE_BOUNCE, FEE_CARRY_FORWARD): advance credit and its use, refunds
/// of deposits and advances, cheque / DD bounce, fee clearance (also for the TC page warning) and year-end carry forward.
/// All rules live in 37_FeesBillingGaps.sql.
/// </summary>
[ApiController, Authorize, Route("api/fees/billing")]
public class FeesBillingController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Advance = "FEE_ADVANCE_REFUND", Bounce = "FEE_CHEQUE_BOUNCE", Carry = "FEE_CARRY_FORWARD";

    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static DateTime? D(DateOnly? d) => d is { } v ? Dt.Of(v) : null;
    private DynamicParameters P(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        return p;
    }

    // ---------------------------------------------------------------------------------------------- fee clearance
    /// <summary>What a student owes and what is to be paid back. Used by the TC page to warn (never block) before issuing.</summary>
    [HttpGet("clearance/{studentId:int}")]
    public async Task<IActionResult> Clearance(int studentId)
    {
        foreach (var s in new[] { "TRANSFER_CERTIFICATE", Advance, "FEE_COLLECTION", "FEE_OUTSTANDING" })
            if (await rights.HasAsync(User, s, RightType.View))
                return Ok(await db.FetchOneAsync("Fees.FetchFeeClearance", new { StudentId = studentId }));
        return RightsService.Forbidden(RightType.View);
    }

    [HttpGet("leaving"), ScreenRight(Advance, Right = RightType.View)]
    public async Task<IActionResult> Leaving() => Ok(await db.FetchAsync("Fees.FetchLeavingClearance"));

    // ------------------------------------------------------------------------------------------- advance / credit
    [HttpGet("students/{studentId:int}/credit"), ScreenRight(Advance, Right = RightType.View)]
    public async Task<IActionResult> Credit(int studentId) => Ok(await db.FetchAsync("Fees.FetchStudentCredit", new { StudentId = studentId }));

    [HttpPost("advance"), ScreenRight(Advance, Right = RightType.Add)]
    public async Task<IActionResult> TakeAdvance(AdvanceReceiptRequest req)
    {
        var p = P(new
        {
            req.StudentId,
            PaymentsJson = JsonSerializer.Serialize((req.Payments ?? []).Take(10).Select(x => new
            {
                PayMode = Clip(x.PayMode, 20), x.Amount, Reference = Clip(x.Reference, 60), BankName = Clip(x.BankName, 80), ChequeDate = x.ChequeDate?.ToString("yyyy-MM-dd"),
            })),
            Remarks = Clip(req.Remarks, 200),
        });
        p.Add("ReceiptId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("ReceiptNo", dbType: DbType.String, size: 40, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeAdvanceReceipt", p);
        return r.Ok ? Ok(new { message = r.Message, receiptId = r.Get<int?>("ReceiptId"), receiptNo = r.Get<string>("ReceiptNo") })
                    : BadRequest(new { message = r.Message });
    }

    [HttpPost("advance/adjust"), ScreenRight(Advance, Right = RightType.Edit)]
    public async Task<IActionResult> UseCredit(AdvanceAdjustRequest req)
        => Done(await db.MergeAsync("Fees.MergeAdvanceAdjust", P(new { req.StudentId, AllocJson = JsonSerializer.Serialize((req.Allocations ?? []).Take(200)) })));

    // --------------------------------------------------------------------------------------------------- refunds
    [HttpGet("refunds"), ScreenRight(Advance, Right = RightType.View)]
    public async Task<IActionResult> Refunds([FromQuery] DateOnly from, [FromQuery] DateOnly to)
        => Ok(await db.FetchAsync("Fees.FetchRefunds", new { FromDate = Dt.Of(from), ToDate = Dt.Of(to) }));

    [HttpPost("refunds"), ScreenRight(Advance, Right = RightType.Add)]
    public async Task<IActionResult> Refund(RefundRequest req)
    {
        var p = P(new
        {
            req.StudentId, RefundType = Clip(req.RefundType, 10), req.DemandId, req.ReceiptId, req.Amount, req.Deduction, PayMode = Clip(req.PayMode, 20),
            Reference = Clip(req.Reference, 60), RefundDate = D(req.RefundDate), Reason = Clip(req.Reason, 300),
        });
        p.Add("RefundNo", dbType: DbType.String, size: 40, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeRefund", p);
        return r.Ok ? Ok(new { message = r.Message, refundNo = r.Get<string>("RefundNo") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("refunds/{refundId:int}/cancel"), ScreenRight(Advance, Right = RightType.Delete)]
    public async Task<IActionResult> CancelRefund(int refundId, RefundCancelRequest req)
        => Done(await db.MergeAsync("Fees.MergeRefundCancel", P(new { RefundId = refundId, Reason = Clip(req.Reason, 300) })));

    // --------------------------------------------------------------------------------------------- cheque bounce
    [HttpGet("cheques"), ScreenRight(Bounce, Right = RightType.View)]
    public async Task<IActionResult> Cheques([FromQuery] DateOnly from, [FromQuery] DateOnly to)
        => Ok(await db.FetchAsync("Fees.FetchChequeReceipts", new { FromDate = Dt.Of(from), ToDate = Dt.Of(to) }));

    [HttpPost("cheques/{receiptId:int}/bounce"), ScreenRight(Bounce, Right = RightType.Add)]
    public async Task<IActionResult> MarkBounced(int receiptId, ChequeBounceRequest req)
        => Done(await db.MergeAsync("Fees.MergeChequeBounce", P(new { ReceiptId = receiptId, BounceDate = D(req.BounceDate), Reason = Clip(req.Reason, 300), req.BankCharge })));

    // ------------------------------------------------------------------------------------------- carry forward
    [HttpGet("carry-forward"), ScreenRight(Carry, Right = RightType.View)]
    public async Task<IActionResult> CarryPreview([FromQuery] short fromFinYearId, [FromQuery] short toFinYearId)
        => Ok(await db.FetchAsync("Fees.FetchCarryForwardPreview", new { FromFinYearId = fromFinYearId, ToFinYearId = toFinYearId }));

    [HttpPost("carry-forward"), ScreenRight(Carry, Right = RightType.Add)]
    public async Task<IActionResult> CarryForward(CarryForwardRequest req)
        => Done(await db.MergeAsync("Fees.MergeCarryForward", P(new
        {
            req.FromFinYearId, req.ToFinYearId,
            StudentIdsJson = req.StudentIds is { Count: > 0 } ids ? JsonSerializer.Serialize(ids.Distinct().Take(5000)) : null,
        })));

    [HttpPost("carry-forward/{carryId:int}/undo"), ScreenRight(Carry, Right = RightType.Delete)]
    public async Task<IActionResult> UndoCarry(int carryId)
        => Done(await db.MergeAsync("Fees.MergeCarryForwardUndo", P(new { CarryId = carryId })));
}
