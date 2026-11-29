using System.Net;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;
using SchoolErp.Shared;

namespace SchoolErp.Api.Controllers;

public record RequestQuery(DateTime? From, DateTime? To, string? Outcome, string? Ip, string? User, string? Path, string? RequestId, int? MinMs, long? AfterId, int Page = 1, string? School = null);
public record IpRuleRequest(string Scope, string Cidr, string Note, DateTime? ExpiresAt, string? SchoolCode, int TargetId = 0);
public record IpModeRequest(string Mode, string? SchoolCode, string? Scope, int TargetId = 0);

/// <summary>What both dashboards share. school = null means every school (Super Admin); a school admin always gets their own code.</summary>
public abstract class MonitorBase(MonitorDb db, IpRuleStore rules) : ControllerBase
{
    /// <summary>The school the caller is limited to, or null for the Super Admin.</summary>
    protected abstract string? Limit { get; }
    protected abstract string Actor { get; }
    protected IPAddress? Ip => HttpContext.Connection.RemoteIpAddress is { } a ? IpText.Plain(a) : null;
    protected string? School(string? asked) => Limit ?? (string.IsNullOrWhiteSpace(asked) ? null : asked.Trim().ToUpperInvariant());
    protected IActionResult NotSetUp() => StatusCode(503, new { message = "Monitoring is not set up on this server (ConnectionStrings:MonitorDb)." });

    protected async Task<IActionResult> LiveAsync(string? school)
    {
        if (!db.Configured) return NotSetUp();
        var live = await db.FetchOneAsync("Monitor.FetchLive");
        var pending = live?["Pending"];
        if (Limit is { } own)
            pending = live?["PendingJson"] is string j && JsonSerializer.Deserialize<Dictionary<string, int>>(j) is { } m ? m.GetValueOrDefault(own) : 0;
        var today = DateTime.Today;
        return Ok(new
        {
            running = live is not null && Convert.ToInt32(live["AgeSeconds"]) <= 20, pending, gatewayStarted = live?["GatewayStarted"], apiHealthy = live?["ApiHealthy"],
            skipped = Limit is null ? live?["Skipped"] : null, unlocked = rules.Unlocked,
            totals = await db.FetchOneAsync("Monitor.FetchTotals", new { SchoolCode = school, FromDate = today, ToDate = today }),
            perMinute = await db.FetchAsync("Monitor.FetchPerMinute", new { SchoolCode = school }),
            recent = await db.FetchAsync("Monitor.FetchRequests", new { SchoolCode = school, FromTime = DateTime.Now.AddDays(-1), ToTime = DateTime.Now.AddMinutes(1), Take = 100 }),
        });
    }

    protected static (DateTime From, DateTime To) Range(DateTime? from, DateTime? to)
    {
        var f = from ?? DateTime.Today; var t = to ?? DateTime.Today.AddDays(1);
        return t - f > TimeSpan.FromDays(31) ? (t.AddDays(-31), t) : (f, t);
    }

