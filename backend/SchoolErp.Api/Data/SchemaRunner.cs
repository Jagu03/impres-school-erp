using System.Text.RegularExpressions;
using Dapper;
using Microsoft.Data.SqlClient;

namespace SchoolErp.Api.Data;

/// <summary>
/// Creates a database if needed and runs the SQL scripts in Database/School (or Database/Central) on it.
/// Every script is written to be safe to run again, so this runs on every API start: new tables and
/// changed procedures reach every school automatically.
/// </summary>
public static partial class SchemaRunner
{
    [GeneratedRegex(@"^\s*GO\s*;?\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)]
    private static partial Regex GoLine();

    private static string ScriptFolder(string name) => Path.Combine(AppContext.BaseDirectory, "Database", name);

    public static async Task EnsureDatabaseAsync(string connectionString, CancellationToken ct = default)
    {
        var target = new SqlConnectionStringBuilder(connectionString);
        var dbName = target.InitialCatalog;
        if (string.IsNullOrWhiteSpace(dbName)) throw new InvalidOperationException("Connection string has no database name.");
        var master = new SqlConnectionStringBuilder(connectionString) { InitialCatalog = "master" };
        await using var cn = new SqlConnection(master.ConnectionString);
        var exists = await cn.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT DB_ID(@dbName)", new { dbName }, cancellationToken: ct));
        if (exists is null)
            await cn.ExecuteAsync(new CommandDefinition($"CREATE DATABASE [{dbName.Replace("]", "]]")}]", cancellationToken: ct, commandTimeout: 120));
    }

    public static async Task DropDatabaseAsync(string connectionString)
    {
        var dbName = new SqlConnectionStringBuilder(connectionString).InitialCatalog;
        var master = new SqlConnectionStringBuilder(connectionString) { InitialCatalog = "master" };
        SqlConnection.ClearAllPools();
        await using var cn = new SqlConnection(master.ConnectionString);
        await cn.ExecuteAsync($"""
            IF DB_ID(@dbName) IS NOT NULL
            BEGIN
                ALTER DATABASE [{dbName.Replace("]", "]]")}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
                DROP DATABASE [{dbName.Replace("]", "]]")}];
            END
            """, new { dbName });
    }

    /// <summary>Runs every *.sql file of the folder in name order, batch by batch (split on GO).</summary>
    public static async Task RunFolderAsync(string connectionString, string folder, CancellationToken ct = default)
    {
        var dir = ScriptFolder(folder);
        await using var cn = new SqlConnection(connectionString);
        await cn.OpenAsync(ct);
        foreach (var file in Directory.GetFiles(dir, "*.sql").OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
        {
            var batches = GoLine().Split(await File.ReadAllTextAsync(file, ct)).Select(b => b.Trim()).Where(b => b.Length > 0);
            foreach (var batch in batches)
            {
                try
                {
                    await cn.ExecuteAsync(new CommandDefinition(batch, commandTimeout: 300, cancellationToken: ct));
                }
                catch (SqlException ex)
                {
                    throw new InvalidOperationException($"{Path.GetFileName(file)} failed: {ex.Message}", ex);
                }
            }
        }
    }

    /// <summary>Full upgrade of one school database: scripts, screen catalog, default masters.</summary>
    public static async Task SyncSchoolAsync(string connectionString, CancellationToken ct = default)
    {
        await RunFolderAsync(connectionString, "School", ct);
        var db = new SchoolDb(connectionString);
        var p = new DynamicParameters(new { ScreensJson = ScreenCatalog.ToJson() });
        var r = await db.MergeAsync("HR.MergeScreenCatalog", p);
        if (!r.Ok) throw new InvalidOperationException(r.Message);
        await using var cn = db.Open();
        await cn.ExecuteAsync("SchoolAcad.MergeDefaultMasters", commandType: System.Data.CommandType.StoredProcedure, commandTimeout: ProcDb.CommandTimeout);
    }
}
