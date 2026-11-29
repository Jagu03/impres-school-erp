using System.Diagnostics;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using SchoolErp.Gateway;
using SchoolErp.Shared;
using Yarp.ReverseProxy.Configuration;
using Yarp.ReverseProxy.Forwarder;
using Yarp.ReverseProxy.Transforms;

/*
 * School ERP gateway (YARP): the only door to the application.
 *   real IP -> recorder -> IP control -> limit -> token -> admin / console address -> forward to the API
 * It never decides what a user may do: sign-in, AMC, session and screen rights stay in the API.
 */
var builder = WebApplication.CreateBuilder(args);
builder.Host.UseWindowsService(o => o.ServiceName = "SchoolERPGateway");
// development: the sign-in key and the SQL server come from the API's own settings
if (builder.Environment.IsDevelopment())
    builder.Configuration.AddJsonFile(Path.Combine(builder.Environment.ContentRootPath, "..", "SchoolErp.Api", "appsettings.json"), optional: true)
        .AddJsonFile(Path.Combine(builder.Environment.ContentRootPath, "..", "SchoolErp.Api", "appsettings.Development.json"), optional: true);
builder.Configuration.AddEnvironmentVariables();
var config = builder.Configuration;

var key = config["Jwt:Key"] ?? "";
if (key.Length < 32 || (!builder.Environment.IsDevelopment() && key.StartsWith("CHANGE-THIS", StringComparison.OrdinalIgnoreCase)))
    throw new InvalidOperationException("Jwt:Key is missing or is the development sample. It must be the same key as the API's (deploy\\Install-Gateway.ps1 copies it).");
var api = (config["Gateway:ApiAddress"] ?? "http://localhost:5090").TrimEnd('/');
if (!Uri.TryCreate(api, UriKind.Absolute, out var apiUri) || !apiUri.IsLoopback)
    throw new InvalidOperationException("Gateway:ApiAddress must be on this PC (localhost): the API trusts forwarded addresses only from a local proxy.");
var sharedKey = config["Gateway:SharedKey"] ?? "";

// the tunnel (cloudflared) runs on this PC: only a local proxy may say what the visitor's address is
builder.Services.Configure<ForwardedHeadersOptions>(o => { o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto; o.ForwardLimit = 1; });
builder.WebHost.ConfigureKestrel(o => { o.AddServerHeader = false; o.Limits.MaxRequestBodySize = 30_000_000; });

builder.Services.AddSingleton<Recorder>();
builder.Services.AddSingleton(_ =>
{
    var s = new IpRuleStore(config.GetConnectionString("MonitorDb"), config["Gateway:RuleCacheFile"], config["Gateway:UnlockFile"] ?? @"C:\ProgramData\SchoolERP\ip-unlock.flag");
    s.LoadCache();
    return s;
});
builder.Services.AddSingleton<ApiHealth>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ApiHealth>());
builder.Services.AddHostedService<MonitorWriter>();
builder.Services.AddHostedService<RuleRefresher>();

builder.Services.AddReverseProxy()
    .LoadFromMemory(
        [new RouteConfig { RouteId = "erp", ClusterId = "erp", Match = new RouteMatch { Path = "{**all}" } }],
        [new ClusterConfig
        {
            ClusterId = "erp",
            Destinations = new Dictionary<string, DestinationConfig> { ["api"] = new() { Address = api } },
            HttpRequest = new ForwarderRequestConfig { ActivityTimeout = TimeSpan.FromMinutes(5) },
        }])
    .AddTransforms(t =>
    {
        t.AddOriginalHost(true);
        t.AddXForwarded(ForwardedTransformActions.Set);      // replace, never add to what the visitor sent
        t.AddRequestTransform(x =>
        {
            foreach (var h in new[] { "X-Gateway-Key", "X-Request-Id", "X-Erp-Context" }) x.ProxyRequest.Headers.Remove(h);
            if (x.HttpContext.Items[RequestInfo.Key] is RequestInfo info) x.ProxyRequest.Headers.TryAddWithoutValidation("X-Request-Id", info.RequestId);
            if (sharedKey.Length > 0) x.ProxyRequest.Headers.TryAddWithoutValidation("X-Gateway-Key", sharedKey);
            return ValueTask.CompletedTask;
        });
        t.AddResponseTransform(x =>
        {
            // at sign-in the API tells the gateway whose request it was; this never reaches the browser
            if (x.ProxyResponse is not null && x.ProxyResponse.Headers.TryGetValues("X-Erp-Context", out var v) && x.HttpContext.Items[RequestInfo.Key] is RequestInfo info) Context.Apply(info, v.FirstOrDefault());
            x.HttpContext.Response.Headers.Remove("X-Erp-Context");
            return ValueTask.CompletedTask;
        });
    });

