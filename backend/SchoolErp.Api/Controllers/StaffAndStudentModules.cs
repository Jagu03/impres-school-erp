using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

static class Dt
{
    public static DateTime Of(DateOnly d) => d.ToDateTime(TimeOnly.MinValue);
}

public record SuggestionRequest(int SuggestionId, string Title, string Category, string? ScreenName, string Description, string Priority,
    string? Status, string? AdminResponse);

/// <summary>
/// User Suggestions. Everyone can add; the author can update / delete their own while it is Open; an admin can update
/// any (and set Status / Response) or delete any. Every update stamps ModifiedUserId + ModifiedDateTime and every delete
/// DeletedUserId + DeletedDateTime (soft delete), and both write the old / new values to SchoolAcad.UserSuggestionAudit.
/// </summary>
[ApiController, Authorize, Route("api/suggestions"), ScreenRight("SUGGESTION")]
public class SuggestionsController(SchoolDb db) : ControllerBase
{
    private bool Admin => User.IsAdmin();

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] bool includeDeleted = false)
        => Ok(new
        {
            isAdmin = Admin,
            rows = await db.FetchAsync("SchoolAcad.FetchUserSuggestion", new { ViewerUserId = User.UserId(), SeeAll = Admin, IncludeDeleted = includeDeleted && Admin }),
        });

    [HttpGet("{id:int}/audit")]
    public async Task<IActionResult> Audit(int id)
    {
        var mine = await db.FetchAsync("SchoolAcad.FetchUserSuggestion", new { ViewerUserId = User.UserId(), SeeAll = Admin, IncludeDeleted = Admin });
        if (!mine.Any(r => (int)r["SuggestionId"]! == id)) return NotFound(new { message = "Suggestion not found." });
        return Ok(await db.FetchAsync("SchoolAcad.FetchUserSuggestionAudit", new { SuggestionId = id }));
    }

    [HttpPost, ScreenRight("SUGGESTION", Right = RightType.Add)]
    public async Task<IActionResult> Save(SuggestionRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeUserSuggestion", new DynamicParameters(new
        {
            EditId = req.SuggestionId, req.Title, req.Category, req.ScreenName, req.Description, req.Priority, req.Status, req.AdminResponse,
            IsAdmin = Admin, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeUserSuggestionDelete", new DynamicParameters(new
        {
            SuggestionId = id, IsAdmin = Admin, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Roll numbers of a class-section: list, then save generated / typed numbers in bulk.</summary>
[ApiController, Authorize, Route("api/roll-numbers"), ScreenRight("ROLL_NUMBER")]
public class RollNumbersController(SchoolDb db) : ControllerBase
{
    [HttpGet("{csa:int}")]
    public async Task<IActionResult> Students(int csa) => Ok(await db.FetchAsync("SchoolAcad.FetchClassStudentCards", new { ClassSectionAllotmentId = csa }));

    /// <summary>Body: [{ "StudentId": 1, "RollNo": 5 }, ...] (OPENJSON is case-sensitive: PascalCase).</summary>
    [HttpPut("{csa:int}"), ScreenRight("ROLL_NUMBER", Right = RightType.Edit)]
    public async Task<IActionResult> Save(int csa, [FromBody] JsonElement rolls)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeRollNumbers", new DynamicParameters(new
        {
            ClassSectionAllotmentId = csa, RollJson = rolls.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Students of a class-section with everything printed on an ID card.</summary>
[ApiController, Authorize, Route("api/id-cards"), ScreenRight("ID_CARD")]
public class IdCardsController(SchoolDb db) : ControllerBase
{
    [HttpGet("{csa:int}")]
    public async Task<IActionResult> Students(int csa) => Ok(await db.FetchAsync("SchoolAcad.FetchClassStudentCards", new { ClassSectionAllotmentId = csa }));
}

/// <summary>Monthly attendance register and promotion results (extra reports).</summary>
[ApiController, Authorize, Route("api/reports")]
public class ExtraReportsController(SchoolDb db) : ControllerBase
{
    private const int NoStaff = -1;
    private int? RestrictTo => User.IsTeacher() ? User.StaffId() ?? NoStaff : null;

    /// <summary>A class-section for one month: students, their FN / AN marks per day and the holidays.</summary>
    [HttpGet("attendance-month/{csa:int}"), ScreenRight("ATTENDANCE")]
    public async Task<IActionResult> AttendanceMonth(int csa, [FromQuery] int year, [FromQuery] int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) return BadRequest(new { message = "Pick a valid month." });
        if (RestrictTo is not null
            && !(await db.FetchAsync("SchoolAcad.FetchStaffClassSections", new { StaffId = RestrictTo, OnDate = DateTime.Today })).Any(r => (int)r["ClassSectionAllotmentId"]! == csa))
            return StatusCode(403, new { message = "You can see attendance only for your own classes." });
        var from = new DateTime(year, month, 1);
        var to = from.AddMonths(1).AddDays(-1);
        return Ok(new
        {
            students = await db.FetchAsync("SchoolAcad.FetchClassStudentCards", new { ClassSectionAllotmentId = csa }),
            marks = await db.FetchAsync("SchoolAcad.FetchAttendanceMatrix", new { ClassSectionAllotmentId = csa, FromDate = from, ToDate = to }),
            holidays = await db.FetchAsync("SchoolAcad.FetchHolidayDays", new { FromDate = from, ToDate = to, ClassSectionAllotmentId = csa }),
        });
    }

    [HttpGet("promotion-stats"), ScreenRight("CLASS_PROMOTION")]
    public async Task<IActionResult> PromotionStats([FromQuery] byte acadYearId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchPromotionStats", new { AcadYearId = acadYearId }));
}

public record LeaveApplyRequest(byte LeaveTypeId, DateOnly FromDate, DateOnly ToDate, string? DaySession, string Reason);
public record LeaveDecisionRequest(string Action, string? Remarks);

/// <summary>
/// Staff leave: a staff login applies (LEAVE) and sees its balance and requests; the Principal / Admin (LEAVE_APPROVAL)
/// approves or rejects. Approvers cannot decide on their own leave.
/// </summary>
[ApiController, Authorize, Route("api/leave")]
public class LeaveController(SchoolDb db) : ControllerBase
{
    private IActionResult NoStaff() => BadRequest(new { message = "Your login is not linked to a staff record. Ask the admin to link it in Staff Details." });

    [HttpGet("my"), ScreenRight("LEAVE")]
    public async Task<IActionResult> My()
    {
        if (User.StaffId() is not int staffId) return NoStaff();
        return Ok(new
        {
            balance = await db.FetchAsync("Staff.FetchLeaveBalance", new { StaffId = staffId }),
            requests = await db.FetchAsync("Staff.FetchLeaveRequests", new { StaffId = staffId }),
            types = await db.FetchAsync("Staff.FetchLeaveType", new { ActiveOnly = true }),
        });
    }

    [HttpPost("my"), ScreenRight("LEAVE", Right = RightType.Add)]
    public async Task<IActionResult> Apply(LeaveApplyRequest req)
    {
        if (User.StaffId() is not int staffId) return NoStaff();
        var p = new DynamicParameters(new
        {
            StaffId = staffId, req.LeaveTypeId, FromDate = Dt.Of(req.FromDate), ToDate = Dt.Of(req.ToDate), DaySession = req.DaySession ?? "Full", req.Reason,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("LeaveRequestId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Staff.MergeLeaveRequest", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("my/{id:int}/cancel"), ScreenRight("LEAVE")]
    public async Task<IActionResult> Cancel(int id)
    {
        if (User.StaffId() is not int staffId) return NoStaff();
        var r = await db.MergeAsync("Staff.MergeLeaveStatus", new DynamicParameters(new
        {
            LeaveRequestId = id, Action = "Cancel", OwnStaffId = staffId, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("requests"), ScreenRight("LEAVE_APPROVAL")]
    public async Task<IActionResult> Requests([FromQuery] string? status)
        => Ok(await db.FetchAsync("Staff.FetchLeaveRequests", new { Status = string.IsNullOrWhiteSpace(status) ? null : status }));

    [HttpGet("balance/{staffId:int}"), ScreenRight("LEAVE_APPROVAL")]
    public async Task<IActionResult> Balance(int staffId) => Ok(await db.FetchAsync("Staff.FetchLeaveBalance", new { StaffId = staffId }));

    [HttpPost("requests/{id:int}/decision"), ScreenRight("LEAVE_APPROVAL", Right = RightType.Edit)]
    public async Task<IActionResult> Decide(int id, LeaveDecisionRequest req)
    {
        var r = await db.MergeAsync("Staff.MergeLeaveStatus", new DynamicParameters(new
        {
            LeaveRequestId = id, req.Action, req.Remarks, OwnStaffId = User.StaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

public record StaffCheckRequest(string Action);
public record AttendanceSettingRequest(string StartTime, string EndTime, short LateGraceMinutes, short EarlyGraceMinutes, short FullDayMinutes, short HalfDayMinutes);

/// <summary>
/// Staff attendance: every staff login can check in / out (server time) and see its own month; the office (Edit right)
/// keeps the daily register, sees the monthly report and sets the timings.
/// </summary>
[ApiController, Authorize, Route("api/staff-attendance"), ScreenRight("STAFF_ATTENDANCE")]
public class StaffAttendanceController(SchoolDb db) : ControllerBase
{
    private static (DateTime from, DateTime to) Month(int year, int month) { var f = new DateTime(year, month, 1); return (f, f.AddMonths(1).AddDays(-1)); }

    [HttpGet("me")]
    public async Task<IActionResult> Me([FromQuery] int? year, [FromQuery] int? month)
    {
        if (User.StaffId() is not int staffId) return Ok(new { linked = false });
        var (from, to) = Month(year ?? DateTime.Today.Year, month ?? DateTime.Today.Month);
        return Ok(new
        {
            linked = true,
            setting = await db.FetchOneAsync("Staff.FetchAttendanceSetting"),
            rows = await db.FetchAsync("Staff.FetchStaffAttendance", new { FromDate = from, ToDate = to, StaffId = staffId }),
            holidays = await db.FetchAsync("SchoolAcad.FetchHolidayDays", new { FromDate = from, ToDate = to }),
            today = DateTime.Today.ToString("yyyy-MM-dd"), now = DateTime.Now.ToString("HH:mm"),
        });
    }

    [HttpPost("check"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.View)]
    public async Task<IActionResult> Check(StaffCheckRequest req)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        var r = await db.MergeAsync("Staff.MergeStaffCheck", new DynamicParameters(new
        {
            StaffId = staffId, Action = req.Action == "Out" ? "Out" : "In", IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("day"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> Day([FromQuery] DateOnly date) => Ok(new
    {
        staff = await db.FetchAsync("Staff.FetchActiveStaffList"),
        rows = await db.FetchAsync("Staff.FetchStaffAttendance", new { FromDate = Dt.Of(date), ToDate = Dt.Of(date) }),
        holidays = await db.FetchAsync("SchoolAcad.FetchHolidayDays", new { FromDate = Dt.Of(date), ToDate = Dt.Of(date) }),
        setting = await db.FetchOneAsync("Staff.FetchAttendanceSetting"),
    });

    /// <summary>Body: [{ "StaffId": 1, "CheckInTime": "09:05", "CheckOutTime": "16:40", "Status": "Present", "Remarks": "" }]</summary>
    [HttpPut("day"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveDay([FromQuery] DateOnly date, [FromBody] JsonElement rows)
    {
        var r = await db.MergeAsync("Staff.MergeStaffAttendance", new DynamicParameters(new
        {
            AttendanceDate = Dt.Of(date), AttendanceJson = rows.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("month"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> MonthReport([FromQuery] int year, [FromQuery] int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) return BadRequest(new { message = "Pick a valid month." });
        var (from, to) = Month(year, month);
        return Ok(new
        {
            staff = await db.FetchAsync("Staff.FetchActiveStaffList"),
            rows = await db.FetchAsync("Staff.FetchStaffAttendance", new { FromDate = from, ToDate = to }),
            holidays = await db.FetchAsync("SchoolAcad.FetchHolidayDays", new { FromDate = from, ToDate = to }),
        });
    }

    [HttpPut("settings"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(AttendanceSettingRequest req)
    {
        if (!TimeOnly.TryParse(req.StartTime, out var s) || !TimeOnly.TryParse(req.EndTime, out var e)) return BadRequest(new { message = "Enter the start and end times." });
        var r = await db.MergeAsync("Staff.MergeAttendanceSetting", new DynamicParameters(new
        {
            StartTime = s.ToTimeSpan(), EndTime = e.ToTimeSpan(), req.LateGraceMinutes, req.EarlyGraceMinutes, req.FullDayMinutes, req.HalfDayMinutes,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

public record PreviousEmploymentRequest(int PreviousEmploymentId, string InstitutionName, string? Designation, string? SubjectsTaught,
    DateOnly? FromDate, DateOnly? ToDate, string? ReasonForLeaving, bool IsActive = true);

/// <summary>
/// Staff profile: details, summary (subjects, classes, weekly hours, last login), allotments, previous institutions,
/// documents, leave balance and this month's attendance. A teacher sees only their own profile; changes need Edit.
/// </summary>
[ApiController, Authorize, Route("api/staff-profile"), ScreenRight("STAFF_PROFILE")]
public class StaffProfileController(SchoolDb db, TenantContext tenant, PhotoStore store) : ControllerBase
{
    private string School => tenant.School!.SchoolCode;
    private bool Allowed(int staffId) => !User.IsTeacher() || User.StaffId() == staffId;

    [HttpGet("me")]
    public IActionResult Me() => User.StaffId() is int id ? Ok(new { staffId = id }) : Ok(new { staffId = (int?)null });

    [HttpGet("{staffId:int}")]
    public async Task<IActionResult> Get(int staffId)
    {
        if (!Allowed(staffId)) return StatusCode(403, new { message = "You can see only your own profile." });
        var profile = await db.FetchOneAsync("Staff.FetchStaffProfile", new { StaffId = staffId });
        if (profile is null) return NotFound(new { message = "Staff record not found." });
        // bank account, PAN and salary leave the server in full only for logins that may edit them
        if (!await HttpContext.RequestServices.GetRequiredService<RightsService>().HasAsync(User, "STAFF_PROFILE", RightType.Edit))
        {
            foreach (var k in new[] { "BankAccountNo", "PanNo" })
                if (profile[k] is string v && v.Length > 0) profile[k] = "****" + (v.Length > 4 ? v[^4..] : "");
            if (User.StaffId() != staffId) { profile["MonthlySalary"] = null; profile["PayScale"] = null; }
        }
        var from = new DateTime(DateTime.Today.Year, DateTime.Today.Month, 1);
        var docs = await db.FetchAsync("Staff.FetchStaffDocuments", new { StaffId = staffId });
        foreach (var d in docs) d.Remove("FilePath");
        return Ok(new
        {
            profile,
            allotments = await db.FetchAsync("SchoolAcad.FetchTeacherSubjectAllotment", new { ActiveOnly = true, StaffId = staffId }),
            previous = await db.FetchAsync("Staff.FetchPreviousEmployment", new { StaffId = staffId }),
            documents = docs,
            leave = await db.FetchAsync("Staff.FetchLeaveBalance", new { StaffId = staffId }),
            leaveRequests = (await db.FetchAsync("Staff.FetchLeaveRequests", new { StaffId = staffId })).Take(10),
            attendance = await db.FetchAsync("Staff.FetchStaffAttendance", new { FromDate = from, ToDate = DateTime.Today, StaffId = staffId }),
        });
    }

    [HttpPut("{staffId:int}"), ScreenRight("STAFF_PROFILE", Right = RightType.Edit)]
    public async Task<IActionResult> Save(int staffId, [FromBody] JsonElement body)
    {
        var proc = "Staff.MergeProfile";
        var p = await db.BindAsync(proc, body, new Dictionary<string, object?>(User.Audit(), StringComparer.OrdinalIgnoreCase) { ["StaffId"] = staffId });
        var r = await db.MergeAsync(proc, p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{staffId:int}/previous"), ScreenRight("STAFF_PROFILE", Right = RightType.Edit)]
    public async Task<IActionResult> SavePrevious(int staffId, PreviousEmploymentRequest req)
    {
        var r = await db.MergeAsync("Staff.MergePreviousEmployment", new DynamicParameters(new
        {
            EditId = req.PreviousEmploymentId, StaffId = staffId, req.InstitutionName, req.Designation, req.SubjectsTaught,
            FromDate = req.FromDate is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = req.ToDate is { } t ? Dt.Of(t) : (DateTime?)null,
            req.ReasonForLeaving, req.IsActive, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{staffId:int}/documents"), ScreenRight("STAFF_PROFILE", Right = RightType.Edit), RequestSizeLimit(6_000_000)]
    public async Task<IActionResult> Upload(int staffId, IFormFile? file, [FromForm] string documentType, [FromForm] string? remarks)
    {
        if (file is null || file.Length == 0) return BadRequest(new { message = "Choose the file." });
        if (file.Length > PhotoStore.MaxDocumentBytes) return BadRequest(new { message = "The file must be 5 MB or smaller." });
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var type = PhotoStore.SniffDocument(bytes);
        if (type is null) return BadRequest(new { message = "The file must be a PDF, JPG or PNG." });
        var rel = await store.SaveAsync(School, "staffdocs", staffId, bytes, type);
        var p = new DynamicParameters(new
        {
            StaffId = staffId, DocumentType = documentType, FileName = Path.GetFileName(file.FileName), FilePath = rel, ContentType = type, SizeBytes = bytes.Length,
            Remarks = remarks, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Staff.MergeStaffDocument", p);
        if (!r.Ok) store.Delete(School, rel);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("documents/{id:int}/file")]
    public async Task<IActionResult> File(int id)
    {
        var d = await db.FetchOneAsync("Staff.FetchStaffDocuments", new { StaffDocumentId = id });
        if (d is null || !Allowed((int)d["StaffId"]!)) return NotFound();
        var full = store.Find(School, d["FilePath"] as string);
        if (full is null) return NotFound(new { message = "The file is missing on the server." });
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(full, (string)d["ContentType"]!);
    }

    [HttpDelete("documents/{id:int}"), ScreenRight("STAFF_PROFILE", Right = RightType.Edit)]
    public async Task<IActionResult> Remove(int id)
    {
        var p = new DynamicParameters(new { StaffDocumentId = id, Remove = true, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Staff.MergeStaffDocument", p);
        if (r.Ok) store.Delete(School, r.Get<string>("OldFilePath"));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
