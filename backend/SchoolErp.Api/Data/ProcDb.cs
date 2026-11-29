using System.Collections.Concurrent;
using System.Data;
using System.Globalization;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;

namespace SchoolErp.Api.Data;

/// <summary>Outcome of a Merge procedure: success flag (RETURN 0), the @Result message, and any output values.</summary>
public record MergeResult(bool Ok, string Message, DynamicParameters? Output = null)
{
    public T? Get<T>(string name) => Output is null ? default : Output.Get<T>(name);
}

/// <summary>
/// Calls stored procedures. Fetch procedures return rows as dictionaries (column name → value) so the
/// React app receives exactly the procedure's columns. Merge procedures are bound from JSON by parameter name.
/// </summary>
public class ProcDb(string connectionString)
{
    public string ConnectionString { get; } = connectionString;

    /// <summary>Seconds a procedure may run before it is cancelled.</summary>
    public const int CommandTimeout = 120;

    public record ProcParam(string Name, string SqlType, bool IsOutput, short MaxLength);

    // Procedure parameter lists are the same in every school database, so one cache serves all.
    private static readonly ConcurrentDictionary<string, IReadOnlyList<ProcParam>> ParamCache = new(StringComparer.OrdinalIgnoreCase);

    public SqlConnection Open() => new(ConnectionString);

    // ------------------------------------------------------------------ fetch

    /// <summary>Runs a Fetch procedure and returns its rows. date → yyyy-MM-dd, time → HH:mm:ss.</summary>
    public async Task<List<Dictionary<string, object?>>> FetchAsync(string proc, object? args = null)
    {
        await using var cn = Open();
        // generous timeout: a busy SQL Server can take a while; the default 30 s turned slow reads into errors
        await using var reader = await cn.ExecuteReaderAsync(proc, args, commandType: CommandType.StoredProcedure, commandTimeout: CommandTimeout);
        var rows = new List<Dictionary<string, object?>>();
        while (await reader.ReadAsync())
        {
            var row = new Dictionary<string, object?>(reader.FieldCount, StringComparer.OrdinalIgnoreCase);
            for (var i = 0; i < reader.FieldCount; i++)
            {
                if (reader.IsDBNull(i)) { row[reader.GetName(i)] = null; continue; }
                row[reader.GetName(i)] = reader.GetDataTypeName(i).ToLowerInvariant() switch
                {
                    "date" => DateOnly.FromDateTime(reader.GetDateTime(i)),
                    "time" => TimeOnly.FromTimeSpan(reader.GetFieldValue<TimeSpan>(i)),
                    _ => reader.GetValue(i),
                };
            }
            rows.Add(row);
        }
        return rows;
    }

    public async Task<Dictionary<string, object?>?> FetchOneAsync(string proc, object? args = null)
        => (await FetchAsync(proc, args)).FirstOrDefault();

    /// <summary>Typed fetch for the API's own use (login and similar).</summary>
    public async Task<T?> FetchOneAsync<T>(string proc, object? args = null)
    {
        await using var cn = Open();
        return await cn.QueryFirstOrDefaultAsync<T>(proc, args, commandType: CommandType.StoredProcedure, commandTimeout: CommandTimeout);
    }

    // ------------------------------------------------------------------ merge

    /// <summary>Runs a Merge procedure. Adds @Result OUTPUT and the return code.</summary>
    public async Task<MergeResult> MergeAsync(string proc, DynamicParameters p)
    {
        if (!p.ParameterNames.Contains("Result", StringComparer.OrdinalIgnoreCase))
            p.Add("Result", dbType: DbType.String, size: 350, direction: ParameterDirection.Output);
        p.Add("__rc", dbType: DbType.Int32, direction: ParameterDirection.ReturnValue);
        try
        {
            await using var cn = Open();
            await cn.ExecuteAsync(proc, p, commandType: CommandType.StoredProcedure, commandTimeout: CommandTimeout);
            var rc = p.Get<int?>("__rc") ?? 0;
            var msg = p.Get<string?>("Result") ?? "";
            return new MergeResult(rc == 0, msg.Length > 0 ? msg : (rc == 0 ? "Saved successfully." : "Could not save."), p);
        }
        catch (SqlException ex)
        {
            var msg = ex.Number switch
            {
                2601 or 2627 => "A record with the same value already exists.",
                547 => "This record is linked to other records, so it cannot be saved.",
                _ => ex.Message,
            };
            return new MergeResult(false, msg, p);
        }
    }

