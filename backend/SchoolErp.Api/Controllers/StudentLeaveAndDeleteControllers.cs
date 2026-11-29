using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record DeleteClassRequest(int? MoveToId, string? Reason);

/// <summary>
/// Deletes a class, section or class-section created by mistake (needs Delete on that screen). GET shows what is linked;
/// the procedure refuses when there are real academic records, moves students when asked, and logs who / when / why.
/// </summary>
[ApiController, Authorize, Route("api/class-delete")]
public class ClassDeleteController(SchoolDb db, RightsService rights) : ControllerBase
{
    private static string? Entity(string screen) => screen.ToUpperInvariant() switch
    {
        "CLASS" => "Class",
        "SECTION" => "Section",
        "CLASS_SECTION" => "ClassSection",
        _ => null,
    };

    private async Task<(string? Type, IActionResult? Error)> CheckAsync(string screen)
    {
        if (Entity(screen) is not { } type) return (null, NotFound());
        return await rights.HasAsync(User, screen, RightType.Delete) ? (type, null) : (null, RightsService.Forbidden(RightType.Delete));
    }

    [HttpGet("{screen}/{id:int}")]
    public async Task<IActionResult> Impact(string screen, int id)
    {
        var (type, error) = await CheckAsync(screen);
        return error ?? Ok(await db.FetchAsync("SchoolAcad.FetchDeleteImpact", new { EntityType = type, EntityId = id }));
    }

    [HttpGet("{screen}/log")]
    public async Task<IActionResult> Log(string screen)
    {
        var (type, error) = await CheckAsync(screen);
        return error ?? Ok(await db.FetchAsync("SchoolAcad.FetchDeletedRecordLog", new { EntityType = type }));
    }

