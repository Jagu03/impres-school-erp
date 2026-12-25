using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace SchoolErp.Api.Services;

public static class ErpClaims
{
    public const string SchoolCode = "school_code";
    public const string SchoolName = "school_name";
    public const string DisplayName = "display_name";
    public const string RoleId = "role_id";
    public const string StaffId = "staff_id";
    public const string StudentId = "student_id";
    public const string LoginId = "login_id";
    public const string DeviceId = "device_id";      // only on a phone that stays signed in
    public const string DeviceGen = "device_gen";
}

public static class RoleNames
{
    public const string Admin = "Admin";
    public const string Teacher = "Teacher";
    public const string Student = "Student";
}

/// <summary>The signed-in user, as returned by HR.FetchUserForLogin.</summary>
public record LoginUser(short UserId, string UserName, string PasswordHash, string DisplayName, byte RoleId, string RoleName,
    int? StaffId, int? StudentId, bool IsActive);

public class TokenService(IConfiguration config)
{
    public static SymmetricSecurityKey SigningKey(IConfiguration config)
        => new(Encoding.UTF8.GetBytes(config["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key missing")));

    public (string Token, DateTime ExpiresUtc) Create(SchoolInfo school, LoginUser user, long loginId, (long Id, int Gen)? device = null)
    {
        // a phone that stays signed in gets a short pass and renews it (Services/PhoneSignIn.cs)
        var expires = DateTime.UtcNow.AddMinutes(device is null ? config.GetValue("Jwt:ExpiryMinutes", 480) : config.GetValue("Jwt:PhoneMinutes", 60));
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.UserId.ToString()),
            new(ClaimTypes.NameIdentifier, user.UserId.ToString()),
            new(ClaimTypes.Name, user.UserName),
            new(ClaimTypes.Role, user.RoleName),
            new(ErpClaims.RoleId, user.RoleId.ToString()),
            new(ErpClaims.DisplayName, user.DisplayName),
            new(ErpClaims.SchoolCode, school.SchoolCode),
            new(ErpClaims.SchoolName, school.SchoolName),
            new(ErpClaims.LoginId, loginId.ToString()),
        };
        if (device is { } d) { claims.Add(new(ErpClaims.DeviceId, d.Id.ToString())); claims.Add(new(ErpClaims.DeviceGen, d.Gen.ToString())); }
        if (user.StaffId is int staffId) claims.Add(new(ErpClaims.StaffId, staffId.ToString()));
        if (user.StudentId is int studentId) claims.Add(new(ErpClaims.StudentId, studentId.ToString()));

        var token = new JwtSecurityToken(
            issuer: config["Jwt:Issuer"],
            audience: config["Jwt:Audience"],
            claims: claims,
            expires: expires,
            signingCredentials: new SigningCredentials(SigningKey(config), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}

public static class ClaimsPrincipalExtensions
{
    public static short UserId(this ClaimsPrincipal u) => short.Parse(u.FindFirstValue(ClaimTypes.NameIdentifier)!);
    public static byte RoleId(this ClaimsPrincipal u) => byte.Parse(u.FindFirstValue(ErpClaims.RoleId)!);
    public static long LoginId(this ClaimsPrincipal u) => long.TryParse(u.FindFirstValue(ErpClaims.LoginId), out var v) ? v : 0;
    public static long? DeviceId(this ClaimsPrincipal u) => long.TryParse(u.FindFirstValue(ErpClaims.DeviceId), out var v) ? v : null;
    public static int? StaffId(this ClaimsPrincipal u) => int.TryParse(u.FindFirstValue(ErpClaims.StaffId), out var v) ? v : null;
    public static int? StudentId(this ClaimsPrincipal u) => int.TryParse(u.FindFirstValue(ErpClaims.StudentId), out var v) ? v : null;
    public static string? SchoolCode(this ClaimsPrincipal u) => u.FindFirstValue(ErpClaims.SchoolCode);
    public static bool IsAdmin(this ClaimsPrincipal u) => u.IsInRole(RoleNames.Admin);
    public static bool IsTeacher(this ClaimsPrincipal u) => u.IsInRole(RoleNames.Teacher);

    /// <summary>@CreatedUserId and @LoginId for Merge procedures — always taken from the token, never from the client.</summary>
    public static Dictionary<string, object?> Audit(this ClaimsPrincipal u) => new(StringComparer.OrdinalIgnoreCase)
    {
        ["CreatedUserId"] = u.UserId(),
        ["LoginId"] = u.LoginId(),
    };
}
