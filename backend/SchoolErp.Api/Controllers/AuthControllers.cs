using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SchoolErp.Api.Data;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record LoginRequest(string SchoolCode, string UserName, string Password);
public record OtpLoginRequest(string? Ticket, string? Code);
public record ChangePasswordRequest(string CurrentPassword, string NewPassword);

[ApiController, Route("api/registration")]
public class RegistrationController(SchoolProvisioningService provisioning, IConfiguration config) : ControllerBase
{
    [HttpGet("config"), AllowAnonymous]
    public object Config() => new
    {
        hostingMode = config["Hosting:Mode"] ?? "Cloud",
        allowRegistration = config.GetValue("Hosting:AllowRegistration", true),
    };

    /// <summary>Registers a new school, creates its database and returns the generated School Code.</summary>
    [HttpPost, AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> Register(RegisterSchoolRequest req, CancellationToken ct)
    {
        if (!config.GetValue("Hosting:AllowRegistration", true))
            return StatusCode(403, new { message = "New school registration is disabled on this server." });
        if ((req.Password?.Length ?? 0) < 8)
            return BadRequest(new { message = "Password must be at least 8 characters." });

        var r = await provisioning.RegisterAsync(req, ct);
        if (!r.Ok) return BadRequest(new { message = r.Message });
        return Ok(new { schoolCode = r.Get<string>("SchoolCode"), schoolName = req.SchoolName.Trim(), userName = req.UserName.Trim(), message = r.Message });
    }
}

[ApiController, Route("api/auth")]
public class AuthController(SchoolDirectory directory, TokenService tokens, AmcService amc, SchoolErp.Shared.IpRuleStore ipRules, IConfiguration config, OtpService otp) : ControllerBase
{
    /// <summary>IP control at sign-in: the gateway cannot know the school yet. Null = allowed.</summary>
    private async Task<(IActionResult? Refused, string? Reason)> IpCheckAsync(SchoolInfo school, LoginUser? user)
    {
        var d = (await ipRules.GetAsync(TimeSpan.FromSeconds(5))).Decide(HttpContext.Connection.RemoteIpAddress,
            new SchoolErp.Shared.IpCaller(school.SchoolCode, user?.RoleId ?? 0, user?.UserId ?? 0, user?.RoleName == RoleNames.Admin), ipRules.Unlocked);
        GatewayContext.Set(Response, school.SchoolCode, user, d);
        return (d.Blocked ? StatusCode(403, new { code = "IP_BLOCKED", message = $"Access denied. Your IP address {AccessAttempt.Ip(HttpContext)} is not authorized. Please contact the school office." }) : null, d.Reason);
    }

    private static readonly string NoUserHash = PasswordHasher.Hash(Guid.NewGuid().ToString());
    private IActionResult LockedOut() => StatusCode(429, new { code = "LOCKED", message = "Too many wrong attempts. Try again after 15 minutes, or ask the school office to unlock." });

    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(LoginRequest req)
    {
        var invalid = Unauthorized(new { message = "Invalid School Code, username or password." });
        if (string.IsNullOrWhiteSpace(req.SchoolCode) || string.IsNullOrWhiteSpace(req.UserName)) return invalid;

        var school = await directory.FindAsync(req.SchoolCode);
        if (school is null || !school.IsActive) return invalid;

        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = req.UserName.Trim() });
        var pre = await IpCheckAsync(school, null);       // the school's block list, before the password
        if (pre.Refused is not null) { await AccessAttempt.BlockedAsync(db, HttpContext, user?.UserId, "Password", pre.Reason); return pre.Refused; }

