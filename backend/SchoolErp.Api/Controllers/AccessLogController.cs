using System.Security.Cryptography;
using System.Text;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>One sign-in attempt in HR.AccessLog, from before the password check to its result.</summary>
public class AccessAttempt(SchoolDb db, long id, bool locked)
{
    public bool Locked => locked;
    /// <summary>The attempt could not be recorded: nobody is signed in unrecorded and uncounted.</summary>
    public bool Failed => id == 0;

    public static async Task<AccessAttempt> BeginAsync(SchoolDb db, HttpContext http, IConfiguration config, short? userId, string signInBy, string account)
    {
        var p = new DynamicParameters(new { UserId = userId, SignInBy = signInBy, IpAddress = Ip(http), UserAgent = http.Request.Headers.UserAgent.ToString(), LockKey = Key(config, signInBy, account) });
        p.Add("AccessLogId", dbType: System.Data.DbType.Int64, direction: System.Data.ParameterDirection.Output);
        p.Add("Locked", dbType: System.Data.DbType.Boolean, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("HR.MergeAccessAttempt", p);
        return r.Ok ? new AccessAttempt(db, r.Get<long>("AccessLogId"), r.Get<bool>("Locked")) : new AccessAttempt(db, 0, true);
    }

    public Task EndAsync(string status, short? userId = null, string? reason = null, long? loginId = null)
        => db.MergeAsync("HR.MergeAccessResult", new DynamicParameters(new { AccessLogId = id, Status = status, UserId = userId, Reason = reason, LoginId = loginId }));

    public static Task BlockedAsync(SchoolDb db, HttpContext http, short? userId, string signInBy, string? reason)
        => db.MergeAsync("HR.MergeAccessBlocked", new DynamicParameters(new { UserId = userId, SignInBy = signInBy, IpAddress = Ip(http), UserAgent = http.Request.Headers.UserAgent.ToString(), Reason = reason }));

    public static string Ip(HttpContext http) => http.Connection.RemoteIpAddress is { } a ? SchoolErp.Shared.IpText.Plain(a).ToString() : "?";

    /// <summary>Keyed hash of the account: case, width and hidden characters make no difference; the name itself cannot be read back.</summary>
    private static byte[] Key(IConfiguration config, string signInBy, string account)
    {
        string norm;
        try { norm = account.Normalize(NormalizationForm.FormKC); } catch (ArgumentException) { norm = account; }
        norm = new string(norm.Where(c => char.IsLetterOrDigit(c) || c is '-' or '.' or '_' or '@' or '/').ToArray()).ToUpperInvariant();
        return HMACSHA256.HashData(Encoding.UTF8.GetBytes("signin|" + config["Jwt:Key"]), Encoding.UTF8.GetBytes($"{signInBy}|{norm}"));
    }
}

/// <summary>Sign-in history of the school and locked accounts.</summary>
[ApiController, Authorize, Route("api/access-log"), ScreenRight("ACCESS_LOG")]
public class AccessLogController(SchoolDb db) : ControllerBase
{
    private async Task<IActionResult> Rows(DateTime? from, DateTime? to, string? status, string? search, string? ip, int skip, int take)
    {
        string? T(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
        return Ok(await db.FetchAsync("HR.FetchAccessLog", new { FromTime = from ?? DateTime.Today, ToTime = to ?? DateTime.Today.AddDays(1), Status = T(status), Search = T(search), IpAddress = T(ip), Skip = skip, Take = take }));
    }

    [HttpGet]
    public Task<IActionResult> List(DateTime? from, DateTime? to, string? status, string? search, string? ip, int page = 1) => Rows(from, to, status, search, ip, (Math.Clamp(page, 1, 20000) - 1) * 50, 50);

    [HttpGet("export")]
    public Task<IActionResult> Export(DateTime? from, DateTime? to, string? status, string? search, string? ip) => Rows(from, to, status, search, ip, 0, 20000);

    [HttpGet("locked")]
    public async Task<IActionResult> Locked() => Ok(await db.FetchAsync("HR.FetchLockedUsers"));

    [HttpPost("unlock/{userId:int}"), ScreenRight("ACCESS_LOG", Right = RightType.Edit)]
    public async Task<IActionResult> Unlock(short userId)
    {
        var r = await db.MergeAsync("HR.MergeAccountUnlock", new DynamicParameters(new { UserId = userId, CreatedUserId = User.UserId(), LoginId = User.LoginId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
