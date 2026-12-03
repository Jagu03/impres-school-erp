using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// Exam Reports (EXAM_REPORTS): Subject Mark List, Student Report Card and Class Mark Sheet for a test and class-section,
/// printed or downloaded as PDF / Excel on the screen. The marks come from SchoolAcad.FetchGradeCard (the same figures as
/// the Grade Card: re-test marks when higher, marks from a previous school, absent, verified or provisional).
/// </summary>
[ApiController, Authorize, Route("api/exam-reports"), ScreenRight("EXAM_REPORTS")]
public class ExamReportController(SchoolDb db) : ControllerBase
{
    [HttpGet("tests")]
    public async Task<IActionResult> Tests() => Ok(await db.FetchAsync("SchoolAcad.FetchTestMaster", new { ActiveOnly = true }));

    /// <summary>Active grade bands (overall grade and the grading scale printed on the report).</summary>
    [HttpGet("grades")]
    public async Task<IActionResult> Grades() => Ok(await db.FetchAsync("SchoolAcad.FetchGradeMaster", new { ActiveOnly = true }));

    /// <summary>
    /// Every student × subject mark of the test in the class-section, or with wholeClass=true in every section of that
    /// class (same academic year), for the Rank List, Achievers Banner and Centum reports.
    /// </summary>
    [HttpGet("marks")]
    public async Task<IActionResult> Marks([FromQuery] int testId, [FromQuery] int classSectionAllotmentId, [FromQuery] bool wholeClass = false)
    {
        if (User.IsStudent()) return Forbid();
        if (testId <= 0 || classSectionAllotmentId <= 0) return BadRequest(new { message = "Choose the exam and the class-section." });
        if (!wholeClass)
            return Ok(await db.FetchAsync("SchoolAcad.FetchGradeCard", new { TestId = testId, ClassSectionAllotmentId = classSectionAllotmentId }));
        var rows = new List<Dictionary<string, object?>>();
        foreach (var s in await db.FetchAsync("SchoolAcad.FetchClassSiblingSections", new { ClassSectionAllotmentId = classSectionAllotmentId }))
            rows.AddRange(await db.FetchAsync("SchoolAcad.FetchGradeCard", new { TestId = testId, ClassSectionAllotmentId = s["ClassSectionAllotmentId"] }));
        return Ok(rows);
    }
}
