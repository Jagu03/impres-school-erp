using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record GpsPointIn(double? Lat, double? Lng, double? SpeedKmh, double? Heading, DateTimeOffset? Time);
public record GpsPingRequest(string? SchoolCode, string? TrackingId, double? Lat, double? Lng, double? SpeedKmh, double? Heading, DateTimeOffset? Time, List<GpsPointIn>? Points);
public record GpsSettingRequest(decimal? SchoolLatitude, decimal? SchoolLongitude, short OverSpeedKmh, short OfflineMinutes, short StopRadiusM);
public record StopLocationRequest(decimal? Latitude, decimal? Longitude);

/// <summary>
/// GPS devices (or a GPS vendor's server) send positions here. No user sign-in: the device proves itself with the school code,
/// the vehicle's GPS tracking ID and its device key in the X-Device-Key header (issued on the GPS Setup screen; only a SHA-256 hash
/// is stored). The school must be active and its AMC valid. At most 1200 requests a minute per IP and 100 points per request.
/// The key and positions are never written to the log.
/// </summary>
[ApiController, AllowAnonymous, Route("api/gps")]
public class GpsDeviceController(SchoolDirectory directory, AmcService amc, IMemoryCache cache) : ControllerBase
{
    private sealed class Counter { public int Value; }
    private static readonly object Unknown = new { message = "Device not recognised." };

    [HttpPost("ping"), RequestSizeLimit(64_000)]
    public async Task<IActionResult> Ping(GpsPingRequest req)
    {
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        var counter = cache.GetOrCreate($"gps-rate:{ip}:{DateTime.UtcNow:yyyyMMddHHmm}", e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(2); return new Counter(); })!;
        if (Interlocked.Increment(ref counter.Value) > 1200) return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many requests. Send at most one position every few seconds per vehicle." });

        var deviceKey = Request.Headers["X-Device-Key"].ToString();
        if (string.IsNullOrWhiteSpace(req.SchoolCode) || req.SchoolCode.Length > 20 || string.IsNullOrWhiteSpace(req.TrackingId) || req.TrackingId.Length > 50
            || deviceKey.Length is < 20 or > 200)
            return Unauthorized(Unknown);

        var school = await directory.FindAsync(req.SchoolCode);
        if (school is null || !school.IsActive) return Unauthorized(Unknown);
        var licence = await amc.StatusAsync(school);
        if (licence.Blocked) return StatusCode(StatusCodes.Status403Forbidden, licence.Denied());

        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var auth = await db.FetchOneAsync("Transport.FetchGpsDeviceAuth", new { TrackingId = req.TrackingId.Trim() });
        var given = SHA256.HashData(Encoding.UTF8.GetBytes(deviceKey));
        var stored = auth?["KeyHash"] as byte[] ?? new byte[32];
        if (auth is null || !CryptographicOperations.FixedTimeEquals(given, stored)) return Unauthorized(Unknown);

        var points = req.Points is { Count: > 0 } list ? list : [new GpsPointIn(req.Lat, req.Lng, req.SpeedKmh, req.Heading, req.Time)];
        if (points.Count > 100) return BadRequest(new { message = "Send at most 100 points at a time." });
        var clean = points
            .Where(p => p.Lat is >= -90 and <= 90 && p.Lng is >= -180 and <= 180)
            .Select(p => new
            {
                lat = Math.Round(p.Lat!.Value, 6), lng = Math.Round(p.Lng!.Value, 6),
                speedKmh = p.SpeedKmh is { } s && s >= 0 && s < 250 ? Math.Round(s, 1) : (double?)null,
                heading = p.Heading is { } h && h >= 0 && h <= 360 ? (int)Math.Round(h) % 360 : (int?)null,
                // stored in the school's local time, like every other date in the database
                recordedAt = (p.Time ?? DateTimeOffset.Now).ToLocalTime().DateTime.ToString("yyyy-MM-ddTHH:mm:ss"),
            }).ToList();
        if (clean.Count == 0) return BadRequest(new { message = "No valid position (lat, lng)." });

