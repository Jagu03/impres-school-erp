using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using Dapper;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Controllers;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

/// <summary>One phone, as returned by HR.FetchDevice.</summary>
public record PhoneDevice(long DeviceId, short UserId, string UserName, long LoginId, byte[] Seed, int Gen, bool Confirmed,
    DateTime ExpiresDateTime, bool IsExpired, bool IsOpen);

/// <summary>
/// Phones that stay signed in (45_PhoneSignIn.sql). Two cookies that the page's own scripts cannot read:
///   erp.phone  the pass "school.device.generation.signature": changes at every renewal, ends with the sign-in
///   erp.known  a random mark of this phone, so that a parent is asked for the office code only once per phone
/// </summary>
public class PhoneSignIn(IConfiguration config)
{
    private const string PassCookie = "erp.phone", KnownCookie = "erp.known", CookiePath = "/api/auth";
    private readonly byte[] _key = HKDF.DeriveKey(HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(config["Jwt:Key"]!), 32, null, "school-erp-phone"u8.ToArray());

    public record Pass(string School, long Device, int Gen, byte[] Signature);

    /// <summary>Only phones and tablets stay signed in; computers keep the normal sign-in.</summary>
    public bool IsPhone(HttpRequest req)
    {
        var ua = req.Headers.UserAgent.ToString();
        return ua.Contains("Android", StringComparison.OrdinalIgnoreCase) || ua.Contains("iPhone", StringComparison.Ordinal)
            || ua.Contains("iPad", StringComparison.Ordinal) || ua.Contains("Mobile", StringComparison.Ordinal);
    }

    private static string DeviceName(HttpRequest req)
    {
        var ua = req.Headers.UserAgent.ToString();
        bool Has(string s) => ua.Contains(s, StringComparison.OrdinalIgnoreCase);
        var kind = Has("iPhone") ? "iPhone" : Has("iPad") ? "iPad" : Has("Android") ? (Has("Mobile") ? "Android phone" : "Android tablet") : "Phone";
        var browser = Has("SamsungBrowser") ? "Samsung Internet" : Has("EdgA") || Has("EdgiOS") ? "Edge" : Has("OPR/") ? "Opera" : Has("Firefox") || Has("FxiOS") ? "Firefox"
            : Has("Chrome") || Has("CriOS") ? "Chrome" : Has("Safari") ? "Safari" : null;
        return browser is null ? kind : $"{kind}, {browser}";
    }

    private byte[] Mac(string text) => HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes(text));
    private byte[] Sign(string school, long device, int gen, byte[] seed) => Mac($"pass|{school.ToUpperInvariant()}|{device}|{gen}|{Convert.ToHexString(seed)}");

    private static CookieOptions Options(HttpContext http, TimeSpan age)
        => new() { HttpOnly = true, Secure = http.Request.IsHttps, SameSite = SameSiteMode.Strict, Path = CookiePath, MaxAge = age, IsEssential = true };

    // ---------------------------------------------------------------- the pass
    public Pass? Read(HttpContext http)
    {
        var p = (http.Request.Cookies[PassCookie] ?? "").Split('.');
        if (p.Length != 4 || p[0].Length > 20 || p[3].Length > 100 || !long.TryParse(p[1], out var device) || !int.TryParse(p[2], out var gen)) return null;
        try { return new(p[0], device, gen, Base64Url.DecodeFromChars(p[3])); } catch (FormatException) { return null; }
    }

    public bool Genuine(Pass pass, string school, byte[] seed) => CryptographicOperations.FixedTimeEquals(pass.Signature, Sign(school, pass.Device, pass.Gen, seed));

    public void Give(HttpContext http, string school, long device, int gen, byte[] seed, DateTime expires)
    {
        var left = expires - DateTime.Now;
        http.Response.Cookies.Append(PassCookie, $"{school}.{device}.{gen}.{Base64Url.EncodeToString(Sign(school, device, gen, seed))}", Options(http, left > TimeSpan.Zero ? left : TimeSpan.Zero));
    }

    public void Clear(HttpContext http) => http.Response.Cookies.Delete(PassCookie, Options(http, TimeSpan.Zero));

    /// <summary>This phone stays signed in from now on. Null = could not be saved; the sign-in then is a normal one.</summary>
    public async Task<(long Id, int Gen)?> StartAsync(SchoolDb db, HttpContext http, SchoolInfo school, short userId, long loginId)
    {
        var mark = http.Request.Cookies[KnownCookie] is { Length: 43 } m ? m : Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        var seed = RandomNumberGenerator.GetBytes(16);
        var days = Math.Clamp(config.GetValue("Hosting:PhoneSignInDays", 30), 1, 365);
        var p = new DynamicParameters(new { UserId = userId, LoginId = loginId, DeviceName = DeviceName(http.Request), PhoneHash = PhoneHash(school, mark), Seed = seed, Days = days, IpAddress = AccessAttempt.Ip(http) });
        p.Add("DeviceId", dbType: System.Data.DbType.Int64, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("HR.MergeDevice", p);
        if (!r.Ok) return null;
        var id = r.Get<long>("DeviceId");
        Give(http, school.SchoolCode, id, 1, seed, DateTime.Now.AddDays(days));
        http.Response.Cookies.Append(KnownCookie, mark, Options(http, TimeSpan.FromDays(365)));
        return (id, 1);
    }

    // ---------------------------------------------------------------- a phone the student used before, and the office code
    private byte[] PhoneHash(SchoolInfo school, string mark) => Mac($"known|{school.SchoolCode.ToUpperInvariant()}|{mark}");

    public async Task<bool> KnownAsync(SchoolDb db, HttpContext http, SchoolInfo school, short userId)
        => http.Request.Cookies[KnownCookie] is { Length: 43 } mark
           && (await db.FetchOneAsync("HR.FetchKnownPhone", new { UserId = userId, PhoneHash = PhoneHash(school, mark) }))?["Known"] is true;

    public const int CodeDays = 7;
    public static string NewCode() => RandomNumberGenerator.GetInt32(1_000_000).ToString("D6");
    public byte[] CodeHash(string schoolCode, int studentId, string code) => Mac($"code|{schoolCode.ToUpperInvariant()}|{studentId}|{code}");

    public Task<MergeResult> UseCodeAsync(SchoolDb db, SchoolInfo school, int studentId, string code)
        => db.MergeAsync("HR.MergeStudentPhoneCodeUse", new DynamicParameters(new { StudentId = studentId, CodeHash = CodeHash(school.SchoolCode, studentId, new string([.. code.Where(char.IsAsciiDigit)])) }));
}

/// <summary>Wrong sign-ins counted for 15 minutes from the first one (in memory; the lock of one login is in HR.AccessLog).</summary>
public class SignInLimits(IMemoryCache cache)
{
    private sealed class Counter { public int N; }

    public bool Reached(string key, int max) => cache.TryGetValue("wrong|" + key, out Counter? c) && Volatile.Read(ref c!.N) >= max;

    public void Wrong(string key)
    {
        var c = cache.GetOrCreate("wrong|" + key, e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(15); return new Counter(); })!;
        Interlocked.Increment(ref c.N);
    }
}
