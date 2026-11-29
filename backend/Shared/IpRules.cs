using System.Data;
using System.Net;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;

namespace SchoolErp.Shared;

/*
 * IP control, used by the gateway (every request) and by the API (the sign-in, where the gateway does not know the school yet).
 * Compiled into both projects.
 */
public record IpDecision(bool Blocked, bool WouldBlock, string? Reason)
{
    public static readonly IpDecision Allow = new(false, false, null);
}

public record IpRuleRow(string Scope, string SchoolCode, string Cidr, DateTime? ExpiresAt, int TargetId = 0);
public record IpModeRow(string Scope, string SchoolCode, string Mode, int TargetId = 0);
/// <summary>Who is asking. RoleId / UserId 0 = not signed in.</summary>
public record IpCaller(string? School, int RoleId = 0, int UserId = 0, bool IsAdmin = false, bool AdminArea = false, bool Console = false);
public record IpRuleData(List<IpRuleRow> Rules, List<IpModeRow> Modes);

public static class IpText
{
    public static IPAddress Plain(IPAddress ip) => ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;

    /// <summary>"49.36.10.7" or "49.36.10.0/24" (or IPv6) in its normal form; null when not valid or too wide.</summary>
    public static string? Normalise(string? text)
    {
        text = text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > 50) return null;
        var parts = text.Split('/');
        if (parts.Length > 2 || !IPAddress.TryParse(parts[0], out var ip) || ip.ScopeIdSafe() != 0) return null;
        ip = Plain(ip);
        var v4 = ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork;
        if (v4 && parts[0].Count(c => c == '.') != 3) return null;       // "10.1" style
        var max = v4 ? 32 : 128;
        var bits = max;
        if (parts.Length == 2 && (!int.TryParse(parts[1], out bits) || bits > max)) return null;
        if (bits < (v4 ? 8 : 24)) return null;                           // a whole country: surely a mistake
        var bytes = ip.GetAddressBytes();
        for (var i = 0; i < bytes.Length; i++)
        {
            var keep = Math.Clamp(bits - i * 8, 0, 8);
            bytes[i] &= (byte)(0xFF << (8 - keep));
        }
        return $"{new IPAddress(bytes)}/{bits}";
    }

    private static long ScopeIdSafe(this IPAddress ip) => ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6 ? ip.ScopeId : 0;

    public static bool Contains(string cidr, IPAddress ip) => IPNetwork.TryParse(cidr, out var n) && n.Contains(Plain(ip));
}

/// <summary>The rules in memory. Order: block list, console, the role's rule, admin areas, else allow.</summary>
public class IpRuleSet
{
    private record Rule(string School, IPNetwork Net, DateTime? Until, int Target);
    private readonly Dictionary<string, List<Rule>> _rules = [];
    private readonly Dictionary<(string, string, int), string> _modes = [];

    public IpRuleSet(IpRuleData data)
    {
        foreach (var r in data.Rules)
            if (IPNetwork.TryParse(r.Cidr, out var net))
            {
                if (!_rules.TryGetValue(r.Scope, out var l)) _rules[r.Scope] = l = [];
                l.Add(new Rule(r.SchoolCode.ToUpperInvariant(), net, r.ExpiresAt, r.TargetId));
            }
        foreach (var m in data.Modes) _modes[(m.Scope, m.SchoolCode.ToUpperInvariant(), m.TargetId)] = m.Mode;
    }

    public static readonly IpRuleSet Empty = new(new([], []));

    private bool Match(string scope, string school, IPAddress ip, int target = 0)
        => _rules.TryGetValue(scope, out var l) && l.Any(r => (r.School.Length == 0 || r.School == school) && (r.Target == 0 || r.Target == target) && (r.Until is null || r.Until > DateTime.Now) && r.Net.Contains(ip));

    /// <summary>No mode chosen: Test for admin areas and console (nothing refused, the dashboard shows what would be); Off for a role (anywhere).</summary>
    public string Mode(string scope, string school, int target = 0) => _modes.GetValueOrDefault((scope, school.ToUpperInvariant(), target), scope == "Role" ? "Off" : "Test");

    public bool Approved(string scope, string school, IPAddress ip) => Match(scope, school.ToUpperInvariant(), IpText.Plain(ip));

    /// <summary>What the lists say about an address now: Block, Admin, Role, User, Console.</summary>
    public string[] Lists(string school, IPAddress ip)
        => [.. _rules.Where(k => k.Value.Any(r => (r.School.Length == 0 || school.Length == 0 || r.School == school.ToUpperInvariant()) && (r.Until is null || r.Until > DateTime.Now) && r.Net.Contains(IpText.Plain(ip)))).Select(k => k.Key)];

    public IpDecision Decide(IPAddress? address, IpCaller c, bool unlocked)
    {
        if (address is null) return new(true, false, "No address");
        var ip = IpText.Plain(address);
        var school = (c.School ?? "").ToUpperInvariant();
        if (Match("Block", school, ip)) return new(true, false, "Address blocked");
        if (unlocked) return IpDecision.Allow;
        if (c.Console) return Check("Console", "", ip, "Console: address not approved", false);
        if (school.Length == 0) return IpDecision.Allow;

        // an address approved for this one user is good for that user wherever the role would be checked
        var own = c.UserId > 0 && Match("User", school, ip, c.UserId);
        var role = c is { RoleId: > 0, IsAdmin: false } ? Check("Role", school, ip, "Role: address not approved", own, c.RoleId) : IpDecision.Allow;
        if (role.Blocked) return role;
        var area = c.IsAdmin || c.AdminArea ? Check("Admin", school, ip, "Admin area: address not approved", own && c.IsAdmin) : IpDecision.Allow;
        return area.Blocked || area.WouldBlock ? area : role;
    }

