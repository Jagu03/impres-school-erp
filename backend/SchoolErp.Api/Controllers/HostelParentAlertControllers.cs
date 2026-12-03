using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record AlertReadRequest(int? AlertId);
public record ParentAlertSettingRequest(bool AbsentOn, bool OutOn, bool InOn, bool LateOn, short LateGraceMinutes);

/// <summary>
/// "My Alerts" in the student login (MY_ALERTS): hostel notices for parents (absent at roll call, went out, came back, not back
/// on time), made from the roll call and the gate register (25_HostelParentAlert.sql). A student login only sees its own.
/// </summary>
[ApiController, Authorize, Route("api/my-alerts")]
public class MyAlertsController(SchoolDb db) : ControllerBase
{
    private int? Me => User.IsStudent() ? User.StudentId() : null;

    [HttpGet, ScreenRight("MY_ALERTS", Right = RightType.View)]
    public async Task<IActionResult> List()
        => Me is int me ? Ok(await db.FetchAsync("Hostel.FetchMyAlerts", new { StudentId = me })) : Ok(new { forStudents = true });

    /// <summary>Unread count for the bell (0 for staff).</summary>
    [HttpGet("count"), ScreenRight("MY_ALERTS", Right = RightType.View)]
    public async Task<IActionResult> Count()
        => Me is int me ? Ok(await db.FetchOneAsync("Hostel.FetchMyAlertCount", new { StudentId = me })) : Ok(new { unread = 0 });

    [HttpPost("read"), ScreenRight("MY_ALERTS", Right = RightType.View)]
    public async Task<IActionResult> Read(AlertReadRequest req)
    {
        if (Me is not int me) return BadRequest(new { message = "Only a student login has alerts." });
        var r = await db.MergeAsync("Hostel.MergeAlertRead", new DynamicParameters(new { StudentId = me, req.AlertId }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Hostel office: the notices parents were sent (and whether they saw them), and which events send one.</summary>
[ApiController, Authorize, Route("api/hostel-ops/parent-alerts")]
public class HostelParentAlertController(SchoolDb db) : ControllerBase
{
    private const string Screen = "HOSTEL_PARENT_ALERT";
    private static readonly string[] Types = ["Absent", "Out", "In", "Late"];

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] string? type)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddDays(-6);
        if (f > t || f < t.AddYears(-1)) return BadRequest(new { message = "Choose a date range of at most one year." });
        return Ok(await db.FetchAsync("Hostel.FetchParentAlerts", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t), AlertType = Types.Contains(type) ? type : null }));
    }

    [HttpGet("settings"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Settings() => Ok(await db.FetchOneAsync("Hostel.FetchParentAlertSetting"));

    [HttpPut("settings"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(ParentAlertSettingRequest req)
    {
        var r = await db.MergeAsync("Hostel.MergeParentAlertSetting", new DynamicParameters(new
        {
            req.AbsentOn, req.OutOn, req.InOn, req.LateOn, req.LateGraceMinutes, CreatedUserId = User.UserId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