        var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, user?.UserId, "Password", user?.UserName ?? req.UserName);
        if (attempt.Failed) return StatusCode(503, new { message = "Sign-in is not available just now. Please try again in a minute." });
        if (attempt.Locked) return LockedOut();
        // an unknown name takes as long as a known one
        var right = PasswordHasher.Verify(req.Password ?? "", user?.PasswordHash ?? NoUserHash);
        if (user is null) { await attempt.EndAsync("UnknownUser"); return invalid; }
        if (!right) return invalid;       // stays WrongPassword
        if (!user.IsActive) { await attempt.EndAsync("Inactive"); return invalid; }
        var ip = await IpCheckAsync(school, user);        // this user's role from this address
        if (ip.Refused is not null) { await attempt.EndAsync("Blocked", reason: ip.Reason); return ip.Refused; }
        // right credentials: now this school's AMC (School Code -> Central.SchoolAmc -> signed licence)
        if (await amc.StatusAsync(school) is { Blocked: true } amcStatus) { await attempt.EndAsync("AmcExpired"); return StatusCode(403, amcStatus.Denied()); }
        // OTP on: the password alone opens nothing, only the next step (5 minutes)
        if ((await db.FetchOneAsync("HR.FetchOtpState", new { user.UserId }))?["SecretEnc"] is byte[])
        {
            await attempt.EndAsync("OtpAsked");
            return Ok(new { otpRequired = true, ticket = otp.Ticket(school, user) });
        }
        return Ok(await SignInAsync(db, school, user, attempt));
    }

    /// <summary>Second step of the sign-in: the code of the authenticator app, or a recovery code.</summary>
    [HttpPost("otp"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> OtpLogin(OtpLoginRequest req)
    {
        var again = Unauthorized(new { code = "OTP_EXPIRED", message = "The sign-in took too long. Enter your password again." });
        if (otp.ReadTicket(req.Ticket) is not { } t) return again;
        var school = await directory.FindAsync(t.SchoolCode);
        if (school is null || !school.IsActive) return again;
        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { t.UserName });
        if (user is null || !user.IsActive || user.UserId != t.UserId || otp.Fingerprint(user) != t.Password) return again;
        var ip = await IpCheckAsync(school, user);
        if (ip.Refused is not null) { await AccessAttempt.BlockedAsync(db, HttpContext, user.UserId, "OTP", ip.Reason); return ip.Refused; }
        if (await amc.StatusAsync(school) is { Blocked: true } amcStatus) return StatusCode(403, amcStatus.Denied());

        var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, user.UserId, "OTP", user.UserId.ToString());
        if (attempt.Failed) return StatusCode(503, new { message = "Sign-in is not available just now. Please try again in a minute." });
        if (attempt.Locked) return LockedOut();
        if ((await db.FetchOneAsync("HR.FetchOtpState", new { user.UserId }))?["SecretEnc"] is not byte[] secret) { await attempt.EndAsync("Inactive", reason: "OTP was reset"); return again; }
        try
        {
            if (await otp.UseAsync(db, school.SchoolCode, user.UserId, secret, req.Code, AccessAttempt.Ip(HttpContext)) is { } wrong)
                return Unauthorized(new { code = "OTP_WRONG", message = wrong });
        }
        catch (System.Security.Cryptography.CryptographicException)
        {
            await attempt.EndAsync("Inactive", reason: "Stored OTP cannot be read");
            return StatusCode(503, new { message = "The stored OTP cannot be read on this server. Ask the administrator to reset it." });
        }
        return Ok(await SignInAsync(db, school, user, attempt));
    }

    public record StudentLoginRequest(string SchoolCode, string RollNo, DateOnly? Dob, int? ClassSectionAllotmentId, string? Mode = null);

    /// <summary>
    /// Student / parent sign-in with the roll number (or admission number) and date of birth – no password.
    /// When the same roll number and date of birth exist in two sections, 409 returns the class-sections to pick from.
    /// Can be switched off with Hosting:AllowStudentDobLogin = false.
    /// </summary>
    [HttpPost("student-login"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> StudentLogin(StudentLoginRequest req)
    {
        var invalid = Unauthorized(new { message = "No student found with this School Code, roll number and date of birth." });
        if (!config.GetValue("Hosting:AllowStudentDobLogin", true))
            return StatusCode(403, new { message = "Student sign-in with date of birth is turned off for this school. Use your username and password." });
        if (string.IsNullOrWhiteSpace(req.SchoolCode) || string.IsNullOrWhiteSpace(req.RollNo) || req.Dob is null) return invalid;

        var school = await directory.FindAsync(req.SchoolCode);
        if (school is null || !school.IsActive) return invalid;
        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var pre = await IpCheckAsync(school, null);
        if (pre.Refused is not null) { await AccessAttempt.BlockedAsync(db, HttpContext, null, "DOB", pre.Reason); return pre.Refused; }
        var attempt = await AccessAttempt.BeginAsync(db, HttpContext, config, null, "DOB", req.RollNo);
        if (attempt.Failed) return StatusCode(503, new { message = "Sign-in is not available just now. Please try again in a minute." });
        if (attempt.Locked) return LockedOut();

        var matches = await db.FetchAsync("HR.FetchStudentForDobLogin", new
        {
            Login = req.RollNo.Trim(), Dob = req.Dob.Value.ToDateTime(TimeOnly.MinValue), req.ClassSectionAllotmentId,
            Mode = req.Mode is "Admission" or "Roll" ? req.Mode : null,
        });
        if (matches.Count == 0) return invalid;
        if (await amc.StatusAsync(school) is { Blocked: true } amcStatus) { await attempt.EndAsync("AmcExpired"); return StatusCode(403, amcStatus.Denied()); }
        if (matches.Count > 1) await attempt.EndAsync("ClassAsked");
        if (matches.Count > 1)
            return Conflict(new
            {
                message = "More than one student has this roll number and date of birth. Pick your class.",
                classSections = matches.Select(m => new { classSectionAllotmentId = m["ClassSectionAllotmentId"], classSectionName = m["ClassSectionName"] }),
            });

        // first sign-in: create the student's login row (random password; this login is opened with the date of birth)
        var p = new DynamicParameters(new
        {
            StudentId = matches[0]["StudentId"],
            PasswordHash = PasswordHasher.Hash(Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24))),
        });
        p.Add("UserName", dbType: System.Data.DbType.String, size: 50, direction: System.Data.ParameterDirection.InputOutput);
        var r = await db.MergeAsync("HR.MergeStudentLoginUser", p);
        if (!r.Ok) return Unauthorized(new { message = r.Message });

        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = r.Get<string>("UserName") });
        if (user is null || !user.IsActive) { await attempt.EndAsync("Inactive", user?.UserId); return invalid; }
        var ip = await IpCheckAsync(school, user);
        if (ip.Refused is not null) { await attempt.EndAsync("Blocked", user.UserId, ip.Reason); return ip.Refused; }
        return Ok(await SignInAsync(db, school, user, attempt));
    }

    /// <summary>Records the sign-in and builds the session: token, user, school and menu.</summary>
    private async Task<object> SignInAsync(SchoolDb db, SchoolInfo school, LoginUser user, AccessAttempt attempt)
    {
        var log = new DynamicParameters(new
        {
            user.UserId,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = Request.Headers.UserAgent.ToString(),
        });
        log.Add("LoginId", dbType: System.Data.DbType.Int64, direction: System.Data.ParameterDirection.Output);
        await using (var cn = db.Open())
            await cn.ExecuteAsync("HR.MergeUserLogin", log, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: ProcDb.CommandTimeout);
        await attempt.EndAsync("Success", user.UserId, loginId: log.Get<long>("LoginId"));
        var (token, expires) = tokens.Create(school, user, log.Get<long>("LoginId"));
        return new
        {
            token,
            expiresUtc = expires,
            user = new { user.UserId, user.UserName, user.DisplayName, role = user.RoleName, user.StaffId, user.StudentId,
                         mustChangePassword = (await db.FetchOneAsync("HR.FetchSessionState", new { user.UserId }))?["MustChangePassword"] is true, otp = await OtpInfoAsync(db, user.UserId) },
            school = new { school.SchoolCode, school.SchoolName, school.HostingType },
            menu = await db.FetchAsync("HR.FetchUserMenu", new { user.RoleId, user.UserId }),
        };
    }

    private static async Task<object> OtpInfoAsync(SchoolDb db, short userId)
    {
        var s = await db.FetchOneAsync("HR.FetchOtpState", new { UserId = userId });
        return new { mode = s?["Mode"], enabled = s?["SecretEnc"] is byte[], graceUntil = s?["GraceUntil"], mustSetup = (await db.FetchOneAsync("HR.FetchSessionState2", new { UserId = userId }))?["MustSetupOtp"] is true };
    }

    [HttpGet("me"), Authorize]
    public async Task<IActionResult> Me([FromServices] SchoolDb db, [FromServices] TenantContext tenant)
    {
        var u = await db.FetchOneAsync("HR.FetchUserProfile", new { UserId = User.UserId() });
        if (u is null || !(bool)u["IsActive"]!) return Unauthorized();
        return Ok(new
        {
            user = new { userId = u["UserId"], userName = u["UserName"], displayName = u["DisplayName"], role = u["RoleName"],
                         staffId = u["StaffId"], studentId = u["StudentId"],
                         mustChangePassword = (await db.FetchOneAsync("HR.FetchSessionState", new { UserId = User.UserId() }))?["MustChangePassword"] is true, otp = await OtpInfoAsync(db, User.UserId()) },
            school = new { tenant.School!.SchoolCode, tenant.School.SchoolName, tenant.School.HostingType },
            menu = await db.FetchAsync("HR.FetchUserMenu", new { RoleId = u["RoleId"], UserId = User.UserId() }),
        });
    }

    [HttpPost("change-password"), Authorize, EnableRateLimiting("auth")]
    public async Task<IActionResult> ChangePassword([FromServices] SchoolDb db, [FromServices] SessionGuard guard, ChangePasswordRequest req)
    {
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = User.Identity!.Name });
        if (user is null || !PasswordHasher.Verify(req.CurrentPassword, user.PasswordHash))
            return BadRequest(new { message = "Current password is wrong." });
        if (User.IsStudent()) return BadRequest(new { message = "Students sign in with the date of birth." });
        if (PasswordRules.Check(req.NewPassword) is { } weak) return BadRequest(new { message = weak });
        if (PasswordHasher.Verify(req.NewPassword!, user.PasswordHash)) return BadRequest(new { message = "Choose a password different from the current one." });
        var r = await db.MergeAsync("HR.MergeChangePassword", new DynamicParameters(new
        {
            UserId = User.UserId(), NewPasswordHash = PasswordHasher.Hash(req.NewPassword!), LoginId = User.LoginId(),
        }));
        guard.Forget(User.SchoolCode()!, User.UserId());
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// The AMC message for the signed-in school: a renewal reminder (30 days before expiry) or warning (7 days before),
/// shown to staff logins. Only the outcome is sent — no licence, key or check details.
/// </summary>
[ApiController, Authorize, Route("api/amc")]
public class AmcController(AmcService amc, TenantContext tenant) : ControllerBase
{
    [HttpGet("notice")]
    public async Task<IActionResult> Notice()
    {
        if (tenant.School is null) return Ok(new { level = "none" });
        var s = await amc.StatusAsync(tenant.School);
        if (s.Blocked) return StatusCode(403, s.Denied());
        if (User.IsStudent() || s.Level == AmcLevel.Active) return Ok(new { level = "none" });
        return Ok(new { level = s.Level == AmcLevel.Warning ? "warning" : "reminder", message = s.Message, daysLeft = s.DaysLeft, expiryDate = s.ExpiryDate?.ToString("yyyy-MM-dd") });
    }
}