    private IpDecision Check(string scope, string school, IPAddress ip, string reason, bool own, int target = 0)
    {
        var mode = Mode(scope, school, target);
        if (mode == "Off" || own || Match(scope, school, ip, target)) return IpDecision.Allow;
        // test mode with an empty list would mark every request: nothing to test yet
        if (mode == "Test") return _rules.TryGetValue(scope, out var l) && l.Any(r => (r.School.Length == 0 || r.School == school) && (r.Target == 0 || r.Target == target)) ? new(false, true, reason) : IpDecision.Allow;
        return new(true, false, reason);
    }
}

/// <summary>
/// Loads the rules from the monitoring database and keeps them in memory. If the database is down the last rules stay in
/// force; after a restart they come from a local copy, so stopping the database does not open the gate.
/// </summary>
public class IpRuleStore(string? connectionString, string? cacheFile, string unlockFile)
{
    private volatile IpRuleSet _set = IpRuleSet.Empty;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private DateTime _next = DateTime.MinValue;

    public bool Configured => !string.IsNullOrWhiteSpace(connectionString);
    public DateTime? LoadedAt { get; private set; }
    public string? LastError { get; private set; }
    public IpRuleSet Current => _set;

    /// <summary>Emergency on the server itself: this file skips the admin / console approval (never the block list).</summary>
    public bool Unlocked => File.Exists(unlockFile);

    public void LoadCache()
    {
        try { if (cacheFile is not null && File.Exists(cacheFile) && JsonSerializer.Deserialize<IpRuleData>(File.ReadAllText(cacheFile)) is { } d) _set = new IpRuleSet(d); }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { LastError = ex.Message; }
    }

    public async Task<IpRuleSet> GetAsync(TimeSpan maxAge)
    {
        if (!Configured || DateTime.UtcNow < _next) return _set;
        if (!await _gate.WaitAsync(LoadedAt is null ? 3000 : 0)) return _set;
        try { if (DateTime.UtcNow >= _next) await RefreshAsync(maxAge); } finally { _gate.Release(); }
        return _set;
    }

    private async Task RefreshAsync(TimeSpan maxAge)
    {
        try
        {
            await using var cn = new SqlConnection(connectionString);
            var rules = (await cn.QueryAsync<IpRuleDb>("Monitor.FetchIpRules", commandType: CommandType.StoredProcedure, commandTimeout: 5)).Select(r => new IpRuleRow(r.Scope, r.SchoolCode, r.Cidr, r.ExpiresAt, r.TargetId)).ToList();
            var modes = (await cn.QueryAsync<IpModeDb>("Monitor.FetchIpModes", commandType: CommandType.StoredProcedure, commandTimeout: 5)).Select(m => new IpModeRow(m.Scope, m.SchoolCode, m.Mode, m.TargetId)).ToList();
            var data = new IpRuleData(rules, modes);
            _set = new IpRuleSet(data);
            LoadedAt = DateTime.Now;
            LastError = null;
            if (cacheFile is not null)
            {
                var json = JsonSerializer.Serialize(data);
                if (!File.Exists(cacheFile) || File.ReadAllText(cacheFile) != json) { Directory.CreateDirectory(Path.GetDirectoryName(cacheFile)!); File.WriteAllText(cacheFile, json); }
            }
        }
        catch (Exception ex) { LastError = ex.Message; }       // keep the rules we have
        _next = DateTime.UtcNow + maxAge;
    }

    private sealed class IpRuleDb { public string Scope { get; set; } = ""; public string SchoolCode { get; set; } = ""; public string Cidr { get; set; } = ""; public DateTime? ExpiresAt { get; set; } public int TargetId { get; set; } }
    private sealed class IpModeDb { public string Scope { get; set; } = ""; public string SchoolCode { get; set; } = ""; public string Mode { get; set; } = ""; public int TargetId { get; set; } }

    public void Expire() => _next = DateTime.MinValue;
}

/// <summary>Which API addresses are admin work even for a login that is not Admin, and which belong to the Super Admin console.</summary>
public static class ApiAreas
{
    private static readonly string[] AdminPaths = ["/api/users", "/api/screen-rights", "/api/staff-passwords", "/api/staff-roles", "/api/ip-rules", "/api/monitor", "/api/access-log", "/api/otp-admin", "/api/class-delete"];
    private static bool Under(string path, string root) => path.Equals(root, StringComparison.OrdinalIgnoreCase) || path.StartsWith(root + "/", StringComparison.OrdinalIgnoreCase);
    public static bool IsAdmin(string path, string method) => AdminPaths.Any(p => Under(path, p)) || (Under(path, "/api/school-profile") && !HttpMethodIsRead(method));
    public static bool IsConsole(string path) => Under(path, "/api/vendor") || Under(path, "/amc-console") || path.Equals("/amc-console.html", StringComparison.OrdinalIgnoreCase);
    private static bool HttpMethodIsRead(string m) => m.Equals("GET", StringComparison.OrdinalIgnoreCase) || m.Equals("HEAD", StringComparison.OrdinalIgnoreCase);
}
