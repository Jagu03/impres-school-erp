using Dapper;
using Microsoft.Extensions.Caching.Memory;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

/// <summary>A row of Central.SchoolMaster.</summary>
public record SchoolInfo(int SchoolId, string SchoolCode, string SchoolName, string AdminUserName, string DatabaseName,
    string? ConnectionString, string HostingType, bool IsActive);

/// <summary>Finds a school by School Code in the central database and builds its connection string.</summary>
public class SchoolDirectory(CentralDb central, IMemoryCache cache, IConfiguration config)
{
    public async Task<SchoolInfo?> FindAsync(string schoolCode)
    {
        var code = schoolCode.Trim().ToUpperInvariant();
        return await cache.GetOrCreateAsync($"school:{code}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5);
            return await central.FetchOneAsync<SchoolInfo>("Central.FetchSchoolByCode", new { SchoolCode = code });
        });
    }

    public void Forget(string schoolCode) => cache.Remove($"school:{schoolCode.Trim().ToUpperInvariant()}");

    public async Task<List<SchoolInfo>> ActiveSchoolsAsync()
    {
        await using var cn = central.Open();
        return (await cn.QueryAsync<SchoolInfo>("Central.FetchActiveSchools", commandType: System.Data.CommandType.StoredProcedure, commandTimeout: ProcDb.CommandTimeout)).ToList();
    }

    public string ConnectionStringFor(SchoolInfo school)
        => !string.IsNullOrWhiteSpace(school.ConnectionString)
            ? school.ConnectionString
            : string.Format(config["Tenancy:TenantConnectionTemplate"]!, school.DatabaseName);
}

/// <summary>The current request's school (set by <see cref="TenantMiddleware"/>).</summary>
public class TenantContext
{
    public SchoolInfo? School { get; set; }
    public string? ConnectionString { get; set; }
}

/// <summary>
/// For signed-in requests, reads the School Code from the token and points the request at that school's database.
/// A token for a school that no longer exists or is deactivated is rejected.
/// </summary>
public class TenantMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext http, SchoolDirectory directory, TenantContext tenant)
    {
        if (http.User.Identity?.IsAuthenticated == true && http.User.SchoolCode() is { } code)
        {
            var school = await directory.FindAsync(code);
            if (school is null || !school.IsActive)
            {
                http.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await http.Response.WriteAsJsonAsync(new { message = "School is not active." });
                return;
            }
            tenant.School = school;
            tenant.ConnectionString = directory.ConnectionStringFor(school);
        }
        await next(http);
    }
}
