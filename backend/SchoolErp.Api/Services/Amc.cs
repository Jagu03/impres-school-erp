using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

/*
 * AMC (Annual Maintenance Contract) access control — everything is decided here, on the server.
 *
 *  - The vendor issues a licence for a school with its PRIVATE key (kept only by the vendor):
 *        SchoolErp.Api.exe amc issue --school SCH00001 --purchase 2026-11-20 --expiry 2027-11-20 --key vendor-amc-private.pem
 *    The licence (school code, dates, licence no.) is signed with ECDSA P-256 and stored in Central.SchoolAmc.
 *  - The API verifies the licence with the PUBLIC key compiled in below, so editing the dates in the database or in
 *    appsettings cannot extend access. The browser only receives the outcome (a message and the expiry date).
 *  - Status: more than 30 days left = Active; 30..8 = Reminder; 7..0 = Warning; after the expiry date = Expired
 *    (every API call is refused with code AMC_EXPIRED, sign-in too). No licence / a licence that does not verify /
 *    a server clock moved back by days = blocked as well.
 */
public enum AmcLevel { Active, Reminder, Warning, Expired, Missing, Invalid }

public record AmcStatus(AmcLevel Level, DateOnly? ExpiryDate, int? DaysLeft, string? Message)
{
    public bool Blocked => Level is AmcLevel.Expired or AmcLevel.Missing or AmcLevel.Invalid;

    /// <summary>The body sent when access is refused (the only AMC detail a client ever sees).</summary>
    public object Denied() => new
    {
        code = "AMC_EXPIRED",
        message = Message,
        expiryDate = ExpiryDate?.ToString("yyyy-MM-dd"),
    };
}

/// <summary>The signed content of a licence.</summary>
public record AmcPayload(string SchoolCode, string LicenceNo, DateOnly PurchaseDate, DateOnly StartDate, DateOnly ExpiryDate, long IssuedAt);

public static class AmcLicence
{
    /// <summary>
    /// The vendor's PUBLIC key. Replace it (and rebuild) only together with a new key pair from "amc keygen";
    /// licences signed with the old private key then stop verifying.
    /// </summary>
    public const string PublicKeyPem = """
        -----BEGIN PUBLIC KEY-----
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEjHILPKk0TExiaCVyIbPnwoAajg9J
        Mm7HHAg3sBUYp2ROcFmsq0hPnwJJCMiL6cX9iChg3E3uUxOqDcGw4W0UNg==
        -----END PUBLIC KEY-----
        """;

    private const string Prefix = "AMC1.";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    private static byte[] UnB64(string s)
    {
        s = s.Replace('-', '+').Replace('_', '/');
        return Convert.FromBase64String(s.PadRight(s.Length + (4 - s.Length % 4) % 4, '='));
    }

    public static string Sign(AmcPayload payload, ECDsa privateKey)
    {
        var body = Prefix + B64(JsonSerializer.SerializeToUtf8Bytes(payload, Json));
        var sig = privateKey.SignData(Encoding.ASCII.GetBytes(body), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        return body + "." + B64(sig);
    }

    /// <summary>The payload when the signature is valid; null for anything else.</summary>
    public static AmcPayload? Verify(string? token, string publicKeyPem = PublicKeyPem)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(token) || !token.StartsWith(Prefix, StringComparison.Ordinal)) return null;
            var dot = token.LastIndexOf('.');
            if (dot <= Prefix.Length) return null;
            var body = token[..dot];
            using var key = ECDsa.Create();
            key.ImportFromPem(publicKeyPem);
            if (!key.VerifyData(Encoding.ASCII.GetBytes(body), UnB64(token[(dot + 1)..]), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation))
                return null;
            return JsonSerializer.Deserialize<AmcPayload>(UnB64(body[Prefix.Length..]), Json);
        }
        catch (Exception ex) when (ex is FormatException or CryptographicException or JsonException or ArgumentException)
        {
            return null;
        }
    }
}

/// <summary>Works out a school's AMC status (cached briefly; an expired school is re-checked every minute).</summary>
public class AmcService(CentralDb central, IMemoryCache cache, ILogger<AmcService> log)
{
    public const int ReminderDays = 30;
    public const int WarningDays = 7;

