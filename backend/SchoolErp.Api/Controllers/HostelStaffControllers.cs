using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record WardenLeaveApplyRequest(DateOnly FromDate, DateOnly ToDate, string? Reason);
public record WardenLeaveDecisionRequest(string Action, string? Remarks, int? SubstituteWardenId);

/// <summary>
/// Hostel Management, phase 2: hostel staff attendance, warden leave (apply / cancel by the warden; approve, reject and
/// substitute only on the Hostel Admin screen HOSTEL_LEAVE_APPROVAL) and the daily duty roster. Wardens and shifts are master
/// screens (HOSTEL_WARDEN, HOSTEL_SHIFT) through /api/data. All rules are in the Hostel.* procedures (13_HostelStaff.sql).
/// </summary>
[ApiController, Authorize, Route("api/hostel-staff")]
public class HostelStaffController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    /// <summary>The signed-in person's own record in the hostel staff list (none for a login without a staff record).</summary>
    private async Task<Dictionary<string, object?>?> MeAsync()
        => User.StaffId() is int staffId ? await db.FetchOneAsync("Hostel.FetchWarden", new { ActiveOnly = false, StaffId = staffId }) : null;

    // ------------------------------------------------------------------ attendance

    [HttpGet("attendance"), ScreenRight("HOSTEL_STAFF_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Attendance([FromQuery] DateOnly date, [FromQuery] short? hostelId)
        => Ok(await db.FetchAsync("Hostel.FetchStaffAttendance", new { AttendanceDate = Dt.Of(date), HostelId = hostelId }));

    [HttpGet("attendance/summary"), ScreenRight("HOSTEL_STAFF_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Summary([FromQuery] int year, [FromQuery] int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) return BadRequest(new { message = "Pick a valid month." });
        var from = new DateTime(year, month, 1);
        return Ok(await db.FetchAsync("Hostel.FetchStaffAttendanceSummary", new { FromDate = from, ToDate = from.AddMonths(1).AddDays(-1) }));
    }

    /// <summary>Counts per day (Present / Half Day / Leave / On Duty / Absent, marked, staff) for the charts; at most a year.</summary>
    [HttpGet("attendance/daily"), ScreenRight("HOSTEL_STAFF_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Daily([FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from || to.DayNumber - from.DayNumber > 366) return BadRequest(new { message = "Choose up to one year, 'to' on or after 'from'." });
        return Ok(await db.FetchAsync("Hostel.FetchStaffAttendanceDaily", new { FromDate = Dt.Of(from), ToDate = Dt.Of(to) }));
    }

    /// <summary>Body: [{ "WardenId": 1, "Status": "Present", "CheckInTime": "06:00", "CheckOutTime": "14:00", "Remarks": "" }]</summary>
    [HttpPut("attendance"), ScreenRight("HOSTEL_STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveAttendance([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        if (rows.ValueKind != JsonValueKind.Array) return BadRequest(new { message = "Attendance list is not valid." });
        return Done(await db.MergeAsync("Hostel.MergeStaffAttendance", new DynamicParameters(new
        {
            AttendanceDate = Dt.Of(date), AttendanceJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    // ------------------------------------------------------------------ warden: own leave

    [HttpGet("leave/my"), ScreenRight("HOSTEL_WARDEN_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> MyLeave()
    {
        var me = await MeAsync();
        if (me is null || me["IsActive"] is not true) return Ok(new { linked = false });
        return Ok(new { linked = true, me, requests = await db.FetchAsync("Hostel.FetchWardenLeave", new { WardenId = me["WardenId"] }) });
    }

    [HttpPost("leave/my"), ScreenRight("HOSTEL_WARDEN_LEAVE", Right = RightType.Add)]
    public async Task<IActionResult> Apply(WardenLeaveApplyRequest req)
    {
        var me = await MeAsync();
        if (me is null || me["IsActive"] is not true) return BadRequest(new { message = "Your login is not linked to an active warden / hostel staff record." });
        var p = new DynamicParameters(new
        {
            WardenId = me["WardenId"], FromDate = Dt.Of(req.FromDate), ToDate = Dt.Of(req.ToDate), Reason = req.Reason?.Trim() is { } s ? s[..Math.Min(s.Length, 500)] : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("WardenLeaveId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        return Done(await db.MergeAsync("Hostel.MergeWardenLeave", p));
    }

    [HttpPost("leave/my/{id:int}/cancel"), ScreenRight("HOSTEL_WARDEN_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Cancel(int id)
    {
        var me = await MeAsync();
        return Done(await db.MergeAsync("Hostel.MergeWardenLeaveStatus", new DynamicParameters(new
        {
            WardenLeaveId = id, Action = "Cancel", OwnWardenId = me?["WardenId"], ActingStaffId = User.StaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    // ------------------------------------------------------------------ Hostel Admin: approval

    [HttpGet("leave"), ScreenRight("HOSTEL_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Requests([FromQuery] string? status)
        => Ok(await db.FetchAsync("Hostel.FetchWardenLeave", new { Status = status is "Pending" or "Approved" or "Rejected" or "Cancelled" ? status : null }));

    [HttpGet("leave/{id:int}/substitutes"), ScreenRight("HOSTEL_LEAVE_APPROVAL", Right = RightType.View)]
    public async Task<IActionResult> Substitutes(int id) => Ok(await db.FetchAsync("Hostel.FetchSubstituteCandidates", new { WardenLeaveId = id }));

    /// <summary>Action: Approve (optionally with SubstituteWardenId), Reject (Remarks required) or Substitute (set / change the stand-in).</summary>
    [HttpPost("leave/{id:int}/decision"), ScreenRight("HOSTEL_LEAVE_APPROVAL", Right = RightType.Edit)]
    public async Task<IActionResult> Decide(int id, WardenLeaveDecisionRequest req)
    {
        if (req.Action is not ("Approve" or "Reject" or "Substitute")) return BadRequest(new { message = "Unknown action." });
        return Done(await db.MergeAsync("Hostel.MergeWardenLeaveStatus", new DynamicParameters(new
        {
            WardenLeaveId = id, req.Action, Remarks = req.Remarks?.Trim() is { } s ? s[..Math.Min(s.Length, 500)] : null, req.SubstituteWardenId,
            ActingStaffId = User.StaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    // ------------------------------------------------------------------ duty roster

    /// <summary>The roster of a date, plus the people (with "on approved leave that day"), hostels and shifts to plan with.</summary>
    [HttpGet("duty"), ScreenRight("HOSTEL_DUTY", Right = RightType.View)]
    public async Task<IActionResult> Duty([FromQuery] DateOnly date)
    {
        var d = Dt.Of(date);
        return Ok(new
        {
            duties = await db.FetchAsync("Hostel.FetchDuty", new { DutyDate = d }),
            people = await db.FetchAsync("Hostel.FetchStaffAttendance", new { AttendanceDate = d }),
            hostels = await db.FetchAsync("Hostel.FetchHostelMaster", new { ActiveOnly = true }),
            shifts = await db.FetchAsync("Hostel.FetchShift", new { ActiveOnly = true }),
        });
    }

    /// <summary>Replaces the roster of the date. Body: [{ "HostelId": 1, "ShiftId": 1, "WardenId": 2, "BlockFloor": "", "DutyNotes": "" }]</summary>
    [HttpPut("duty"), ScreenRight("HOSTEL_DUTY", Right = RightType.Edit)]
    public async Task<IActionResult> SaveDuty([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        if (rows.ValueKind != JsonValueKind.Array) return BadRequest(new { message = "Duty list is not valid." });
        return Done(await db.MergeAsync("Hostel.MergeDuty", new DynamicParameters(new
        {
            DutyDate = Dt.Of(date), DutyJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }
}
