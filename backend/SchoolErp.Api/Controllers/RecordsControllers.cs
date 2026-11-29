using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Student and staff photos. Staff users can see every photo; a student sees only their own. Uploading needs Edit
/// rights on Student Records / Staff Details. JPG or PNG, 30 KB - 2 MB (the browser resizes large photos first).
/// </summary>
[ApiController, Authorize, Route("api/photos")]
public class PhotosController(SchoolDb db, TenantContext tenant, PhotoStore store) : ControllerBase
{
    private string School => tenant.School!.SchoolCode;

    [HttpGet("student/{id:int}")]
    public async Task<IActionResult> Student(int id)
    {
        if (User.IsStudent() && User.StudentId() != id) return Forbid();
        return Serve(await db.FetchOneAsync("SchoolAcad.FetchStudentPhoto", new { StudentId = id }));
    }

    [HttpGet("staff/{id:int}")]
    public async Task<IActionResult> Staff(int id)
        => Serve(await db.FetchOneAsync("Staff.FetchStaffPhoto", new { StaffId = id }));

    [HttpPut("student/{id:int}"), ScreenRight("STUDENT_RECORD", Right = RightType.Edit), RequestSizeLimit(3_000_000)]
    public Task<IActionResult> UploadStudent(int id, IFormFile file)
        => Upload("students", id, file, "SchoolAcad.FetchStudentPhoto", "SchoolAcad.MergeStudentPhoto", "StudentId");

    [HttpPut("staff/{id:int}"), ScreenRight("STAFF", Right = RightType.Edit), RequestSizeLimit(3_000_000)]
    public Task<IActionResult> UploadStaff(int id, IFormFile file)
        => Upload("staff", id, file, "Staff.FetchStaffPhoto", "Staff.MergeStaffPhoto", "StaffId");

    [HttpDelete("student/{id:int}"), ScreenRight("STUDENT_RECORD", Right = RightType.Edit)]
    public Task<IActionResult> RemoveStudent(int id) => Remove(id, "SchoolAcad.FetchStudentPhoto", "SchoolAcad.MergeStudentPhoto", "StudentId");

    [HttpDelete("staff/{id:int}"), ScreenRight("STAFF", Right = RightType.Edit)]
    public Task<IActionResult> RemoveStaff(int id) => Remove(id, "Staff.FetchStaffPhoto", "Staff.MergeStaffPhoto", "StaffId");

    private IActionResult Serve(IDictionary<string, object?>? row)
    {
        if (row is null) return NotFound();
        var full = store.Find(School, row["PhotoPath"] as string);
        if (full is null) return NotFound();
        Response.Headers.CacheControl = "private, max-age=86400";
        return PhysicalFile(full, row["PhotoContentType"] as string ?? "image/jpeg");
    }

    private async Task<IActionResult> Upload(string kind, int id, IFormFile? file, string fetch, string merge, string key)
    {
        if (file is null || file.Length == 0) return BadRequest(new { message = "Choose a photo." });
        if (file.Length < PhotoStore.MinBytes || file.Length > PhotoStore.MaxBytes)
            return BadRequest(new { message = "The photo must be between 30 KB and 2 MB." });
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var type = PhotoStore.Sniff(bytes);
        if (type is null) return BadRequest(new { message = "The photo must be a JPG or PNG image." });

        var old = await db.FetchOneAsync(fetch, new Dictionary<string, object> { [key] = id });
        if (old is null) return NotFound(new { message = "Record not found." });

        var rel = await store.SaveAsync(School, kind, id, bytes, type);
        var p = new DynamicParameters(new Dictionary<string, object?>
        {
            [key] = id, ["PhotoPath"] = rel, ["PhotoFileName"] = Path.GetFileName(file.FileName), ["PhotoContentType"] = type,
            ["PhotoSizeBytes"] = bytes.Length, ["CreatedUserId"] = User.UserId(), ["LoginId"] = User.LoginId(),
        });
        var r = await db.MergeAsync(merge, p);
        if (!r.Ok) { store.Delete(School, rel); return BadRequest(new { message = r.Message }); }
        store.Delete(School, old["PhotoPath"] as string);
        return Ok(new { message = r.Message, photoPath = rel });
    }

