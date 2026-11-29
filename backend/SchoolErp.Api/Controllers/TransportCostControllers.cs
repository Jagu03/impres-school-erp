using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record FuelLogRequest(int FuelLogId, short VehicleId, int? DriverId, DateOnly? FillDate, int? OdometerKm, string? FuelType, decimal? Litres, decimal? CostPerLitre,
    bool FullTank, string? StationName, string? BillNo, string? Remarks);
public record VehicleExpenseRequest(int ExpenseId, short VehicleId, DateOnly? ExpenseDate, string? Category, string? Description, string? VendorName, string? BillNo,
    int? OdometerKm, decimal? Amount, DateOnly? NextDueDate, int? NextDueKm);
public record TransportRemoveRequest(string? Reason);

/// <summary>
/// Transport Management, phase 2: fuel and refuelling (TRANSPORT_FUEL), vehicle expenses and maintenance (TRANSPORT_EXPENSE)
/// and the running-cost report (TRANSPORT_COST). Rules are in the Transport.* procedures (17_TransportCost.sql).
/// </summary>
[ApiController, Authorize, Route("api/transport")]
public class TransportCostController(SchoolDb db, RightsService rights) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static DateTime? D(DateOnly? d) => d is { } x ? Dt.Of(x) : null;

    /// <summary>From / to default to the last 12 months; at most 3 years.</summary>
    private static (DateTime from, DateTime to)? Range(DateOnly? from, DateOnly? to)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddMonths(-12).AddDays(1);
        if (f > t || f < t.AddYears(-3)) return null;
        return (Dt.Of(f), Dt.Of(t));
    }

    // ---------------------------------------------------------------------------------------------- fuel
    [HttpGet("fuel"), ScreenRight("TRANSPORT_FUEL", Right = RightType.View)]
    public async Task<IActionResult> Fuel([FromQuery] short? vehicleId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] bool removed = false)
    {
        if (Range(from, to) is not { } r) return BadRequest(new { message = "Choose a date range of at most 3 years." });
        return Ok(await db.FetchAsync("Transport.FetchFuelLog", new { VehicleId = vehicleId, FromDate = r.from, ToDate = r.to, ShowRemoved = removed }));
    }

    /// <summary>Vehicles with their current driver, last odometer and last fill; drivers to choose from.</summary>
    [HttpGet("fuel/options"), ScreenRight("TRANSPORT_FUEL", Right = RightType.View)]
    public async Task<IActionResult> FuelOptions() => Ok(new
    {
        vehicles = await db.FetchAsync("Transport.FetchFuelOptions"),
        drivers = await db.FetchAsync("Transport.FetchDriver", new { ActiveOnly = false }),
    });

    [HttpPost("fuel"), ScreenRight("TRANSPORT_FUEL", Right = RightType.View)]   // Add / Edit checked below
    public async Task<IActionResult> SaveFuel(FuelLogRequest req)
    {
        var right = req.FuelLogId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, "TRANSPORT_FUEL", right)) return RightsService.Forbidden(right);
        return Done(await db.MergeAsync("Transport.MergeFuelLog", new DynamicParameters(new
        {
            EditId = Math.Max(0, req.FuelLogId), req.VehicleId, req.DriverId, FillDate = D(req.FillDate), req.OdometerKm, FuelType = Clip(req.FuelType, 10),
            req.Litres, req.CostPerLitre, req.FullTank, StationName = Clip(req.StationName, 100), BillNo = Clip(req.BillNo, 30), Remarks = Clip(req.Remarks, 300),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    [HttpPost("fuel/{id:int}/remove"), ScreenRight("TRANSPORT_FUEL", Right = RightType.Delete)]
    public async Task<IActionResult> RemoveFuel(int id, TransportRemoveRequest req) => Done(await Remove("Fuel", id, req));

    // ------------------------------------------------------------------------------------------ expenses
    [HttpGet("expenses"), ScreenRight("TRANSPORT_EXPENSE", Right = RightType.View)]
    public async Task<IActionResult> Expenses([FromQuery] short? vehicleId, [FromQuery] string? category, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] bool removed = false)
    {
        if (Range(from, to) is not { } r) return BadRequest(new { message = "Choose a date range of at most 3 years." });
        return Ok(new
        {
            rows = await db.FetchAsync("Transport.FetchVehicleExpense", new { VehicleId = vehicleId, Category = Clip(category, 30), FromDate = r.from, ToDate = r.to, ShowRemoved = removed }),
            due = await db.FetchAsync("Transport.FetchServiceDue"),
        });
    }

    [HttpPost("expenses"), ScreenRight("TRANSPORT_EXPENSE", Right = RightType.View)]   // Add / Edit checked below
    public async Task<IActionResult> SaveExpense(VehicleExpenseRequest req)
    {
        var right = req.ExpenseId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, "TRANSPORT_EXPENSE", right)) return RightsService.Forbidden(right);
        return Done(await db.MergeAsync("Transport.MergeVehicleExpense", new DynamicParameters(new
        {
            EditId = Math.Max(0, req.ExpenseId), req.VehicleId, ExpenseDate = D(req.ExpenseDate), Category = Clip(req.Category, 30), Description = Clip(req.Description, 500),
            VendorName = Clip(req.VendorName, 100), BillNo = Clip(req.BillNo, 30), req.OdometerKm, req.Amount, NextDueDate = D(req.NextDueDate), req.NextDueKm,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    [HttpPost("expenses/{id:int}/remove"), ScreenRight("TRANSPORT_EXPENSE", Right = RightType.Delete)]
    public async Task<IActionResult> RemoveExpense(int id, TransportRemoveRequest req) => Done(await Remove("Expense", id, req));

    private Task<MergeResult> Remove(string kind, int id, TransportRemoveRequest req) => db.MergeAsync("Transport.MergeTransportCostRemove", new DynamicParameters(new
    {
        Kind = kind, Id = id, Reason = Clip(req.Reason, 300), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    }));

    // -------------------------------------------------------------------------------------- running cost
    [HttpGet("cost"), ScreenRight("TRANSPORT_COST", Right = RightType.View)]
    public async Task<IActionResult> Cost([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] short? vehicleId)
    {
        if (Range(from, to) is not { } r) return BadRequest(new { message = "Choose a date range of at most 3 years." });
        var series = await db.FetchAsync("Transport.FetchCostMonthly", new { FromDate = r.from, ToDate = r.to, VehicleId = vehicleId });
        return Ok(new
        {
            from = DateOnly.FromDateTime(r.from), to = DateOnly.FromDateTime(r.to),
            vehicles = await db.FetchAsync("Transport.FetchVehicleCost", new { FromDate = r.from, ToDate = r.to }),
            months = series.Where(x => (string?)x["Kind"] == "Month"),
            categories = series.Where(x => (string?)x["Kind"] == "Category"),
            due = await db.FetchAsync("Transport.FetchServiceDue"),
        });
    }

    /// <summary>This month's fuel / expenses and services due, for the transport dashboard.</summary>
    [HttpGet("cost/totals"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Totals() => Ok(await db.FetchOneAsync("Transport.FetchCostTotals"));
}
