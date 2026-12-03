using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record HostelDeleteRequest(string? Reason);
public record WardenAdminCreateRequest(int StaffId, string? UserName, string? Password, bool Generate = true);
public record WardenAdminPromoteRequest(int StaffId);
public record WardenAdminActiveRequest(bool Active);
public record WardenAdminPasswordRequest(bool Generate = true, string? Password = null);

/// <summary>
/// Delete on the hostel master screens (Hostel, Room Type, Room, Shift, Wardens &amp; Staff). Same shape as /api/record-delete,
/// so the shared Delete panel works: GET what is linked, DELETE with a reason, GET the log. Only unused records can go.
/// </summary>
[ApiController, Authorize, Route("api/hostel-delete/{screen}")]
public class HostelDeleteController(SchoolDb db, RightsService rights) : ControllerBase
{
    private static readonly HashSet<string> Screens = ["HOSTEL", "HOSTEL_ROOM_TYPE", "HOSTEL_ROOM", "HOSTEL_SHIFT", "HOSTEL_WARDEN"];

    private async Task<IActionResult?> CheckAsync(string screen, RightType right)
    {
        if (!Screens.Contains(screen)) return NotFound(new { message = "Delete is not available on this screen." });
        if (User.IsStudent() || !await rights.HasAsync(User, screen, right)) return RightsService.Forbidden(right);
        return null;
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Impact(string screen, int id)
        => await CheckAsync(screen, RightType.Delete) ?? Ok(await db.FetchAsync("Hostel.FetchDeleteImpact", new { Screen = screen, Id = id }));

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(string screen, int id, [FromBody] HostelDeleteRequest req)
    {
        if (await CheckAsync(screen, RightType.Delete) is { } no) return no;
        var r = await db.MergeAsync("Hostel.MergeDelete", new DynamicParameters(new
        {
            Screen = screen, Id = id, Reason = req.Reason?.Trim() is { } s ? s[..Math.Min(s.Length, 300)] : null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("log")]
    public async Task<IActionResult> Log(string screen)
        => await CheckAsync(screen, RightType.View) ?? Ok(await db.FetchAsync("SchoolAcad.FetchDeletedRecordLog", new { EntityType = screen }));
}

/// <summary>
/// Delete on the transport master screens (Routes, Pickup / Drop Points, Vehicles, Drivers, Bus Attendants, Vehicle
/// Assignment). Same shape as the hostel delete, so the shared Delete panel works; only unused records can go
/// (31_TransportDelete.sql), the rest are made inactive.
/// </summary>
[ApiController, Authorize, Route("api/transport-delete/{screen}")]
public class TransportDeleteController(SchoolDb db, RightsService rights) : ControllerBase
{
    private static readonly HashSet<string> Screens = ["TRANSPORT_ROUTE", "TRANSPORT_STOP", "TRANSPORT_VEHICLE", "TRANSPORT_DRIVER", "TRANSPORT_ATTENDANT", "TRANSPORT_ASSIGNMENT"];

    private async Task<IActionResult?> CheckAsync(string screen, RightType right)
    {
        if (!Screens.Contains(screen)) return NotFound(new { message = "Delete is not available on this screen." });
        if (User.IsStudent() || !await rights.HasAsync(User, screen, right)) return RightsService.Forbidden(right);
        return null;
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Impact(string screen, int id)
        => await CheckAsync(screen, RightType.Delete) ?? Ok(await db.FetchAsync("Transport.FetchDeleteImpact", new { Screen = screen, Id = id }));

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(string screen, int id, [FromBody] HostelDeleteRequest req)
    {
        if (await CheckAsync(screen, RightType.Delete) is { } no) return no;
        var r = await db.MergeAsync("Transport.MergeDelete", new DynamicParameters(new
        {
            Screen = screen, Id = id, Reason = req.Reason?.Trim() is { } s ? s[..Math.Min(s.Length, 300)] : null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpGet("log")]
    public async Task<IActionResult> Log(string screen)
        => await CheckAsync(screen, RightType.View) ?? Ok(await db.FetchAsync("SchoolAcad.FetchDeletedRecordLog", new { EntityType = screen }));
}

/// <summary>
/// Warden Admin Accounts (HOSTEL_WARDEN_ADMIN, school Admin by default): logins with the "Warden Admin" role, which has full
/// rights on every Hostel screen. Create a login for a staff member (password changed at first sign-in), turn an existing
/// staff login into a Warden Admin, activate / deactivate, reset the password.
/// </summary>
[ApiController, Authorize, Route("api/warden-admins"), ScreenRight("HOSTEL_WARDEN_ADMIN", Right = RightType.View)]
public class WardenAdminController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    private object Audit => new { CreatedUserId = User.UserId(), LoginId = User.LoginId() };

    [HttpGet]
    public async Task<IActionResult> List()
    {
        await using var cn = db.Open();
        using var grid = await cn.QueryMultipleAsync("Hostel.FetchWardenAdmins", commandType: System.Data.CommandType.StoredProcedure);
        var admins = (await grid.ReadAsync()).Select(r => (IDictionary<string, object?>)r).ToList();
        var staff = (await grid.ReadAsync()).Select(r => (IDictionary<string, object?>)r).ToList();
        return Ok(new { admins, staff });
    }

    private async Task<MergeResult> MergeAsync(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(Audit);
        p.Add("NewUserId", dbType: System.Data.DbType.Int16, direction: System.Data.ParameterDirection.Output);
        return await db.MergeAsync("Hostel.MergeWardenAdmin", p);
    }

    [HttpPost, ScreenRight("HOSTEL_WARDEN_ADMIN", Right = RightType.Add)]
    public async Task<IActionResult> Create(WardenAdminCreateRequest req)
    {
        var password = req.Generate ? PasswordRules.Generate() : req.Password;
        if (PasswordRules.Check(password) is { } weak) return BadRequest(new { message = weak });
        var r = await MergeAsync(new { Action = "Create", req.StaffId, UserName = req.UserName?.Trim(), PasswordHash = PasswordHasher.Hash(password!) });
        if (!r.Ok) return BadRequest(new { message = r.Message });
        Response.Headers.CacheControl = "no-store";
        // a generated password is shown once, to hand over; it must be changed at the first sign-in
        return Ok(new { message = r.Message, password = req.Generate ? password : null });
    }

    [HttpPost("promote"), ScreenRight("HOSTEL_WARDEN_ADMIN", Right = RightType.Edit)]
    public async Task<IActionResult> Promote(WardenAdminPromoteRequest req)
    {
        var r = await MergeAsync(new { Action = "Promote", req.StaffId });
        if (r.Ok && r.Get<short?>("NewUserId") is short uid) guard.Forget(User.SchoolCode()!, uid);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{userId:int}/active"), ScreenRight("HOSTEL_WARDEN_ADMIN", Right = RightType.Edit)]
    public async Task<IActionResult> Active(short userId, WardenAdminActiveRequest req)
    {
        var r = await MergeAsync(new { Action = req.Active ? "Activate" : "Deactivate", UserId = userId });
        if (r.Ok) guard.Forget(User.SchoolCode()!, userId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("{userId:int}/password"), ScreenRight("HOSTEL_WARDEN_ADMIN", Right = RightType.Edit)]
    public async Task<IActionResult> Password(short userId, WardenAdminPasswordRequest req)
    {
        // first result of Hostel.FetchWardenAdmins = the Warden Admin logins
        var admins = await db.FetchAsync("Hostel.FetchWardenAdmins");
        if (!admins.Any(u => Convert.ToInt32(u["UserId"]) == userId)) return BadRequest(new { message = "Not a Warden Admin login." });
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
}
