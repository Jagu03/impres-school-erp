using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;
using SchoolErp.Api.Services.Assistant;

namespace SchoolErp.Api.Controllers;

public record AssistantAskRequest(string? Question, List<AssistantTurn>? History, bool? Voice = null);

/// <summary>
/// Ask AI (screen ASK_AI): questions about the school's data in plain words, answered by Claude from read-only lookups
/// run with the asker's own Screen Rights. Every question is logged (not the answer). Students cannot use it.
/// </summary>
[ApiController, Authorize, Route("api/assistant"), ScreenRight("ASK_AI", Right = RightType.View)]
public class AssistantController(SchoolDb db, RightsService rights, AssistantService ai) : ControllerBase
{
    private bool SeesUsage => User.IsAdmin();

    [HttpGet("status")]
    public async Task<IActionResult> Status()
    {
        var u = await db.FetchOneAsync("HR.FetchAssistantUsage", new { UserId = User.UserId() });
        return Ok(new
        {
            enabled = ai.Enabled && !User.IsStudent(),
            configured = ai.Configured,
            questionsLastHour = u?["QuestionsLastHour"] ?? 0,
            questionsPerHour = ai.QuestionsPerHour,
            // the school's usage is for the administrator only
            model = SeesUsage ? ai.Model : null,
            tokensThisMonth = SeesUsage ? u?["TokensThisMonth"] : null,
            questionsThisMonth = SeesUsage ? u?["QuestionsThisMonth"] : null,
            monthlyLimitTokens = SeesUsage ? ai.MonthlyLimitTokens : (long?)null,
            canSeeLog = SeesUsage,
        });
    }

    [HttpPost("ask")]
    public async Task<IActionResult> Ask(AssistantAskRequest req)
    {
        if (User.IsStudent()) return StatusCode(403, new { message = "Ask AI is for school staff." });
        if (!ai.Enabled) return StatusCode(503, new { code = "AI_OFF", message = "Ask AI is switched off on this server." });
        if (!ai.Configured) return StatusCode(503, new { code = "AI_NOT_SET_UP", message = User.IsAdmin()
            ? "Ask AI is not set up yet: add the Claude API key to the server settings (Assistant:ApiKey). See README, section Ask AI."
            : "Ask AI is not set up on this server yet. Please tell the administrator." });

        var question = (req.Question ?? "").Trim();
        if (question.Length < 3) return BadRequest(new { message = "Type a question." });
        if (question.Length > 500) return BadRequest(new { message = "Keep the question under 500 characters." });

        var p = new DynamicParameters(new
        {
            UserId = User.UserId(), Question = question, QuestionsPerHour = (short)ai.QuestionsPerHour, MonthlyLimitTokens = ai.MonthlyLimitTokens,
            ModelName = ai.Model, LoginId = User.LoginId(),
        });
        p.Add("AssistantLogId", dbType: DbType.Int64, direction: ParameterDirection.Output);
        var start = await db.MergeAsync("HR.MergeAssistantStart", p);
        if (!start.Ok) return StatusCode(429, new { code = "AI_LIMIT", message = start.Message });
        var logId = start.Get<long>("AssistantLogId");

        var tools = new AssistantTools(db, rights, User);
        var watch = System.Diagnostics.Stopwatch.StartNew();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        timeout.CancelAfter(TimeSpan.FromSeconds(120));
        AssistantAnswer result;
        string? error = null;
        try
        {
            result = await ai.AskAsync(question, req.History ?? [], tools, User, timeout.Token, req.Voice == true);
        }
        catch (Exception ex)
        {
            error = ai.Explain(ex, User.IsAdmin());
            result = new("Failed", error, tools.Used, 0, 0);
        }
        await db.MergeAsync("HR.MergeAssistantEnd", new DynamicParameters(new
        {
            AssistantLogId = logId, UserId = User.UserId(), result.Status, ToolsUsed = string.Join(", ", result.Tools.Distinct()),
            InputTokens = (int)Math.Min(result.InputTokens, int.MaxValue), OutputTokens = (int)Math.Min(result.OutputTokens, int.MaxValue),
            DurationMs = (int)watch.ElapsedMilliseconds, ErrorText = error,
        }));
        if (error is not null) return StatusCode(502, new { code = "AI_FAILED", message = error });
        return Ok(new { answer = result.Answer, status = result.Status, tools = result.Tools.Distinct(), seconds = Math.Round(watch.Elapsed.TotalSeconds, 1) });
    }

    /// <summary>Questions asked (not the answers), for the administrator.</summary>
    [HttpGet("log")]
    public async Task<IActionResult> Log([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
    {
        if (!SeesUsage) return StatusCode(403, new { message = "Only the administrator can see the Ask AI log." });
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddDays(-30);
        if (t < f) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        return Ok(await db.FetchAsync("HR.FetchAssistantLog", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t) }));
    }
}