    protected async Task<IActionResult> RequestsAsync(RequestQuery q, string? school, int take, int skip)
    {
        if (!db.Configured) return NotSetUp();
        var (from, to) = Range(q.From, q.To);
        string? T(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
        return Ok(await db.FetchAsync("Monitor.FetchRequests", new
        {
            SchoolCode = school, FromTime = from, ToTime = to, Outcome = T(q.Outcome), IpAddress = T(q.Ip), UserName = T(q.User), Path = T(q.Path), RequestId = T(q.RequestId), q.MinMs, q.AfterId, Skip = skip, Take = take,
        }));
    }

    protected async Task<IActionResult> SummaryAsync(DateTime? from, DateTime? to, string? school)
    {
        if (!db.Configured) return NotSetUp();
        var (f, t) = Range(from, to);
        var last = t.AddMilliseconds(-1).Date;
        return Ok(new
        {
            totals = await db.FetchOneAsync("Monitor.FetchTotals", new { SchoolCode = school, FromDate = f.Date, ToDate = last }),
            daily = await db.FetchAsync("Monitor.FetchDaily", new { SchoolCode = school, FromDate = f.Date, ToDate = last }),
            ips = await db.FetchAsync("Monitor.FetchTopIps", new { SchoolCode = school, FromTime = f, ToTime = t }),
            slow = await db.FetchAsync("Monitor.FetchSlowRoutes", new { SchoolCode = school, FromTime = f, ToTime = t }),
        });
    }

    // ---------------------------------------------------------------- IP rules
    protected async Task<IActionResult> RulesAsync(string? school)
    {
        if (!db.Configured) return NotSetUp();
        rules.Expire();
        var set = await rules.GetAsync(TimeSpan.FromSeconds(5));
        return Ok(new
        {
            rules = await db.FetchAsync("Monitor.FetchIpRules", new { SchoolCode = school }),
            modes = (await db.FetchAsync("Monitor.FetchIpModes")).Where(m => Limit is null || (string)m["SchoolCode"]! == Limit),
            mode = Limit is null ? set.Mode("Console", "") : set.Mode("Admin", Limit),
            audit = await db.FetchAsync("Monitor.FetchIpAudit", new { SchoolCode = school }),
            myIp = Ip?.ToString(), myIpApproved = Ip is not null && set.Approved(Limit is null ? "Console" : "Admin", Limit ?? "", Ip), unlocked = rules.Unlocked,
        });
    }

    protected async Task<IActionResult> AddRuleAsync(string scope, string school, IpRuleRequest q, int targetId = 0, string? targetName = null)
    {
        if (!db.Configured) return NotSetUp();
        var cidr = IpText.Normalise(q.Cidr);
        if (cidr is null) return BadRequest(new { message = "Enter an address such as 49.36.10.7, or a range such as 49.36.10.0/24." });
        if (scope == "Block" && (Ip is null || IpText.Contains(cidr, Ip))) return BadRequest(new { message = "This would block the address you are using now." });
        return Done(await db.MergeAsync("Monitor.MergeIpRule", new DynamicParameters(new { Scope = scope, SchoolCode = school, Cidr = cidr, q.Note, q.ExpiresAt, ActionBy = Actor, ActionIp = Ip?.ToString(), TargetId = targetId, TargetName = targetName })));
    }

    /// <summary>Refuses to remove the rule that keeps the caller in while the list is enforced.</summary>
    protected async Task<IActionResult> RemoveRuleAsync(int id)
    {
        if (!db.Configured) return NotSetUp();
        var data = await DataAsync();
        var rule = data.Rules.FirstOrDefault(r => r.Id == id);
        if (rule is null || (Limit is not null && rule.Row.SchoolCode != Limit)) return NotFound(new { message = "Rule not found." });
        if (rule.Row.Scope != "Block" && LocksMeOut(data.Rules.Where(r => r.Id != id), data.Modes))
            return BadRequest(new { message = "This is the address you are using. Set the mode to Test first, or approve another address." });
        return Done(await db.MergeAsync("Monitor.MergeIpRuleRemove", new DynamicParameters(new { IpRuleId = id, SchoolCode = Limit, ActionBy = Actor, ActionIp = Ip?.ToString() })));
    }

    protected async Task<IActionResult> ModeAsync(string scope, string school, string mode, int targetId = 0, string? targetName = null)
    {
        if (!db.Configured) return NotSetUp();
        var data = await DataAsync();
        if (mode == "Enforce" && LocksMeOut(data.Rules, data.Modes.Where(m => !(m.Scope == scope && m.SchoolCode == school && m.TargetId == targetId)).Append(new IpModeRow(scope, school, mode, targetId))))
            return BadRequest(new { message = $"Your address ({Ip}) is not approved, so you would be locked out. Approve it first." });
        return Done(await db.MergeAsync("Monitor.MergeIpMode", new DynamicParameters(new { Scope = scope, SchoolCode = school, Mode = mode, ActionBy = Actor, ActionIp = Ip?.ToString(), TargetId = targetId, TargetName = targetName })));
    }

    protected record StoredRule(int Id, IpRuleRow Row);

    private async Task<(List<StoredRule> Rules, List<IpModeRow> Modes)> DataAsync()
    {
        var r = await db.FetchAsync("Monitor.FetchIpRules");
        var m = await db.FetchAsync("Monitor.FetchIpModes");
        return ([.. r.Select(x => new StoredRule(Convert.ToInt32(x["IpRuleId"]), new IpRuleRow((string)x["Scope"]!, (string)x["SchoolCode"]!, (string)x["Cidr"]!, x["ExpiresAt"] as DateTime?, Convert.ToInt32(x["TargetId"]))))],
                [.. m.Select(x => new IpModeRow((string)x["Scope"]!, (string)x["SchoolCode"]!, (string)x["Mode"]!, Convert.ToInt32(x["TargetId"])))]);
    }

    /// <summary>Would the caller be refused here with these rules?</summary>
    private bool LocksMeOut(IEnumerable<StoredRule> set, IEnumerable<IpModeRow> modes)
    {
        var me = Limit is null ? new IpCaller(null, Console: true) : new IpCaller(Limit, User.RoleId(), User.UserId(), User.IsAdmin(), AdminArea: true);
        return new IpRuleSet(new IpRuleData([.. set.Select(s => s.Row)], [.. modes])).Decide(Ip, me, false).Blocked;
    }

    /// <summary>Addresses refused (or marked in test mode), with what the lists say about them now.</summary>
    protected async Task<IActionResult> UnauthorizedAsync(DateTime? from, DateTime? to, string? school)
    {
        if (!db.Configured) return NotSetUp();
        var (f, t) = Range(from, to);
        rules.Expire();
        var set = await rules.GetAsync(TimeSpan.FromSeconds(5));
        var rows = await db.FetchAsync("Monitor.FetchUnauthorized", new { SchoolCode = school, FromTime = f, ToTime = t });
        foreach (var r in rows) r["Lists"] = IPAddress.TryParse((string)r["IpAddress"]!, out var a) ? string.Join(",", set.Lists(school ?? "", a)) : "";
        return Ok(rows);
    }

    private IActionResult Done(MergeResult r) { rules.Expire(); return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message }); }
}

