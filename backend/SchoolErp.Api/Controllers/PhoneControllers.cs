using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record PushTokenRequest(string? Token);

/// <summary>"My devices": the phones on which the signed-in person stays signed in.</summary>
[ApiController, Authorize, Route("api/my-devices")]
public class MyDevicesController(SchoolDb db, SessionGuard guard) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(new { current = User.DeviceId(), rows = await db.FetchAsync("HR.FetchDevices", new { UserId = User.UserId() }) });

    [HttpPost("{deviceId:long}/end")]
    public async Task<IActionResult> End(long deviceId)
    {
        var r = await db.MergeAsync("HR.MergeDeviceEnd", new DynamicParameters(new { DeviceId = deviceId, UserId = User.UserId(), EndedUserId = User.UserId(), EndReason = "Signed out from My devices" }));
        guard.ForgetDevice(User.SchoolCode()!, deviceId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>The app on this phone tells where notices can reach it; empty = no notices on this phone.</summary>
    [HttpPost("push")]
    public async Task<IActionResult> Push(PushTokenRequest req)
    {
        var token = req.Token?.Trim();
        if (token is { Length: > 512 }) return BadRequest(new { message = "This phone cannot get notices." });
        if (User.DeviceId() is not { } device) return BadRequest(new { message = "Sign in with \"Keep me signed in on this phone\" to get notices on it." });
        var r = await db.MergeAsync("HR.MergeDevicePush", new DynamicParameters(new { DeviceId = device, UserId = User.UserId(), PushToken = string.IsNullOrEmpty(token) ? null : token }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Every phone except the one in use.</summary>
    [HttpPost("end-others")]
    public async Task<IActionResult> EndOthers()
    {
        var rows = await db.FetchAsync("HR.FetchDevices", new { UserId = User.UserId() });
        var r = await db.MergeAsync("HR.MergeDeviceEnd", new DynamicParameters(new { UserId = User.UserId(), KeepDeviceId = User.DeviceId(), EndedUserId = User.UserId(), EndReason = "Signed out from My devices" }));
        foreach (var d in rows) guard.ForgetDevice(User.SchoolCode()!, (long)d["DeviceId"]!);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>User Management, "Phones": the office sees and signs out a person's phones, and makes the code for a parent's new phone.</summary>
[ApiController, Authorize, Route("api/phones"), ScreenRight("USERS")]
public class PhonesController(SchoolDb db, SessionGuard guard, PhoneSignIn phones) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Find(string? search)
        => (search ?? "").Trim() is { Length: >= 2 and <= 100 } s ? Ok(await db.FetchAsync("HR.FetchPhonePeople", new { Search = s })) : Ok(Array.Empty<object>());

    [HttpGet("users/{userId:int}")]
    public async Task<IActionResult> OfUser(short userId) => Ok(await db.FetchAsync("HR.FetchDevices", new { UserId = userId }));

    [HttpPost("{deviceId:long}/end"), ScreenRight("USERS", Right = RightType.Edit)]
    public async Task<IActionResult> End(long deviceId)
    {
        var r = await db.MergeAsync("HR.MergeDeviceEnd", new DynamicParameters(new { DeviceId = deviceId, EndedUserId = User.UserId(), EndReason = "Signed out by the school office" }));
        guard.ForgetDevice(User.SchoolCode()!, deviceId);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>The code is shown once, to the office; only its keyed hash is stored.</summary>
    [HttpPost("code/{studentId:int}"), ScreenRight("USERS", Right = RightType.Edit)]
    public async Task<IActionResult> NewCode(int studentId)
    {
        var code = PhoneSignIn.NewCode();
        var r = await db.MergeAsync("HR.MergeStudentPhoneCode", new DynamicParameters(new
        {
            StudentId = studentId, CodeHash = phones.CodeHash(User.SchoolCode()!, studentId, code), Days = PhoneSignIn.CodeDays, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        Response.Headers.CacheControl = "no-store";
        return r.Ok ? Ok(new { code, message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
