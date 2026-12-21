using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record TripStartRequest(int AssignmentId, string Session);
public record PhonePointIn(double? Lat, double? Lng, double? SpeedKmh, double? Heading, double? AccuracyM, DateTimeOffset? Time);
public record PhonePingRequest(List<PhonePointIn>? Points);
public record DriverLoginCreateRequest(int DriverId, string? UserName, string? Password, bool Generate = true);
public record DriverLoginActiveRequest(bool Active);
public record DriverLoginPasswordRequest(bool Generate = true, string? Password = null);

/// <summary>
/// GPS from the driver's phone (TRANSPORT_MY_TRIP): a signed-in driver starts a trip for one of today's runs and the phone
/// sends its positions until the trip ends. Positions go to the same tables as GPS devices, with Source = Phone.
/// Rules: 20_TransportPhone.sql. At most 30 position requests a minute per login and 20 points per request; positions with
/// an accuracy worse than 150 m are dropped. Positions are never logged.
/// </summary>
[ApiController, Authorize, Route("api/transport/my-trip")]
public class TransportMyTripController(SchoolDb db, IMemoryCache cache) : ControllerBase
{
    private sealed class Counter { public int Value; }
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });

    [HttpGet, ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.View)]
    public async Task<IActionResult> Get()
    {
        if (User.StaffId() is not int staffId) return Ok(new { linked = false });
        var rows = await db.FetchAsync("Transport.FetchMyTrip", new { StaffId = staffId });
        if (rows.Count == 0) return Ok(new { linked = false });
        var first = rows[0];
        var runs = rows.Where(r => r["AssignmentId"] is not null).ToList();
        var open = runs.FirstOrDefault(r => r["OpenTripId"] is not null);
        return Ok(new
        {
            linked = true, now = DateTime.Now,
            driver = new { driverId = first["DriverId"], driverName = first["DriverName"], licenseExpiry = first["LicenseExpiry"], licenseExpired = first["LicenseExpired"] },
            runs,
            stops = open is null ? null : await db.FetchAsync("Transport.FetchStopLocations", new { RouteId = open["RouteId"] }),
            setting = await db.FetchOneAsync("Transport.FetchGpsSetting"),
        });
    }

    [HttpPost("start"), ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.Add)]
    public async Task<IActionResult> Start(TripStartRequest req)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        if (req.Session is not ("Morning" or "Evening")) return BadRequest(new { message = "Choose the morning or evening run." });
        var p = new DynamicParameters(new { StaffId = staffId, req.AssignmentId, req.Session, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("TripId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeTripStart", p);
        return r.Ok ? Ok(new { message = r.Message, tripId = r.Get<int?>("TripId") }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{tripId:int}/end"), ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.Edit)]
    public async Task<IActionResult> End(int tripId)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        return Done(await db.MergeAsync("Transport.MergeTripEnd", new DynamicParameters(new { TripId = tripId, StaffId = staffId, ByOffice = false, CreatedUserId = User.UserId(), LoginId = User.LoginId() })));
    }

    /// <summary>Positions from the phone (up to 20, e.g. after a network break). 409 NO_TRIP tells the phone to stop sending.</summary>
    [HttpPost("ping"), ScreenRight("TRANSPORT_MY_TRIP", Right = RightType.Add), RequestSizeLimit(32_000)]
    public async Task<IActionResult> Ping(PhonePingRequest req)
    {
        if (User.StaffId() is not int staffId) return BadRequest(new { message = "Your login is not linked to a staff record." });
        var counter = cache.GetOrCreate($"phone-rate:{User.SchoolCode()}:{User.UserId()}:{DateTime.UtcNow:yyyyMMddHHmm}", e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(2); return new Counter(); })!;
        if (Interlocked.Increment(ref counter.Value) > 30) return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many requests." });
        var points = req.Points ?? [];
        if (points.Count is 0 or > 20) return BadRequest(new { message = "Send 1 to 20 positions at a time." });
        var clean = points
            .Where(p => p.Lat is >= -90 and <= 90 && p.Lng is >= -180 and <= 180 && (p.AccuracyM is null || p.AccuracyM <= 150))
            .Select(p => new
            {
                lat = Math.Round(p.Lat!.Value, 6), lng = Math.Round(p.Lng!.Value, 6),
                speedKmh = p.SpeedKmh is { } s && s >= 0 && s < 250 ? Math.Round(s, 1) : (double?)null,
                heading = p.Heading is { } h && h >= 0 && h <= 360 ? (int)Math.Round(h) % 360 : (int?)null,
                recordedAt = (p.Time ?? DateTimeOffset.Now).ToLocalTime().DateTime.ToString("yyyy-MM-ddTHH:mm:ss"),
            }).ToList();
        if (clean.Count == 0) return Ok(new { saved = 0, message = "GPS signal too weak; waiting for a better fix." });
        var p = new DynamicParameters(new { StaffId = staffId, PointsJson = JsonSerializer.Serialize(clean) });
        p.Add("Saved", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeTripPoints", p);
        if (!r.Ok && r.Message.StartsWith("NO_TRIP:")) return Conflict(new { code = "NO_TRIP", message = r.Message[8..].Trim() });
        if (r.Ok) await GpsAlertCheck.RunAsync(db, staffId: staffId);   // over speed / off route (43_TransportGpsAlerts.sql)
        return r.Ok ? Ok(new { saved = r.Get<int>("Saved") }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// GPS Setup > Driver phones: Driver logins (role "Driver": only My Trip), password reset, and the phone trips of a day
/// (the office can end a trip left running).
/// </summary>
[ApiController, Authorize, Route("api/transport/gps/phones")]
public class TransportDriverPhoneController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    private async Task<MergeResult> LoginAsync(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("NewUserId", dbType: System.Data.DbType.Int16, direction: System.Data.ParameterDirection.Output);
        return await db.MergeAsync("Transport.MergeDriverLogin", p);
    }

    [HttpGet, ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? date) => Ok(new
    {
        drivers = await db.FetchAsync("Transport.FetchDriverLogins"),
        trips = await db.FetchAsync("Transport.FetchGpsTrips", new { TripDate = Dt.Of(date ?? DateOnly.FromDateTime(DateTime.Today)) }),
    });

    [HttpPost("logins"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> Create(DriverLoginCreateRequest req)
    {
        var password = req.Generate ? PasswordRules.Generate() : req.Password;
        if (PasswordRules.Check(password) is { } weak) return BadRequest(new { message = weak });
        var r = await LoginAsync(new { Action = "Create", req.DriverId, UserName = req.UserName?.Trim(), PasswordHash = PasswordHasher.Hash(password!) });
        if (!r.Ok) return BadRequest(new { message = r.Message });
        Response.Headers.CacheControl = "no-store";
        // a generated password is shown once, to hand over; it must be changed at the first sign-in
        return Ok(new { message = r.Message, password = req.Generate ? password : null });
    }

    [HttpPost("logins/{userId:int}/active"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> Active(short userId, DriverLoginActiveRequest req)
    {
        var r = await LoginAsync(new { Action = req.Active ? "Activate" : "Deactivate", UserId = userId });
        if (r.Ok) guard.Forget(User.SchoolCode()!, userId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("logins/{userId:int}/password"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> Password(short userId, DriverLoginPasswordRequest req)
    {
        var drivers = await db.FetchAsync("Transport.FetchDriverLogins");
        if (!drivers.Any(d => d["UserId"] is not null && Convert.ToInt32(d["UserId"]) == userId && (string?)d["RoleName"] == "Driver"))
            return BadRequest(new { message = "Not a Driver login." });
        var password = req.Generate ? PasswordRules.Generate() : req.Password;
        if (PasswordRules.Check(password) is { } weak) return BadRequest(new { message = weak });
        var r = await db.MergeAsync("HR.MergeStaffPassword", new DynamicParameters(new
        {
            UserId = userId, PasswordHash = PasswordHasher.Hash(password!), Method = req.Generate ? "Generated" : "Typed", MustChange = true,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        if (!r.Ok) return BadRequest(new { message = r.Message });
        guard.Forget(User.SchoolCode()!, userId);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { message = r.Message, password = req.Generate ? password : null });
    }

    [HttpPost("trips/{tripId:int}/end"), ScreenRight("TRANSPORT_GPS_SETUP", Right = RightType.Edit)]
    public async Task<IActionResult> EndTrip(int tripId) => await db.MergeAsync("Transport.MergeTripEnd", new DynamicParameters(new
    {
        TripId = tripId, ByOffice = true, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })) is var r && r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
}