/// <summary>API monitor of one school (its own requests only).</summary>
[ApiController, Authorize, Route("api/monitor"), ScreenRight("API_MONITOR")]
public class MonitorController(MonitorDb db, IpRuleStore rules, TenantContext tenant) : MonitorBase(db, rules)
{
    protected override string? Limit => tenant.School!.SchoolCode.ToUpperInvariant();
    protected override string Actor => User.Identity?.Name ?? "?";
    [HttpGet("live")] public Task<IActionResult> Live() => LiveAsync(Limit);
    [HttpGet("requests")] public Task<IActionResult> Requests([FromQuery] RequestQuery q) => RequestsAsync(q, Limit, 50, (Math.Clamp(q.Page, 1, 20000) - 1) * 50);
    [HttpGet("export")] public Task<IActionResult> Export([FromQuery] RequestQuery q) => RequestsAsync(q, Limit, 50000, 0);
    [HttpGet("summary")] public Task<IActionResult> Summary([FromQuery] DateTime? from, [FromQuery] DateTime? to) => SummaryAsync(from, to, Limit);
}

/// <summary>IP rules of one school: approved addresses for its admin areas, and its own block list.</summary>
[ApiController, Authorize, Route("api/ip-rules"), ScreenRight("IP_CONTROL")]
public class IpRulesController(MonitorDb db, IpRuleStore rules, TenantContext tenant, SchoolDb school) : MonitorBase(db, rules)
{
    protected override string? Limit => tenant.School!.SchoolCode.ToUpperInvariant();
    protected override string Actor => User.Identity?.Name ?? "?";
    [HttpGet] public Task<IActionResult> List() => RulesAsync(Limit);
    [HttpGet("unauthorized")] public Task<IActionResult> Unauthorized([FromQuery] DateTime? from, [FromQuery] DateTime? to) => UnauthorizedAsync(from, to, Limit);

    /// <summary>Roles and staff logins to choose from.</summary>
    [HttpGet("targets")]
    public async Task<IActionResult> Targets() => Ok(new
    {
        roles = (await school.FetchAsync("HR.FetchRoleMaster", new { ActiveOnly = true })).Select(r => new { id = Convert.ToInt32(r["RoleId"]), name = r["RoleName"] }),
        users = (await school.FetchAsync("HR.FetchStaffLogins")).Where(u => u["IsActive"] is true).Select(u => new { id = Convert.ToInt32(u["UserId"]), name = $"{u["DisplayName"]} ({u["UserName"]})", role = u["RoleName"] }),
    });

