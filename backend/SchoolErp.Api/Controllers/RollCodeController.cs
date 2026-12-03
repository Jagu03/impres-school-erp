using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record RollCodeRequest(string? Pattern);

/// <summary>
/// The roll code format (e.g. {class}{section}-{roll:000} -> 11C-001). Any signed-in user can read it (lists, ID cards and
/// reports show the code); changing it needs Edit on Roll Number Generation. Rules: 26_RollCode.sql.
/// </summary>
[ApiController, Authorize, Route("api/roll-code")]
public class RollCodeController(SchoolDb db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get() => Ok(await db.FetchOneAsync("SchoolAcad.FetchRollCodeSetting"));

    [HttpPut, ScreenRight("ROLL_NUMBER", Right = RightType.Edit)]
    public async Task<IActionResult> Save(RollCodeRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeRollCodeSetting", new DynamicParameters(new { Pattern = req.Pattern?.Trim(), CreatedUserId = User.UserId() }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
