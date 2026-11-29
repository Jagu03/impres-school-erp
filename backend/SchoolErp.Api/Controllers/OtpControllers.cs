using System.Security.Cryptography;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record OtpPasswordRequest(string? Password, string? Code);
public record OtpCodeRequest(string? Code);
public record OtpPolicyRequest(byte RoleId, string Mode, int GraceDays, string? Password, string? Code);
public record OtpResetRequest(string? Password, string? Code, string? Reason);

/// <summary>What both OTP controllers need: the caller's state, and proof that the caller really is the owner of the login.</summary>
public abstract class OtpBase(SchoolDb db, OtpService otp, IConfiguration config) : ControllerBase
{
    protected SchoolDb Db => db;
    protected OtpService Otp => otp;
    protected string School => User.SchoolCode()!;
    protected string Ip => AccessAttempt.Ip(HttpContext);
    protected IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    protected async Task<Dictionary<string, object?>> StateAsync() => (await db.FetchOneAsync("HR.FetchOtpState", new { UserId = User.UserId() }))!;
    protected static bool On(Dictionary<string, object?> s) => s["SecretEnc"] is byte[];
    protected IActionResult Unreadable() => StatusCode(503, new { message = "The stored OTP cannot be read on this server. Ask the administrator to reset it." });

    /// <summary>Password, and the code when OTP is on. Wrong answers count towards the lock. Null = proved.</summary>
    protected async Task<IActionResult?> ProveAsync(string? password, string? code, Dictionary<string, object?> state)
    {
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = User.Identity!.Name });
        if (user is null || user.UserId != User.UserId()) return Unauthorized(new { message = "Please sign in again." });
        var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, user.UserId, "StepUp", user.UserId.ToString());
        if (attempt.Failed) return StatusCode(503, new { message = "Not available just now. Please try again in a minute." });
        if (attempt.Locked) return StatusCode(429, new { code = "LOCKED", message = "Too many wrong attempts. Try again after 15 minutes." });
        if (!PasswordHasher.Verify(password ?? "", user.PasswordHash)) return BadRequest(new { message = "The password is wrong." });
        if (state["SecretEnc"] is byte[] secret)
        {
            try { if (await otp.UseAsync(db, School, user.UserId, secret, code, Ip) is { } wrong) return BadRequest(new { message = wrong }); }
            catch (CryptographicException) { return Unreadable(); }
        }
        await attempt.EndAsync("Success", user.UserId);
        return null;
    }
}

/// <summary>A staff member's own OTP.</summary>
[ApiController, Authorize, Route("api/otp")]
public class OtpController(SchoolDb db, OtpService otp, IConfiguration config, SessionGuard guard, TokenService tokens, TenantContext tenant) : OtpBase(db, otp, config)
{
    [HttpGet]
    public async Task<IActionResult> Status()
    {
        var s = await StateAsync();
        return Ok(new { enabled = On(s), enabledAt = s["EnabledAt"], mode = s["Mode"], graceUntil = s["GraceUntil"], recoveryLeft = s["RecoveryLeft"] });
    }

