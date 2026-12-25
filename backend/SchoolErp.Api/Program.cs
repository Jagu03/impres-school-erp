using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.IdentityModel.Tokens;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

// Vendor-only AMC tool: "SchoolErp.Api.exe amc ..." runs a command and exits (no web server). See Services/Amc.cs.
var amcCli = args.Length > 0 && args[0].Equals("amc", StringComparison.OrdinalIgnoreCase);
var builder = WebApplication.CreateBuilder(amcCli ? [] : args);
var config = builder.Configuration;
// e-mail account (Gmail app password) for a development PC, kept out of the shared settings: appsettings.Email.local.json
builder.Configuration.AddJsonFile("appsettings.Email.local.json", optional: true, reloadOnChange: true);
// Claude API key for Ask AI on a development PC, kept out of the shared settings: appsettings.Assistant.local.json
builder.Configuration.AddJsonFile("appsettings.Assistant.local.json", optional: true, reloadOnChange: true);
// payment gateway keys for online fee payment (Razorpay), kept out of the shared settings: appsettings.Payments.local.json
builder.Configuration.AddJsonFile("appsettings.Payments.local.json", optional: true, reloadOnChange: true);
// where the Firebase key file is, for notices on phones: appsettings.Push.local.json
builder.Configuration.AddJsonFile("appsettings.Push.local.json", optional: true, reloadOnChange: true);
builder.Configuration.AddEnvironmentVariables();
if (amcCli) return await AmcCli.RunAsync(args, config);
// on the server itself: lost phone and no recovery code ("SchoolErp.Api.exe otp-reset SCH00001 admin")
if (args.Length > 0 && args[0].Equals("otp-reset", StringComparison.OrdinalIgnoreCase)) return await OtpService.ResetCliAsync(args, config);

// On the school server the API runs as a Windows service ("SchoolERP", see deploy\Install-Server.ps1).
builder.Host.UseWindowsService(o => o.ServiceName = "SchoolERP");
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);

// Outside Development, refuse to start with the sample signing key: anyone who knows it could forge a login.
if (!builder.Environment.IsDevelopment())
{
    var key = config["Jwt:Key"] ?? "";
    if (key.Length < 32 || key.StartsWith("CHANGE-THIS", StringComparison.OrdinalIgnoreCase))
        throw new InvalidOperationException(
            "Jwt:Key is missing or is the development sample. Set a long random key in appsettings.Production.json " +
            "(deploy\\Install-Server.ps1 creates one).");
}

// Behind Cloudflare Tunnel / IIS every request arrives from 127.0.0.1: take the real client IP (used by the login
// rate limit and the login log) from the proxy's X-Forwarded-For header. Only local proxies are trusted.
builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedFor
                         | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto;
});

// ---- Data: stored procedures through Dapper. Central DB + the signed-in user's school DB ----
builder.Services.AddMemoryCache();
builder.Services.AddSingleton(new CentralDb(config.GetConnectionString("CentralDb")!));
builder.Services.AddSingleton(new MonitorDb(config.GetConnectionString("MonitorDb") ?? ""));
builder.Services.AddSingleton(_ =>
{
    var s = new SchoolErp.Shared.IpRuleStore(config.GetConnectionString("MonitorDb"), null, config["Gateway:UnlockFile"] ?? @"C:\ProgramData\SchoolERP\ip-unlock.flag");
    return s;
});
builder.Services.AddScoped<TenantContext>();
builder.Services.AddSingleton<SessionGuard>();
builder.Services.AddScoped<SchoolDirectory>();
builder.Services.AddScoped<SchoolProvisioningService>();
builder.Services.AddScoped<RightsService>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddSingleton<OtpService>();
builder.Services.AddSingleton<PhoneSignIn>();             // phones that stay signed in
builder.Services.AddSingleton<SignInLimits>();
builder.Services.AddSingleton<PushSender>();
builder.Services.AddHostedService<NoticeWorker>();        // notices to parents, every minute
builder.Services.AddSingleton<EmailSender>();
builder.Services.AddSingleton<PasswordResetService>();
builder.Services.AddSingleton<SchoolErp.Api.Services.Assistant.AssistantService>();   // Ask AI
builder.Services.AddSingleton<PhotoStore>();
builder.Services.AddSingleton<AmcService>();
builder.Services.AddSingleton<PaymentGateway>();          // online fee payment (My Fees)
builder.Services.AddScoped(sp =>
{
    var tenant = sp.GetRequiredService<TenantContext>();
    if (tenant.ConnectionString is null)
        throw new InvalidOperationException("No school selected for this request (user is not signed in).");
    return new SchoolDb(tenant.ConnectionString);
});

