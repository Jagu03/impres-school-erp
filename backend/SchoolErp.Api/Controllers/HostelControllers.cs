using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record HostelAllocateRequest(int StudentId, int BedId, DateOnly CheckInDate, string? Remarks);
public record HostelVacateRequest(DateOnly CheckOutDate, string? Remarks);
public record HostelTransferRequest(int NewBedId, DateOnly TransferDate, string? Remarks);

/// <summary>
/// Hostel Management, phase 1. The masters (HOSTEL, HOSTEL_ROOM_TYPE, HOSTEL_ROOM) go through /api/data like every master
/// screen; this controller has the dashboard, bed availability, the hostel student list and room allocation
/// (allocate / vacate / transfer). All rules (gender, free bed, maintenance, one bed per student) are in the Hostel.* procedures.
/// </summary>
[ApiController, Authorize, Route("api/hostel")]
public class HostelController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r, object? extra = null)
        => r.Ok ? Ok(extra ?? new { message = r.Message }) : BadRequest(new { message = r.Message });

    [HttpGet("dashboard"), ScreenRight("HOSTEL_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Dashboard() => Ok(new
    {
        totals = await db.FetchOneAsync("Hostel.FetchDashboard"),
        hostels = await db.FetchAsync("Hostel.FetchHostelMaster", new { ActiveOnly = true }),
        rooms = await db.FetchAsync("Hostel.FetchRoom", new { ActiveOnly = true }),
        // phase 2-3: who works where, today's duties and today's figures per hostel
        staff = await db.FetchAsync("Hostel.FetchWarden", new { ActiveOnly = true }),
        duties = await db.FetchAsync("Hostel.FetchDuty", new { DutyDate = DateTime.Today }),
        today = await db.FetchAsync("Hostel.FetchDashboardToday"),
    });

    /// <summary>Every bed of the active rooms, free or with its student.</summary>
    [HttpGet("beds"), ScreenRight("HOSTEL_BEDS", Right = RightType.View)]
    public async Task<IActionResult> Beds([FromQuery] short? hostelId)
        => Ok(await db.FetchAsync("Hostel.FetchBeds", new { HostelId = hostelId, FreeOnly = false }));

    /// <summary>Only students who stay in a hostel now (day scholars and vacated students are not listed).</summary>
    [HttpGet("students"), ScreenRight("HOSTEL_STUDENTS", Right = RightType.View)]
    public async Task<IActionResult> Students([FromQuery] short? hostelId)
        => Ok(await db.FetchAsync("Hostel.FetchAllocations", new { Status = "Allocated", HostelId = hostelId }));

    /// <summary>All allocations, current and past (status: Allocated / Vacated / Transferred).</summary>
    [HttpGet("allocations"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.View)]
    public async Task<IActionResult> Allocations([FromQuery] string? status, [FromQuery] short? hostelId, [FromQuery] int? studentId)
        => Ok(await db.FetchAsync("Hostel.FetchAllocations", new
        {
            Status = status is "Allocated" or "Vacated" or "Transferred" ? status : null, HostelId = hostelId, StudentId = studentId,
        }));

    /// <summary>Active students without a bed, by name or admission number.</summary>
    [HttpGet("candidates"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.Add)]
    public async Task<IActionResult> Candidates([FromQuery] string? search)
        => Ok(await db.FetchAsync("Hostel.FetchStudentCandidates", new { Search = search?.Trim() is { Length: > 0 } s ? s[..Math.Min(s.Length, 100)] : null }));

    /// <summary>Beds that can be given now, only in hostels of the student's type (Boys / Girls).</summary>
    [HttpGet("free-beds"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.View)]
    public async Task<IActionResult> FreeBeds([FromQuery] string? hostelType, [FromQuery] short? hostelId)
        => Ok(await db.FetchAsync("Hostel.FetchBeds", new { HostelId = hostelId, FreeOnly = true, HostelType = hostelType is "Boys" or "Girls" ? hostelType : null }));

    [HttpPost("allocations"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.Add)]
    public async Task<IActionResult> Allocate(HostelAllocateRequest req)
    {
        var p = new DynamicParameters(new
        {
            req.StudentId, req.BedId, CheckInDate = Dt.Of(req.CheckInDate), Remarks = Cut(req.Remarks), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("AllocationId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Hostel.MergeAllocation", p);
        return Done(r, new { message = r.Message, allocationId = r.Ok ? r.Get<int?>("AllocationId") : null });
    }

    [HttpPost("allocations/{id:int}/vacate"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.Edit)]
    public async Task<IActionResult> Vacate(int id, HostelVacateRequest req)
        => Done(await db.MergeAsync("Hostel.MergeAllocationVacate", new DynamicParameters(new
        {
            AllocationId = id, CheckOutDate = Dt.Of(req.CheckOutDate), Remarks = Cut(req.Remarks), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));

    [HttpPost("allocations/{id:int}/transfer"), ScreenRight("HOSTEL_ALLOCATION", Right = RightType.Edit)]
    public async Task<IActionResult> Transfer(int id, HostelTransferRequest req)
    {
        var p = new DynamicParameters(new
        {
            AllocationId = id, req.NewBedId, TransferDate = Dt.Of(req.TransferDate), Remarks = Cut(req.Remarks), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("NewAllocationId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Hostel.MergeAllocationTransfer", p);
        return Done(r, new { message = r.Message, allocationId = r.Ok ? r.Get<int?>("NewAllocationId") : null });
    }

    private static string? Cut(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim()[..Math.Min(s.Trim().Length, 500)];
}