    /// <summary>
    /// Builds parameters for <paramref name="proc"/> from a JSON object (property names = parameter names,
    /// any case). Values in <paramref name="serverValues"/> always win, so a client cannot set e.g. @CreatedUserId.
    /// Parameters missing from both keep the procedure's default.
    /// </summary>
    public async Task<DynamicParameters> BindAsync(string proc, JsonElement? body, IDictionary<string, object?>? serverValues = null)
    {
        var p = new DynamicParameters();
        foreach (var prm in await ParamsAsync(proc))
        {
            if (serverValues is not null && serverValues.TryGetValue(prm.Name, out var sv))
            {
                if (prm.IsOutput) AddOutput(p, prm, sv);
                else p.Add(prm.Name, sv);          // Dapper sends null as SQL NULL
                continue;
            }
            if (prm.IsOutput) { AddOutput(p, prm, null); continue; }
            if (body is { ValueKind: JsonValueKind.Object } obj && TryGetProperty(obj, prm.Name, out var v))
                p.Add(prm.Name, Convert(v, prm.SqlType));
        }
        return p;
    }

    /// <summary>Same as <see cref="BindAsync"/> for query-string values.</summary>
    public Task<DynamicParameters> BindQueryAsync(string proc, IEnumerable<KeyValuePair<string, string?>> query,
        IDictionary<string, object?>? serverValues = null)
        => BindAsync(proc, JsonSerializer.SerializeToElement(query.ToDictionary(k => k.Key, k => k.Value)), serverValues);

    public async Task<IReadOnlyList<ProcParam>> ParamsAsync(string proc)
    {
        if (ParamCache.TryGetValue(proc, out var cached)) return cached;
        await using var cn = Open();
        var list = (await cn.QueryAsync<ProcParam>("""
            SELECT SUBSTRING(p.name, 2, 200) AS Name, TYPE_NAME(p.user_type_id) AS SqlType, p.is_output AS IsOutput, p.max_length AS MaxLength
            FROM sys.parameters p WHERE p.object_id = OBJECT_ID(@proc) AND p.parameter_id > 0 ORDER BY p.parameter_id
            """, new { proc })).ToList();
        if (list.Count == 0 && await cn.ExecuteScalarAsync<int?>("SELECT OBJECT_ID(@proc, 'P')", new { proc }) is null)
            throw new InvalidOperationException($"Procedure {proc} not found.");
        ParamCache[proc] = list;
        return list;
    }

    private static void AddOutput(DynamicParameters p, ProcParam prm, object? value)
    {
        var dbType = prm.SqlType switch
        {
            "int" => DbType.Int32, "bigint" => DbType.Int64, "smallint" => DbType.Int16, "tinyint" => DbType.Byte,
            "bit" => DbType.Boolean, _ => DbType.String,
        };
        p.Add(prm.Name, value, dbType, ParameterDirection.InputOutput, dbType == DbType.String ? Math.Max(prm.MaxLength / 2, 350) : null);
    }

    private static bool TryGetProperty(JsonElement obj, string name, out JsonElement value)
    {
        foreach (var prop in obj.EnumerateObject())
            if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase)) { value = prop.Value; return true; }
        value = default;
        return false;
    }

    /// <summary>JSON value → .NET value for a SQL parameter type. Empty strings become NULL.</summary>
    public static object? Convert(JsonElement v, string sqlType)
    {
        if (v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
        if (v.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(v.GetString())) return null;
        var s = v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : null;
        var inv = CultureInfo.InvariantCulture;

        return sqlType switch
        {
            "bit" => v.ValueKind switch
            {
                JsonValueKind.True => true,
                JsonValueKind.False => false,
                JsonValueKind.Number => v.GetDecimal() != 0,
                _ => s is "1" || bool.TryParse(s, out var b) && b,
            },
            "tinyint" or "smallint" or "int" or "bigint" =>
                v.ValueKind == JsonValueKind.Number ? v.GetInt64() : long.Parse(s!, inv),
            "decimal" or "numeric" or "money" or "float" or "real" =>
                v.ValueKind == JsonValueKind.Number ? v.GetDecimal() : decimal.Parse(s!, inv),
            "date" => DateTime.Parse(s ?? v.ToString(), inv).Date,
            "datetime" or "datetime2" or "smalldatetime" => DateTime.Parse(s ?? v.ToString(), inv),
            "time" => TimeSpan.Parse(s ?? v.ToString(), inv),
            _ => s ?? v.ToString(),
        };
    }
}

/// <summary>The signed-in user's school database (scoped per request).</summary>
public class SchoolDb(string connectionString) : ProcDb(connectionString);

/// <summary>The central database: registered schools.</summary>
public class CentralDb(string connectionString) : ProcDb(connectionString);
