using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record BedReserveRequest(int? StudentId, string? ReservedFor, DateOnly ReservedUntil, string? Reason);
public record BedReleaseRequest(string? Remarks);

/// <summary>
/// Bed Availability (HOSTEL_BEDS): reservations of free beds. Allocating / vacating from that screen uses the Student Room
/// Allocation endpoints (HOSTEL_ALLOCATION rights). Hostel Students (HOSTEL_STUDENTS): residents with gate status and a detail
/// view per student. Rules: 12_Hostel.sql (CheckBedFor) and 21_HostelViews.sql.
/// </summary>
[ApiController, Authorize, Route("api/hostel")]
public class HostelViewController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    // ------------------------------------------------------------------ bed availability: reservations
    [HttpGet("reservations"), ScreenRight("HOSTEL_BEDS", Right = RightType.View)]
    public async Task<IActionResult> Reservations([FromQuery] bool activeOnly = false, [FromQuery] short? hostelId = null)
        => Ok(await db.FetchAsync("Hostel.FetchBedReservations", new { ActiveOnly = activeOnly, HostelId = hostelId }));

    /// <summary>Students without a bed, to reserve for (same list as allocation).</summary>
    [HttpGet("reservations/candidates"), ScreenRight("HOSTEL_BEDS", Right = RightType.Add)]
    public async Task<IActionResult> Candidates([FromQuery] string? search)
        => Ok(await db.FetchAsync("Hostel.FetchStudentCandidates", new { Search = search?.Trim() is { Length: > 0 } s ? s[..Math.Min(s.Length, 100)] : null }));

    [HttpPost("beds/{bedId:int}/reserve"), ScreenRight("HOSTEL_BEDS", Right = RightType.Add)]
    public async Task<IActionResult> Reserve(int bedId, BedReserveRequest req) => Done(await db.MergeAsync("Hostel.MergeBedReservation", new DynamicParameters(new
    {
        BedId = bedId, req.StudentId, ReservedFor = req.ReservedFor?.Trim() is { Length: > 0 } f ? f[..Math.Min(f.Length, 100)] : null,
        ReservedUntil = Dt.Of(req.ReservedUntil), Reason = req.Reason?.Trim() is { Length: > 0 } r ? r[..Math.Min(r.Length, 300)] : null,
        CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    [HttpPost("reservations/{id:int}/release"), ScreenRight("HOSTEL_BEDS", Right = RightType.Edit)]
    public async Task<IActionResult> Release(int id, BedReleaseRequest req) => Done(await db.MergeAsync("Hostel.MergeBedReservationRelease", new DynamicParameters(new
    {
        ReservationId = id, Remarks = req.Remarks?.Trim() is { Length: > 0 } r ? r[..Math.Min(r.Length, 300)] : null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    // ------------------------------------------------------------------ hostel students
    [HttpGet("residents"), ScreenRight("HOSTEL_STUDENTS", Right = RightType.View)]
    public async Task<IActionResult> Residents([FromQuery] short? hostelId) => Ok(await db.FetchAsync("Hostel.FetchResidents", new { HostelId = hostelId }));

    /// <summary>One hostel student: all stays (allocations), gate movements, hostel leave and roommates.</summary>
    [HttpGet("residents/{studentId:int}"), ScreenRight("HOSTEL_STUDENTS", Right = RightType.View)]
    public async Task<IActionResult> Resident(int studentId) => Ok(new
    {
        stays = await db.FetchAsync("Hostel.FetchAllocations", new { StudentId = studentId }),
        movements = await db.FetchAsync("Hostel.FetchStudentMovements", new { StudentId = studentId }),
        leaves = (await db.FetchAsync("Hostel.FetchStudentLeave", new { StudentId = studentId })).Take(15),
        roommates = await db.FetchAsync("Hostel.FetchRoommates", new { StudentId = studentId }),
    });
}