// ---- Auth ----
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = config["Jwt:Issuer"],
            ValidateAudience = true,
            ValidAudience = config["Jwt:Audience"],
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = TokenService.SigningKey(config),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromMinutes(1),
            NameClaimType = System.Security.Claims.ClaimTypes.Name,
            RoleClaimType = System.Security.Claims.ClaimTypes.Role,
        };
    })
    // Super Admin (vendor AMC console) tokens: another audience, so school screens never accept them and vice versa
    .AddJwtBearer(SchoolErp.Api.Controllers.VendorAuth.Scheme, o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true, ValidIssuer = config["Jwt:Issuer"],
            ValidateAudience = true, ValidAudience = SchoolErp.Api.Controllers.VendorAuth.Audience(config),
            ValidateIssuerSigningKey = true, IssuerSigningKey = TokenService.SigningKey(config),
            ValidateLifetime = true, ClockSkew = TimeSpan.FromMinutes(1),
            NameClaimType = System.Security.Claims.ClaimTypes.Name, RoleClaimType = System.Security.Claims.ClaimTypes.Role,
        };
    });
builder.Services.AddAuthorization();

// Slow down password guessing on login and registration.
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
    // Signing in: many parents share one address (school Wi-Fi, mobile network), so the address gets room for them all.
    // Guessing is stopped by the wrong tries per login, per roll number and per address (AccessAttempt, SignInLimits).
    o.AddPolicy("signin", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1) }));
    // a signed-in phone renewing its pass: nothing to guess here, the pass is signed
    o.AddPolicy("renew", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 600, Window = TimeSpan.FromMinutes(1) }));
});

builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(config.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
    .AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddControllers()
    .AddJsonOptions(o =>
    {
        o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
        // procedure rows are dictionaries keyed by column name: AcadYearId -> acadYearId
        o.JsonSerializerOptions.DictionaryKeyPolicy = JsonNamingPolicy.CamelCase;
    });

var app = builder.Build();

// ---- Startup: run the central scripts, then every school's table/procedure scripts and screen catalog ----
// A busy or just-started SQL Server can be slow to accept the first logins, so retry a few times before giving up.
// Tenancy:SyncAtStart = false skips this (a test copy of the API must not change the school databases).
for (var attempt = 1; config.GetValue("Tenancy:SyncAtStart", true); attempt++)
{
    try
    {
        using var scope = app.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<SchoolProvisioningService>().SyncAllAsync(CancellationToken.None);
        break;
    }
    catch (Exception ex) when (attempt < 5 && ex is Microsoft.Data.SqlClient.SqlException or InvalidOperationException { InnerException: Microsoft.Data.SqlClient.SqlException })
    {
        app.Logger.LogWarning("Database not ready ({Message}). Retrying in 10 seconds (attempt {Attempt} of 5)…", ex.Message, attempt);
        Microsoft.Data.SqlClient.SqlConnection.ClearAllPools();
        await Task.Delay(TimeSpan.FromSeconds(10));
    }
}

app.UseForwardedHeaders();
app.UseMiddleware<GatewayKeyMiddleware>();   // when Gateway:SharedKey is set, only the gateway may call

// Basic browser protections for every response.
app.Use(async (http, next) =>
{
    var h = http.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "SAMEORIGIN";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    // only this site (no other site or embedded frame) may ask for the location (driver's My Trip, staff QR attendance)
    // and the camera (Scan Attendance QR reads the gate QR in the page); the microphone stays off
    h["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=(self)";
    await next();
});

app.UseExceptionHandler(e => e.Run(async http =>
{
    var ex = http.Features.Get<IExceptionHandlerFeature>()?.Error;
    var requestId = http.Request.Headers["X-Request-Id"].ToString();
    app.Logger.LogError(ex, "Unhandled error (request {RequestId})", requestId);
    http.Response.StatusCode = StatusCodes.Status500InternalServerError;
    await http.Response.WriteAsJsonAsync(new
    {
        message = app.Environment.IsDevelopment() ? ex?.Message : "Something went wrong. Please try again." + (requestId.Length == 32 ? $" (Ref {requestId[..8]})" : ""),
    });
}));

app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseMiddleware<TenantMiddleware>();
app.UseMiddleware<SessionMiddleware>();  // sign-ins ended by a password reset / role change; forced password change
app.UseMiddleware<AmcMiddleware>();      // AMC expired / missing: every API call is refused (server-side only)
app.UseAuthorization();
app.MapControllers();

// In production the built React app is served from wwwroot (see DEPLOY.md). The hashed files under /assets never
// change, so browsers keep them a year; index.html is always re-checked so a new version shows at once.
var staticFiles = new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        ctx.Context.Response.Headers.CacheControl = path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase)
            ? "public, max-age=31536000, immutable"
            : "no-cache";
    },
};
// Vendor AMC console page: only on the vendor's console server (Vendor:ConsoleEnabled) and only when built with
// `npm run build:console`; elsewhere /amc-console is simply not there.
app.MapGet("/amc-console", (IWebHostEnvironment env) =>
{
    var file = Path.Combine(env.WebRootPath ?? "", "amc-console.html");
    return config.GetValue("Vendor:ConsoleEnabled", false) && File.Exists(file)
        ? Results.File(file, "text/html")
        : Results.NotFound();
});
app.MapGet("/amc-console.html", () => Results.Redirect("/amc-console"));
app.UseDefaultFiles();
app.UseStaticFiles(staticFiles);
// an unknown API address is an error, never the web page
app.MapFallback("/api/{**rest}", () => Results.Json(new { message = "This is not available on this server." }, statusCode: StatusCodes.Status404NotFound));
app.MapFallbackToFile("index.html", staticFiles);

app.Run();
return 0;
