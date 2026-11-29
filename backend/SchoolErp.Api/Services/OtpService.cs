using System.Buffers.Binary;
using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.IdentityModel.Tokens;
using Dapper;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

/// <summary>One-time codes of an authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds), the stored secret and the sign-in ticket.</summary>
public class OtpService(IConfiguration config)
{
    private const string Base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private const string TicketAudience = "SchoolErp.Otp";
    private readonly byte[] _key = HKDF.DeriveKey(HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(config["Otp:Key"] is { Length: > 0 } k ? k : config["Jwt:Key"]!), 32, null, "school-erp-otp"u8.ToArray());

    // ---------------------------------------------------------------- secret
    public static byte[] NewSecret() => RandomNumberGenerator.GetBytes(20);

    public static string ToBase32(byte[] data)
    {
        var sb = new StringBuilder(); int buffer = 0, bits = 0;
        foreach (var b in data)
        {
            buffer = (buffer << 8) | b; bits += 8;
            while (bits >= 5) { sb.Append(Base32[(buffer >> (bits - 5)) & 31]); bits -= 5; }
            buffer &= (1 << bits) - 1;
        }
        if (bits > 0) sb.Append(Base32[(buffer << (5 - bits)) & 31]);
        return sb.ToString();
    }

    /// <summary>AES-GCM; bound to the school and the user, so a row copied to another login does not open.</summary>
    public byte[] Encrypt(byte[] secret, string school, short userId)
    {
        var nonce = RandomNumberGenerator.GetBytes(12); var cipher = new byte[secret.Length]; var tag = new byte[16];
        using var gcm = new AesGcm(_key, 16);
        gcm.Encrypt(nonce, secret, cipher, tag, Aad(school, userId));
        return [.. nonce, .. tag, .. cipher];
    }

    public byte[] Decrypt(byte[] stored, string school, short userId)
    {
        var plain = new byte[stored.Length - 28];
        using var gcm = new AesGcm(_key, 16);
        gcm.Decrypt(stored.AsSpan(0, 12), stored.AsSpan(28), stored.AsSpan(12, 16), plain, Aad(school, userId));
        return plain;
    }

    private static byte[] Aad(string school, short userId) => Encoding.UTF8.GetBytes($"{school.ToUpperInvariant()}|{userId}");

