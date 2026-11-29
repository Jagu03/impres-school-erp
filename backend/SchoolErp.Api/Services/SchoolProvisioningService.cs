using System.Data;
using Dapper;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

public record RegisterSchoolRequest(
    string SchoolName, string UserName, string Password, string? Email, string? Phone, string? Address);

/// <summary>New school registration: central record, School Code, and a fresh school database in the SchoolAcad format.</summary>
public class SchoolProvisioningService(CentralDb central, SchoolDirectory directory, MonitorDb monitor, IConfiguration config,
    ILogger<SchoolProvisioningService> log)
{
    public async Task<MergeResult> RegisterAsync(RegisterSchoolRequest req, CancellationToken ct)
    {
        var p = new DynamicParameters(new
        {
            SchoolName = req.SchoolName, AdminUserName = req.UserName, Email = req.Email, MobileNo = req.Phone,
            Address = req.Address, HostingType = config["Hosting:Mode"] ?? "Cloud",
            CodePrefix = config["Tenancy:SchoolCodePrefix"] ?? "SCH",
            DatabasePrefix = config["Tenancy:DatabasePrefix"] ?? "SchoolErp_",
        });
        p.Add("SchoolId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("SchoolCode", dbType: DbType.String, size: 20, direction: ParameterDirection.Output);
        p.Add("DatabaseName", dbType: DbType.String, size: 128, direction: ParameterDirection.Output);
        var reg = await central.MergeAsync("Central.MergeSchoolRegistration", p);
        if (!reg.Ok) return reg;

        var schoolId = p.Get<int>("SchoolId");
        var code = p.Get<string>("SchoolCode");
        var school = new SchoolInfo(schoolId, code, req.SchoolName.Trim(), req.UserName.Trim(), p.Get<string>("DatabaseName"),
            null, config["Hosting:Mode"] ?? "Cloud", false);
        var conn = directory.ConnectionStringFor(school);

        try
        {
            await SchemaRunner.EnsureDatabaseAsync(conn, ct);
            await SchemaRunner.SyncSchoolAsync(conn, ct);      // tables, procedures, screens + rights
            var db = new SchoolDb(conn);
            var admin = await db.MergeAsync("HR.MergeFirstAdmin", new DynamicParameters(new
            {
                UserName = req.UserName.Trim(), PasswordHash = PasswordHasher.Hash(req.Password),
                DisplayName = req.SchoolName.Trim() + " Admin", req.Email, MobileNo = req.Phone,
            }));
            if (!admin.Ok) throw new InvalidOperationException(admin.Message);
            await using (var cn = db.Open())
                await cn.ExecuteAsync("SchoolAcad.MergeDefaultMasters", commandType: CommandType.StoredProcedure);

            await central.MergeAsync("Central.MergeSchoolStatus", new DynamicParameters(new { SchoolId = schoolId, IsActive = true }));
            directory.Forget(code);
            return reg with { Message = $"School registered successfully. Your School Code is {code}." };
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Provisioning failed for {Code}; rolling back", code);
            try { await SchemaRunner.DropDatabaseAsync(conn); }
            catch (Exception dropEx) { log.LogWarning(dropEx, "Could not drop database for {Code}", code); }
            await central.MergeAsync("Central.MergeSchoolStatus",
                new DynamicParameters(new { SchoolId = schoolId, IsActive = false, RemoveIfInactive = true }));
            throw;
        }
    }

    /// <summary>On start: central scripts, then every active school's scripts, screens and defaults.</summary>
    public async Task SyncAllAsync(CancellationToken ct)
    {
        await SchemaRunner.EnsureDatabaseAsync(central.ConnectionString, ct);
        await SchemaRunner.RunFolderAsync(central.ConnectionString, "Central", ct);
        if (monitor.Configured)
        {
            // monitoring must never stop the ERP from starting
            try { await SchemaRunner.EnsureDatabaseAsync(monitor.ConnectionString, ct); await SchemaRunner.RunFolderAsync(monitor.ConnectionString, "Monitor", ct); }
            catch (Exception ex) { log.LogError(ex, "Monitoring database is not ready"); }
        }
        foreach (var s in await directory.ActiveSchoolsAsync())
        {
            try
            {
                await SchemaRunner.SyncSchoolAsync(directory.ConnectionStringFor(s), ct);
                log.LogInformation("School {Code} database is up to date", s.SchoolCode);
            }
            catch (Exception ex) { log.LogError(ex, "Sync failed for school {Code}", s.SchoolCode); }
        }
    }
}
