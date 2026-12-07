using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record FinYearRequest(int FinYearId, string? YearName, DateOnly? FromDate, DateOnly? ToDate, bool IsCurrent, bool IsClosed);
public record FeeHeadRequest(int FeeHeadId, string? HeadName, string? HeadCode, string? Color, short DisplayOrder, bool IsActive);
public record FeeSubHeadRequest(int FeeSubHeadId, int FeeHeadId, string? SubHeadName, bool IsRefundable, short DisplayOrder, bool IsActive);
public record FeeStructureLine(int FeeSubHeadId, decimal? Amount, DateOnly? DueDate, bool ForNewOnly);
public record FeeStructureRequest(short FinYearId, int ClassId, List<FeeStructureLine>? Lines);
public record FeeStructureCopyRequest(short FromFinYearId, short ToFinYearId, int? ClassId);
public record CashCounterRequest(int CounterId, string? CounterName, string? ReceiptPrefix, bool AllowCash, bool AllowUpi, bool AllowCard,
    bool AllowCheque, bool AllowDd, bool AllowBank, List<short>? CashierUserIds, bool IsActive);
public record DemandGenerateRequest(short FinYearId, List<int>? ClassIds);
public record DemandWaiveRequest(int DemandId, decimal WaivedAmount, string? Reason);
public record DemandAddRequest(int StudentId, short FinYearId, int FeeSubHeadId, decimal Amount, DateOnly? DueDate);
public record CounterOpenRequest(short CounterId, decimal OpeningFloat);
public record CounterCloseRequest(int SessionId, Dictionary<string, decimal>? Counted, Dictionary<string, int>? Denominations, string? Remarks);
public record FeeAlloc(int DemandId, decimal Amount);
public record FeePayment(string? PayMode, decimal Amount, string? Reference, string? BankName, DateOnly? ChequeDate);
public record FeeReceiptRequest(int StudentId, List<FeeAlloc>? Allocations, List<FeePayment>? Payments, string? Remarks);
public record FeeCancelRequest(string? Reason);