        var p = new DynamicParameters(new { VehicleId = Convert.ToInt16(auth["VehicleId"]), PointsJson = JsonSerializer.Serialize(clean) });
        p.Add("Saved", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeGpsPoints", p);
        if (r.Ok) await GpsAlertCheck.RunAsync(db, vehicleId: Convert.ToInt16(auth["VehicleId"]));   // over speed / off route (43_TransportGpsAlerts.sql)
        return r.Ok ? Ok(new { saved = r.Get<int>("Saved"), received = points.Count }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Transport Management, phase 4: live tracking map and trip history (TRANSPORT_LIVE_MAP) and GPS setup (TRANSPORT_GPS_SETUP):
/// school location and alert limits, pickup point locations, and device keys per vehicle. Rules: 19_TransportGps.sql.
/// </summary>
[ApiController, Authorize, Route("api/transport/gps")]
public class TransportGpsController(SchoolDb db) : ControllerBase
{
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    [HttpGet("live"), ScreenRight("TRANSPORT_LIVE_MAP", Right = RightType.View)]
    public async Task<IActionResult> Live() => Ok(new
    {
        now = DateTime.Now,
        setting = await db.FetchOneAsync("Transport.FetchGpsSetting"),
        vehicles = await db.FetchAsync("Transport.FetchGpsLive"),
        stops = await db.FetchAsync("Transport.FetchStopLocations"),
    });

    /// <summary>Positions of a vehicle on a date: session Morning (05:00-12:00), Evening (12:00-21:00) or All.</summary>
    [HttpGet("trail"), ScreenRight("TRANSPORT_LIVE_MAP", Right = RightType.View)]
    public async Task<IActionResult> Trail([FromQuery] short vehicleId, [FromQuery] DateOnly date, [FromQuery] string? session)
    {
        if (date > DateOnly.FromDateTime(DateTime.Today) || date < DateOnly.FromDateTime(DateTime.Today).AddDays(-90))
            return BadRequest(new { message = "Pick a date within the last 90 days (positions are kept 90 days)." });
        var day = Dt.Of(date);
        var (from, to) = session switch
        {
            "Morning" => (day.AddHours(5), day.AddHours(12)),
            "Evening" => (day.AddHours(12), day.AddHours(21)),
            _ => (day, day.AddDays(1).AddSeconds(-1)),
        };
        return Ok(await db.FetchAsync("Transport.FetchGpsTrail", new { VehicleId = vehicleId, FromTime = from, ToTime = to }));
    }

    // ------------------------------------------------------------------ setup
    [HttpGet("setup"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.View)]
    public async Task<IActionResult> Setup() => Ok(new
    {
        setting = await db.FetchOneAsync("Transport.FetchGpsSetting"),
        devices = await db.FetchAsync("Transport.FetchGpsDevices"),
        stops = await db.FetchAsync("Transport.FetchStopLocations"),
    });

    [HttpPost("setup/settings"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(GpsSettingRequest req) => Done(await db.MergeAsync("Transport.MergeGpsSetting", new DynamicParameters(new
    {
        req.SchoolLatitude, req.SchoolLongitude, req.OverSpeedKmh, req.OfflineMinutes, req.StopRadiusM, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    [HttpPost("setup/stops/{stopId:int}"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> SaveStop(int stopId, StopLocationRequest req) => Done(await db.MergeAsync("Transport.MergeStopLocation", new DynamicParameters(new
    {
        StopId = stopId, req.Latitude, req.Longitude, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    /// <summary>Makes a new device key for the vehicle (replacing any older one) and returns it once. Only its hash is stored.</summary>
    [HttpPost("setup/devices/{vehicleId:int}/key"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> IssueKey(short vehicleId)
    {
        var key = "gps_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var r = await db.MergeAsync("Transport.MergeGpsDeviceKey", new DynamicParameters(new
        {
            VehicleId = vehicleId, Action = "Issue", KeyHash = SHA256.HashData(Encoding.UTF8.GetBytes(key)), KeyHint = key[^4..],
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        if (!r.Ok) return BadRequest(new { message = r.Message });
        Response.Headers.CacheControl = "no-store";
        return Ok(new { message = r.Message, key, schoolCode = User.SchoolCode() });
    }

    [HttpPost("setup/devices/{vehicleId:int}/revoke"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> Revoke(short vehicleId) => Done(await db.MergeAsync("Transport.MergeGpsDeviceKey", new DynamicParameters(new
    {
        VehicleId = vehicleId, Action = "Revoke", CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));
}
