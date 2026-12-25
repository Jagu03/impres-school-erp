using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using SchoolErp.Api.Data;

namespace SchoolErp.Api.Services;

/// <summary>
/// Makes the notices to parents every minute, for every active school, whether or not somebody has the app open
/// (SchoolAcad.RunNotices, 46_ParentNotices.sql), then sends them to the phones.
/// Notices:Enabled = false switches it off; Notices:Schools limits it to some School Codes (a test copy of the API).
/// </summary>
public class NoticeWorker(IServiceScopeFactory scopes, AmcService amc, PushSender push, IConfiguration config, ILogger<NoticeWorker> log) : BackgroundService
{
    private readonly Dictionary<string, string> _lastProblem = [];

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (!config.GetValue("Notices:Enabled", true)) { log.LogInformation("Notices to parents are switched off (Notices:Enabled)"); return; }
        var only = (config["Notices:Schools"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(Math.Clamp(config.GetValue("Notices:EverySeconds", 60), 2, 3600)));
        try
        {
            do
            {
                try
                {
                    using var scope = scopes.CreateScope();
                    var directory = scope.ServiceProvider.GetRequiredService<SchoolDirectory>();
                    foreach (var s in await directory.ActiveSchoolsAsync())
                    {
                        if (stop.IsCancellationRequested) return;
                        if (only.Length == 0 || only.Contains(s.SchoolCode, StringComparer.OrdinalIgnoreCase)) await SchoolAsync(s, directory, stop);
                    }
                    Tell("*", null);
                }
                catch (Exception ex) when (!stop.IsCancellationRequested) { Tell("*", ex.Message); }
            }
            while (await timer.WaitForNextTickAsync(stop));
        }
        catch (OperationCanceledException) { /* the server stops */ }
    }

    private async Task SchoolAsync(SchoolInfo school, SchoolDirectory directory, CancellationToken stop)
    {
        try
        {
            if (await amc.StatusAsync(school) is { Blocked: true }) return;
            var db = new SchoolDb(directory.ConnectionStringFor(school));
            var r = await db.MergeAsync("SchoolAcad.RunNotices", new DynamicParameters(new { Push = push.Ready }));
            if (push.Ready) await push.SendAsync(db, stop);
            Tell(school.SchoolCode, r.Ok ? null : r.Message);
        }
        catch (Exception ex) when (!stop.IsCancellationRequested) { Tell(school.SchoolCode, ex.Message); }
    }

    /// <summary>A problem is logged when it starts and when it is over, not every minute.</summary>
    private void Tell(string school, string? problem)
    {
        if (problem is null) { if (_lastProblem.Remove(school)) log.LogInformation("Notices to parents work again ({School})", school); return; }
        if (_lastProblem.TryGetValue(school, out var last) && last == problem) return;
        _lastProblem[school] = problem;
        log.LogError("Notices to parents failed ({School}): {Problem}", school, problem);
    }
}

/// <summary>
/// Sends notices to phones through Firebase Cloud Messaging (HTTP v1). Set up by the school's IT person on the server:
/// Push:ServiceAccountFile = the path of the key file from the Firebase console (in appsettings.Push.local.json; never in the project).
/// Without it nothing is sent and the notices show in the app only.
/// A phone gets the short title only: the details stay in the app, behind the sign-in.
/// </summary>
public class PushSender(IConfiguration config, ILogger<PushSender> log) : IDisposable
{
    private sealed record Account(string ProjectId, string Email, string TokenUri, RSA Key);

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private Account? _account;
    private string? _loadedFrom;
    private string? _access;
    private DateTime _accessUntil;
    private readonly SemaphoreSlim _one = new(1, 1);

    public bool Ready => Load() is not null;

    private Account? Load()
    {
        var file = config["Push:ServiceAccountFile"];
        if (string.IsNullOrWhiteSpace(file)) return null;
        if (_loadedFrom == file) return _account;
        _loadedFrom = file;
        _account = null; _access = null;
        try
        {
            using var d = JsonDocument.Parse(File.ReadAllText(file));
            string S(string n) => d.RootElement.GetProperty(n).GetString() is { Length: > 0 } v ? v : throw new FormatException(n + " is empty");
            var key = RSA.Create();
            key.ImportFromPem(S("private_key"));
            _account = new(S("project_id"), S("client_email"), S("token_uri"), key);
            log.LogInformation("Notices are sent to phones (Firebase project {Project})", _account.ProjectId);
        }
        catch (Exception ex) { log.LogError("The Firebase key file cannot be used, so no notices go to phones: {Problem}", ex.GetType().Name); }
        return _account;
    }

