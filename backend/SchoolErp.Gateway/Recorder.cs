using System.Collections.Concurrent;
using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using Dapper;
using Microsoft.Data.SqlClient;
using SchoolErp.Shared;

namespace SchoolErp.Gateway;

/// <summary>What is known about the request while it runs (kept in HttpContext.Items).</summary>
public class RequestInfo
{
    public const string Key = "erp.request";
    public string RequestId { get; } = Guid.NewGuid().ToString("N");
    public string School { get; set; } = "";
    public int? UserId { get; set; }
    public string? UserName { get; set; }
    public string? Role { get; set; }
    public int RoleId { get; set; }
    public string? Reason { get; set; }
    public bool Blocked { get; set; }
    public bool WouldBlock { get; set; }
}

public record LogRow(string RequestId, DateTime StartedAt, string SchoolCode, int? UserId, string? UserName, string? RoleName, string IpAddress, string Method,
    string Path, string Route, short StatusCode, int DurationMs, string Outcome, string? Reason, bool WouldBlock);

/// <summary>Counts every API request and queues its details; the queue never slows the request (when full, details are skipped and counted).</summary>
public partial class Recorder(IConfiguration config)
{
    public class Totals { public long Total, Success, ClientError, ServerError, Blocked, Cancelled, SumMs; }

    private readonly Channel<LogRow> _queue = Channel.CreateBounded<LogRow>(new BoundedChannelOptions(Math.Max(1000, config.GetValue("Gateway:QueueSize", 20000))) { FullMode = BoundedChannelFullMode.Wait, SingleReader = true });
    private readonly ConcurrentDictionary<string, int> _pending = new();
    private readonly Lock _lock = new();
    private Dictionary<(DateOnly Day, string School), Totals> _totals = [];
    private int _pendingAll;
    private long _skipped;

    public DateTime Started { get; } = DateTime.Now;
    public int Pending => Volatile.Read(ref _pendingAll);
    public long Skipped => Interlocked.Read(ref _skipped);
    public ChannelReader<LogRow> Rows => _queue.Reader;
    public void Skip(long n) => Interlocked.Add(ref _skipped, n);
    public string PendingJson() => JsonSerializer.Serialize(_pending.Where(p => p.Value > 0 && p.Key.Length > 0).ToDictionary(p => p.Key, p => p.Value));

    /// <summary>API calls only; health checks and the dashboard's own refresh are left out so totals stay correct.</summary>
    public static bool Counts(PathString path)
        => path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/health") && !path.StartsWithSegments("/api/monitor") && !path.StartsWithSegments("/api/vendor/monitor");

    public void Begin() => Interlocked.Increment(ref _pendingAll);
    public void SchoolKnown(string school) => _pending.AddOrUpdate(school, 1, (_, n) => n + 1);

    /// <summary>details false: counted in the totals only (a refused address that keeps trying must not fill the log).</summary>
    public void End(LogRow row, string pendingSchool, bool details = true)
    {
        Interlocked.Decrement(ref _pendingAll);
        if (pendingSchool.Length > 0) _pending.AddOrUpdate(pendingSchool, 0, (_, n) => Math.Max(0, n - 1));
        lock (_lock)
        {
            var k = (DateOnly.FromDateTime(row.StartedAt), row.SchoolCode);
            if (!_totals.TryGetValue(k, out var t)) _totals[k] = t = new Totals();
            t.Total++; t.SumMs += row.DurationMs;
            switch (row.Outcome)
            {
                case "Success": t.Success++; break;
                case "ClientError": t.ClientError++; break;
                case "ServerError": t.ServerError++; break;
                case "Blocked": t.Blocked++; break;
                default: t.Cancelled++; break;
            }
        }
        if (!details || !_queue.Writer.TryWrite(row)) Skip(1);
    }

    public Dictionary<(DateOnly Day, string School), Totals> TakeTotals()
    {
        lock (_lock) { var t = _totals; _totals = []; return t; }
    }

    public void GiveBack(Dictionary<(DateOnly Day, string School), Totals> back)
    {
        lock (_lock)
            foreach (var (k, b) in back)
            {
                if (!_totals.TryGetValue(k, out var t)) { _totals[k] = b; continue; }
                t.Total += b.Total; t.Success += b.Success; t.ClientError += b.ClientError; t.ServerError += b.ServerError; t.Blocked += b.Blocked; t.Cancelled += b.Cancelled; t.SumMs += b.SumMs;
            }
    }

    [GeneratedRegex(@"(?<=/)(\d+|[0-9a-fA-F-]{32,36})(?=/|$)")]
    private static partial Regex IdPart();
    [GeneratedRegex(@"[\x00-\x1F\x7F]")]
    private static partial Regex Control();

