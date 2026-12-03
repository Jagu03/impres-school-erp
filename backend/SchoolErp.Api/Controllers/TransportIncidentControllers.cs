using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record IncidentStudentIn(int StudentId, bool IsInjured, bool ParentInformed);
public record IncidentRequest(int IncidentId, DateTime? IncidentDateTime, short VehicleId, short? RouteId, int? DriverId, string? Session, string? IncidentType,
    string? Severity, string? Location, decimal? Latitude, decimal? Longitude, string? Description, short? StudentsOnBoard, bool AnyInjury, string? InjuryDetails,
    string? PoliceComplaintNo, string? InsuranceClaimNo, decimal? EstimatedCost, string? ActionTaken, List<IncidentStudentIn>? Students);
public record IncidentStatusRequest(string? Action, string? ActionTaken, string? Remarks);
public record DriverIncidentRequest(string? IncidentType, string? Severity, string? Description, bool AnyInjury, string? InjuryDetails, string? Location, double? Lat, double? Lng);

/// <summary>
/// Transport accident / incident register (TRANSPORT_INCIDENT): record, follow (Open → Under review → Closed), photos and documents,
/// students involved with "parent informed", a log of every step. Rules: Transport.* procedures in 22_TransportIncident.sql.
/// Drivers report from My Trip (TransportMyTripIncidentController below).
/// </summary>
[ApiController, Authorize, Route("api/transport/incidents")]
public class TransportIncidentController(SchoolDb db, RightsService rights, PhotoStore files) : ControllerBase
{
    private const string Screen = "TRANSPORT_INCIDENT";
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] short? vehicleId, [FromQuery] string? status, [FromQuery] bool removed = false)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddMonths(-12).AddDays(1);
        if (f > t || f < t.AddYears(-3)) return BadRequest(new { message = "Choose a date range of at most 3 years." });
        return Ok(await db.FetchAsync("Transport.FetchIncident", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t), VehicleId = vehicleId, Status = Clip(status, 20), ShowRemoved = removed }));
    }

    /// <summary>Vehicles, routes and drivers for the form (inactive ones too, for old incidents).</summary>
    [HttpGet("options"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Options() => Ok(new
    {
        vehicles = await db.FetchAsync("Transport.FetchVehicle", new { ActiveOnly = false }),
        routes = await db.FetchAsync("Transport.FetchRoute", new { ActiveOnly = false }),
        drivers = await db.FetchAsync("Transport.FetchDriver", new { ActiveOnly = false }),
    });

    [HttpGet("{id:int}"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Get(int id)
    {
        var row = await db.FetchOneAsync("Transport.FetchIncident", new { IncidentId = id, ShowRemoved = true });
        if (row is null) return NotFound(new { message = "Incident not found." });
        var parts = await db.FetchAsync("Transport.FetchIncidentDetail", new { IncidentId = id });
        return Ok(new
        {
            incident = row,
            students = parts.Where(p => (string?)p["Part"] == "Student"),
            files = parts.Where(p => (string?)p["Part"] == "File"),
            log = parts.Where(p => (string?)p["Part"] == "Log"),
        });
    }

    /// <summary>What the vehicle was doing at that time (run, route, driver, nearest GPS position, students on the run).</summary>
    [HttpGet("context"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Context([FromQuery] short vehicleId, [FromQuery] DateTime at)
        => Ok(await db.FetchOneAsync("Transport.FetchIncidentContext", new { VehicleId = vehicleId, At = at }));

    [HttpGet("students"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Students([FromQuery] short vehicleId) => Ok(await db.FetchAsync("Transport.FetchIncidentStudentPick", new { VehicleId = vehicleId }));

    [HttpPost, ScreenRight(Screen, Right = RightType.View)]   // Add / Edit checked below
    public async Task<IActionResult> Save(IncidentRequest req)
    {
        var right = req.IncidentId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, Screen, right)) return RightsService.Forbidden(right);
        var p = new DynamicParameters(new
        {
            EditId = Math.Max(0, req.IncidentId), req.IncidentDateTime, req.VehicleId, req.RouteId, req.DriverId, Session = Clip(req.Session, 10),
            IncidentType = Clip(req.IncidentType, 30), Severity = Clip(req.Severity, 10), Location = Clip(req.Location, 200),
            Latitude = req.Latitude is { } la ? Math.Round(la, 6) : (decimal?)null, Longitude = req.Longitude is { } lo ? Math.Round(lo, 6) : (decimal?)null,
            Description = Clip(req.Description, 1000), req.StudentsOnBoard, req.AnyInjury, InjuryDetails = Clip(req.InjuryDetails, 500),
            PoliceComplaintNo = Clip(req.PoliceComplaintNo, 50), InsuranceClaimNo = Clip(req.InsuranceClaimNo, 50), req.EstimatedCost, ActionTaken = Clip(req.ActionTaken, 1000),
            StudentsJson = JsonSerializer.Serialize((req.Students ?? []).Take(100).Select(s => new { s.StudentId, s.IsInjured, s.ParentInformed })),
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("NewId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeIncident", p);
        return r.Ok ? Ok(new { message = r.Message, incidentId = r.Get<int?>("NewId") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{id:int}/status"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> Status(int id, IncidentStatusRequest req)
    {
        if (req.Action is not ("Review" or "Close" or "Reopen")) return BadRequest(new { message = "Unknown action." });
        return Done(await db.MergeAsync("Transport.MergeIncidentStatus", new DynamicParameters(new
        {
            IncidentId = id, req.Action, ActionTaken = Clip(req.ActionTaken, 1000), Remarks = Clip(req.Remarks, 500), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    [HttpPost("{id:int}/remove"), ScreenRight(Screen, Right = RightType.Delete)]
    public async Task<IActionResult> Remove(int id, TransportRemoveRequest req) => Done(await db.MergeAsync("Transport.MergeIncidentRemove", new DynamicParameters(new
    {
        IncidentId = id, Reason = Clip(req.Reason, 300), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    /// <summary>A photo (JPG / PNG) or document (PDF), 5 MB at most; 8 per incident.</summary>
    [HttpPost("{id:int}/files"), ScreenRight(Screen, Right = RightType.View), RequestSizeLimit(PhotoStore.MaxDocumentBytes + 64 * 1024)]
    public async Task<IActionResult> AddFile(int id, IFormFile? file)
    {
        if (!await rights.HasAsync(User, Screen, RightType.Add) && !await rights.HasAsync(User, Screen, RightType.Edit)) return RightsService.Forbidden(RightType.Edit);
        return await IncidentFiles.SaveAsync(this, db, files, id, file, documents: true, staffId: null);
    }

    [HttpGet("files/{fileId:int}"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> GetFile(int fileId)
    {
        var row = await db.FetchOneAsync("Transport.FetchIncidentFile", new { FileId = fileId });
        var path = files.Find(User.SchoolCode()!, row?["FilePath"] as string);
        if (path is null) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(path, (string?)row!["ContentType"] ?? "application/octet-stream");
    }

    [HttpPost("files/{fileId:int}/remove"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> RemoveFile(int fileId) => Done(await db.MergeAsync("Transport.MergeIncidentFile", new DynamicParameters(new
    {
        Action = "Remove", FileId = fileId, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    /// <summary>Open / under review / serious counts for the transport dashboard.</summary>
    [HttpGet("counts"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Counts() => Ok(await db.FetchOneAsync("Transport.FetchIncidentCounts"));
}

/// <summary>Driver side (My Trip): report a problem now, add a photo to it within 24 hours, see own reports of the last 60 days.</summary>
[ApiController, Authorize, Route("api/transport/my-trip/incidents")]
public class TransportMyTripIncidentController(SchoolDb db, PhotoStore files) : ControllerBase
{
    [HttpGet, ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.View)]
    public async Task<IActionResult> Mine()
        => User.StaffId() is int staffId ? Ok(await db.FetchAsync("Transport.FetchMyIncidents", new { StaffId = staffId })) : Ok(Array.Empty<object>());

    [HttpPost, ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.Add)]
    public async Task<IActionResult> Report(DriverIncidentRequest req)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
        var hasPos = req.Lat is >= -90 and <= 90 && req.Lng is >= -180 and <= 180;
        var p = new DynamicParameters(new
        {
            StaffId = staffId, IncidentType = Clip(req.IncidentType, 30), Severity = Clip(req.Severity, 10), Description = Clip(req.Description, 1000),
            req.AnyInjury, InjuryDetails = Clip(req.InjuryDetails, 500), Location = Clip(req.Location, 200),
            Latitude = hasPos ? Math.Round((decimal)req.Lat!.Value, 6) : (decimal?)null, Longitude = hasPos ? Math.Round((decimal)req.Lng!.Value, 6) : (decimal?)null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("NewId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeDriverIncident", p);
        return r.Ok ? Ok(new { message = r.Message, incidentId = r.Get<int?>("NewId") }) : BadRequest(new { message = r.Message });
    }

    /// <summary>A photo (JPG / PNG) for the driver's own open report, within 24 hours.</summary>
    [HttpPost("{id:int}/photo"), ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.Add), RequestSizeLimit(PhotoStore.MaxDocumentBytes + 64 * 1024)]
    public async Task<IActionResult> Photo(int id, IFormFile? file)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        return await IncidentFiles.SaveAsync(this, db, files, id, file, documents: false, staffId: staffId);
    }
}

/// <summary>Saving an incident file: checked by its first bytes (not the name), stored outside the web root, then recorded.</summary>
internal static class IncidentFiles
{
    public static async Task<IActionResult> SaveAsync(ControllerBase c, SchoolDb db, PhotoStore files, int incidentId, IFormFile? file, bool documents, int? staffId)
    {
        if (file is null || file.Length == 0) return c.BadRequest(new { message = "Choose a file." });
        if (file.Length > PhotoStore.MaxDocumentBytes) return c.BadRequest(new { message = "The file must be 5 MB or smaller." });
        await using var s = file.OpenReadStream();
        using var ms = new MemoryStream();
        await s.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var type = documents ? PhotoStore.SniffDocument(bytes) : PhotoStore.Sniff(bytes);
        if (type is null) return c.BadRequest(new { message = documents ? "Upload a JPG, PNG or PDF file." : "Upload a JPG or PNG photo." });
        var school = c.User.SchoolCode()!;
        var rel = await files.SaveAsync(school, "transport-incident", incidentId, bytes, type);
        var name = Path.GetFileName(file.FileName ?? "");
        var r = await db.MergeAsync("Transport.MergeIncidentFile", new DynamicParameters(new
        {
            Action = "Add", IncidentId = incidentId, FilePath = rel, ContentType = type, FileName = name.Length > 150 ? name[..150] : name,
            StaffId = staffId, CreatedUserId = c.User.UserId(), LoginId = c.User.LoginId(),
        }));
        if (!r.Ok) { files.Delete(school, rel); return c.BadRequest(new { message = r.Message }); }
        return c.Ok(new { message = r.Message });
    }
}
