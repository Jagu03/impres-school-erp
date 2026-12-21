using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record BoardingMarkRequest(int StudentId, string Status, string? Note);
public record RunMarkRequest(int AssignmentId, string Session, int StudentId, string Status);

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

    /// <summary>The students of one of the driver's runs before Start trip (43_TransportGpsAlerts.sql).</summary>
    [HttpGet("run")]
    public async Task<IActionResult> Run([FromQuery] int assignmentId, [FromQuery] string? session)
    {
        if (!await rights.HasAsync(User, "TRANSPORT_MY_TRIP", RightType.View)) return RightsService.Forbidden(RightType.View);
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        if (session is not ("Morning" or "Evening")) return BadRequest(new { message = "Choose the morning or evening run." });
        return Ok(await db.FetchAsync("Transport.FetchRunBoarding", new { AssignmentId = assignmentId, Session = session, StaffId = staffId }));
    }

    /// <summary>
    /// A student marked before the driver pressed Start trip: the trip is started first (same rules as the button),
    /// so the pickup is recorded and the bus is tracked from here on.
    /// </summary>
    [HttpPost("run/mark")]
    public async Task<IActionResult> RunMark(RunMarkRequest req)
    {
        if (!await rights.HasAsync(User, "TRANSPORT_MY_TRIP", RightType.Add)) return RightsService.Forbidden(RightType.Add);
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        if (req.Session is not ("Morning" or "Evening")) return BadRequest(new { message = "Choose the morning or evening run." });
        var p = new DynamicParameters(new { StaffId = staffId, req.AssignmentId, req.Session, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("TripId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var start = await db.MergeAsync("Transport.MergeTripStart", p);
        if (!start.Ok || start.Get<int?>("TripId") is not int tripId) return BadRequest(new { message = start.Message });
        var r = await db.MergeAsync("Transport.MergeTripBoarding", new DynamicParameters(new
        {
            TripId = tripId, req.StudentId, Status = req.Status, Note = (string?)null,
            StaffId = staffId, ByOffice = false, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return Ok(new { tripId, started = true, message = r.Ok ? $"Trip started automatically. {r.Message}" : $"Trip started, but the mark was not saved: {r.Message}" });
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