/// <summary>
/// Fees &amp; Billing, phase 1 (FEE_* screens): financial year, fees and sub-fees, fee structure, cash counters and their
/// day sessions, fee demands, fee collection with receipts, receipt cancellation and reports. All rules live in 33_Fees.sql;
/// this controller checks screen rights and passes the signed-in user. Hostel and transport fees are not part of it.
/// </summary>
[ApiController, Authorize, Route("api/fees")]
public class FeesController(SchoolDb db, RightsService rights) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static DateTime? D(DateOnly? d) => d is { } v ? Dt.Of(v) : null;
    private object Audit => new { CreatedUserId = User.UserId(), LoginId = User.LoginId() };
    private DynamicParameters P(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(Audit);
        return p;
    }
    private async Task<IActionResult?> Need(string screen, RightType right)
        => await rights.HasAsync(User, screen, right) ? null : RightsService.Forbidden(right);

    // ------------------------------------------------------------------------------------------- lookups / dashboard
    /// <summary>Everything the fee screens pick from: years, classes, fees and sub-fees, counters.</summary>
    [HttpGet("lookups")]
    public async Task<IActionResult> Lookups()
    {
        if (!await AnyFeeScreen()) return RightsService.Forbidden(RightType.View);
        return Ok(new
        {
            years = await db.FetchAsync("Fees.FetchFinancialYear", new { ActiveOnly = false }),
            classes = await db.FetchAsync("SchoolAcad.FetchClassMaster"),
            heads = await db.FetchAsync("Fees.FetchFeeHeads", new { ActiveOnly = false }),
            counters = await db.FetchAsync("Fees.FetchCashCounter", new { ActiveOnly = false }),
        });
    }

    private async Task<bool> AnyFeeScreen()
    {
        foreach (var s in new[] { "FEE_DASHBOARD", "FEE_YEAR", "FEE_HEAD", "FEE_STRUCTURE", "FEE_COUNTER", "FEE_DEMAND", "FEE_COLLECTION",
                                  "FEE_SESSION", "FEE_RECEIPTS", "FEE_REPORTS", "FEE_OUTSTANDING",
                                  "FEE_FINE", "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE", "FEE_DUE_REPORTS",
                                  "FEE_SERVICE_RATES", "FEE_SERVICE_STATUS", "FEE_ADVANCE_REFUND", "FEE_CHEQUE_BOUNCE", "FEE_CARRY_FORWARD" })
            if (await rights.HasAsync(User, s, RightType.View)) return true;
        return false;
    }

    [HttpGet("dashboard"), ScreenRight("FEE_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Dashboard([FromQuery] short? finYearId)
    {
        var today = DateOnly.FromDateTime(DateTime.Today);
        return Ok(new
        {
            tiles = await db.FetchOneAsync("Fees.FetchFeeDashboard", new { FinYearId = finYearId }),
            byDay = await db.FetchAsync("Fees.FetchFeeCollectionSummary", new { FromDate = Dt.Of(today.AddDays(-13)), ToDate = Dt.Of(today), GroupBy = "Day" }),
            byMode = await db.FetchAsync("Fees.FetchFeeCollectionSummary", new { FromDate = Dt.Of(today.AddDays(-29)), ToDate = Dt.Of(today), GroupBy = "Mode" }),
            counters = await db.FetchAsync("Fees.FetchCashCounter", new { ActiveOnly = true }),
        });
    }

    // ------------------------------------------------------------------------------------------------ financial year
    [HttpGet("years"), ScreenRight("FEE_YEAR", Right = RightType.View)]
    public async Task<IActionResult> Years() => Ok(await db.FetchAsync("Fees.FetchFinancialYear", new { ActiveOnly = false }));

    [HttpPost("years"), ScreenRight("FEE_YEAR", Right = RightType.View)]
    public async Task<IActionResult> SaveYear(FinYearRequest req)
    {
        if (await Need("FEE_YEAR", req.FinYearId > 0 ? RightType.Edit : RightType.Add) is { } no) return no;
        return Done(await db.MergeAsync("Fees.MergeFinancialYear", P(new
        {
            EditId = Math.Max(0, req.FinYearId), YearName = Clip(req.YearName, 20), FromDate = D(req.FromDate), ToDate = D(req.ToDate), req.IsCurrent, req.IsClosed,
        })));
    }

    // ------------------------------------------------------------------------------------------- fees and sub-fees
    [HttpGet("heads"), ScreenRight("FEE_HEAD", Right = RightType.View)]
    public async Task<IActionResult> Heads() => Ok(await db.FetchAsync("Fees.FetchFeeHeads", new { ActiveOnly = false }));

    [HttpPost("heads"), ScreenRight("FEE_HEAD", Right = RightType.View)]
    public async Task<IActionResult> SaveHead(FeeHeadRequest req)
    {
        if (await Need("FEE_HEAD", req.FeeHeadId > 0 ? RightType.Edit : RightType.Add) is { } no) return no;
        var p = P(new { EditId = Math.Max(0, req.FeeHeadId), HeadName = Clip(req.HeadName, 80), HeadCode = Clip(req.HeadCode, 10), Color = Clip(req.Color, 9),
                        DisplayOrder = Math.Max((short)1, req.DisplayOrder), req.IsActive });
        p.Add("NewId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeFeeHead", p);
        return r.Ok ? Ok(new { message = r.Message, feeHeadId = r.Get<int?>("NewId") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("sub-heads"), ScreenRight("FEE_HEAD", Right = RightType.View)]
    public async Task<IActionResult> SaveSubHead(FeeSubHeadRequest req)
    {
        if (await Need("FEE_HEAD", req.FeeSubHeadId > 0 ? RightType.Edit : RightType.Add) is { } no) return no;
        return Done(await db.MergeAsync("Fees.MergeFeeSubHead", P(new
        {
            EditId = Math.Max(0, req.FeeSubHeadId), req.FeeHeadId, SubHeadName = Clip(req.SubHeadName, 80), req.IsRefundable,
            DisplayOrder = Math.Max((short)1, req.DisplayOrder), req.IsActive,
        })));
    }

    // -------------------------------------------------------------------------------------------------- structure
    [HttpGet("structure/summary"), ScreenRight("FEE_STRUCTURE", Right = RightType.View)]
    public async Task<IActionResult> StructureSummary([FromQuery] short finYearId)
        => Ok(await db.FetchAsync("Fees.FetchFeeStructureSummary", new { FinYearId = finYearId }));

    [HttpGet("structure"), ScreenRight("FEE_STRUCTURE", Right = RightType.View)]
    public async Task<IActionResult> Structure([FromQuery] short finYearId, [FromQuery] int classId)
        => Ok(await db.FetchAsync("Fees.FetchFeeStructure", new { FinYearId = finYearId, ClassId = classId }));

    [HttpPost("structure"), ScreenRight("FEE_STRUCTURE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveStructure(FeeStructureRequest req)
        => Done(await db.MergeAsync("Fees.MergeFeeStructure", P(new
        {
            req.FinYearId, req.ClassId,
            LinesJson = JsonSerializer.Serialize((req.Lines ?? []).Take(500).Select(l => new
            {
                l.FeeSubHeadId, Amount = l.Amount ?? 0, DueDate = l.DueDate?.ToString("yyyy-MM-dd"), l.ForNewOnly,
            })),
        })));

    [HttpPost("structure/copy"), ScreenRight("FEE_STRUCTURE", Right = RightType.Add)]
    public async Task<IActionResult> CopyStructure(FeeStructureCopyRequest req)
        => Done(await db.MergeAsync("Fees.MergeFeeStructureCopy", P(new { req.FromFinYearId, req.ToFinYearId, req.ClassId })));

    // --------------------------------------------------------------------------------------------------- counters
    [HttpGet("counters"), ScreenRight("FEE_COUNTER", Right = RightType.View)]
    public async Task<IActionResult> Counters() => Ok(new
    {
        counters = await db.FetchAsync("Fees.FetchCashCounter", new { ActiveOnly = false }),
        users = await db.FetchAsync("Fees.FetchFeeUsers"),
    });

    [HttpPost("counters"), ScreenRight("FEE_COUNTER", Right = RightType.View)]
    public async Task<IActionResult> SaveCounter(CashCounterRequest req)
    {
        if (await Need("FEE_COUNTER", req.CounterId > 0 ? RightType.Edit : RightType.Add) is { } no) return no;
        return Done(await db.MergeAsync("Fees.MergeCashCounter", P(new
        {
            EditId = Math.Max(0, req.CounterId), CounterName = Clip(req.CounterName, 60), ReceiptPrefix = Clip(req.ReceiptPrefix, 8),
            req.AllowCash, req.AllowUpi, req.AllowCard, req.AllowCheque, req.AllowDd, req.AllowBank,
            CashierUserIds = JsonSerializer.Serialize((req.CashierUserIds ?? []).Distinct().Take(50)), req.IsActive,
        })));
    }

    /// <summary>Creates / refreshes the Accountant and Cashier roles with their fee rights.</summary>
    [HttpPost("roles"), ScreenRight("SCREEN_RIGHTS", Right = RightType.Edit)]
    public async Task<IActionResult> SetUpRoles() => Done(await db.MergeAsync("Fees.MergeFeeRoles", P(new { })));

    // ---------------------------------------------------------------------------------------------------- demands
    [HttpGet("demand/preview"), ScreenRight("FEE_DEMAND", Right = RightType.View)]
    public async Task<IActionResult> DemandPreview([FromQuery] short finYearId, [FromQuery] string? classIds)
    {
        var ids = (classIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(s => int.TryParse(s, out var i) ? i : 0).Where(i => i > 0).Distinct().Take(100);
        return Ok(await db.FetchAsync("Fees.FetchDemandPreview", new { FinYearId = finYearId, ClassIdsJson = JsonSerializer.Serialize(ids) }));
    }

    [HttpPost("demand/generate"), ScreenRight("FEE_DEMAND", Right = RightType.Add)]
    public async Task<IActionResult> GenerateDemand(DemandGenerateRequest req)
        => Done(await db.MergeAsync("Fees.MergeGenerateDemand", P(new
        {
            req.FinYearId, ClassIdsJson = JsonSerializer.Serialize((req.ClassIds ?? []).Distinct().Take(100)),
        })));

    [HttpPost("demand/waive"), ScreenRight("FEE_DEMAND", Right = RightType.Edit)]
    public async Task<IActionResult> Waive(DemandWaiveRequest req)
        => Done(await db.MergeAsync("Fees.MergeFeeDemandWaive", P(new { req.DemandId, req.WaivedAmount, Reason = Clip(req.Reason, 300) })));

    [HttpPost("demand/add"), ScreenRight("FEE_DEMAND", Right = RightType.Add)]
    public async Task<IActionResult> AddDemand(DemandAddRequest req)
        => Done(await db.MergeAsync("Fees.MergeFeeDemandAdd", P(new { req.StudentId, req.FinYearId, req.FeeSubHeadId, req.Amount, DueDate = D(req.DueDate) })));

    // ------------------------------------------------------------------------------------------ students and dues
    /// <summary>Student search for the fee screens (name, admission no., class or a receipt number).</summary>
    [HttpGet("students")]
    public async Task<IActionResult> Students([FromQuery] string? q)
    {
        if (!await StudentScreens()) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("Fees.FetchFeeStudentSearch", new { Q = Clip(q, 100) }));
    }

    [HttpGet("students/{studentId:int}/dues")]
    public async Task<IActionResult> Dues(int studentId, [FromQuery] bool openOnly = false)
    {
        if (!await StudentScreens()) return RightsService.Forbidden(RightType.View);
        return Ok(new
        {
            dues = await db.FetchAsync("Fees.FetchStudentDues", new { StudentId = studentId, OpenOnly = openOnly }),
            receipts = await db.FetchAsync("Fees.FetchFeeReceipts", new { FromDate = (DateTime?)null, ToDate = (DateTime?)null, CounterId = (short?)null, StudentId = studentId }),
        });
    }

    // the fee screens that look up a student and their dues
    private async Task<bool> StudentScreens()
    {
        foreach (var s in new[] { "FEE_COLLECTION", "FEE_DEMAND", "FEE_RECEIPTS", "FEE_FINE", "FEE_SCHOLARSHIP", "FEE_SCHOLARSHIP_APPROVE", "FEE_DUE_REPORTS",
                                  "FEE_SERVICE_RATES", "FEE_SERVICE_STATUS", "FEE_ADVANCE_REFUND", "FEE_CHEQUE_BOUNCE", "FEE_CARRY_FORWARD" })
            if (await rights.HasAsync(User, s, RightType.View)) return true;
        return false;
    }

    // ---------------------------------------------------------------------------------------- counter open / close
    /// <summary>The signed-in user's open counter and the counters they may open (all counters for FEE_SESSION editors).</summary>
    [HttpGet("my-counter")]
    public async Task<IActionResult> MyCounter()
    {
        if (!await rights.HasAsync(User, "FEE_COLLECTION", RightType.View) && !await rights.HasAsync(User, "FEE_SESSION", RightType.View))
            return RightsService.Forbidden(RightType.View);
        var any = User.IsAdmin() || await rights.HasAsync(User, "FEE_COUNTER", RightType.Edit);
        var counters = await db.FetchAsync("Fees.FetchMyCounter", new { UserId = User.UserId(), AnyCounter = any });
        var mine = counters.FirstOrDefault(c => c["IsMine"] is true);
        return Ok(new
        {
            counters, session = mine,
            totals = mine is null ? null : await db.FetchAsync("Fees.FetchSessionTotals", new { SessionId = mine["SessionId"] }),
        });
    }

    [HttpPost("counter/open"), ScreenRight("FEE_SESSION", Right = RightType.Add)]
    public async Task<IActionResult> OpenCounter(CounterOpenRequest req)
    {
        var any = User.IsAdmin() || await rights.HasAsync(User, "FEE_COUNTER", RightType.Edit);
        return Done(await db.MergeAsync("Fees.MergeCounterOpen", P(new { req.CounterId, req.OpeningFloat, AnyCounter = any, SessionId = (int?)null })));
    }

    [HttpGet("sessions"), ScreenRight("FEE_SESSION", Right = RightType.View)]
    public async Task<IActionResult> Sessions([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] short? counterId)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddDays(-30);
        if (f > t || t > f.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        return Ok(await db.FetchAsync("Fees.FetchCounterSessions", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t), CounterId = counterId }));
    }

    [HttpGet("sessions/{sessionId:int}/totals"), ScreenRight("FEE_SESSION", Right = RightType.View)]
    public async Task<IActionResult> SessionTotals(int sessionId) => Ok(await db.FetchAsync("Fees.FetchSessionTotals", new { SessionId = sessionId }));

    [HttpPost("counter/close"), ScreenRight("FEE_SESSION", Right = RightType.Edit)]
    public async Task<IActionResult> CloseCounter(CounterCloseRequest req)
    {
        var any = User.IsAdmin() || await rights.HasAsync(User, "FEE_COUNTER", RightType.Edit);
        return Done(await db.MergeAsync("Fees.MergeCounterClose", P(new
        {
            req.SessionId, CountedJson = JsonSerializer.Serialize(req.Counted ?? []),
            DenominationsJson = req.Denominations is { Count: > 0 } d ? JsonSerializer.Serialize(d.Where(x => x.Value > 0).Take(20).ToDictionary()) : null,
            Remarks = Clip(req.Remarks, 300), AnyCounter = any,
        })));
    }

    // ------------------------------------------------------------------------------------------------- collection
    [HttpPost("receipts"), ScreenRight("FEE_COLLECTION", Right = RightType.Add)]
    public async Task<IActionResult> Collect(FeeReceiptRequest req)
    {
        var p = P(new
        {
            req.StudentId,
            AllocJson = JsonSerializer.Serialize((req.Allocations ?? []).Take(200)),
            PaymentsJson = JsonSerializer.Serialize((req.Payments ?? []).Take(10).Select(x => new
            {
                PayMode = Clip(x.PayMode, 20), x.Amount, Reference = Clip(x.Reference, 60), BankName = Clip(x.BankName, 80), ChequeDate = x.ChequeDate?.ToString("yyyy-MM-dd"),
            })),
            Remarks = Clip(req.Remarks, 300),
        });
        p.Add("ReceiptId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("ReceiptNo", dbType: DbType.String, size: 40, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeFeeReceipt", p);
        return r.Ok ? Ok(new { message = r.Message, receiptId = r.Get<int?>("ReceiptId"), receiptNo = r.Get<string>("ReceiptNo") })
                    : BadRequest(new { message = r.Message });
    }

    /// <summary>One receipt with its fee lines and payments (for printing / reprinting).</summary>
    [HttpGet("receipts/{receiptId:int}")]
    public async Task<IActionResult> Receipt(int receiptId)
    {
        if (!await rights.HasAsync(User, "FEE_COLLECTION", RightType.View) && !await rights.HasAsync(User, "FEE_RECEIPTS", RightType.View))
            return RightsService.Forbidden(RightType.View);
        var head = await db.FetchOneAsync("Fees.FetchFeeReceipt", new { ReceiptId = receiptId });
        if (head is null) return NotFound(new { message = "Receipt not found." });
        return Ok(new
        {
            receipt = head,
            lines = await db.FetchAsync("Fees.FetchFeeReceiptLines", new { ReceiptId = receiptId }),
            payments = await db.FetchAsync("Fees.FetchFeeReceiptPayments", new { ReceiptId = receiptId }),
        });
    }

    [HttpGet("receipts"), ScreenRight("FEE_RECEIPTS", Right = RightType.View)]
    public async Task<IActionResult> Receipts([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] short? counterId)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t;
        if (f > t || t > f.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        return Ok(await db.FetchAsync("Fees.FetchFeeReceipts", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t), CounterId = counterId, StudentId = (int?)null }));
    }

    /// <summary>
    /// Cancels a receipt. A cashier may cancel their own receipt while their counter is open (Fee Collection Add right);
    /// after the day close only a user with the Delete right on Receipts &amp; Cancellation may.
    /// </summary>
    [HttpPost("receipts/{receiptId:int}/cancel")]
    public async Task<IActionResult> Cancel(int receiptId, FeeCancelRequest req)
    {
        var any = await rights.HasAsync(User, "FEE_RECEIPTS", RightType.Delete);
        if (!any && !await rights.HasAsync(User, "FEE_COLLECTION", RightType.Add)) return RightsService.Forbidden(RightType.Delete);
        return Done(await db.MergeAsync("Fees.MergeFeeReceiptCancel", P(new { ReceiptId = receiptId, Reason = Clip(req.Reason, 300), AnyReceipt = any })));
    }

    // ---------------------------------------------------------------------------------------------------- reports
    [HttpGet("reports/summary"), ScreenRight("FEE_REPORTS", Right = RightType.View)]
    public async Task<IActionResult> Summary([FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] string? groupBy)
    {
        if (from > to || to > from.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        var g = groupBy is "Day" or "Counter" or "Cashier" or "Fee" or "Mode" or "Class" ? groupBy : "Day";
        return Ok(await db.FetchAsync("Fees.FetchFeeCollectionSummary", new { FromDate = Dt.Of(from), ToDate = Dt.Of(to), GroupBy = g }));
    }

    [HttpGet("reports/day-book"), ScreenRight("FEE_REPORTS", Right = RightType.View)]
    public async Task<IActionResult> DayBook([FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] short? counterId)
    {
        if (from > to || to > from.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        return Ok(await db.FetchAsync("Fees.FetchFeeReceipts", new { FromDate = Dt.Of(from), ToDate = Dt.Of(to), CounterId = counterId, StudentId = (int?)null }));
    }

    [HttpGet("reports/outstanding"), ScreenRight("FEE_OUTSTANDING", Right = RightType.View)]
    public async Task<IActionResult> Outstanding([FromQuery] short finYearId, [FromQuery] int? classId, [FromQuery] bool overdueOnly = false)
        => Ok(await db.FetchAsync("Fees.FetchFeeOutstanding", new { FinYearId = finYearId, ClassId = classId, OverdueOnly = overdueOnly }));
}