    // ---------------------------------------------------------------- codes
    public static string Code(byte[] secret, long step)
    {
        Span<byte> msg = stackalloc byte[8];
        BinaryPrimitives.WriteInt64BigEndian(msg, step);
        var h = HMACSHA1.HashData(secret, msg);
        var o = h[^1] & 15;
        var n = BinaryPrimitives.ReadInt32BigEndian(h.AsSpan(o)) & 0x7FFFFFFF;
        return (n % 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
    }

    /// <summary>The 30-second step the code belongs to (now, one before or one after), or null.</summary>
    public static long? Match(byte[] secret, string code)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        long? found = null;
        for (var s = now - 1; s <= now + 1; s++)
            if (CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Code(secret, s)), Encoding.ASCII.GetBytes(code))) found = s;
        return found;
    }

    /// <summary>Set-up only: how many minutes the phone's clock is away (+ ahead), when the code fits within 15 minutes; else null.</summary>
    public static int? ClockOff(byte[] secret, string code)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        for (var d = 2; d <= 30; d++)
        {
            if (Code(secret, now + d) == code) return Math.Max(1, (d + 1) / 2);
            if (Code(secret, now - d) == code) return -Math.Max(1, (d + 1) / 2);
        }
        return null;
    }

    /// <summary>Ten recovery codes like "ABCDE-FGHJK" (50 random bits each) and their hashes.</summary>
    public (string[] Codes, string HashesJson) NewRecovery(short userId)
    {
        const string letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var codes = Enumerable.Range(0, 10).Select(_ => RandomNumberGenerator.GetString(letters, 10)).Distinct().ToArray();
        return ([.. codes.Select(c => c[..5] + "-" + c[5..])], System.Text.Json.JsonSerializer.Serialize(codes.Select(c => Convert.ToHexString(RecoveryHash(c, userId)))));
    }

    public byte[] RecoveryHash(string code, short userId) => HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes($"{userId}|{code}"));

    /// <summary>Checks a code from the app or a recovery code, and uses it up. Null = right; else what to tell.</summary>
    public async Task<string?> UseAsync(SchoolDb db, string school, short userId, byte[] stored, string? code, string ip)
    {
        var text = new string((code ?? "").Where(char.IsAsciiLetterOrDigit).ToArray()).ToUpperInvariant();
        if (text.Length == 6 && text.All(char.IsAsciiDigit))
        {
            if (Match(Decrypt(stored, school, userId), text) is not { } step) return "Wrong code. Check the time of the phone and try the newest code.";
            var used = await db.MergeAsync("HR.MergeOtpUse", new DynamicParameters(new { UserId = userId, Step = step }));
            return used.Ok ? null : "This code was used already. Wait for the next one.";
        }
        if (text.Length != 10) return "Enter the 6-digit code of the app, or a recovery code.";
        var r = await db.MergeAsync("HR.MergeOtpRecoveryUse", new DynamicParameters(new { UserId = userId, CodeHash = RecoveryHash(text, userId), ActionIp = ip }));
        return r.Ok ? null : "Wrong code.";
    }

    // ---------------------------------------------------------------- the ticket between password and code (5 minutes; opens nothing else)
    public string Ticket(SchoolInfo school, LoginUser user)
    {
        var t = new JwtSecurityToken(config["Jwt:Issuer"], TicketAudience,
            [new("sub", user.UserId.ToString()), new("sc", school.SchoolCode), new("un", user.UserName), new("pw", Fingerprint(user))],
            expires: DateTime.UtcNow.AddMinutes(5), signingCredentials: new SigningCredentials(TokenService.SigningKey(config), SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(t);
    }

    public record TicketData(short UserId, string SchoolCode, string UserName, string Password);

    public TicketData? ReadTicket(string? ticket)
    {
        if (string.IsNullOrEmpty(ticket) || ticket.Length > 2000) return null;
        try
        {
            var p = new JwtSecurityTokenHandler { MapInboundClaims = false }.ValidateToken(ticket, new TokenValidationParameters
            {
                ValidateIssuer = true, ValidIssuer = config["Jwt:Issuer"], ValidateAudience = true, ValidAudience = TicketAudience, ValidateIssuerSigningKey = true,
                IssuerSigningKey = TokenService.SigningKey(config), ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ValidateLifetime = true, ClockSkew = TimeSpan.Zero,
            }, out _);
            return new(short.Parse(p.FindFirstValue("sub")!), p.FindFirstValue("sc")!, p.FindFirstValue("un")!, p.FindFirstValue("pw")!);
        }
        catch (Exception ex) when (ex is SecurityTokenException or ArgumentException or FormatException or OverflowException) { return null; }
    }

    /// <summary>The ticket stops working when the password changes.</summary>
    public string Fingerprint(LoginUser user) => Convert.ToHexString(HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes("pw|" + user.PasswordHash)))[..32];

    // ---------------------------------------------------------------- "SchoolErp.Api.exe otp-reset SCH00001 admin" on the server itself
    public static async Task<int> ResetCliAsync(string[] args, IConfiguration config)
    {
        if (args.Length < 3) { Console.WriteLine("Usage: SchoolErp.Api.exe otp-reset <School Code> <username>"); return 1; }
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var directory = new SchoolDirectory(new CentralDb(config.GetConnectionString("CentralDb")!), cache, config);
        var school = await directory.FindAsync(args[1]);
        if (school is null) { Console.WriteLine("School not found."); return 1; }
        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var user = await db.FetchOneAsync<LoginUser>("HR.FetchUserForLogin", new { UserName = args[2] });
        if (user is null) { Console.WriteLine("User not found."); return 1; }
        var r = await db.MergeAsync("HR.MergeOtpOff", new DynamicParameters(new { user.UserId, ActionUserId = (short?)null, ActionIp = (string?)null, Reason = "Windows user " + Environment.UserName }));
        Console.WriteLine(r.Message);
        return r.Ok ? 0 : 1;
    }
}
