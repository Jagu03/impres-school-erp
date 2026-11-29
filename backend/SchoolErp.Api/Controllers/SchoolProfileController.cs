using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>School Profile body. LogoData is a data URL; null keeps the current logo, RemoveLogo clears it.</summary>
public record SchoolProfileRequest(string? Address, string? Phone, string? Email, string? Website, string? Affiliation,
    string? Motto, string? PrincipalName, string? LogoData, bool RemoveLogo = false);

/// <summary>
/// School Profile (SchoolAcad.SchoolProfile): address, contacts and logo printed on grade cards and reports.
/// Every signed-in user can read it (students see it on their grade card); only School Profile edit rights can change it.
/// </summary>
[ApiController, Authorize, Route("api/school-profile")]
public class SchoolProfileController(SchoolDb db, TenantContext tenant) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var p = await db.FetchOneAsync("SchoolAcad.FetchSchoolProfile", new { });
        return Ok(new
        {
            schoolName = tenant.School?.SchoolName,
            schoolCode = tenant.School?.SchoolCode,
            address = p?["Address"], phone = p?["Phone"], email = p?["Email"], website = p?["Website"],
            affiliation = p?["Affiliation"], motto = p?["Motto"], principalName = p?["PrincipalName"], logoData = p?["LogoData"],
        });
    }

    [HttpPut, ScreenRight("SCHOOL_PROFILE", Right = RightType.Edit)]
    public async Task<IActionResult> Save(SchoolProfileRequest req)
    {
        var p = new DynamicParameters(new
        {
            req.Address, req.Phone, req.Email, req.Website, req.Affiliation, req.Motto, req.PrincipalName, req.LogoData, req.RemoveLogo,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        var r = await db.MergeAsync("SchoolAcad.MergeSchoolProfile", p);
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
