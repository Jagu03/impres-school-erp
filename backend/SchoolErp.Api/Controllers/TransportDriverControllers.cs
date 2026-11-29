using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record DriverLeaveRequest(int DriverId, byte? LeaveTypeId, DateOnly FromDate, DateOnly ToDate, string? Session, string? Reason);
public record DriverLeaveDecisionRequest(string Action, string? Remarks, int? SubstituteDriverId, bool ClearSubstitute = false);
public record DriverLeaveCancelRequest(string? Remarks);

/// <summary>
/// Transport Management, phase 3: driver attendance (TRANSPORT_DRIVER_ATTENDANCE), driver leave entered by the transport office
/// with history (TRANSPORT_DRIVER_LEAVE), and approval with the substitute driver (TRANSPORT_LEAVE_APPROVAL).
/// Rules are in the Transport.* procedures (18_TransportDriver.sql).
/// </summary>
[ApiController, Authorize, Route("api/transport/drivers")]
public class TransportDriverController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static readonly string[] Statuses = ["Pending", "Approved", "Rejected", "Cancelled"];

    // ------------------------------------------------------------------ attendance
    [HttpGet("attendance"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Attendance([FromQuery] DateOnly date)
        => Ok(await db.FetchAsync("Transport.FetchDriverAttendance", new { AttendanceDate = Dt.Of(date) }));

    [HttpGet("attendance/summary"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Summary([FromQuery] int year, [FromQuery] int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) return BadRequest(new { message = "Pick a valid month." });
        var from = new DateTime(year, month, 1);
        return Ok(await db.FetchAsync("Transport.FetchDriverAttendanceSummary", new { FromDate = from, ToDate = from.AddMonths(1).AddDays(-1) }));
    }

    /// <summary>Body: [{ "DriverId": 1, "Status": "Present", "CheckInTime": "06:30", "CheckOutTime": "17:15", "Remarks": "" }]</summary>
    [HttpPut("attendance"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveAttendance([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        if (rows.ValueKind != JsonValueKind.Array) return BadRequest(new { message = "Attendance list is not valid." });
        return Done(await db.MergeAsync("Transport.MergeDriverAttendance", new DynamicParameters(new
        {
            AttendanceDate = Dt.Of(date), AttendanceJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    // ------------------------------------------------------------------ leave requests (transport office) and history
    [HttpGet("leave"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Leave([FromQuery] int? driverId, [FromQuery] string? status, [FromQuery] short? year)
        => Ok(await db.FetchAsync("Transport.FetchDriverLeave", new { DriverId = driverId, Status = Statuses.Contains(status) ? status : null, Year = year }));

    [HttpGet("leave/history"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> History([FromQuery] short year)
        => year is < 2000 or > 2100 ? BadRequest(new { message = "Pick a valid year." }) : Ok(await db.FetchAsync("Transport.FetchDriverLeaveHistory", new { Year = year }));

    /// <summary>Drivers and the school's leave types, for the request form.</summary>
    [HttpGet("leave/options"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Options() => Ok(new
    {
        drivers = await db.FetchAsync("Transport.FetchDriver", new { ActiveOnly = true }),
        leaveTypes = await db.FetchAsync("Staff.FetchLeaveType", new { ActiveOnly = true }),
    });

    [HttpPost("leave"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.Add)]
    public async Task<IActionResult> Apply(DriverLeaveRequest req)
    {
        var p = new DynamicParameters(new
        {
            req.DriverId, req.LeaveTypeId, FromDate = Dt.Of(req.FromDate), ToDate = Dt.Of(req.ToDate), Session = Clip(req.Session, 10), Reason = Clip(req.Reason, 500),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("DriverLeaveId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        return Done(await db.MergeAsync("Transport.MergeDriverLeave", p));
    }

    [HttpPost("leave/{id:int}/cancel"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.Edit)]
    public async Task<IActionResult> Cancel(int id, [FromBody] DriverLeaveCancelRequest? req)
        => Done(await Decide(id, "Cancel", req?.Remarks, null, false));

    // ------------------------------------------------------------------ approval and substitute driver
    [HttpGet("approval"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Requests([FromQuery] string? status) => Ok(new
    {
        requests = await db.FetchAsync("Transport.FetchDriverLeave", new { Status = Statuses.Contains(status) ? status : null }),
        today = await db.FetchAsync("Transport.FetchDriverCover", new { OnDate = DateTime.Today }),
    });

    [HttpGet("approval/{id:int}/substitutes"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Substitutes(int id) => Ok(await db.FetchAsync("Transport.FetchSubstituteDrivers", new { DriverLeaveId = id }));

    /// <summary>Action: Approve (optional SubstituteDriverId), Reject (Remarks required), Substitute (set, change or ClearSubstitute).</summary>
    [HttpPost("approval/{id:int}"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.Edit)]
    public async Task<IActionResult> Decision(int id, DriverLeaveDecisionRequest req)
    {
        if (req.Action is not ("Approve" or "Reject" or "Substitute")) return BadRequest(new { message = "Unknown action." });
        return Done(await Decide(id, req.Action, req.Remarks, req.SubstituteDriverId, req.ClearSubstitute));
    }

    private Task<MergeResult> Decide(int id, string action, string? remarks, int? substituteId, bool clear) => db.MergeAsync("Transport.MergeDriverLeaveStatus", new DynamicParameters(new
    {
        DriverLeaveId = id, Action = action, Remarks = Clip(remarks, 500), SubstituteDriverId = substituteId, ClearSubstitute = clear,
        ActingStaffId = User.StaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    }));

    /// <summary>Drivers on leave today with their substitutes, and counts, for the transport dashboard and route schedule.</summary>
    [HttpGet("cover"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Cover() => Ok(new
    {
        counts = await db.FetchOneAsync("Transport.FetchDriverLeaveCounts"),
        today = await db.FetchAsync("Transport.FetchDriverCover", new { OnDate = DateTime.Today }),
    });
}
