using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record GpsAlertSettingRequest(short RouteDeviationM, short NotStartedMinutes);

/// <summary>
/// Runs Transport.CheckGpsAlerts (database/School/43_TransportGpsAlerts.sql) after positions are saved:
/// over speed and off route. A failure here never stops the positions from being saved.
/// </summary>
public static class GpsAlertCheck
{
    public static async Task RunAsync(ProcDb db, short? vehicleId = null, int? staffId = null)
    {
        try
        {
            await using var cn = db.Open();
            await cn.ExecuteAsync("Transport.CheckGpsAlerts", new { VehicleId = vehicleId, StaffId = staffId }, commandType: CommandType.StoredProcedure);
        }
        catch { /* alerts are best effort; the next position checks again */ }
    }
}

/// <summary>
/// School bus GPS alerts for the transport office (TRANSPORT_LIVE_MAP): over speed, off route and trip not started.
/// The route and trip-start limits are set in GPS Setup › School &amp; alerts (TRANSPORT_GPS_SETUP).
/// </summary>
[ApiController, Authorize, Route("api/transport/gps")]
public class TransportGpsAlertsController(SchoolDb db) : ControllerBase
{
    [HttpGet("alerts"), ScreenRight("TRANSPORT_LIVE_MAP", Right = RightType.View)]
    public async Task<IActionResult> Alerts([FromQuery] DateOnly? date, [FromQuery] bool openOnly = false)
        => Ok(await db.FetchAsync("Transport.FetchGpsAlerts", new { Date = date is { } d ? Dt.Of(d) : (DateTime?)null, OpenOnly = openOnly }));

    [HttpGet("alert-settings"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.View)]
    public async Task<IActionResult> Settings() => Ok(await db.FetchOneAsync("Transport.FetchGpsAlertSetting", new { }));

    [HttpPost("alert-settings"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(GpsAlertSettingRequest req)
    {
        var r = await db.MergeAsync("Transport.MergeGpsAlertSetting", new DynamicParameters(new
        {
            req.RouteDeviationM, req.NotStartedMinutes, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