    /// <summary>A new secret to scan. It comes into use only when a code of it is confirmed.</summary>
    [HttpPost("begin"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Begin(OtpPasswordRequest req)
    {
        var s = await StateAsync();
        if (User.IsInRole(RoleNames.Student)) return BadRequest(new { message = "Students sign in with the date of birth." });
        if ((string)s["Mode"]! == "Off" && !On(s)) return BadRequest(new { message = "OTP is not used for your role." });
        if (await ProveAsync(req.Password, req.Code, s) is { } refused) return refused;
        // starting again within 15 minutes keeps the same key, so a QR code scanned a moment ago still fits
        var secret = OtpService.NewSecret();
        try { if (s["PendingEnc"] is byte[] started) secret = Otp.Decrypt(started, School, User.UserId()); }
        catch (CryptographicException) { /* the new one is used */ }
        var r = await Db.MergeAsync("HR.MergeOtpPending", new DynamicParameters(new { UserId = User.UserId(), SecretEnc = Otp.Encrypt(secret, School, User.UserId()) }));
        if (!r.Ok) return BadRequest(new { message = r.Message });
        var text = OtpService.ToBase32(secret);
        var label = Uri.EscapeDataString($"{User.Identity!.Name}@{School}");
        Response.Headers.CacheControl = "no-store";
        return Ok(new { secret = text, uri = $"otpauth://totp/SchoolERP:{label}?secret={text}&issuer=SchoolERP" });
    }

    [HttpPost("confirm"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Confirm(OtpCodeRequest req)
    {
        var s = await StateAsync();
        if (s["PendingEnc"] is not byte[] pending) return BadRequest(new { message = "The set-up took too long. Start again." });
        long? step;
        int? off = null;
        var code = (req.Code ?? "").Replace(" ", "").Trim();
        try
        {
            var key = Otp.Decrypt(pending, School, User.UserId());
            step = OtpService.Match(key, code);
            if (step is null) off = OtpService.ClockOff(key, code);
        }
        catch (CryptographicException) { return Unreadable(); }
        if (step is null)
            return BadRequest(new { message = off is { } m
                ? $"The phone's clock is about {Math.Abs(m)} minute{(Math.Abs(m) == 1 ? "" : "s")} {(m > 0 ? "ahead" : "behind")}. Set the phone's date and time to automatic, then enter the new code."
                : "This code is not from this QR code. Delete any older SchoolERP / School ERP entry in the app, scan this QR code and enter its newest code." });
        var user = await Db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = User.Identity!.Name });
        if (user is null || user.UserId != User.UserId()) return Unauthorized(new { message = "Please sign in again." });
        // a new session for this browser; every other one (opened with the password alone) ends
        var log = new DynamicParameters(new { user.UserId, IpAddress = Ip, UserAgent = Request.Headers.UserAgent.ToString() });
        log.Add("LoginId", dbType: System.Data.DbType.Int64, direction: System.Data.ParameterDirection.Output);
        await using (var cn = Db.Open())
            await cn.ExecuteAsync("HR.MergeUserLogin", log, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: ProcDb.CommandTimeout);
        var loginId = log.Get<long>("LoginId");
        var (codes, hashes) = Otp.NewRecovery(User.UserId());
        var r = await Db.MergeAsync("HR.MergeOtpConfirm", new DynamicParameters(new { UserId = User.UserId(), SecretEnc = pending, Step = step, CodesJson = hashes, LoginId = loginId, ActionIp = Ip }));
        guard.Forget(School, User.UserId());
        Response.Headers.CacheControl = "no-store";
        return r.Ok ? Ok(new { message = r.Message, codes, token = tokens.Create(tenant.School!, user, loginId).Token }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("recovery"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Recovery(OtpPasswordRequest req)
    {
        var s = await StateAsync();
        if (!On(s)) return BadRequest(new { message = "OTP is not on." });
        if (await ProveAsync(req.Password, req.Code, s) is { } refused) return refused;
        var (codes, hashes) = Otp.NewRecovery(User.UserId());
        var r = await Db.MergeAsync("HR.MergeOtpRecoveryNew", new DynamicParameters(new { UserId = User.UserId(), CodesJson = hashes, ActionIp = Ip }));
        Response.Headers.CacheControl = "no-store";
        return r.Ok ? Ok(new { message = r.Message, codes }) : BadRequest(new { message = r.Message });
    }

    [HttpPost("off"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Off(OtpPasswordRequest req)
    {
        var s = await StateAsync();
        if (!On(s)) return BadRequest(new { message = "OTP is not on." });
        if ((string)s["Mode"]! == "Required") return BadRequest(new { message = "OTP is required for your role and cannot be turned off." });
        if (await ProveAsync(req.Password, req.Code, s) is { } refused) return refused;
        var r = await Db.MergeAsync("HR.MergeOtpOff", new DynamicParameters(new { UserId = User.UserId(), ActionUserId = User.UserId(), ActionIp = Ip }));
        guard.Forget(School, User.UserId());
        return Done(r);
    }
}

/// <summary>OTP of the school: which roles, who has it, reset for a lost phone. Changes need the caller's own password (and code).</summary>
[ApiController, Authorize, Route("api/otp-admin"), ScreenRight("OTP_SECURITY")]
public class OtpAdminController(SchoolDb db, OtpService otp, IConfiguration config, SessionGuard guard) : OtpBase(db, otp, config)
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(new
    {
        users = await Db.FetchAsync("HR.FetchOtpUsers"), policy = await Db.FetchAsync("HR.FetchOtpPolicy"), audit = await Db.FetchAsync("HR.FetchOtpAudit"),
        myOtp = On(await StateAsync()), canPolicy = User.IsAdmin(),
    });

    [HttpPut("policy"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Policy(OtpPolicyRequest req)
    {
        if (!User.IsAdmin()) return StatusCode(403, new { message = "Only an administrator can change this." });
        if (await ProveAsync(req.Password, req.Code, await StateAsync()) is { } refused) return refused;
        return Done(await Db.MergeAsync("HR.MergeOtpPolicy", new DynamicParameters(new { req.RoleId, req.Mode, req.GraceDays, CreatedUserId = User.UserId(), ActionIp = Ip })));
    }

    [HttpPost("reset/{userId:int}"), ScreenRight("OTP_SECURITY", Right = RightType.Edit), EnableRateLimiting("auth")]
    public async Task<IActionResult> Reset(short userId, OtpResetRequest req)
    {
        if (userId == User.UserId()) return BadRequest(new { message = "Use the OTP button at the top for your own login." });
        if ((req.Reason ?? "").Trim().Length < 5) return BadRequest(new { message = "Write the reason (at least 5 characters)." });
        var mine = await StateAsync();
        var target = await Db.FetchOneAsync("HR.FetchOtpState", new { UserId = userId });
        if (target is null) return NotFound(new { message = "Login not found." });
        if ((string)target["RoleName"]! == RoleNames.Admin && !On(mine)) return BadRequest(new { message = "Set up OTP for your own login before resetting another administrator's." });
        if (await ProveAsync(req.Password, req.Code, mine) is { } refused) return refused;
        var r = await Db.MergeAsync("HR.MergeOtpOff", new DynamicParameters(new { UserId = userId, ActionUserId = User.UserId(), ActionIp = Ip, Reason = req.Reason!.Trim() }));
        guard.Forget(School, userId);
        return Done(r);
    }
}