    /// <summary>One pass from Google for all messages (about an hour), also when many are sent at the same time.</summary>
    private async Task<string> AccessAsync(Account a, CancellationToken stop)
    {
        await _one.WaitAsync(stop);
        try { return _access is { } pass && DateTime.UtcNow < _accessUntil ? pass : await NewAccessAsync(a, stop); }
        finally { _one.Release(); }
    }

    private async Task<string> NewAccessAsync(Account a, CancellationToken stop)
    {
        static string B64(byte[] b) => System.Buffers.Text.Base64Url.EncodeToString(b);
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var body = B64("""{"alg":"RS256","typ":"JWT"}"""u8.ToArray()) + "." + B64(JsonSerializer.SerializeToUtf8Bytes(new
        {
            iss = a.Email, scope = "https://www.googleapis.com/auth/firebase.messaging", aud = a.TokenUri, iat = now, exp = now + 3600,
        }));
        var jwt = body + "." + B64(a.Key.SignData(Encoding.ASCII.GetBytes(body), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
        using var res = await _http.PostAsync(a.TokenUri, new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer", ["assertion"] = jwt }), stop);
        if (!res.IsSuccessStatusCode) throw new HttpRequestException($"Google did not accept the Firebase key ({(int)res.StatusCode})");
        using var d = JsonDocument.Parse(await res.Content.ReadAsStringAsync(stop));
        var pass = d.RootElement.GetProperty("access_token").GetString()!;
        _accessUntil = DateTime.UtcNow.AddSeconds(d.RootElement.GetProperty("expires_in").GetInt32() - 120);
        _access = pass;
        return pass;
    }

    private sealed record Waiting(long PushId, string PushToken, int AlertId, string AlertType, string Title);

    /// <summary>Sends what is waiting in one school, at most 500 a minute.</summary>
    public async Task SendAsync(SchoolDb db, CancellationToken stop)
    {
        if (Load() is not { } account) return;
        for (var round = 0; round < 5; round++)
        {
            List<Waiting> rows;
            await using (var cn = db.Open())
                rows = [.. await cn.QueryAsync<Waiting>("HR.FetchPushWaiting", new { Top = 100 }, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: ProcDb.CommandTimeout)];
            if (rows.Count == 0) return;
            await Parallel.ForEachAsync(rows.Chunk(20), new ParallelOptions { MaxDegreeOfParallelism = 1, CancellationToken = stop }, async (part, ct) =>
                await Task.WhenAll(part.Select(w => OneAsync(db, account, w, ct))));
            if (rows.Count < 100) return;
        }
    }

    private async Task OneAsync(SchoolDb db, Account account, Waiting w, CancellationToken stop)
    {
        string state = "Waiting"; string? problem = null; var drop = false;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{(config["Push:Endpoint"] ?? "https://fcm.googleapis.com").TrimEnd('/')}/v1/projects/{account.ProjectId}/messages:send");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessAsync(account, stop));
            req.Content = JsonContent.Create(new
            {
                message = new
                {
                    token = w.PushToken,
                    notification = new { title = w.Title, body = "Open the app to read more." },
                    data = new Dictionary<string, string> { ["alertId"] = w.AlertId.ToString(), ["type"] = w.AlertType, ["open"] = "/app/my_alerts" },
                    // the same notice sent twice replaces itself on the phone
                    android = new { priority = "high", ttl = "43200s", notification = new { tag = "alert-" + w.AlertId } },
                },
            });
            using var res = await _http.SendAsync(req, stop);
            if (res.IsSuccessStatusCode) state = "Sent";
            else
            {
                var text = await res.Content.ReadAsStringAsync(stop);
                problem = $"Firebase answered {(int)res.StatusCode}";
                if (res.StatusCode == HttpStatusCode.NotFound || text.Contains("UNREGISTERED", StringComparison.Ordinal)) { state = "Failed"; problem = "The app is no longer on this phone"; drop = true; }
                else if (res.StatusCode == HttpStatusCode.BadRequest) state = "Failed";
                else if (res.StatusCode == HttpStatusCode.Unauthorized) _access = null;      // tried again with a new pass
            }
        }
        catch (Exception ex) when (!stop.IsCancellationRequested) { problem = ex is HttpRequestException ? ex.Message : ex.GetType().Name; }
        await db.MergeAsync("HR.MergePushResult", new DynamicParameters(new { w.PushId, State = state, LastError = problem is { Length: > 200 } ? problem[..200] : problem, DropToken = drop }));
    }

    public void Dispose() { _http.Dispose(); _one.Dispose(); _account?.Key.Dispose(); GC.SuppressFinalize(this); }
}
