using System.Security.Cryptography;
using System.Text;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record StaffQrScanRequest(string? Code, double? Lat, double? Lng, double? AccuracyM);
public record StaffQrSettingRequest(bool Enabled, short RadiusM, bool RequireLocation, decimal? SchoolLatitude, decimal? SchoolLongitude, byte RotateSeconds, bool NewSecret, short MinGapMinutes = 5);

/// <summary>
/// Staff QR attendance (27_StaffQrAttendance.sql). The gate screen (STAFF_QR_GATE) shows a code that changes every few seconds:
/// "{slot}.{signature}", the signature being an HMAC of the school code and the time slot with the school's secret (kept on the
/// server). A staff member scans it with their phone (STAFF_QR_SCAN), which sends the code and the phone's position; the code is
/// accepted for its own slot and the one before (so a scan just as it changes still works), then the position is checked.
/// </summary>
[ApiController, Authorize, Route("api/staff-qr")]
public class StaffQrAttendanceController(SchoolDb db, IMemoryCache cache) : ControllerBase
{
    private sealed class Counter { public int Value; }
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    private static string Sign(byte[] secret, string school, long slot)
    {
        using var h = new HMACSHA256(secret);
        var mac = h.ComputeHash(Encoding.UTF8.GetBytes($"{school}|{slot}"));
        return Convert.ToBase64String(mac, 0, 15).Replace('+', '-').Replace('/', '_');   // 20 characters
    }

    /// <summary>The current code for the gate screen, with how long it lasts and today's last accepted scans.</summary>
    [HttpGet("code"), ScreenRight("STAFF_QR_GATE", Right = RightType.View)]
    public async Task<IActionResult> Code()
    {
        var s = await db.FetchOneAsync("Staff.FetchQrSetting", new { WithSecret = true });
        if (s is null || s["Enabled"] is not true) return Ok(new { enabled = false });
        var rotate = Convert.ToInt32(s["RotateSeconds"]);
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var slot = now / rotate;
        var scans = (await db.FetchAsync("Staff.FetchAttendanceScans", new { OnDate = DateTime.Today }))
            .Where(x => x["Accepted"] is true).Take(6)
            .Select(x => new { staffName = x["StaffName"], action = x["Action"], scanTime = x["ScanTime"] });
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            enabled = true, code = $"{slot}.{Sign((byte[])s["Secret"]!, User.SchoolCode()!, slot)}",
            expiresIn = rotate - (int)(now % rotate), rotate, requireLocation = s["RequireLocation"], radiusM = s["RadiusM"],
            recent = scans,
        });
    }

    /// <summary>A staff member's scan: the code from the QR, and the phone's position.</summary>
    [HttpPost("scan"), ScreenRight("STAFF_QR_SCAN", Right = RightType.View)]
    public async Task<IActionResult> Scan(StaffQrScanRequest req)
    {
        var counter = cache.GetOrCreate($"qr-scan:{User.SchoolCode()}:{User.UserId()}:{DateTime.UtcNow:yyyyMMddHHmm}", e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(2); return new Counter(); })!;
        if (Interlocked.Increment(ref counter.Value) > 10) return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many scans. Wait a minute." });

        var s = await db.FetchOneAsync("Staff.FetchQrSetting", new { WithSecret = true });
        var ok = false;
        if (s is not null && req.Code is { Length: < 60 } code && code.Split('.') is [var a, var b] && long.TryParse(a, out var slot))
        {
            var rotate = Convert.ToInt32(s["RotateSeconds"]);
            var nowSlot = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / rotate;
            if (slot == nowSlot || slot == nowSlot - 1)
                ok = CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign((byte[])s["Secret"]!, User.SchoolCode()!, slot)), Encoding.ASCII.GetBytes(b));
        }
        var hasPos = req.Lat is >= -90 and <= 90 && req.Lng is >= -180 and <= 180;
        var p = new DynamicParameters(new
        {
            StaffId = User.StaffId(), CodeOk = ok,
            Latitude = hasPos ? Math.Round((decimal)req.Lat!.Value, 6) : (decimal?)null, Longitude = hasPos ? Math.Round((decimal)req.Lng!.Value, 6) : (decimal?)null,
            AccuracyM = req.AccuracyM is >= 0 and < 30000 ? (short)Math.Round(req.AccuracyM.Value) : (short?)null,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("Action", dbType: System.Data.DbType.String, size: 5, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Staff.MergeStaffQrScan", p);
        // action "Wait": checked in, too soon to check out (the phone shows when check-out opens)
        return r.Ok ? Ok(new { message = r.Message, action = r.Get<string?>("Action"), time = DateTime.Now.ToString("hh:mm tt") })
                    : BadRequest(new { message = r.Message, action = r.Get<string?>("Action") });
    }

    [HttpGet("settings"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> Settings() => Ok(await db.FetchOneAsync("Staff.FetchQrSetting", new { WithSecret = false }));

    [HttpPut("settings"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> SaveSettings(StaffQrSettingRequest req) => Done(await db.MergeAsync("Staff.MergeQrSetting", new DynamicParameters(new
    {
        req.Enabled, req.RadiusM, req.RequireLocation, req.SchoolLatitude, req.SchoolLongitude, req.RotateSeconds, req.NewSecret, req.MinGapMinutes, CreatedUserId = User.UserId(),
    })));

    /// <summary>Every scan of a day (accepted and refused) with position and distance, for the office.</summary>
    [HttpGet("scans"), ScreenRight("STAFF_ATTENDANCE", Right = RightType.Edit)]
    public async Task<IActionResult> Scans([FromQuery] DateOnly date) => Ok(await db.FetchAsync("Staff.FetchAttendanceScans", new { OnDate = Dt.Of(date) }));
}