var validation = new TokenValidationParameters
{
    ValidateIssuer = true, ValidIssuer = config["Jwt:Issuer"] ?? "SchoolErp",
    ValidateAudience = true, ValidAudiences = [config["Jwt:Audience"] ?? "SchoolErp.Client", config["Jwt:ConsoleAudience"] ?? "SchoolErp.Console"],
    ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)),
    ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
    ValidateLifetime = true, ClockSkew = TimeSpan.FromMinutes(1),
};
var tokens = new JsonWebTokenHandler { MapInboundClaims = false };
var perMinute = Math.Max(60, config.GetValue("Gateway:RequestsPerMinutePerIp", 3000));
var limiter = PartitionedRateLimiter.Create<string, string>(ip => RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) }));
// details kept of refused requests, per address and minute (the totals count all)
var refused = PartitionedRateLimiter.Create<string, string>(ip => RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1) }));

var app = builder.Build();
app.UseForwardedHeaders();

app.Use(async (http, next) =>
{
    var recorder = http.RequestServices.GetRequiredService<Recorder>();
    var store = http.RequestServices.GetRequiredService<IpRuleStore>();
    var path = http.Request.Path.Value ?? "/";
    var info = new RequestInfo();
    http.Items[RequestInfo.Key] = info;
    var isApi = http.Request.Path.StartsWithSegments("/api");
    var counts = Recorder.Counts(http.Request.Path);
    var started = DateTime.Now;
    var watch = Stopwatch.StartNew();
    var ip = http.Connection.RemoteIpAddress is { } a ? IpText.Plain(a) : null;
    var pendingSchool = "";
    if (counts) recorder.Begin();
    http.Response.OnStarting(() => { http.Response.Headers["X-Request-Id"] = info.RequestId; http.Response.Headers.Remove("Server"); if (http.Request.IsHttps) http.Response.Headers.StrictTransportSecurity = "max-age=31536000"; return Task.CompletedTask; });
    var aborted = false;
    try
    {
        // 1 who is asking (a wrong token is treated as "not signed in" for the IP rules and refused below)
        var bearer = isApi && http.Request.Headers.Authorization.ToString() is { Length: > 7 } h && h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? h[7..].Trim() : null;
        var badToken = false;
        if (bearer is not null)
        {
            var r = await tokens.ValidateTokenAsync(bearer, validation);
            if (r.IsValid)
            {
                string? C(string n) => r.Claims.TryGetValue(n, out var v) ? v?.ToString() : null;
                info.School = (C("school_code") ?? "").ToUpperInvariant();
                info.UserId = int.TryParse(C(ClaimTypes.NameIdentifier), out var id) ? id : null;
                info.UserName = C(ClaimTypes.Name);
                info.Role = C(ClaimTypes.Role);
                info.RoleId = int.TryParse(C("role_id"), out var rid) ? rid : 0;
                if (counts && info.School.Length > 0) { pendingSchool = info.School; recorder.SchoolKnown(pendingSchool); }
            }
            else badToken = true;
        }

        // 2 IP control
        var console = ApiAreas.IsConsole(path);
        var admin = !console && info.School.Length > 0 && (info.Role == "Admin" || ApiAreas.IsAdmin(path, http.Request.Method));
        var d = store.Current.Decide(ip, new IpCaller(info.School, info.RoleId, info.School.Length > 0 ? info.UserId ?? 0 : 0, info.Role == "Admin", admin, console), store.Unlocked);
        if (d.Blocked) { info.Blocked = true; info.Reason = d.Reason; await Refuse(http, isApi, 403, "IP_BLOCKED", $"Access denied. Your IP address {ip} is not authorized. Please contact the school office."); return; }
        if (d.WouldBlock) { info.WouldBlock = true; info.Reason = d.Reason; }

        // 3 too many requests from one address
        if (isApi)
        {
            using var lease = limiter.AttemptAcquire(ip?.ToString() ?? "?");
            if (!lease.IsAcquired) { info.Blocked = true; info.Reason = "Too many requests"; http.Response.Headers.RetryAfter = "60"; await Refuse(http, true, 429, "TOO_MANY", "Too many requests. Please wait a minute."); return; }
        }

        // 4 a token that is wrong or expired (sign-in itself may carry an old one)
        if (badToken && !Context.Anonymous(path)) { info.Reason = "Token wrong or expired"; await Refuse(http, true, 401, "SIGN_IN", "Please sign in again."); return; }

        await next();

        if (!http.Response.HasStarted && http.Response.StatusCode is 502 or 503 or 504)
        {
            info.Reason = "ERP not answering";
            await Refuse(http, isApi, http.Response.StatusCode, "ERP_DOWN", "School ERP is restarting. Please try again in a minute.");
        }
    }
    catch (OperationCanceledException) when (http.RequestAborted.IsCancellationRequested) { aborted = true; }
    finally
    {
        // a refused page (not only an API call) is recorded too, so the address shows in Unauthorized access
        if (!counts && info.Blocked) { recorder.Begin(); counts = true; }
        if (counts)
        {
            var code = http.Response.StatusCode;
            aborted = aborted || http.RequestAborted.IsCancellationRequested;
            var outcome = aborted ? "Cancelled" : info.Blocked ? "Blocked" : code >= 500 ? "ServerError" : code >= 400 ? "ClientError" : "Success";
            var clean = Recorder.CleanPath(path);
            recorder.End(new LogRow(info.RequestId, started, Context.Cut(info.School, 20) ?? "", info.UserId, Context.Cut(info.UserName, 50), Context.Cut(info.Role, 50), Context.Cut(ip?.ToString() ?? "?", 45)!,
                Context.Cut(http.Request.Method, 10)!, clean, Recorder.Route(clean), (short)code, (int)Math.Min(int.MaxValue, watch.ElapsedMilliseconds), outcome, Context.Cut(info.Reason, 60), info.WouldBlock), pendingSchool, !info.Blocked || refused.AttemptAcquire(ip?.ToString() ?? "?").IsAcquired);
        }
    }
});