    internal static string D(DateOnly d) => d.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);

    public async Task<AmcStatus> StatusAsync(SchoolInfo school)
        => (await cache.GetOrCreateAsync($"amc:{school.SchoolCode}", async e =>
        {
            var s = await ComputeAsync(school);
            e.AbsoluteExpirationRelativeToNow = s.Blocked ? TimeSpan.FromMinutes(1) : TimeSpan.FromMinutes(10);
            return s;
        }))!;

    public void Forget(string schoolCode) => cache.Remove($"amc:{schoolCode}");

    private async Task<AmcStatus> ComputeAsync(SchoolInfo school)
    {
        var row = await central.FetchOneAsync("Central.FetchSchoolAmc", new { school.SchoolCode });
        if (row is null)
            return new(AmcLevel.Missing, null, null,
                "Your school's AMC is not active. Please contact the administrator to activate your AMC.");

        var p = AmcLicence.Verify(row["LicenceToken"] as string);
        if (p is null || !string.Equals(p.SchoolCode, school.SchoolCode, StringComparison.OrdinalIgnoreCase))
        {
            log.LogWarning("AMC licence for {School} did not verify (licence {No}).", school.SchoolCode, row["LicenceNo"]);
            return Invalid();
        }

        // a server clock set back by more than two days (to stretch the AMC) is not accepted
        var now = DateTime.UtcNow;
        if (row["LastCheckedUtc"] is DateTime last && last > now.AddDays(2))
        {
            log.LogWarning("AMC check for {School}: server clock {Now:u} is behind the last check {Last:u}.", school.SchoolCode, now, last);
            return Invalid();
        }
        var clock = new DynamicParameters(new { SchoolAmcId = row["SchoolAmcId"], NowUtc = now });
        await central.MergeAsync("Central.MergeSchoolAmcClock", clock);

        var today = DateOnly.FromDateTime(DateTime.Now);
        var left = p.ExpiryDate.DayNumber - today.DayNumber;
        var ends = D(p.ExpiryDate);
        if (left < 0)
            return new(AmcLevel.Expired, p.ExpiryDate, left,
                $"Your AMC has expired on {ends}. Please contact the administrator to renew your AMC.");
        if (left <= WarningDays)
            return new(AmcLevel.Warning, p.ExpiryDate, left, left == 0
                ? $"AMC renewal warning: your AMC expires today ({ends}). Access will stop from tomorrow. Please renew it now."
                : $"AMC renewal warning: your AMC expires on {ends} — only {left} day{(left == 1 ? "" : "s")} left. Access will stop after that date. Please renew it now.");
        if (left <= ReminderDays)
            return new(AmcLevel.Reminder, p.ExpiryDate, left,
                $"AMC renewal reminder: your AMC expires on {ends} ({left} days left). Please renew it to keep using the application without interruption.");
        return new(AmcLevel.Active, p.ExpiryDate, left, null);
    }

    private static AmcStatus Invalid() => new(AmcLevel.Invalid, null, null,
        "The AMC licence of your school could not be verified. Please contact the administrator.");
}

/// <summary>
/// Refuses every API call of a school whose AMC is expired / missing / not valid (403, code AMC_EXPIRED).
/// Runs after <see cref="TenantMiddleware"/>; sign-in endpoints do the same check themselves.
/// </summary>
public class AmcMiddleware(RequestDelegate next)
{
    private static readonly string[] Open = ["/api/amc/", "/api/auth/", "/api/registration"];

    public async Task InvokeAsync(HttpContext http, TenantContext tenant, AmcService amc)
    {
        var path = http.Request.Path.Value ?? "";
        if (tenant.School is { } school && path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
            && !Open.Any(o => path.StartsWith(o, StringComparison.OrdinalIgnoreCase)))
        {
            var status = await amc.StatusAsync(school);
            if (status.Blocked)
            {
                http.Response.StatusCode = StatusCodes.Status403Forbidden;
                await http.Response.WriteAsJsonAsync(status.Denied());
                return;
            }
        }
        await next(http);
    }
}

/// <summary>
/// Vendor-only command line (never exposed over HTTP):
///   SchoolErp.Api.exe amc keygen  --out vendor-amc-private.pem
///   SchoolErp.Api.exe amc issue   --school SCH00001 --purchase 2026-11-20 [--start 2026-11-20] --expiry 2027-11-20 --key vendor-amc-private.pem
///                                 [--licence AMC-2026-0001] [--invoice INV-101] [--amount 15000] [--paid-on 2026-11-20] [--remarks "..."]
///   SchoolErp.Api.exe amc pending --school SCH00001 --purchase 2026-11-20 --start 2027-11-21 --expiry 2028-11-20 [--invoice ...] [--amount ...]
///   SchoolErp.Api.exe amc status  --school SCH00001
/// "issue" means the payment is cleared: it signs the licence and makes it the current AMC. "pending" only records a
/// renewal whose payment is not yet cleared (no effect on access). The central database comes from ConnectionStrings:CentralDb.
/// </summary>
public static class AmcCli
{
    public static async Task<int> RunAsync(string[] args, IConfiguration config)
    {
        var cmd = args.Length > 1 ? args[1].ToLowerInvariant() : "";
        var o = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 2; i < args.Length; i++)
            if (args[i].StartsWith("--")) o[args[i][2..]] = i + 1 < args.Length && !args[i + 1].StartsWith("--") ? args[++i] : "true";
        string Need(string k) => o.TryGetValue(k, out var v) && !string.IsNullOrWhiteSpace(v) ? v : throw new ArgumentException($"--{k} is required.");
        DateOnly Date(string k) => DateOnly.ParseExact(Need(k), "yyyy-MM-dd", CultureInfo.InvariantCulture);
        string? Opt(string k) => o.TryGetValue(k, out var v) ? v : null;

