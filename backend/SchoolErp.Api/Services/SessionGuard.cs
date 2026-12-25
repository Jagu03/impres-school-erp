using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

public static class PasswordRules
{
    public static string? Check(string? p)
        => p is null || p.Length < 8 || p.Length > 100 || !p.Any(char.IsLetter) || !p.Any(char.IsDigit)
            ? "Password: at least 8 characters with a letter and a digit." : null;

    /// <summary>A readable random password without look-alike characters (0/O, 1/l/I).</summary>
    public static string Generate()
    {
        const string letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ", digits = "23456789", all = letters + digits;
        while (true)
        {
            var s = System.Security.Cryptography.RandomNumberGenerator.GetString(all, 12);
            if (Check(s) is null) return s;
        }
    }
}

/// <summary>Is this sign-in still valid? Cached for 20 seconds per login; Forget() makes a change count at once.</summary>
public class SessionGuard(IMemoryCache cache)
{
    public record State(bool IsActive, bool MustChangePassword, long MinLoginId, bool MustSetupOtp);

    private static string Key(string school, short userId) => $"session:{school.ToUpperInvariant()}:{userId}";

    public async Task<State?> GetAsync(string school, short userId, SchoolDb db)
        => await cache.GetOrCreateAsync(Key(school, userId), async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(20);
            return await db.FetchOneAsync<State>("HR.FetchSessionState2", new { UserId = userId });
        });

    public void Forget(string school, short userId) => cache.Remove(Key(school, userId));

    private static string DeviceKey(string school, long id) => $"device:{school.ToUpperInvariant()}:{id}";

    /// <summary>Is this phone still signed in? Also notes that its newest pass arrived.</summary>
    public async Task<bool> DeviceOpenAsync(string school, long deviceId, int gen, SchoolDb db)
    {
        var d = await cache.GetOrCreateAsync(DeviceKey(school, deviceId), async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(20);
            var row = await db.FetchOneAsync<PhoneDevice>("HR.FetchDevice", new { DeviceId = deviceId });
            if (row is { IsOpen: true, Confirmed: false } && row.Gen == gen)
                await db.MergeAsync("HR.MergeDeviceConfirm", new Dapper.DynamicParameters(new { DeviceId = deviceId, Gen = gen }));
            return row;
        });
        return d is { IsOpen: true, IsExpired: false };
    }

    public void ForgetDevice(string school, long deviceId) => cache.Remove(DeviceKey(school, deviceId));
}

/// <summary>
/// Refuses a sign-in that was ended (password reset, role change, login made inactive), and everything except changing the
/// password while a new one must be chosen. Runs after <see cref="TenantMiddleware"/>.
/// </summary>
public class SessionMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext http, SessionGuard guard, TenantContext tenant)
    {
        if (tenant.School is { } school && tenant.ConnectionString is { } cs)
        {
            var s = await guard.GetAsync(school.SchoolCode, http.User.UserId(), new SchoolDb(cs));
            var phoneOpen = http.User.DeviceId() is not { } device
                || await guard.DeviceOpenAsync(school.SchoolCode, device, int.TryParse(http.User.FindFirst(ErpClaims.DeviceGen)?.Value, out var g) ? g : 0, new SchoolDb(cs));
            if (s is null || !s.IsActive || http.User.LoginId() <= s.MinLoginId || !phoneOpen)
            {
                http.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await http.Response.WriteAsJsonAsync(new { message = "You were signed out. Please sign in again." });
                return;
            }
            var path = http.Request.Path;
            if (s.MustChangePassword && path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/auth"))
            {
                http.Response.StatusCode = StatusCodes.Status403Forbidden;
                await http.Response.WriteAsJsonAsync(new { code = "PASSWORD_CHANGE", message = "Choose a new password first." });
                return;
            }
            if (s.MustSetupOtp && path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/auth") && !path.StartsWithSegments("/api/otp"))
            {
                http.Response.StatusCode = StatusCodes.Status403Forbidden;
                await http.Response.WriteAsJsonAsync(new { code = "OTP_SETUP", message = "Set up the one-time code (OTP) first." });
                return;
            }
        }
        await next(http);
    }
}
