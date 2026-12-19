using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record BoardingMarkRequest(int StudentId, string Status, string? Note);

/// <summary>
/// Pickup status of each student on a running trip (database/School/41_TransportBoarding.sql).
///   Driver (TRANSPORT_MY_TRIP): lists and marks the students of their own running trip, stop by stop.
///   Transport office (TRANSPORT_LIVE_MAP): sees any trip, corrects today's marks, and reads the "not picked up" alerts.
///   Student (MY_TRANSPORT): their own status today and the bus's progress (counts per stop, no other names).
/// </summary>
[ApiController, Authorize, Route("api/transport/boarding")]
public class TransportBoardingController(SchoolDb db, RightsService rights) : ControllerBase
{
    private Task<bool> Office() => rights.HasAsync(User, "TRANSPORT_LIVE_MAP", RightType.View);

    [HttpGet("trip/{tripId:int}")]
    public async Task<IActionResult> Trip(int tripId)
    {
        var office = await Office();
        if (!office && !await rights.HasAsync(User, "TRANSPORT_MY_TRIP", RightType.View)) return RightsService.Forbidden(RightType.View);
        if (!office && User.StaffId() is null) return BadRequest(new { message = "Your login is not linked to a staff record." });
        return Ok(await db.FetchAsync("Transport.FetchTripBoarding", new { TripId = tripId, StaffId = office ? null : User.StaffId() }));
    }

    [HttpPost("trip/{tripId:int}/mark")]
    public async Task<IActionResult> Mark(int tripId, BoardingMarkRequest req)
    {
        // the driver marks on their own trip; the office corrects (needs the live map's edit right)
        var office = await rights.HasAsync(User, "TRANSPORT_LIVE_MAP", RightType.Edit);
        var driver = await rights.HasAsync(User, "TRANSPORT_MY_TRIP", RightType.Add);
        if (!office && !driver) return RightsService.Forbidden(RightType.Edit);
        var byOffice = office && !(driver && User.StaffId() is not null && await OwnTrip(tripId));
        var r = await db.MergeAsync("Transport.MergeTripBoarding", new DynamicParameters(new
        {
            TripId = tripId, req.StudentId, Status = req.Status, Note = req.Note is { Length: > 200 } n ? n[..200] : req.Note,
            StaffId = User.StaffId(), ByOffice = byOffice, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    private async Task<bool> OwnTrip(int tripId)
        => (await db.FetchAsync("Transport.FetchTripBoarding", new { TripId = tripId, StaffId = User.StaffId() })).Count > 0;

    /// <summary>Students not picked up / not on the bus on a day (the Transport Admin's bell).</summary>
    [HttpGet("alerts")]
    public async Task<IActionResult> Alerts([FromQuery] DateOnly? date)
    {
        if (!await Office()) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("Transport.FetchBoardingAlerts", new { Date = date is { } d ? Dt.Of(d) : (DateTime?)null }));
    }

    /// <summary>The signed-in student's trips today, with the bus's progress per stop.</summary>
    [HttpGet("mine")]
    public async Task<IActionResult> Mine()
    {
        if (User.StudentId() is not int studentId) return Ok(new { trips = Array.Empty<object>(), stops = Array.Empty<object>() });
        if (!await rights.HasAsync(User, "MY_TRANSPORT", RightType.View)) return RightsService.Forbidden(RightType.View);
        await using var cn = db.Open();
        using var m = await cn.QueryMultipleAsync("Transport.FetchMyBoarding", new { StudentId = studentId }, commandType: CommandType.StoredProcedure);
        static List<Dictionary<string, object?>> Rows(IEnumerable<dynamic> rows)
            => rows.Select(r => new Dictionary<string, object?>((IDictionary<string, object?>)r)).ToList();
        var trips = Rows(await m.ReadAsync());
        var stops = Rows(await m.ReadAsync());
        return Ok(new { trips, stops });
    }
}
