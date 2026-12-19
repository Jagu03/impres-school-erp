using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Files attached to circulars and announcements (database/School/40_NoticeAttachments.sql): PDF, images, Word, Excel,
/// PowerPoint, text / CSV up to 10 MB. Anyone who may view the Circular / Announcement screen reads them; adding
/// or removing needs the screen's Add or Edit right. The files are kept outside wwwroot (PhotoStore) and served here only.
/// </summary>
[ApiController, Authorize, Route("api/notice-files")]
public class NoticeFilesController(SchoolDb db, RightsService rights, TenantContext tenant, PhotoStore store) : ControllerBase
{
    private string School => tenant.School!.SchoolCode;

    /// <summary>"circular" / "announcement" from the URL -> (NoticeType, screen code), or null.</summary>
    private static (string Type, string Screen)? Kind(string kind) => kind.ToLowerInvariant() switch
    {
        "circular" => ("Circular", "CIRCULAR"),
        "announcement" => ("Announcement", "ANNOUNCEMENT"),
        _ => null,
    };

    /// <summary>The files of every circular (or announcement), or of one when noticeId is given.</summary>
    [HttpGet("{kind}")]
    public async Task<IActionResult> List(string kind, [FromQuery] int? noticeId)
    {
        if (Kind(kind) is not { } k) return NotFound();
        if (!await rights.HasAsync(User, k.Screen, RightType.View) && !await rights.HasAsync(User, "DASHBOARD", RightType.View)) return RightsService.Forbidden(RightType.View);
        var rows = await db.FetchAsync("SchoolAcad.FetchNoticeAttachment", new { NoticeType = k.Type, NoticeId = noticeId });
        return Ok(rows.Select(r => new
        {
            noticeAttachmentId = r["NoticeAttachmentId"], noticeId = r["NoticeId"], fileName = r["FileName"], contentType = r["ContentType"],
            sizeBytes = r["SizeBytes"], createdDateTime = r["CreatedDateTime"], createdByName = r["CreatedByName"],
        }));
    }

    [HttpPost("{kind}/{noticeId:int}"), RequestSizeLimit(11_000_000)]
    public async Task<IActionResult> Upload(string kind, int noticeId, IFormFile? file)
    {
        if (Kind(kind) is not { } k) return NotFound();
        if (!await rights.HasAsync(User, k.Screen, RightType.Edit) && !await rights.HasAsync(User, k.Screen, RightType.Add)) return RightsService.Forbidden(RightType.Edit);
        if (User.IsStudent()) return RightsService.Forbidden(RightType.Edit);
        if (file is null || file.Length == 0) return BadRequest(new { message = "Choose the file." });
        if (file.Length > PhotoStore.MaxNoticeFileBytes) return BadRequest(new { message = $"{file.FileName}: the file must be 10 MB or smaller." });
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        if (PhotoStore.CheckNoticeFile(file.FileName, bytes) is not { } t)
            return BadRequest(new { message = $"{file.FileName}: allowed files are {PhotoStore.NoticeTypesText}, and the contents must match the file type." });
        var rel = await store.SaveNoticeFileAsync(School, k.Type, noticeId, bytes, t.Ext);
        var p = new DynamicParameters(new
        {
            NoticeType = k.Type, NoticeId = noticeId, FileName = Path.GetFileName(file.FileName), FilePath = rel, ContentType = t.Type, SizeBytes = bytes.Length,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeNoticeAttachment", p);
        if (!r.Ok) store.Delete(School, rel);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>The file: PDF and pictures open in the browser, other types download.</summary>
    [HttpGet("file/{id:int}")]
    public async Task<IActionResult> File(int id, [FromQuery] bool download = false)
    {
        var d = await db.FetchOneAsync("SchoolAcad.FetchNoticeAttachment", new { NoticeAttachmentId = id });
        if (d is null || Kind((string)d["NoticeType"]!) is not { } k) return NotFound();
        if (!await rights.HasAsync(User, k.Screen, RightType.View) && !await rights.HasAsync(User, "DASHBOARD", RightType.View)) return RightsService.Forbidden(RightType.View);
        var full = store.Find(School, d["FilePath"] as string);
        if (full is null) return NotFound(new { message = "The file is missing on the server." });
        var type = (string)d["ContentType"]!;
        var inline = !download && (type == "application/pdf" || type.StartsWith("image/", StringComparison.Ordinal));
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return inline ? PhysicalFile(full, type) : PhysicalFile(full, type, (string)d["FileName"]!);
    }

    [HttpDelete("file/{id:int}")]
    public async Task<IActionResult> Remove(int id)
    {
        var d = await db.FetchOneAsync("SchoolAcad.FetchNoticeAttachment", new { NoticeAttachmentId = id });
        if (d is null || Kind((string)d["NoticeType"]!) is not { } k) return NotFound();
        if (!await rights.HasAsync(User, k.Screen, RightType.Edit) || User.IsStudent()) return RightsService.Forbidden(RightType.Edit);
        var p = new DynamicParameters(new { NoticeAttachmentId = id, Remove = true, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeNoticeAttachment", p);
        if (r.Ok) store.Delete(School, r.Get<string>("OldFilePath"));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
