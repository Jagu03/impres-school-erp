using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record TransportAssignStudentsRequest(int AssignmentId, int? PickupStopId, int? DropStopId, DateOnly? FromDate, List<int> StudentIds);
public record TransportEndRequest(DateOnly? ToDate, string? Remarks);

/// <summary>
/// Transport Management, phase 1. Routes, stops, vehicles, drivers and vehicle assignments are master screens through
/// /api/data (TRANSPORT_ROUTE, TRANSPORT_STOP, TRANSPORT_VEHICLE, TRANSPORT_DRIVER, TRANSPORT_ASSIGNMENT). This controller has the
/// dashboard, the route schedule and student assignment. All rules are in the Transport.* procedures (16_Transport.sql).
/// </summary>
[ApiController, Authorize, Route("api/transport")]
public class TransportController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    [HttpGet("dashboard"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Dashboard() => Ok(new
    {
        totals = await db.FetchOneAsync("Transport.FetchDashboard"),
        schedule = await db.FetchAsync("Transport.FetchAssignment", new { ActiveOnly = true }),
        routes = await db.FetchAsync("Transport.FetchRoute", new { ActiveOnly = true }),
        drivers = await db.FetchAsync("Transport.FetchDriver", new { ActiveOnly = true }),
    });

    /// <summary>Every active vehicle assignment with its route stops, in order (the route schedule).</summary>
    [HttpGet("schedule"), ScreenRight("TRANSPORT_SCHEDULE", Right = RightType.View)]
    public async Task<IActionResult> Schedule() => Ok(new
    {
        schedule = await db.FetchAsync("Transport.FetchAssignment", new { ActiveOnly = true }),
        stops = await db.FetchAsync("Transport.FetchStop", new { ActiveOnly = true }),
        routes = await db.FetchAsync("Transport.FetchRoute", new { ActiveOnly = true }),
        cover = await db.FetchAsync("Transport.FetchDriverCover", new { OnDate = DateTime.Today }),   // drivers on leave today and their substitutes
    });

    [HttpGet("students"), ScreenRight("TRANSPORT_STUDENT", Right = RightType.View)]
    public async Task<IActionResult> Students([FromQuery] string? status, [FromQuery] short? routeId)
        => Ok(await db.FetchAsync("Transport.FetchStudentTransport", new { Status = status is "Active" or "Ended" ? status : null, RouteId = routeId }));

    /// <summary>Vehicles on routes (with seats used) and the stops, to choose from when assigning.</summary>
    [HttpGet("options"), ScreenRight("TRANSPORT_STUDENT", Right = RightType.View)]
    public async Task<IActionResult> Options() => Ok(new
    {
        assignments = await db.FetchAsync("Transport.FetchAssignment", new { ActiveOnly = true }),
        stops = await db.FetchAsync("Transport.FetchStop", new { ActiveOnly = true }),
    });

    [HttpGet("candidates"), ScreenRight("TRANSPORT_STUDENT", Right = RightType.Add)]
    public async Task<IActionResult> Candidates([FromQuery] string? search)
        => Ok(await db.FetchAsync("Transport.FetchTransportCandidates", new { Search = search?.Trim() is { Length: > 0 } s ? s[..Math.Min(s.Length, 100)] : null }));

    [HttpPost("students"), ScreenRight("TRANSPORT_STUDENT", Right = RightType.Add)]
    public async Task<IActionResult> Assign(TransportAssignStudentsRequest req)
    {
        if (req.StudentIds is null || req.StudentIds.Count == 0) return BadRequest(new { message = "Choose at least one student." });
        if (req.StudentIds.Count > 90) return BadRequest(new { message = "Assign at most 90 students at a time." });
        return Done(await db.MergeAsync("Transport.MergeStudentTransport", new DynamicParameters(new
        {
            req.AssignmentId, req.PickupStopId, req.DropStopId, FromDate = req.FromDate is { } f ? Dt.Of(f) : (DateTime?)null,
            StudentIdsJson = JsonSerializer.Serialize(req.StudentIds), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    [HttpPost("students/{id:int}/end"), ScreenRight("TRANSPORT_STUDENT", Right = RightType.Edit)]
    public async Task<IActionResult> End(int id, TransportEndRequest req)
        => Done(await db.MergeAsync("Transport.MergeStudentTransportEnd", new DynamicParameters(new
        {
            StudentTransportId = id, ToDate = req.ToDate is { } t ? Dt.Of(t) : (DateTime?)null, Remarks = req.Remarks?.Trim() is { } s ? s[..Math.Min(s.Length, 300)] : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
}