        try
        {
            switch (cmd)
            {
                case "keygen":
                {
                    var file = Need("out");
                    if (File.Exists(file)) throw new ArgumentException($"{file} already exists; it would replace the key that signed the current licences.");
                    using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
                    await File.WriteAllTextAsync(file, key.ExportPkcs8PrivateKeyPem());
                    Console.WriteLine($"Private key written to {file}. Keep it with the vendor only (never on a school server).");
                    Console.WriteLine("Put this public key in Services/Amc.cs (AmcLicence.PublicKeyPem) and rebuild:");
                    Console.WriteLine(key.ExportSubjectPublicKeyInfoPem());
                    return 0;
                }
                case "issue":
                case "pending":
                {
                    var school = Need("school").ToUpperInvariant();
                    var purchase = Date("purchase");
                    var start = o.ContainsKey("start") ? Date("start") : purchase;
                    var expiry = Date("expiry");
                    var no = Opt("licence") ?? $"AMC-{school}-{start:yyyyMMdd}-{DateTime.UtcNow:HHmmss}";
                    string? token = null;
                    if (cmd == "issue")
                    {
                        using var key = ECDsa.Create();
                        key.ImportFromPem(await File.ReadAllTextAsync(Need("key")));
                        token = AmcLicence.Sign(new AmcPayload(school, no, purchase, start, expiry, DateTimeOffset.UtcNow.ToUnixTimeSeconds()), key);
                        if (AmcLicence.Verify(token) is null)
                            throw new InvalidOperationException("The licence does not verify with the public key built into this program. Is it the right private key?");
                    }
                    var central = new CentralDb(config.GetConnectionString("CentralDb")!);
                    var p = new DynamicParameters(new
                    {
                        SchoolCode = school, LicenceNo = no,
                        PurchaseDate = purchase.ToDateTime(TimeOnly.MinValue), AmcStartDate = start.ToDateTime(TimeOnly.MinValue), AmcExpiryDate = expiry.ToDateTime(TimeOnly.MinValue),
                        PaymentStatus = cmd == "issue" ? "Paid" : "Pending",
                        PaidOn = o.ContainsKey("paid-on") ? Date("paid-on").ToDateTime(TimeOnly.MinValue) : (DateTime?)null,
                        InvoiceNo = Opt("invoice"), Amount = Opt("amount") is { } a ? decimal.Parse(a, CultureInfo.InvariantCulture) : (decimal?)null,
                        Remarks = Opt("remarks"), LicenceToken = token, CreatedBy = Environment.UserName,
                    });
                    var r = await central.MergeAsync("Central.MergeSchoolAmc", p);
                    Console.WriteLine(r.Message);
                    if (r.Ok && cmd == "issue") Console.WriteLine($"Licence {no}. Running servers pick it up within 10 minutes (an expired school within a minute).");
                    return r.Ok ? 0 : 1;
                }
                case "admin-add":       // Super Admin for the AMC console: --user --name --password (also resets a password)
                {
                    var pw = Need("password");
                    if (pw.Length < 10 || !pw.Any(char.IsLetter) || !pw.Any(char.IsDigit))
                        throw new ArgumentException("Password: at least 10 characters with letters and digits.");
                    var central = new CentralDb(config.GetConnectionString("CentralDb")!);
                    var r = await central.MergeAsync("Central.MergeSuperAdmin", new DynamicParameters(new
                    {
                        UserName = Need("user"), DisplayName = Opt("name"), PasswordHash = PasswordHasher.Hash(pw), IsActive = Opt("inactive") is null,
                    }));
                    Console.WriteLine(r.Message);
                    return r.Ok ? 0 : 1;
                }
                case "status":
                {
                    var central = new CentralDb(config.GetConnectionString("CentralDb")!);
                    var rows = await central.FetchAsync("Central.FetchSchoolAmc", new { SchoolCode = Need("school"), History = true });
                    if (rows.Count == 0) { Console.WriteLine("No AMC recorded for this school."); return 0; }
                    static string Dt(object? v) => v switch { DateOnly d => AmcService.D(d), DateTime t => AmcService.D(DateOnly.FromDateTime(t)), _ => "-" };
                    foreach (var r in rows)
                    {
                        var ok = AmcLicence.Verify(r["LicenceToken"] as string) is not null;
                        Console.WriteLine($"{((bool)r["IsCurrent"]! ? "* " : "  ")}{r["LicenceNo"],-36} {r["PaymentStatus"],-8} {Dt(r["AmcStartDate"])} - {Dt(r["AmcExpiryDate"])}  licence {(r["LicenceToken"] is null ? "none" : ok ? "valid" : "NOT VALID")}");
                    }
                    return 0;
                }
                default:
                    Console.WriteLine("Usage: SchoolErp.Api.exe amc keygen|issue|pending|status [options]. See Services/Amc.cs or DEPLOY.md.");
                    return 2;
            }
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException or IOException or InvalidOperationException or CryptographicException)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