    private async Task<IActionResult> Remove(int id, string fetch, string merge, string key)
    {
        var old = await db.FetchOneAsync(fetch, new Dictionary<string, object> { [key] = id });
        if (old is null) return NotFound(new { message = "Record not found." });
        var p = new DynamicParameters(new Dictionary<string, object?>
        {
            [key] = id, ["PhotoPath"] = null, ["CreatedUserId"] = User.UserId(), ["LoginId"] = User.LoginId(),
        });
        var r = await db.MergeAsync(merge, p);
        if (r.Ok) store.Delete(School, old["PhotoPath"] as string);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Transfer Certificate: issue (pre-filled from the records), correct, print (reprints are marked DUPLICATE), cancel,
/// and the TC register report.
/// </summary>
[ApiController, Authorize, Route("api/tc"), ScreenRight("TRANSFER_CERTIFICATE")]
public class TransferCertificateController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Register([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
        => Ok(await db.FetchAsync("SchoolAcad.FetchTransferCertificate", new
        {
            FromDate = from?.ToDateTime(TimeOnly.MinValue), ToDate = to?.ToDateTime(TimeOnly.MinValue),
        }));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
        => await db.FetchOneAsync("SchoolAcad.FetchTransferCertificate", new { TransferCertificateId = id }) is { } row ? Ok(row) : NotFound();

    [HttpGet("students")]
    public async Task<IActionResult> Students([FromQuery] int classSectionAllotmentId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchTcStudents", new { ClassSectionAllotmentId = classSectionAllotmentId }));

    [HttpGet("prefill/{studentId:int}")]
    public async Task<IActionResult> Prefill(int studentId)
        => await db.FetchOneAsync("SchoolAcad.FetchTcPrefill", new { StudentId = studentId }) is { } row ? Ok(row) : NotFound();

    /// <summary>Issue (EditId 0) or correct a TC. Body: the MergeTransferCertificate parameters.</summary>
    [HttpPost, ScreenRight("TRANSFER_CERTIFICATE", Right = RightType.Add)]
    public async Task<IActionResult> Save([FromBody] JsonElement body)
    {
        const string proc = "SchoolAcad.MergeTransferCertificate";
        var server = User.Audit();
        var r = await db.MergeAsync(proc, await db.BindAsync(proc, body, server));
        return r.Ok ? Ok(new { message = r.Message, tcNo = r.Get<string>("TcNo") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{id:int}/printed")]
    public Task<IActionResult> Printed(int id) => Status(id, "Printed", null);

    public record CancelRequest(string? CancelReason);

    [HttpPost("{id:int}/cancel"), ScreenRight("TRANSFER_CERTIFICATE", Right = RightType.Edit)]
    public Task<IActionResult> Cancel(int id, CancelRequest req) => Status(id, "Cancel", req.CancelReason);

    private async Task<IActionResult> Status(int id, string action, string? reason)
    {
        var p = new DynamicParameters(new
        {
            TransferCertificateId = id, Action = action, CancelReason = reason, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeTransferCertificateStatus", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Previous School Records for students who joined during the year: the previous school, its attendance this year
/// and the marks of our tests held before the student joined.
/// </summary>
[ApiController, Authorize, Route("api/previous-school"), ScreenRight("PREVIOUS_SCHOOL")]
public class PreviousSchoolController(SchoolDb db) : ControllerBase
{
    [HttpGet("students")]
    public async Task<IActionResult> Students([FromQuery] int? classSectionAllotmentId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchMidYearStudents", new { ClassSectionAllotmentId = classSectionAllotmentId }));

    [HttpGet("{studentId:int}")]
    public async Task<IActionResult> Get(int studentId)
    {
        var details = await db.FetchOneAsync("SchoolAcad.FetchStudentPreviousSchool", new { StudentId = studentId });
        if (details is null) return NotFound(new { message = "The student is not in a class this year." });
        return Ok(new { details, papers = await db.FetchAsync("SchoolAcad.FetchStudentPreviousMarks", new { StudentId = studentId }) });
    }

    [HttpPut("{studentId:int}"), ScreenRight("PREVIOUS_SCHOOL", Right = RightType.Edit)]
    public async Task<IActionResult> SaveDetails(int studentId, [FromBody] JsonElement body)
    {
        const string proc = "SchoolAcad.MergeStudentPreviousSchool";
        var server = User.Audit();
        server["StudentId"] = studentId;
        var r = await db.MergeAsync(proc, await db.BindAsync(proc, body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Body: [{ "TestId": 3, "SubjectId": 1, "MaxMarks": 100, "MarksObtained": 78, "IsAbsent": false }, ...]</summary>
    [HttpPut("{studentId:int}/marks"), ScreenRight("PREVIOUS_SCHOOL", Right = RightType.Edit)]
    public async Task<IActionResult> SaveMarks(int studentId, [FromBody] JsonElement marks)
    {
        var p = new DynamicParameters(new
        {
            StudentId = studentId, MarksJson = marks.GetRawText(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeStudentPreviousMarks", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// "My Profile" for a signed-in student (or a parent using the student login): personal details, parents / guardian,
/// class and photo. Read-only; the school office changes them in Student Records.
/// </summary>
[ApiController, Authorize, Route("api/my"), ScreenRight("MY_PROFILE")]
public class MyProfileController(SchoolDb db) : ControllerBase
{
    [HttpGet("profile")]
    public async Task<IActionResult> Profile()
    {
        if (User.StudentId() is not int studentId)
            return BadRequest(new { message = "This page is for student logins. Staff see students in Student Records." });
        var s = await db.FetchOneAsync("SchoolAcad.FetchStudAdmnInfo", new { StudentId = studentId });
        if (s is null) return NotFound(new { message = "Student record not found." });
        var religions = await db.FetchAsync("Academic.FetchReligionMaster", new { ActiveOnly = false });
        var communities = await db.FetchAsync("Academic.FetchCommunityMaster", new { ActiveOnly = false });
        var previous = await db.FetchOneAsync("SchoolAcad.FetchStudentPreviousSchool", new { StudentId = studentId });
        return Ok(new
        {
            student = s,
            religionName = religions.FirstOrDefault(r => Equals(r["ReligionId"], s["ReligionId"]))?["ReligionName"],
            communityName = communities.FirstOrDefault(c => Equals(c["CommunityId"], s["CommunityId"]))?["CommunityName"],
            previousSchool = previous?["SchoolName"],
        });
    }
}

/// <summary>
/// Student documents (Birth Certificate, Aadhaar Card, Previous School TC ...): one file per student per document
/// type, PDF / JPG / PNG up to 5 MB, with the document number and a "verified" tick by the office.
/// Files live outside wwwroot (uploads/&lt;school&gt;/documents/&lt;studentId&gt;) and are served only through here.
/// </summary>
[ApiController, Authorize, Route("api/student-documents"), ScreenRight("STUDENT_DOCUMENT")]
public class StudentDocumentsController(SchoolDb db, TenantContext tenant, PhotoStore store) : ControllerBase
{
    private string School => tenant.School!.SchoolCode;

    [HttpGet("types")]
    public async Task<IActionResult> Types() => Ok(await db.FetchAsync("SchoolAcad.FetchDocumentTypeMaster", new { ActiveOnly = true }));

    /// <summary>One student's checklist: every document type, with the uploaded file when there is one.</summary>
    [HttpGet("{studentId:int}")]
    public async Task<IActionResult> Checklist(int studentId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchStudentDocuments", new { StudentId = studentId }));

    /// <summary>A class-section: per student, which documents are uploaded / verified and how many required ones are missing.</summary>
    [HttpGet("class/{csa:int}")]
    public async Task<IActionResult> ClassStatus(int csa) => Ok(new
    {
        types = await db.FetchAsync("SchoolAcad.FetchDocumentTypeMaster", new { ActiveOnly = true }),
        students = await db.FetchAsync("SchoolAcad.FetchStudentDocumentStatus", new { ClassSectionAllotmentId = csa }),
    });

    [HttpGet("file/{documentId:int}")]
    public async Task<IActionResult> File(int documentId)
        => DocumentFile.Serve(this, store, School, await db.FetchOneAsync("SchoolAcad.FetchStudentDocument", new { StudentDocumentId = documentId }));

    /// <summary>
    /// Uploads (or replaces) one document type of a student. Form fields: file (optional when only the number /
    /// date / remarks change), documentNo, issuedDate (yyyy-MM-dd), remarks.
    /// </summary>
    [HttpPut("{studentId:int}/{documentTypeId:int}"), ScreenRight("STUDENT_DOCUMENT", Right = RightType.Edit), RequestSizeLimit(6_000_000)]
    public async Task<IActionResult> Upload(int studentId, int documentTypeId, IFormFile? file,
        [FromForm] string? documentNo, [FromForm] DateOnly? issuedDate, [FromForm] string? remarks)
    {
        byte[]? bytes = null;
        string? type = null;
        if (file is { Length: > 0 })
        {
            if (file.Length > PhotoStore.MaxDocumentBytes) return BadRequest(new { message = "The file must be 5 MB or smaller." });
            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            bytes = ms.ToArray();
            type = PhotoStore.SniffDocument(bytes);
            if (type is null) return BadRequest(new { message = "The file must be a PDF, JPG or PNG." });
        }

        var rel = bytes is null ? null : await store.SaveDocumentAsync(School, studentId, documentTypeId, bytes, type!);
        var p = new DynamicParameters(new
        {
            StudentId = studentId, DocumentTypeId = documentTypeId, DocumentNo = documentNo,
            IssuedDate = issuedDate?.ToDateTime(TimeOnly.MinValue), Remarks = remarks,
            FilePath = rel, FileName = file is null ? null : Path.GetFileName(file.FileName), ContentType = type, SizeBytes = bytes?.Length,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeStudentDocument", p);
        if (!r.Ok) { store.Delete(School, rel); return BadRequest(new { message = r.Message }); }
        store.Delete(School, r.Get<string>("OldFilePath"));
        return Ok(new { message = r.Message });
    }

    public record StatusRequest(string Action);

    /// <summary>Action: Verify, Unverify or Remove.</summary>
    [HttpPost("doc/{documentId:int}/status"), ScreenRight("STUDENT_DOCUMENT", Right = RightType.Edit)]
    public async Task<IActionResult> Status(int documentId, StatusRequest req)
    {
        var p = new DynamicParameters(new { StudentDocumentId = documentId, req.Action, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeStudentDocumentStatus", p);
        if (!r.Ok) return BadRequest(new { message = r.Message });
        store.Delete(School, r.Get<string>("OldFilePath"));
        return Ok(new { message = r.Message });
    }
}

/// <summary>A student's own documents (read-only), for My Profile.</summary>
[ApiController, Authorize, Route("api/my/documents"), ScreenRight("MY_PROFILE")]
public class MyDocumentsController(SchoolDb db, TenantContext tenant, PhotoStore store) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List()
        => User.StudentId() is int id ? Ok(await db.FetchAsync("SchoolAcad.FetchStudentDocuments", new { StudentId = id })) : Ok(Array.Empty<object>());

    [HttpGet("{documentId:int}/file")]
    public async Task<IActionResult> File(int documentId)
    {
        var row = await db.FetchOneAsync("SchoolAcad.FetchStudentDocument", new { StudentDocumentId = documentId });
        if (row is null || User.StudentId() is not int id || (int)row["StudentId"]! != id) return NotFound();
        return DocumentFile.Serve(this, store, tenant.School!.SchoolCode, row);
    }
}

internal static class DocumentFile
{
    public static IActionResult Serve(ControllerBase c, PhotoStore store, string school, IDictionary<string, object?>? row)
    {
        if (row is null) return c.NotFound();
        var full = store.Find(school, row["FilePath"] as string);
        if (full is null) return c.NotFound(new { message = "The file is missing on the server." });
        c.Response.Headers.CacheControl = "private, no-store";
        return c.PhysicalFile(full, row["ContentType"] as string ?? "application/octet-stream");
    }
}