app.MapReverseProxy();
app.Run();

static async Task Refuse(HttpContext http, bool isApi, int status, string code, string message)
{
    http.Response.Clear();
    http.Response.StatusCode = status;
    http.Response.Headers.CacheControl = "no-store";
    if (isApi) { await http.Response.WriteAsJsonAsync(new { code, message }); return; }
    http.Response.ContentType = "text/html; charset=utf-8";
    await http.Response.WriteAsync($"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>School ERP</title><body style='font-family:system-ui;display:grid;place-items:center;min-height:90vh;text-align:center'><div><h2>{WebUtility.HtmlEncode(message)}</h2>{(status >= 500 ? "<p>This page reloads by itself.</p><meta http-equiv=refresh content=10>" : "")}</div>");
}

namespace SchoolErp.Gateway
{
    public static class Context
    {
        private static readonly string[] Open = ["/api/auth/login", "/api/auth/student-login", "/api/auth/otp", "/api/auth/forgot", "/api/vendor/login", "/api/registration"];
        public static bool Anonymous(string path) => Open.Any(o => path.Equals(o, StringComparison.OrdinalIgnoreCase) || path.StartsWith(o + "/", StringComparison.OrdinalIgnoreCase));
        public static string? Cut(string? s, int n) => s is null || s.Length <= n ? s : s[..n];

        /// <summary>school|userId|userName|role|reason|B(locked) or W(ould block), each URL-encoded.</summary>
        public static void Apply(RequestInfo info, string? header)
        {
            if (header is null) return;
            var p = header.Split('|').Select(Uri.UnescapeDataString).ToArray();
            if (p.Length < 6) return;
            if (info.School.Length == 0) info.School = p[0].ToUpperInvariant();
            info.UserId ??= int.TryParse(p[1], out var id) ? id : null;
            if (p[2].Length > 0) info.UserName ??= p[2];
            if (p[3].Length > 0) info.Role ??= p[3];
            if (p[4].Length > 0) info.Reason ??= p[4];
            if (p[5] == "B") info.Blocked = true;
            if (p[5] == "W") info.WouldBlock = true;
        }
    }

    /// <summary>Reads changed IP rules every 5 seconds.</summary>
    public class RuleRefresher(IpRuleStore store, ILogger<RuleRefresher> log) : BackgroundService
    {
        protected override async Task ExecuteAsync(CancellationToken stop)
        {
            var lastUnlocked = false; string? lastError = null;
            while (!stop.IsCancellationRequested)
            {
                await store.GetAsync(TimeSpan.FromSeconds(4));
                if (store.LastError != lastError) { lastError = store.LastError; if (lastError is not null) log.LogWarning("IP rules not refreshed, the last ones stay in force: {Message}", lastError); }
                if (store.Unlocked != lastUnlocked) { lastUnlocked = store.Unlocked; if (lastUnlocked) log.LogWarning("EMERGENCY UNLOCK: the admin and console address checks are off until the unlock file is deleted"); }
                try { await Task.Delay(5000, stop); } catch (OperationCanceledException) { return; }
            }
        }
    }
}