    public static string CleanPath(string path) { var p = Control().Replace(path, "?"); return p.Length > 200 ? p[..200] : p; }
    public static string Route(string path) => IdPart().Replace(path, "{id}");
}

/// <summary>Saves the queue in batches and the live numbers every 3 seconds. If the database is down, requests go on and the missed details are counted.</summary>
public class MonitorWriter(Recorder recorder, IpRuleStore rules, ApiHealth health, IConfiguration config, ILogger<MonitorWriter> log) : BackgroundService
{
    private readonly string? _cs = config.GetConnectionString("MonitorDb");
    private readonly string _id = $"{Environment.MachineName}:{Environment.ProcessId}";
    private DateTime _lastWarn = DateTime.MinValue;

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (string.IsNullOrWhiteSpace(_cs)) { log.LogWarning("ConnectionStrings:MonitorDb is not set: requests are forwarded but not recorded"); while (!stop.IsCancellationRequested) { while (recorder.Rows.TryRead(out _)) recorder.Skip(1); recorder.TakeTotals(); try { await Task.Delay(3000, stop); } catch (OperationCanceledException) { } } return; }
        var purge = DateTime.Now.AddMinutes(2); var snap = DateTime.MinValue;
        while (!stop.IsCancellationRequested)
        {
            try { await Task.Delay(1500, stop); } catch (OperationCanceledException) { break; }
            await FlushAsync();
            if (DateTime.Now >= snap)
            {
                snap = DateTime.Now.AddSeconds(3);
                await SafeAsync(cn => cn.ExecuteAsync("Monitor.MergeLiveSnapshot", new { GatewayId = _id, GatewayStarted = recorder.Started, recorder.Pending, PendingJson = recorder.PendingJson(), recorder.Skipped, ApiHealthy = health.Healthy, RulesLoadedAt = rules.LoadedAt }, commandType: CommandType.StoredProcedure, commandTimeout: 10));
            }
            if (DateTime.Now >= purge)
            {
                purge = DateTime.Now.AddHours(1);
                await SafeAsync(cn => cn.ExecuteAsync("Monitor.MergePurge", new { DetailDays = config.GetValue("Gateway:KeepDetailDays", 30), TotalDays = config.GetValue("Gateway:KeepTotalDays", 365) }, commandType: CommandType.StoredProcedure, commandTimeout: 120));
            }
        }
        await FlushAsync();        // what is left when the service stops
    }

    private async Task FlushAsync()
    {
        for (var loop = 0; loop < 40; loop++)
        {
            var rows = new List<LogRow>(500);
            while (rows.Count < 500 && recorder.Rows.TryRead(out var r)) rows.Add(r);
            var totals = recorder.TakeTotals();
            if (rows.Count == 0 && totals.Count == 0) return;
            var json = JsonSerializer.Serialize(totals.Select(t => new { TheDay = t.Key.Day.ToString("yyyy-MM-dd"), SchoolCode = t.Key.School, t.Value.Total, t.Value.Success, t.Value.ClientError, t.Value.ServerError, t.Value.Blocked, t.Value.Cancelled, t.Value.SumMs }));
            var ok = await SafeAsync(cn => cn.ExecuteAsync("Monitor.MergeRequestBatch", new { RowsJson = JsonSerializer.Serialize(rows), TotalsJson = json }, commandType: CommandType.StoredProcedure, commandTimeout: 15));
            if (!ok) { recorder.Skip(rows.Count); recorder.GiveBack(totals); return; }      // totals wait, details are lost and counted
            if (rows.Count < 500) return;
        }
    }

    private async Task<bool> SafeAsync(Func<SqlConnection, Task> work)
    {
        try { await using var cn = new SqlConnection(_cs); await work(cn); return true; }
        catch (Exception ex)
        {
            if (DateTime.Now - _lastWarn > TimeSpan.FromMinutes(1)) { _lastWarn = DateTime.Now; log.LogWarning("Monitoring database: {Message}", ex.Message); }
            return false;
        }
    }
}

/// <summary>Is the School ERP API answering? Asked every 5 seconds.</summary>
public class ApiHealth(IConfiguration config) : BackgroundService
{
    public bool Healthy { get; private set; } = true;

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
        var url = (config["Gateway:ApiAddress"] ?? "http://localhost:5090").TrimEnd('/') + "/api/registration/config";
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var q = new HttpRequestMessage(HttpMethod.Get, url);
                if (config["Gateway:SharedKey"] is { Length: > 0 } key) q.Headers.Add("X-Gateway-Key", key);
                using var r = await http.SendAsync(q, stop);
                Healthy = r.IsSuccessStatusCode;
            }
            catch (Exception) when (!stop.IsCancellationRequested) { Healthy = false; }
            catch (OperationCanceledException) { return; }
            try { await Task.Delay(5000, stop); } catch (OperationCanceledException) { return; }
        }
    }
}
