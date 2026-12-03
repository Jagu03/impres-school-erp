using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record TimetableFinalizeRequest(List<int>? Sections, DateOnly? FromDate, DateOnly? ToDate, string? SkipDays, bool SkipHolidays, string? Remarks);

/// <summary>
/// Timetable Finalization (TIMETABLE_FINALIZE): lock class-sections' timetables for a date range, skipping chosen weekdays
/// and calendar holidays. A finalized range is never changed or deleted; while it has not ended the timetable cannot change
/// (trigger on SchoolAcad.ClassTimetable). Rules: 29_TimetableFinalize.sql.
/// </summary>
[ApiController, Authorize, Route("api/timetable-finalize")]
public partial class TimetableFinalizeController(SchoolDb db) : ControllerBase
{
    private const string Screen = "TIMETABLE_FINALIZE";

    [GeneratedRegex("^([1-7](,[1-7])*)?$")]
    private static partial Regex SkipPattern();
    private static string Skip(string? s) => string.Join(',', (s ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct());

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] int? classSectionAllotmentId)
        => Ok(await db.FetchAsync("SchoolAcad.FetchTimetableFinalize", new { ClassSectionAllotmentId = classSectionAllotmentId }));

    /// <summary>
    /// Every date of the range for one class-section (or one teacher): Working / Skipped / Holiday / No periods, the periods
    /// that day, and the weekly timetable so the screen can total periods per subject.
    /// </summary>
    [HttpGet("preview"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Preview([FromQuery] int? classSectionAllotmentId, [FromQuery] int? staffId,
        [FromQuery] DateOnly from, [FromQuery] DateOnly to, [FromQuery] string? skip, [FromQuery] bool holidays = true)
    {
        if (classSectionAllotmentId is null && staffId is null) return BadRequest(new { message = "Choose a class-section or a teacher." });
        if (to < from || to > from.AddDays(366)) return BadRequest(new { message = "Choose a range of at most one year, with To on or after From." });
        var skipDays = Skip(skip);
        if (!SkipPattern().IsMatch(skipDays)) return BadRequest(new { message = "Days to skip must be 1 (Monday) to 7 (Sunday)." });

        var csa = classSectionAllotmentId;
        var days = await db.FetchAsync("SchoolAcad.FetchTimetableFinalizeDays", new
        {
            ClassSectionAllotmentId = csa, StaffId = csa is null ? staffId : null, FromDate = Dt.Of(from), ToDate = Dt.Of(to),
            SkipDays = skipDays, SkipHolidays = holidays,
        });
        return Ok(new
        {
            days,
            entries = csa is not null
                ? await db.FetchAsync("SchoolAcad.FetchClassTimetable", new { ClassSectionAllotmentId = csa })
                : await db.FetchAsync("SchoolAcad.FetchMyTimetable", new { StaffId = staffId, StudentId = (int?)null }),
            sections = csa is null ? await db.FetchAsync("SchoolAcad.FetchStaffTimetableSections", new { StaffId = staffId }) : null,
            finalized = csa is not null ? await db.FetchAsync("SchoolAcad.FetchTimetableFinalize", new { ClassSectionAllotmentId = csa }) : null,
        });
    }

    [HttpPost, ScreenRight(Screen, Right = RightType.Add)]
    public async Task<IActionResult> Finalize(TimetableFinalizeRequest req)
    {
        var skipDays = Skip(req.SkipDays);
        if (!SkipPattern().IsMatch(skipDays)) return BadRequest(new { message = "Days to skip must be 1 (Monday) to 7 (Sunday)." });
        var r = await db.MergeAsync("SchoolAcad.MergeTimetableFinalize", new DynamicParameters(new
        {
            SectionsJson = JsonSerializer.Serialize((req.Sections ?? []).Distinct().Take(100)),
            FromDate = req.FromDate is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = req.ToDate is { } t ? Dt.Of(t) : (DateTime?)null,
            SkipDays = skipDays, req.SkipHolidays,
            Remarks = req.Remarks?.Trim() is { Length: > 0 } s ? s[..Math.Min(s.Length, 300)] : null,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
