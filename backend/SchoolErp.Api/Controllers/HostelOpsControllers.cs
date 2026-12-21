using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record HostelMaintenanceRequest(string? Category, string? Description, int? StudentId, short? HostelId, int? HostelRoomId);
public record HostelMaintenanceStatusRequest(string Status, int? AssignedWardenId, string? StaffRemarks);
public record HostelVisitorRequest(string? VisitorName, int StudentId, string? Relationship, string? ContactNumber, string? Purpose, string? IdProofType, string? IdProofNumber, DateTime? CheckInTime);
public record HostelTimeRequest(DateTime? Time, string? Remarks);
public record HostelStudentLeaveRequest(int? StudentId, DateTime FromDateTime, DateTime ToDateTime, string? Reason, string? GoingWith, string? ContactNumber);
public record HostelDecisionRequest(string Action, string? Remarks);
public record HostelGateOutRequest(int StudentId, string? Purpose, DateTime? OutTime, DateTime? ExpectedReturn, int? StudentLeaveId, string? Remarks);

/// <summary>
/// Hostel Management, phase 3: maintenance requests (students raise them for their own room), visitor log, hostel student
/// attendance, student hostel leave, the gate register and reports. Rules are in the Hostel.* procedures (14_HostelOps.sql).
/// A student login only ever sees and acts on its own requests / leave.
/// </summary>
[ApiController, Authorize, Route("api/hostel-ops")]
public class HostelOpsController(SchoolDb db, RightsService rights, PhotoStore files) : ControllerBase
{
    private const int MaxUpload = 3 * 1024 * 1024;
    private IActionResult Done(MergeResult r, object? extra = null) => r.Ok ? Ok(extra ?? new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Cut(string? s, int max) => string.IsNullOrWhiteSpace(s) ? null : s.Trim()[..Math.Min(s.Trim().Length, max)];
    private int? OwnStudent => User.IsStudent() ? User.StudentId() ?? -1 : null;
    private object Audit => new { CreatedUserId = User.UserId(), LoginId = User.LoginId() };
    private DynamicParameters P(object values) { var p = new DynamicParameters(values); p.AddDynamicParams(Audit); return p; }

    /// <summary>Students staying in a hostel now (for the pickers of the hostel screens).</summary>
    [HttpGet("stay-students")]
    public async Task<IActionResult> StayStudents()
    {
        if (User.IsStudent()) return StatusCode(403, new { message = "Not available." });
        foreach (var s in new[] { "HOSTEL_VISITOR", "HOSTEL_ATTENDANCE", "HOSTEL_STUDENT_LEAVE", "HOSTEL_GATE", "HOSTEL_MAINTENANCE" })
            if (await rights.HasAsync(User, s, RightType.View))
                return Ok((await db.FetchAsync("Hostel.FetchAllocations", new { Status = "Allocated" }))
                    .Select(r => new { studentId = r["StudentId"], name = r["StudentName"], admissionNo = r["AdmissionNo"], classSection = r["ClassSectionName"], hostelId = r["HostelId"], hostelName = r["HostelName"], roomNo = r["RoomNo"], bedNo = r["BedNo"], rollNo = r["RollNo"], gender = r["Gender"], photoPath = r["PhotoPath"] }));
        return RightsService.Forbidden(RightType.View);
    }

    // ------------------------------------------------------------------ maintenance

    [HttpGet("maintenance"), ScreenRight("HOSTEL_MAINTENANCE", Right = RightType.View)]
    public async Task<IActionResult> Maintenance([FromQuery] string? status, [FromQuery] short? hostelId)
    {
        var rows = await db.FetchAsync("Hostel.FetchMaintenance", new { StudentId = OwnStudent, Status = status is "Pending" or "In Progress" or "Completed" or "Rejected" ? status : null, HostelId = hostelId });
        object? stay = null;
        if (OwnStudent is int me) stay = await db.FetchOneAsync("Hostel.FetchAllocations", new { Status = "Allocated", StudentId = me });
        return Ok(new { rows, student = User.IsStudent(), stay });
    }

    [HttpPost("maintenance"), ScreenRight("HOSTEL_MAINTENANCE", Right = RightType.Add)]
    public async Task<IActionResult> Raise(HostelMaintenanceRequest req)
    {
        var p = P(new
        {
            StudentId = OwnStudent ?? req.StudentId, HostelId = OwnStudent is null ? req.HostelId : null, HostelRoomId = OwnStudent is null ? req.HostelRoomId : null,
            req.Category, Description = Cut(req.Description, 1000),
        });
        p.Add("RequestId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Hostel.MergeMaintenanceRequest", p);
        return Done(r, new { message = r.Message, requestId = r.Ok ? r.Get<int?>("RequestId") : null });
    }

    [HttpPost("maintenance/{id:int}/image"), ScreenRight("HOSTEL_MAINTENANCE", Right = RightType.Add), RequestSizeLimit(4 * 1024 * 1024)]
    public async Task<IActionResult> MaintenanceImage(int id, IFormFile? file)
    {
        var row = await db.FetchOneAsync("Hostel.FetchMaintenanceImage", new { RequestId = id });
        if (row is null || (OwnStudent is int me && !Equals(row["StudentId"], me))) return NotFound(new { message = "Request not found." });
        var (bytes, type, bad) = await ReadAsync(file, documents: false);
        if (bad is not null) return BadRequest(new { message = bad });
        var rel = await files.SaveAsync(User.SchoolCode()!, "hostel-maintenance", id, bytes!, type!);
        return Done(await db.MergeAsync("Hostel.MergeMaintenanceImage", new DynamicParameters(new { RequestId = id, ImagePath = rel, CreatedUserId = User.UserId() })));
    }

    [HttpGet("maintenance/{id:int}/image"), ScreenRight("HOSTEL_MAINTENANCE", Right = RightType.View)]
    public async Task<IActionResult> GetMaintenanceImage(int id)
    {
        var row = await db.FetchOneAsync("Hostel.FetchMaintenanceImage", new { RequestId = id });
        if (row is null || (OwnStudent is int me && !Equals(row["StudentId"], me))) return NotFound();
        return Serve(row["ImagePath"] as string);
    }

    [HttpPost("maintenance/{id:int}/status"), ScreenRight("HOSTEL_MAINTENANCE", Right = RightType.Edit)]
    public async Task<IActionResult> MaintenanceStatus(int id, HostelMaintenanceStatusRequest req)
    {
        if (User.IsStudent()) return StatusCode(403, new { message = "Only the hostel office updates a request." });
        return Done(await db.MergeAsync("Hostel.MergeMaintenanceStatus", P(new { RequestId = id, req.Status, req.AssignedWardenId, StaffRemarks = Cut(req.StaffRemarks, 500) })));
    }

    // ------------------------------------------------------------------ visitors

    [HttpGet("visitors"), ScreenRight("HOSTEL_VISITOR", Right = RightType.View)]
    public async Task<IActionResult> Visitors([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] bool insideOnly = false, [FromQuery] short? hostelId = null)
        => Ok(await db.FetchAsync("Hostel.FetchVisitor", new { FromDate = from is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = to is { } t ? Dt.Of(t) : (DateTime?)null, InsideOnly = insideOnly, HostelId = hostelId }));

    [HttpPost("visitors"), ScreenRight("HOSTEL_VISITOR", Right = RightType.Add)]
    public async Task<IActionResult> CheckInVisitor(HostelVisitorRequest req)
    {
        var p = P(new
        {
            VisitorName = Cut(req.VisitorName, 100), req.StudentId, req.Relationship, ContactNumber = Cut(req.ContactNumber, 15), Purpose = Cut(req.Purpose, 200),
            IdProofType = req.IdProofType ?? "None", IdProofNumber = Cut(req.IdProofNumber, 30), req.CheckInTime,
        });
        p.Add("VisitorId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Hostel.MergeVisitor", p);
        return Done(r, new { message = r.Message, visitorId = r.Ok ? r.Get<int?>("VisitorId") : null });
    }

    [HttpPost("visitors/{id:int}/checkout"), ScreenRight("HOSTEL_VISITOR", Right = RightType.Edit)]
    public async Task<IActionResult> CheckOutVisitor(int id, HostelTimeRequest req)
        => Done(await db.MergeAsync("Hostel.MergeVisitorCheckOut", P(new { VisitorId = id, CheckOutTime = req.Time })));

    [HttpPost("visitors/{id:int}/proof"), ScreenRight("HOSTEL_VISITOR", Right = RightType.Add), RequestSizeLimit(4 * 1024 * 1024)]
    public async Task<IActionResult> VisitorProof(int id, IFormFile? file)
    {
        if (await db.FetchOneAsync("Hostel.FetchVisitorProof", new { VisitorId = id }) is null) return NotFound(new { message = "Visitor not found." });
        var (bytes, type, bad) = await ReadAsync(file, documents: true);
        if (bad is not null) return BadRequest(new { message = bad });
        var rel = await files.SaveAsync(User.SchoolCode()!, "hostel-visitor-proof", id, bytes!, type!);
        return Done(await db.MergeAsync("Hostel.MergeVisitorProof", new DynamicParameters(new { VisitorId = id, IdProofPath = rel, CreatedUserId = User.UserId() })));
    }

    [HttpGet("visitors/{id:int}/proof"), ScreenRight("HOSTEL_VISITOR", Right = RightType.View)]
    public async Task<IActionResult> GetVisitorProof(int id) => Serve((await db.FetchOneAsync("Hostel.FetchVisitorProof", new { VisitorId = id }))?["IdProofPath"] as string);

    // ------------------------------------------------------------------ hostel student attendance

    [HttpGet("attendance"), ScreenRight("HOSTEL_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Attendance([FromQuery] DateOnly date, [FromQuery] short? hostelId)
        => Ok(await db.FetchAsync("Hostel.FetchStudentAttendance", new { AttendanceDate = Dt.Of(date), HostelId = hostelId }));

    [HttpPut("attendance"), ScreenRight("HOSTEL_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveAttendance([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        if (rows.ValueKind != JsonValueKind.Array) return BadRequest(new { message = "Attendance list is not valid." });
        return Done(await db.MergeAsync("Hostel.MergeStudentAttendance", P(new { AttendanceDate = Dt.Of(date), AttendanceJson = rows.GetRawText() })));
    }

    // ------------------------------------------------------------------ student hostel leave

    [HttpGet("leave"), ScreenRight("HOSTEL_STUDENT_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> Leave([FromQuery] string? status)
    {
        var rows = await db.FetchAsync("Hostel.FetchStudentLeave", new { StudentId = OwnStudent, Status = status is "Pending" or "Approved" or "Rejected" or "Cancelled" ? status : null });
        object? stay = OwnStudent is int me ? await db.FetchOneAsync("Hostel.FetchAllocations", new { Status = "Allocated", StudentId = me }) : null;
        return Ok(new { rows, student = User.IsStudent(), stay });
    }

    [HttpPost("leave"), ScreenRight("HOSTEL_STUDENT_LEAVE", Right = RightType.Add)]
    public async Task<IActionResult> ApplyLeave(HostelStudentLeaveRequest req)
    {
        var studentId = OwnStudent ?? req.StudentId;
        if (studentId is null) return BadRequest(new { message = "Choose the student." });
        var p = P(new
        {
            StudentId = studentId, req.FromDateTime, req.ToDateTime, Reason = Cut(req.Reason, 500), GoingWith = Cut(req.GoingWith, 100), ContactNumber = Cut(req.ContactNumber, 15),
            RaisedBy = User.IsStudent() ? "Student" : "Staff",
        });
        p.Add("StudentLeaveId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        return Done(await db.MergeAsync("Hostel.MergeStudentLeave", p));
    }

    [HttpPost("leave/{id:int}/decision"), ScreenRight("HOSTEL_STUDENT_LEAVE", Right = RightType.View)]
    public async Task<IActionResult> DecideLeave(int id, HostelDecisionRequest req)
    {
        // approving / rejecting needs Edit rights; a student can only cancel their own
        if (req.Action != "Cancel" && (User.IsStudent() || !await rights.HasAsync(User, "HOSTEL_STUDENT_LEAVE", RightType.Edit)))
            return RightsService.Forbidden(RightType.Edit);
        return Done(await db.MergeAsync("Hostel.MergeStudentLeaveStatus", P(new { StudentLeaveId = id, req.Action, Remarks = Cut(req.Remarks, 500), OwnStudentId = OwnStudent })));
    }

    // ------------------------------------------------------------------ gate register

    [HttpGet("gate"), ScreenRight("HOSTEL_GATE", Right = RightType.View)]
    public async Task<IActionResult> Gate([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] bool outOnly = false, [FromQuery] DateTime? since = null)
        => Ok(new
        {
            // since (the bell): only students who checked out or checked back in after that time (44_HostelNotifications.sql)
            rows = await db.FetchAsync("Hostel.FetchMovement", new { FromDate = from is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = to is { } t ? Dt.Of(t) : (DateTime?)null, OutOnly = outOnly,
                ChangedSince = since is { } s && s > DateTime.Today.AddDays(-31) ? s : (DateTime?)null }),
            approvedLeave = await db.FetchAsync("Hostel.FetchStudentLeave", new { Status = "Approved" }),
        });

    [HttpPost("gate/out"), ScreenRight("HOSTEL_GATE", Right = RightType.Add)]
    public async Task<IActionResult> GateOut(HostelGateOutRequest req)
    {
        var p = P(new { req.StudentId, req.Purpose, req.OutTime, req.ExpectedReturn, req.StudentLeaveId, Remarks = Cut(req.Remarks, 300) });
        p.Add("MovementId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        return Done(await db.MergeAsync("Hostel.MergeMovementOut", p));
    }

    [HttpPost("gate/{id:int}/in"), ScreenRight("HOSTEL_GATE", Right = RightType.Edit)]
    public async Task<IActionResult> GateIn(int id, HostelTimeRequest req)
        => Done(await db.MergeAsync("Hostel.MergeMovementIn", P(new { MovementId = id, InTime = req.Time, Remarks = Cut(req.Remarks, 300) })));

    // ------------------------------------------------------------------ reports

    /// <summary>occupancy | allocations | visitors | staff-attendance | maintenance | gate | student-leave, for a date range.</summary>
    [HttpGet("reports/{type}"), ScreenRight("HOSTEL_REPORTS", Right = RightType.View)]
    public async Task<IActionResult> Report(string type, [FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        if (to.DayNumber - from.DayNumber > 366) return BadRequest(new { message = "Choose at most one year." });
        DateTime f = Dt.Of(from), t = Dt.Of(to);
        var fo = DateOnly.FromDateTime(f); var too = DateOnly.FromDateTime(t);
        bool Overlaps(object? a, object? b) => a is DateOnly s && s <= too && (b is not DateOnly e || e >= fo);
        return type switch
        {
            "occupancy" => Ok(await db.FetchAsync("Hostel.FetchRoom", new { ActiveOnly = true })),
            "allocations" => Ok((await db.FetchAsync("Hostel.FetchAllocations", new { })).Where(r => Overlaps(r["CheckInDate"], r["CheckOutDate"]))),
            "visitors" => Ok(await db.FetchAsync("Hostel.FetchVisitor", new { FromDate = f, ToDate = t })),
            "staff-attendance" => Ok(await db.FetchAsync("Hostel.FetchStaffAttendanceSummary", new { FromDate = f, ToDate = t })),
            "staff-attendance-daily" => Ok(await db.FetchAsync("Hostel.FetchStaffAttendanceDaily", new { FromDate = f, ToDate = t })),
            "student-attendance-daily" => Ok(await db.FetchAsync("Hostel.FetchStudentAttendanceDaily", new { FromDate = f, ToDate = t })),
            "maintenance" => Ok(await db.FetchAsync("Hostel.FetchMaintenance", new { FromDate = f, ToDate = t })),
            "gate" => Ok(await db.FetchAsync("Hostel.FetchMovement", new { FromDate = f, ToDate = t })),
            "student-leave" => Ok((await db.FetchAsync("Hostel.FetchStudentLeave", new { }))
                .Where(r => r["FromDateTime"] is DateTime a && r["ToDateTime"] is DateTime b && a.Date <= t && b.Date >= f)),
            _ => NotFound(new { message = "Unknown report." }),
        };
    }

    // ------------------------------------------------------------------ files

    private static async Task<(byte[]? Bytes, string? Type, string? Error)> ReadAsync(IFormFile? file, bool documents)
    {
        if (file is null || file.Length == 0) return (null, null, "Choose a file.");
        if (file.Length > MaxUpload) return (null, null, "The file must be 3 MB or smaller.");
        await using var s = file.OpenReadStream();
        using var ms = new MemoryStream();
        await s.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var type = documents ? PhotoStore.SniffDocument(bytes) : PhotoStore.Sniff(bytes);
        return type is null ? (null, null, documents ? "Upload a JPG, PNG or PDF file." : "Upload a JPG or PNG photo.") : (bytes, type, null);
    }

    private IActionResult Serve(string? rel)
    {
        var path = files.Find(User.SchoolCode()!, rel);
        if (path is null) return NotFound();
        var type = path.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png" : path.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) ? "application/pdf" : "image/jpeg";
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(path, type);
    }
}