    private async Task<string?> TargetNameAsync(string scope, int id)
        => scope == "Role" ? (string?)(await school.FetchAsync("HR.FetchRoleMaster", new { ActiveOnly = true })).FirstOrDefault(r => Convert.ToInt32(r["RoleId"]) == id && (string)r["RoleName"]! != RoleNames.Admin)?["RoleName"]
         : (await school.FetchAsync("HR.FetchStaffLogins")).Where(u => Convert.ToInt32(u["UserId"]) == id).Select(u => $"{u["DisplayName"]} ({u["UserName"]})").FirstOrDefault();

    [HttpPost]
    public async Task<IActionResult> Add(IpRuleRequest q)
    {
        if (q.Scope is "Block" or "Admin") return await AddRuleAsync(q.Scope, Limit!, q);
        if (q.Scope is not ("Role" or "User")) return BadRequest(new { message = "Choose the kind of rule." });
        var name = q is { Scope: "Role", TargetId: 0 } ? "All roles except Admin" : await TargetNameAsync(q.Scope, q.TargetId);
        return name is null ? BadRequest(new { message = q.Scope == "Role" ? "Choose the role. For Admin use \"Approve for admin areas\"." : "Choose the user." }) : await AddRuleAsync(q.Scope, Limit!, q, q.TargetId, name);
    }

    /// <summary>Anywhere (Off) / Test / Enforce of one role.</summary>
    [HttpPut("role-mode")]
    public async Task<IActionResult> RoleMode(IpModeRequest q)
        => await TargetNameAsync("Role", q.TargetId) is { } name ? await ModeAsync("Role", Limit!, q.Mode, q.TargetId, name) : BadRequest(new { message = "Choose the role." });
    [HttpDelete("{id:int}")] public Task<IActionResult> Remove(int id) => RemoveRuleAsync(id);
    [HttpPut("mode")] public Task<IActionResult> Mode(IpModeRequest q) => ModeAsync("Admin", Limit!, q.Mode);
}

/// <summary>The Super Admin's monitor: every school, the global block list and the console's approved addresses.</summary>
[ApiController, Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = VendorAuth.Role), Route("api/vendor"), VendorConsole]
public class VendorMonitorController(MonitorDb db, IpRuleStore rules) : MonitorBase(db, rules)
{
    protected override string? Limit => null;
    protected override string Actor => "Super Admin " + (User.Identity?.Name ?? "?");
    [HttpGet("monitor/live")] public Task<IActionResult> Live([FromQuery] string? school) => LiveAsync(School(school));
    [HttpGet("monitor/requests")] public Task<IActionResult> Requests([FromQuery] RequestQuery q) => RequestsAsync(q, School(q.School), 50, (Math.Clamp(q.Page, 1, 20000) - 1) * 50);
    [HttpGet("monitor/export")] public Task<IActionResult> Export([FromQuery] RequestQuery q) => RequestsAsync(q, School(q.School), 50000, 0);
    [HttpGet("monitor/summary")] public Task<IActionResult> Summary([FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] string? school) => SummaryAsync(from, to, School(school));
    [HttpGet("ip-rules")] public Task<IActionResult> List() => RulesAsync(null);
    [HttpPost("ip-rules")]
    public async Task<IActionResult> Add(IpRuleRequest q) => q.Scope is "Block" or "Admin" or "Console" ? await AddRuleAsync(q.Scope, q.Scope == "Console" ? "" : (q.SchoolCode ?? "").Trim().ToUpperInvariant(), q) : BadRequest(new { message = "Choose the kind of rule." });
    [HttpDelete("ip-rules/{id:int}")] public Task<IActionResult> Remove(int id) => RemoveRuleAsync(id);
    /// <summary>Scope Console, or Admin of one school (e.g. to let a locked-out school back in).</summary>
    [HttpPut("ip-rules/mode")]
    public async Task<IActionResult> Mode(IpModeRequest q)
        => q.Scope is "Admin" or "Role" && !string.IsNullOrWhiteSpace(q.SchoolCode) ? await ModeAsync(q.Scope, q.SchoolCode.Trim().ToUpperInvariant(), q.Mode, q.Scope == "Role" ? q.TargetId : 0) : await ModeAsync("Console", "", q.Mode);
    [HttpGet("ip-rules/unauthorized")] public Task<IActionResult> Unauthorized([FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] string? school) => UnauthorizedAsync(from, to, School(school));
}
