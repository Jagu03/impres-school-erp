using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record SpecialClassRequest(int SpecialClassId, List<int>? Sections, DateOnly? ClassDate, string? StartTime, string? EndTime, string? ClassType, string? Title,
    int? SubjectId, int? StaffId, int? RoomId, string? Notes, bool OnHoliday, bool NotifyParents);
public record SpecialClassCancelRequest(string? Reason);
public record ClassNoticeSettingRequest(bool ClassOn, bool ChangeOn);
public record SchoolNoticeSettingRequest(bool DayAbsentOn, bool BusOn, bool HomeworkOn, bool CircularOn, bool LeaveReplyOn, bool FeesOn);

/// <summary>
/// Special classes and urgent class arrangements (SPECIAL_CLASS), with notices to parents in the student login.
/// Rules (teacher / room / class clashes, holidays, times): 28_SpecialClass.sql.
/// </summary>
[ApiController, Authorize, Route("api/special-classes")]
public class SpecialClassController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Screen = "SPECIAL_CLASS";
    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private static TimeSpan? T(string? v) => TimeSpan.TryParse(v, out var t) ? t : null;

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
    {
        var f = from ?? DateOnly.FromDateTime(DateTime.Today.AddDays(-7));
        var t = to ?? f.AddDays(60);
        if (t < f || t > f.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        return Ok(await db.FetchAsync("SchoolAcad.FetchSpecialClass", new { FromDate = Dt.Of(f), ToDate = Dt.Of(t) }));
    }

    [HttpPost, ScreenRight(Screen, Right = RightType.View)]   // Add / Edit checked below
    public async Task<IActionResult> Save(SpecialClassRequest req)
    {
        var right = req.SpecialClassId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, Screen, right)) return RightsService.Forbidden(right);
        return Done(await db.MergeAsync("SchoolAcad.MergeSpecialClass", new DynamicParameters(new
        {
            EditId = Math.Max(0, req.SpecialClassId), SectionsJson = JsonSerializer.Serialize((req.Sections ?? []).Take(60)),
            ClassDate = req.ClassDate is { } d ? Dt.Of(d) : (DateTime?)null, StartTime = T(req.StartTime), EndTime = T(req.EndTime),
            ClassType = Clip(req.ClassType, 20), Title = Clip(req.Title, 120), req.SubjectId, req.StaffId, req.RoomId, Notes = Clip(req.Notes, 500),
            req.OnHoliday, req.NotifyParents, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        })));
    }

    [HttpPost("{id:int}/cancel"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> Cancel(int id, SpecialClassCancelRequest req) => Done(await db.MergeAsync("SchoolAcad.MergeSpecialClassCancel", new DynamicParameters(new
    {
        SpecialClassId = id, Reason = Clip(req.Reason, 300), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
    })));

    /// <summary>Whether special-class and timetable-change notices are sent (shares the parent notice settings).</summary>
    [HttpGet("notice-settings"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> NoticeSettings()
    {
        var s = await db.FetchOneAsync("Hostel.FetchParentAlertSetting");
        var extra = await db.FetchOneAsync("SchoolAcad.FetchClassNoticeSetting");
        return Ok(new { classOn = extra?["ClassOn"] ?? true, changeOn = extra?["ChangeOn"] ?? true, startFrom = s?["StartFrom"] });
    }

    /// <summary>The other school notices to parents: absent, bus, homework, circulars, leave replies, fees (46_ParentNotices.sql).</summary>
    [HttpGet("school-notice-settings"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> SchoolNoticeSettings() => Ok(await db.FetchOneAsync("SchoolAcad.FetchParentNoticeSetting"));

    [HttpPut("school-notice-settings"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> SaveSchoolNoticeSettings(SchoolNoticeSettingRequest req)
        => Done(await db.MergeAsync("SchoolAcad.MergeParentNoticeSetting", new DynamicParameters(new { req.DayAbsentOn, req.BusOn, req.HomeworkOn, req.CircularOn, req.LeaveReplyOn, req.FeesOn, CreatedUserId = User.UserId() })));

    [HttpPut("notice-settings"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> SaveNoticeSettings(ClassNoticeSettingRequest req)
        => Done(await db.MergeAsync("SchoolAcad.MergeClassNoticeSetting", new DynamicParameters(new { req.ClassOn, req.ChangeOn, CreatedUserId = User.UserId() })));
}
