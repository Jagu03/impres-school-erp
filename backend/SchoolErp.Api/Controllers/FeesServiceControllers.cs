using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record ServiceRateRequest(int EditId, short FinYearId, string? ServiceType, short? HostelId, byte? HostelRoomTypeId, short? RouteId, int? StopId,
    int FeeSubHeadId, decimal Amount, DateOnly? PeriodFrom, DateOnly? PeriodTo, DateOnly? DueDate, bool ProRata, bool IsActive);
public record ServiceRaiseRequest(short FinYearId, string? ServiceType, int? StudentId);

/// <summary>
/// Hostel &amp; transport fees (FEE_SERVICE_RATES, FEE_SERVICE_STATUS): rates per room type / route stop, raising the fee lines
/// from the bed and bus allocations, and the Paid / Partially Paid / Not Paid status with student-wise and consolidated views.
/// All rules live in 36_FeesHostelTransport.sql. Payment itself goes through the normal Fee Collection screen.
/// </summary>
[ApiController, Authorize, Route("api/fees/service")]
public class FeesServiceController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Rates = "FEE_SERVICE_RATES", Status = "FEE_SERVICE_STATUS";
    private static readonly string[] Views = ["Student", "Hostel", "RoomType", "Route", "Stop", "Class", "Month"];
    private static readonly string[] Statuses = ["Paid", "Partially Paid", "Not Paid", "Not Billed"];

    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static DateTime? D(DateOnly? d) => d is { } v ? Dt.Of(v) : null;
    private DynamicParameters P(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        return p;
    }
    private static string? Svc(string? s) => string.Equals(s, "Transport", StringComparison.OrdinalIgnoreCase) ? "Transport"
        : string.Equals(s, "Hostel", StringComparison.OrdinalIgnoreCase) ? "Hostel" : null;
    private static BadRequestObjectResult NoSvc() => new(new { message = "Choose hostel or transport." });

    /// <summary>What the rate form picks from: the hostel / transport sub-fees (created on first use), hostels, room types, routes, stops.</summary>
    [HttpGet("setup")]
    public async Task<IActionResult> Setup()
    {
        var canRates = await rights.HasAsync(User, Rates, RightType.View);
        if (!canRates && !await rights.HasAsync(User, Status, RightType.View)) return RightsService.Forbidden(RightType.View);
        if (await rights.HasAsync(User, Rates, RightType.Add))
            await db.MergeAsync("Fees.EnsureServiceHeads", P(new { }));
        var heads = (await db.FetchAsync("Fees.FetchFeeHeads", new { ActiveOnly = false }))
            .Where(h => h.TryGetValue("ServiceType", out var t) && t is string { Length: > 0 }).ToList();
        return Ok(new
        {
            heads,
            hostels = await db.FetchAsync("Hostel.FetchHostelMaster", new { ActiveOnly = false }),
            roomTypes = await db.FetchAsync("Hostel.FetchRoomType", new { ActiveOnly = false }),
            routes = await db.FetchAsync("Transport.FetchRoute", new { ActiveOnly = false }),
            stops = await db.FetchAsync("Transport.FetchStop", new { ActiveOnly = false }),
            canEditRates = await rights.HasAsync(User, Rates, RightType.Edit),
            canAddRates = await rights.HasAsync(User, Rates, RightType.Add),
        });
    }

    [HttpGet("rates"), ScreenRight(Rates, Right = RightType.View)]
    public async Task<IActionResult> GetRates([FromQuery] short finYearId, [FromQuery] string? serviceType)
        => Svc(serviceType) is { } s ? Ok(await db.FetchAsync("Fees.FetchServiceRates", new { FinYearId = finYearId, ServiceType = s })) : NoSvc();

    [HttpPost("rates"), ScreenRight(Rates, Right = RightType.View)]
    public async Task<IActionResult> SaveRate(ServiceRateRequest req)
    {
        if (Svc(req.ServiceType) is not { } s) return NoSvc();
        if (!await rights.HasAsync(User, Rates, req.EditId == 0 ? RightType.Add : RightType.Edit))
            return RightsService.Forbidden(req.EditId == 0 ? RightType.Add : RightType.Edit);
        return Done(await db.MergeAsync("Fees.MergeServiceRate", P(new
        {
            req.EditId, req.FinYearId, ServiceType = s, req.HostelId, req.HostelRoomTypeId, req.RouteId, req.StopId, req.FeeSubHeadId, req.Amount,
            PeriodFrom = D(req.PeriodFrom), PeriodTo = D(req.PeriodTo), DueDate = D(req.DueDate), req.ProRata, req.IsActive,
        })));
    }

    /// <summary>What "Raise fees" would add / lower / stop, line by line.</summary>
    [HttpGet("preview"), ScreenRight(Rates, Right = RightType.View)]
    public async Task<IActionResult> Preview([FromQuery] short finYearId, [FromQuery] string? serviceType, [FromQuery] int? studentId)
        => Svc(serviceType) is { } s
            ? Ok(await db.FetchAsync("Fees.FetchServiceDemandPreview", new { FinYearId = finYearId, ServiceType = s, StudentId = studentId }))
            : NoSvc();

    [HttpPost("raise"), ScreenRight(Rates, Right = RightType.Add)]
    public async Task<IActionResult> Raise(ServiceRaiseRequest req)
    {
        if (Svc(req.ServiceType) is not { } s) return NoSvc();
        var p = P(new { req.FinYearId, ServiceType = s, req.StudentId });
        p.Add("Added", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("Changed", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeServiceDemand", p);
        return r.Ok ? Ok(new { message = r.Message, added = r.Get<int?>("Added") ?? 0, changed = r.Get<int?>("Changed") ?? 0 })
                    : BadRequest(new { message = r.Message });
    }

    /// <summary>Fee status: one row per student (view Student) or totals by hostel / room type / route / stop / class / due month.</summary>
    [HttpGet("status"), ScreenRight(Status, Right = RightType.View)]
    public async Task<IActionResult> GetStatus([FromQuery] short finYearId, [FromQuery] string? serviceType, [FromQuery] string? view,
        [FromQuery] DateOnly? asOn, [FromQuery] string? status)
    {
        if (Svc(serviceType) is not { } s) return NoSvc();
        var v = Views.FirstOrDefault(x => string.Equals(x, view, StringComparison.OrdinalIgnoreCase)) ?? "Student";
        var st = Statuses.FirstOrDefault(x => string.Equals(x, status, StringComparison.OrdinalIgnoreCase));
        return Ok(await db.FetchAsync("Fees.FetchServiceFeeStatus", new { FinYearId = finYearId, ServiceType = s, View = v, AsOn = D(asOn), Status = st }));
    }

    [HttpGet("students/{studentId:int}/lines"), ScreenRight(Status, Right = RightType.View)]
    public async Task<IActionResult> Lines(int studentId, [FromQuery] short finYearId, [FromQuery] string? serviceType)
        => Svc(serviceType) is { } s
            ? Ok(await db.FetchAsync("Fees.FetchServiceFeeLines", new { FinYearId = finYearId, ServiceType = s, StudentId = studentId }))
            : NoSvc();
}
