using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record AttendantLeaveRequest(int AttendantId, byte? LeaveTypeId, DateOnly FromDate, DateOnly ToDate, string? Session, string? Reason);
public record AttendantLeaveDecisionRequest(string Action, string? Remarks, int? SubstituteAttendantId, bool ClearSubstitute = false);

/// <summary>
/// Bus attendants (conductors / helpers): daily attendance, leave entered by the transport office, approval with the substitute
/// attendant. The master itself (TRANSPORT_ATTENDANT) goes through /api/data. These use the same screens as drivers
/// (Drivers / Attendants switch), so the same screen rights. Rules: 23_TransportAttendant.sql.
/// </summary>
[ApiController, Authorize, Route("api/transport/attendants")]
public class TransportAttendantController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static readonly string[] Statuses = ["Pending", "Approved", "Rejected", "Cancelled"];

    // ------------------------------------------------------------------ attendance
    [HttpGet("attendance"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Attendance([FromQuery] DateOnly date)
        => Ok(await db.FetchAsync("Transport.FetchAttendantAttendance", new { AttendanceDate = Dt.Of(date) }));

    [HttpGet("attendance/summary"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Summary([FromQuery] int year, [FromQuery] int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) return BadRequest(new { message = "Pick a valid month." });
        var from = new DateTime(year, month, 1);
        return Ok(await db.FetchAsync("Transport.FetchAttendantAttendanceSummary", new { FromDate = from, ToDate = from.AddMonths(1).AddDays(-1) }));
    }

    /// <summary>Body: [{ "AttendantId": 1, "Status": "Present", "CheckInTime": "06:30", "CheckOutTime": "17:15", "Remarks": "" }]</summary>
    [HttpPut("attendance"), ScreenRight("TRANSPORT_DRIVER_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveAttendance([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        if (rows.ValueKind != JsonValueKind.Array) return BadRequest(new { message = "Attendance list is not valid." });
        return Done(await db.MergeAsync("Transport.MergeAttendantAttendance", new DynamicParameters(new
        {
            AttendanceDate = Dt.Of(date), AttendanceJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    // ------------------------------------------------------------------ leave requests and history
    [HttpGet("leave"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Leave([FromQuery] int? attendantId, [FromQuery] string? status, [FromQuery] short? year)
        => Ok(await db.FetchAsync("Transport.FetchAttendantLeave", new { AttendantId = attendantId, Status = Statuses.Contains(status) ? status : null, Year = year }));

    [HttpGet("leave/history"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> History([FromQuery] short year)
        => year is < 2000 or > 2100 ? BadRequest(new { message = "Pick a valid year." }) : Ok(await db.FetchAsync("Transport.FetchAttendantLeaveHistory", new { Year = year }));

    [HttpGet("leave/options"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Options() => Ok(new
    {
        attendants = await db.FetchAsync("Transport.FetchAttendant", new { ActiveOnly = true }),
        leaveTypes = await db.FetchAsync("Staff.FetchLeaveType", new { ActiveOnly = true }),
    });

    [HttpPost("leave"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.Add)]
    public async Task<IActionResult> Apply(AttendantLeaveRequest req)
    {
        var p = new DynamicParameters(new
        {
            req.AttendantId, req.LeaveTypeId, FromDate = Dt.Of(req.FromDate), ToDate = Dt.Of(req.ToDate), Session = Clip(req.Session, 10), Reason = Clip(req.Reason, 500),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("AttendantLeaveId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        return Done(await db.MergeAsync("Transport.MergeAttendantLeave", p));
    }

    [HttpPost("leave/{id:int}/cancel"), ScreenRight("TRANSPORT_DRIVER_LEAVE", Right = RightType.Edit)]
    public async Task<IActionResult> Cancel(int id, [FromBody] DriverLeaveCancelRequest? req) => Done(await Decide(id, "Cancel", req?.Remarks, null, false));

    // ------------------------------------------------------------------ approval and substitute attendant
    [HttpGet("approval"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Requests([FromQuery] string? status) => Ok(new
    {
        requests = await db.FetchAsync("Transport.FetchAttendantLeave", new { Status = Statuses.Contains(status) ? status : null }),
        today = await db.FetchAsync("Transport.FetchAttendantCover", new { OnDate = DateTime.Today }),
    });

    [HttpGet("approval/{id:int}/substitutes"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Substitutes(int id) => Ok(await db.FetchAsync("Transport.FetchSubstituteAttendants", new { AttendantLeaveId = id }));

    [HttpPost("approval/{id:int}"), ScreenRight("TRANSPORT_LEAVE_APPROVAL", Right = RightType.Edit)]
    public async Task<IActionResult> Decision(int id, AttendantLeaveDecisionRequest req)
    {
        if (req.Action is not ("Approve" or "Reject" or "Substitute")) return BadRequest(new { message = "Unknown action." });
        return Done(await Decide(id, req.Action, req.Remarks, req.SubstituteAttendantId, req.ClearSubstitute));
    }

    private Task<MergeResult> Decide(int id, string action, string? remarks, int? substituteId, bool clear) => db.MergeAsync("Transport.MergeAttendantLeaveStatus", new DynamicParameters(new
    {
        AttendantLeaveId = id, Action = action, Remarks = Clip(remarks, 500), SubstituteAttendantId = substituteId, ClearSubstitute = clear,
        ActingStaffId = User.StaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    }));

    /// <summary>Attendants on leave today with substitutes, counts, and who rides each bus run today (transport dashboard).</summary>
    [HttpGet("cover"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Cover() => Ok(new
    {
        counts = await db.FetchOneAsync("Transport.FetchAttendantLeaveCounts"),
        today = await db.FetchAsync("Transport.FetchAttendantCover", new { OnDate = DateTime.Today }),
        crew = await db.FetchAsync("Transport.FetchCrewToday", new { OnDate = DateTime.Today }),
    });
}

/// <summary>My Trip: the attendant riding with the driver today on each of their runs (or the substitute).</summary>
[ApiController, Authorize, Route("api/transport/my-trip/crew")]
public class TransportMyTripCrewController(SchoolDb db) : ControllerBase
{
    [HttpGet, ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.View)]
    public async Task<IActionResult> Get()
    {
        if (User.StaffId() is not int staffId) return Ok(Array.Empty<object>());
        var runs = await db.FetchAsync("Transport.FetchMyTrip", new { StaffId = staffId });
        var mine = runs.Where(r => r["AssignmentId"] is not null).Select(r => Convert.ToInt32(r["AssignmentId"])).ToHashSet();
        var crew = await db.FetchAsync("Transport.FetchCrewToday", new { OnDate = DateTime.Today });
        return Ok(crew.Where(c => mine.Contains(Convert.ToInt32(c["AssignmentId"]))));
    }
}
