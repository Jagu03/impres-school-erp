using System.Security.Cryptography;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SchoolErp.Api.Data;
using SchoolErp.Api.Services;
using SchoolErp.Shared;

namespace SchoolErp.Api.Controllers;

public record ForgotRequest(string? SchoolCode, string? Email);
public record ForgotVerify(string? SchoolCode, string? Email, string? Code);
public record ForgotComplete(string? Ticket, string? NewPassword, string? ConfirmPassword, string? AuthenticatorCode);

/// <summary>
/// Forgot password for staff logins: School Code + registered e-mail -> 6-digit code by e-mail -> new password.
/// The first step always answers the same, so nobody can find out which e-mails exist.
/// </summary>
[ApiController, AllowAnonymous, Route("api/auth/forgot")]
public class PasswordResetController(SchoolDirectory directory, EmailSender email, PasswordResetService reset, OtpService otp, IpRuleStore ipRules,
    IConfiguration config, SessionGuard guard, ILogger<PasswordResetController> log) : ControllerBase
{
    private const string Sent = "If this e-mail is registered for a staff login, a 6-digit code has been sent to it. It works for 10 minutes.";
    private string Ip => AccessAttempt.Ip(HttpContext);

    private async Task<IpDecision> IpAsync(SchoolInfo school, LoginUser user)
        => (await ipRules.GetAsync(TimeSpan.FromSeconds(5))).Decide(HttpContext.Connection.RemoteIpAddress, new IpCaller(school.SchoolCode, user.RoleId, user.UserId, user.RoleName == RoleNames.Admin), ipRules.Unlocked);

    private Task NoteAsync(SchoolDb db, short? userId, string status, string? reason = null)
        => db.MergeAsync("HR.MergeAccessEvent", new DynamicParameters(new { UserId = userId, SignInBy = "Reset", IpAddress = Ip, UserAgent = Request.Headers.UserAgent.ToString(), Status = status, Reason = reason }));

    private async Task<(SchoolInfo? School, SchoolDb? Db, LoginUser? User)> FindAsync(string? schoolCode, string? mail)
    {
        if (string.IsNullOrWhiteSpace(schoolCode) || string.IsNullOrWhiteSpace(mail) || mail.Length > 150) return (null, null, null);
        var school = await directory.FindAsync(schoolCode.Trim());
        if (school is null || !school.IsActive) return (null, null, null);
        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var row = await db.FetchOneAsync("HR.FetchUserByEmail", new { Email = mail.Trim() });
        var user = row is null ? null : await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = (string)row["UserName"]! });
        return (school, db, user);
    }

    [HttpPost("request"), EnableRateLimiting("auth")]
    public async Task<IActionResult> RequestCode(ForgotRequest req)
    {
        if (!email.Configured) return StatusCode(503, new { message = "E-mail is not set up on this server. Ask the school administrator to reset your password." });
        var (school, db, user) = await FindAsync(req.SchoolCode, req.Email);
        if (school is null || db is null) return Ok(new { message = Sent });
        if (user is null) { await NoteAsync(db, null, "UnknownUser", "Reset asked for an e-mail with no single login"); return Ok(new { message = Sent }); }
        var ip = await IpAsync(school, user);
        if (ip.Blocked) { await NoteAsync(db, user.UserId, "Blocked", ip.Reason); return Ok(new { message = Sent }); }

        var code = PasswordResetService.NewCode();
        var to = req.Email!.Trim();
        var r = await db.MergeAsync("HR.MergePasswordResetCode", new DynamicParameters(new { user.UserId, CodeHash = reset.Hash(school.SchoolCode, user.UserId, code), SentTo = to, IpAddress = Ip }));
        if (!r.Ok) { await NoteAsync(db, user.UserId, "Blocked", "Too many reset codes this hour"); return Ok(new { message = Sent }); }
        var (text, html) = PasswordResetService.CodeMail(user.DisplayName, school.SchoolName, code);
        email.SendLater(to, $"School ERP password reset code: {code}", text, html);
        await NoteAsync(db, user.UserId, "ResetSent");
        return Ok(new { message = Sent });
    }

    [HttpPost("verify"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Verify(ForgotVerify req)
    {
        var wrong = BadRequest(new { message = "Wrong or expired code." });
        var (school, db, user) = await FindAsync(req.SchoolCode, req.Email);
        if (school is null || db is null) return wrong;
        // wrong codes count towards the lock of this e-mail, like wrong passwords
        var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, user?.UserId, "Reset", req.Email!.Trim().ToLowerInvariant());
        if (attempt.Failed) return StatusCode(503, new { message = "Not available just now. Please try again in a minute." });
        if (attempt.Locked) return StatusCode(429, new { code = "LOCKED", message = "Too many wrong attempts. Try again after 15 minutes." });
        if (user is null) { await attempt.EndAsync("UnknownUser"); return wrong; }

        var p = new DynamicParameters(new { user.UserId, CodeHash = reset.Hash(school.SchoolCode, user.UserId, req.Code ?? "") });
        p.Add("CodeId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("HR.MergePasswordResetVerify", p);
        if (!r.Ok) return BadRequest(new { message = r.Message == "Wrong code." ? "Wrong or expired code." : r.Message });   // stays WrongPassword in the log
        await attempt.EndAsync("ResetVerified", user.UserId);
        var authenticator = (await db.FetchOneAsync("HR.FetchOtpState", new { user.UserId }))?["SecretEnc"] is byte[];
        return Ok(new { ticket = reset.Ticket(school.SchoolCode, user, r.Get<int>("CodeId"), req.Email.Trim()), needAuthenticator = authenticator, userName = user.UserName });
    }

    [HttpPost("reset"), EnableRateLimiting("auth")]
    public async Task<IActionResult> Complete(ForgotComplete req)
    {
        var again = BadRequest(new { code = "RESET_EXPIRED", message = "This reset has expired. Start again." });
        if (reset.Read(req.Ticket) is not { } t) return again;
        if (PasswordRules.Check(req.NewPassword) is { } weak) return BadRequest(new { message = weak });
        if (req.NewPassword != req.ConfirmPassword) return BadRequest(new { message = "The two passwords are not the same." });
        var school = await directory.FindAsync(t.SchoolCode);
        if (school is null || !school.IsActive) return again;
        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { t.UserName });
        if (user is null || !user.IsActive || user.UserId != t.UserId || reset.Fingerprint(user) != t.Password) return again;
        var ip = await IpAsync(school, user);
        if (ip.Blocked) { await NoteAsync(db, user.UserId, "Blocked", ip.Reason); return StatusCode(403, new { code = "IP_BLOCKED", message = $"Access denied. Your IP address {Ip} is not authorized. Please contact the school office." }); }
        if (PasswordHasher.Verify(req.NewPassword!, user.PasswordHash)) return BadRequest(new { message = "Choose a password different from the current one." });

        // the authenticator app still protects the login: an e-mail alone does not get past it
        if ((await db.FetchOneAsync("HR.FetchOtpState", new { user.UserId }))?["SecretEnc"] is byte[] secret)
        {
            var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, user.UserId, "OTP", user.UserId.ToString());
            if (attempt.Failed || attempt.Locked) return StatusCode(429, new { code = "LOCKED", message = "Too many wrong attempts. Try again after 15 minutes." });
            try
            {
                if (await otp.UseAsync(db, school.SchoolCode, user.UserId, secret, req.AuthenticatorCode, Ip) is { } bad) return BadRequest(new { code = "OTP_WRONG", message = bad });
            }
            catch (CryptographicException) { return StatusCode(503, new { message = "The authenticator code cannot be checked on this server. Ask the administrator." }); }
            await attempt.EndAsync("ResetVerified", user.UserId);
        }

        var r = await db.MergeAsync("HR.MergePasswordResetComplete", new DynamicParameters(new { t.CodeId, user.UserId, PasswordHash = PasswordHasher.Hash(req.NewPassword!) }));
        if (!r.Ok) return BadRequest(new { code = "RESET_EXPIRED", message = r.Message });
        guard.Forget(school.SchoolCode, user.UserId);
        await NoteAsync(db, user.UserId, "ResetDone");
        // the owner is told, at the address the code went to
        var (text, html) = PasswordResetService.ChangedMail(user.DisplayName, school.SchoolName, DateTime.Now.ToString("dd-MM-yyyy HH:mm"), Ip);
        email.SendLater(t.Email, "Your School ERP password was changed", text, html);
        log.LogInformation("Password of user {UserId} in {School} changed by e-mail code", user.UserId, school.SchoolCode);
        return Ok(new { message = r.Message });
    }
}