    [HttpDelete("{screen}/{id:int}")]
    public async Task<IActionResult> Delete(string screen, int id, [FromBody] DeleteClassRequest req)
    {
        var (type, error) = await CheckAsync(screen);
        if (error is not null) return error;
        var r = await db.MergeAsync("SchoolAcad.MergeDeleteClassSection", new DynamicParameters(new
        {
            EntityType = type, EntityId = id, req.MoveToId, req.Reason, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Deletes a master record that nothing else uses (needs Delete on that screen). GET shows what is linked. A teacher can
/// delete only their own homework.
/// </summary>
[ApiController, Authorize, Route("api/record-delete")]
public class RecordDeleteController(SchoolDb db, RightsService rights) : ControllerBase
{
    private static readonly HashSet<string> Screens = ["SUBJECT_TYPE", "SUBJECT", "CLASS_SUBJECT", "ROOM_TYPE", "ROOM", "FACILITY", "ROOM_FACILITY", "PERIOD", "HOMEWORK", "GRADE", "TEST", "CIRCULAR", "ANNOUNCEMENT", "EVENT"];

    private async Task<(string Code, IActionResult? Error)> CheckAsync(string screen)
    {
        var code = screen.ToUpperInvariant();
        if (!Screens.Contains(code)) return (code, NotFound());
        return (code, User.IsStudent() || !await rights.HasAsync(User, code, RightType.Delete) ? RightsService.Forbidden(RightType.Delete) : null);
    }

    [HttpGet("{screen}/{id:int}")]
    public async Task<IActionResult> Impact(string screen, int id)
    {
        var (code, error) = await CheckAsync(screen);
        return error ?? Ok(await db.FetchAsync("SchoolAcad.FetchRecordDeleteImpact", new { Screen = code, Id = id, StaffId = User.ActingStaffId() }));
    }

    [HttpGet("{screen}/log")]
    public async Task<IActionResult> Log(string screen)
    {
        var (code, error) = await CheckAsync(screen);
        return error ?? Ok(await db.FetchAsync("SchoolAcad.FetchDeletedRecordLog", new { EntityType = code }));
    }

    [HttpDelete("{screen}/{id:int}")]
    public async Task<IActionResult> Delete(string screen, int id, [FromBody] DeleteClassRequest req)
    {
        var (code, error) = await CheckAsync(screen);
        if (error is not null) return error;
        var r = await db.MergeAsync("SchoolAcad.MergeRecordDelete", new DynamicParameters(new { Screen = code, Id = id, req.Reason, StaffId = User.ActingStaffId(), CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

public record StudentLeaveDecision(string Action, string? Remarks);

/// <summary>
/// Student leave. A student applies (with up to 3 documents); only the class teacher of the student's current class-section
/// sees the request and decides it. Other teachers see nothing; the admin can look but not decide.
/// </summary>
[ApiController, Authorize, Route("api/student-leave"), ScreenRight("STUDENT_LEAVE")]
public class StudentLeaveController(SchoolDb db, TenantContext tenant, PhotoStore store) : ControllerBase
{
    private const int MaxFiles = 3;
    private string School => tenant.School!.SchoolCode;

    [HttpGet]
    public async Task<IActionResult> List()
    {
        if (User.IsStudent())
        {
            if (User.StudentId() is not int studentId) return BadRequest(new { message = "Your login is not linked to a student." });
            return Ok(new
            {
                mode = "student",
                teacher = await db.FetchOneAsync("SchoolAcad.FetchStudentClassTeacher", new { StudentId = studentId }),
                rows = await db.FetchAsync("SchoolAcad.FetchStudentLeaveRequests", new { StudentId = studentId }),
            });
        }
        // the admin sees every class (read only); anyone else only the students they are class teacher of
        return Ok(new
        {
            mode = "staff",
            readOnly = User.IsAdmin() && User.StaffId() is null,
            staffId = User.StaffId(),
            rows = await db.FetchAsync("SchoolAcad.FetchStudentLeaveRequests", new { ClassTeacherStaffId = User.IsAdmin() ? (int?)null : User.StaffId() ?? -1 }),
        });
    }

    [HttpPost, RequestSizeLimit(17_000_000)]
    public async Task<IActionResult> Apply([FromForm] string? category, [FromForm] DateOnly? fromDate, [FromForm] DateOnly? toDate, [FromForm] string? daySession,
        [FromForm] string? reason, [FromForm] List<IFormFile>? files)
    {
        if (!User.IsStudent() || User.StudentId() is not int studentId) return StatusCode(403, new { message = "Only a student login can apply for student leave." });
        if (fromDate is null || toDate is null) return BadRequest(new { message = "Enter the from and to dates." });
        files ??= [];
        if (files.Count > MaxFiles) return BadRequest(new { message = $"At most {MaxFiles} documents can be attached." });

        // check every file before storing any
        var checkedFiles = new List<(string Name, byte[] Bytes, string Type)>();
        foreach (var f in files)
        {
            if (f.Length == 0 || f.Length > PhotoStore.MaxDocumentBytes) return BadRequest(new { message = $"{f.FileName}: each document must be 5 MB or smaller." });
            using var ms = new MemoryStream();
            await f.CopyToAsync(ms);
            var bytes = ms.ToArray();
            if (PhotoStore.SniffDocument(bytes) is not { } type) return BadRequest(new { message = $"{f.FileName}: only PDF, JPG or PNG." });
            var name = Path.GetFileName(f.FileName);
            checkedFiles.Add((name.Length > 200 ? name[^200..] : name, bytes, type));
        }

        var saved = new List<string>();
        var ok = false;
        try
        {
            var docs = new List<object>();
            for (var i = 0; i < checkedFiles.Count; i++)
            {
                var (name, bytes, type) = checkedFiles[i];
                var rel = await store.SaveAsync(School, $"leavedocs{i + 1}", studentId, bytes, type);
                saved.Add(rel);
                docs.Add(new { FileName = name, FilePath = rel, ContentType = type, SizeBytes = bytes.Length });
            }
            var r = await db.MergeAsync("SchoolAcad.MergeStudentLeave", new DynamicParameters(new
            {
                StudentId = studentId, LeaveCategory = category, FromDate = Dt.Of(fromDate.Value), ToDate = Dt.Of(toDate.Value), DaySession = daySession ?? "Full", Reason = reason,
                DocsJson = JsonSerializer.Serialize(docs), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
            }));
            ok = r.Ok;
            return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
        }
        finally
        {
            if (!ok) saved.ForEach(s => store.Delete(School, s));   // refused: keep no orphan files
        }
    }

    [HttpPost("{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id) => await StatusAsync(id, "Cancel", null, User.IsStudent() ? User.StudentId() : null, null);

    [HttpPost("{id:int}/decision"), ScreenRight("STUDENT_LEAVE", Right = RightType.Edit)]
    public async Task<IActionResult> Decide(int id, StudentLeaveDecision req)
    {
        if (req.Action is not ("Approve" or "Reject")) return BadRequest(new { message = "Unknown action." });
        return await StatusAsync(id, req.Action, req.Remarks, null, User.IsStudent() ? null : User.StaffId());
    }

    private async Task<IActionResult> StatusAsync(int id, string action, string? remarks, int? ownStudentId, int? staffId)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeStudentLeaveStatus", new DynamicParameters(new
        {
            StudentLeaveRequestId = id, Action = action, Remarks = remarks, OwnStudentId = ownStudentId, StaffId = staffId, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>A supporting document: the student, the current class teacher or the admin only.</summary>
    [HttpGet("documents/{id:int}/file")]
    public async Task<IActionResult> Document(int id)
    {
        var d = await db.FetchOneAsync("SchoolAcad.FetchStudentLeaveDocument", new { StudentLeaveDocumentId = id });
        if (d is null) return NotFound();
        var allowed = User.IsStudent()
            ? User.StudentId() is int me && Equals(d["StudentId"], me)
            : User.IsAdmin() || (User.StaffId() is int staff && Equals(d["ClassTeacherStaffId"], staff));
        if (!allowed) return NotFound();
        if (store.Find(School, d["FilePath"] as string) is not { } full) return NotFound(new { message = "The file is missing on the server." });
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(full, (string)d["ContentType"]!);
    }
}
