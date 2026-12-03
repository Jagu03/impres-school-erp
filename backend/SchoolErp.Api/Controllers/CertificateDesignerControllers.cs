using System.Data;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record CertificateTemplateRequest(int TemplateId, string? TemplateName, string? AppliesTo, string? Title, string? Body,
    JsonElement? Design, string? NoPrefix, bool IsActive = true);
public record CertificateDesignIssueRequest(int TemplateId, int PersonId, string? Purpose, DateOnly? IssueDate);

/// <summary>One field a certificate can print: {{Key}}.</summary>
public record CertificateField(string Key, string Label, string Group, string Sample);

/// <summary>
/// Certificate Designer (CERT_DESIGNER): school-made certificate formats for students or staff with {{Placeholders}},
/// a layout and design, and the register of certificates issued from them. The fields are listed and filled here so the
/// screen's palette and the printed text always agree. Tables and numbering: 30_CertificateDesigner.sql.
/// </summary>
[ApiController, Authorize, Route("api/certificate-designer")]
public partial class CertificateDesignerController(SchoolDb db, RightsService rights, TenantContext tenant) : ControllerBase
{
    private const string Screen = "CERT_DESIGNER";
    private static readonly string[] Pronouns = ["HeShe", "HisHer", "HimHer"];

    public static readonly CertificateField[] StudentFields =
    [
        new("StudentName", "Student name", "Student", "Arun Kumar"), new("AdmissionNo", "Admission no.", "Student", "ADM2026001"),
        new("AdmissionDate", "Admission date", "Student", "10/06/2024"), new("ClassName", "Class", "Student", "Class 11"),
        new("Section", "Section", "Student", "C"), new("ClassSection", "Class - Section", "Student", "Class 11 - C"),
        new("RollNo", "Roll no.", "Student", "12"), new("AcademicYear", "Academic year", "Student", "2026-27"),
        new("Dob", "Date of birth", "Student", "05/03/2010"), new("DobInWords", "Date of birth in words", "Student", "Fifth March Two Thousand Ten"),
        new("Gender", "Gender", "Student", "Male"), new("BloodGroup", "Blood group", "Student", "B+"),
        new("Nationality", "Nationality", "Student", "Indian"), new("MotherTongue", "Mother tongue", "Student", "Tamil"),
        new("FatherName", "Father's name", "Parents", "Kumar S"), new("MotherName", "Mother's name", "Parents", "Lakshmi K"),
        new("GuardianName", "Guardian's name", "Parents", ""), new("ParentName", "Parent's name (father, else mother / guardian)", "Parents", "Kumar S"),
        new("FatherMobile", "Father's mobile", "Parents", "98xxxxxx10"), new("MotherMobile", "Mother's mobile", "Parents", "98xxxxxx11"),
        new("Address", "Address", "Parents", "12, Gandhi Street, Coimbatore"),
        new("HeShe", "He / She", "Words", "He"), new("HisHer", "His / Her", "Words", "His"), new("HimHer", "Him / Her", "Words", "Him"),
        new("SonDaughter", "son / daughter", "Words", "son"),
    ];

    public static readonly CertificateField[] StaffFields =
    [
        new("StaffName", "Staff name", "Staff", "Priya Sharma"), new("StaffCode", "Staff code", "Staff", "STF0004"),
        new("Designation", "Designation", "Staff", "PG Assistant"), new("Department", "Department", "Staff", "Mathematics"),
        new("StaffType", "Staff type", "Staff", "Teaching"), new("Qualification", "Qualification", "Staff", "M.Sc., B.Ed."),
        new("ExperienceYears", "Experience before joining (years)", "Staff", "4"), new("DateOfJoining", "Date of joining", "Service", "01/06/2019"),
        new("RelievingDate", "Relieving date", "Service", "31/05/2026"), new("ServicePeriod", "Service period", "Service", "6 years 11 months"),
        new("Dob", "Date of birth", "Staff", "12/08/1990"), new("Gender", "Gender", "Staff", "Female"),
        new("Mobile", "Mobile", "Staff", "98xxxxxx22"), new("Email", "Email", "Staff", "priya@school.edu"), new("Address", "Address", "Staff", "8, Lake Road, Coimbatore"),
        new("MrMs", "Mr. / Ms.", "Words", "Ms."), new("HeShe", "He / She", "Words", "She"), new("HisHer", "His / Her", "Words", "Her"), new("HimHer", "Him / Her", "Words", "Her"),
    ];

    public static readonly CertificateField[] CommonFields =
    [
        new("SchoolName", "School name", "School", "Demo Public School"), new("SchoolAddress", "School address", "School", "Avinashi Road, Coimbatore"),
        new("PrincipalName", "Principal's name", "School", "Dr. R. Meena"), new("CertificateNo", "Certificate no.", "Certificate", "BC/2026/0001"),
        new("IssueDate", "Issue date", "Certificate", "02/12/2026"), new("Purpose", "Purpose", "Certificate", "bank account opening"),
    ];

    [GeneratedRegex(@"\{\{\s*(\w+)\s*\}\}")]
    private static partial Regex Token();

    private static IActionResult Bad(string m) => new BadRequestObjectResult(new { message = m });
    private static string D(object? v) => v is DateTime d ? d.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) : "";
    private static string S(object? v) => v switch { null or DBNull => "", decimal m => m.ToString("0.#", CultureInfo.InvariantCulture), _ => Convert.ToString(v, CultureInfo.InvariantCulture)?.Trim() ?? "" };

    private static readonly string[] Ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
        "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    private static readonly string[] Tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    private static readonly string[] Ordinals = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth",
        "Thirteenth", "Fourteenth", "Fifteenth", "Sixteenth", "Seventeenth", "Eighteenth", "Nineteenth", "Twentieth", "Twenty First", "Twenty Second", "Twenty Third",
        "Twenty Fourth", "Twenty Fifth", "Twenty Sixth", "Twenty Seventh", "Twenty Eighth", "Twenty Ninth", "Thirtieth", "Thirty First"];
    private static string Words(int n) => n < 20 ? Ones[n] : n < 100 ? $"{Tens[n / 10]} {Ones[n % 10]}".Trim()
        : n < 1000 ? $"{Ones[n / 100]} Hundred {Words(n % 100)}".Trim() : $"{Words(n / 1000)} Thousand {Words(n % 1000)}".Trim();
    private static string DateInWords(object? v) => v is DateTime d ? $"{Ordinals[d.Day]} {CultureInfo.InvariantCulture.DateTimeFormat.GetMonthName(d.Month)} {Words(d.Year)}" : "";

    private static void Pronoun(Dictionary<string, string> v, string? gender, string person)
    {
        var (he, his, him, child, mr) = gender switch
        {
            "Female" => ("She", "Her", "Her", "daughter", "Ms."),
            "Male" => ("He", "His", "Him", "son", "Mr."),
            _ => ("They", "Their", "Them", "child", ""),
        };
        v["HeShe"] = he; v["HisHer"] = his; v["HimHer"] = him;
        if (person == "Student") v["SonDaughter"] = child; else v["MrMs"] = mr;
    }

    /// <summary>The values for one person, or null when not found.</summary>
    private async Task<Dictionary<string, string>?> ValuesAsync(string appliesTo, int personId, DateOnly issueDate, string? purpose)
    {
        var profile = await db.FetchOneAsync("SchoolAcad.FetchSchoolProfile", new { });
        var v = new Dictionary<string, string>
        {
            ["SchoolName"] = tenant.School?.SchoolName ?? "", ["SchoolAddress"] = S(profile?["Address"]).Replace("\r", "").Replace('\n', ' '),
            ["PrincipalName"] = S(profile?["PrincipalName"]), ["IssueDate"] = issueDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture),
            ["Purpose"] = purpose?.Trim() ?? "",
        };
        if (appliesTo == "Student")
        {
            var r = await db.FetchOneAsync("SchoolAcad.FetchCertificateStudentValues", new { StudentId = personId });
            if (r is null) return null;
            foreach (var k in new[] { "StudentName", "AdmissionNo", "ClassName", "Section", "ClassSection", "RollNo", "AcademicYear", "Gender", "BloodGroup", "Nationality",
                         "MotherTongue", "FatherName", "MotherName", "GuardianName", "FatherMobile", "MotherMobile", "Address" })
                v[k] = S(r[k]);
            v["AdmissionDate"] = D(r["AdmissionDate"]); v["Dob"] = D(r["Dob"]); v["DobInWords"] = DateInWords(r["Dob"]);
            v["ParentName"] = new[] { v["FatherName"], v["MotherName"], v["GuardianName"] }.FirstOrDefault(x => x != "") ?? "";
            Pronoun(v, S(r["Gender"]), "Student");
        }
        else
        {
            var r = await db.FetchOneAsync("SchoolAcad.FetchCertificateStaffValues", new { StaffId = personId });
            if (r is null) return null;
            foreach (var k in new[] { "StaffName", "StaffCode", "Designation", "Department", "StaffType", "Qualification", "ExperienceYears", "Gender", "Mobile", "Email", "Address" })
                v[k] = S(r[k]);
            v["DateOfJoining"] = D(r["DateOfJoining"]); v["RelievingDate"] = D(r["RelievingDate"]); v["Dob"] = D(r["Dob"]);
            if (r["DateOfJoining"] is DateTime from)
            {
                var to = r["RelievingDate"] is DateTime rel ? rel : issueDate.ToDateTime(TimeOnly.MinValue);
                var months = Math.Max(0, (to.Year - from.Year) * 12 + to.Month - from.Month - (to.Day < from.Day ? 1 : 0));
                v["ServicePeriod"] = string.Join(" ", new[] { months / 12 > 0 ? $"{months / 12} year{(months / 12 == 1 ? "" : "s")}" : "", months % 12 > 0 ? $"{months % 12} month{(months % 12 == 1 ? "" : "s")}" : "" }.Where(x => x != "")) is { Length: > 0 } sp ? sp : "less than a month";
            }
            else v["ServicePeriod"] = "";
            Pronoun(v, S(r["Gender"]), "Staff");
        }
        foreach (var k in v.Keys.ToList()) v[k] = v[k].Replace("*", "");   // ** marks bold in the text
        return v;
    }

    /// <summary>Fills {{Key}}; {{heShe}} (small first letter) gives "he". {{CertificateNo}} stays for the database to fill.</summary>
    private static string Fill(string text, Dictionary<string, string> v, bool bold) => Token().Replace(text, m =>
    {
        var key = m.Groups[1].Value;
        if (key == "CertificateNo") return bold ? "**{{CertificateNo}}**" : "{{CertificateNo}}";
        var pro = Pronouns.FirstOrDefault(p => p.Equals(key, StringComparison.OrdinalIgnoreCase));
        if (!v.TryGetValue(pro ?? key, out var val)) return m.Value;
        if (pro is not null && char.IsLower(key[0]) && val.Length > 0) val = char.ToLowerInvariant(val[0]) + val[1..];
        return bold && val != "" && pro is null ? $"**{val}**" : val;
    });

    private static CertificateField[] FieldsFor(string appliesTo) => [.. (appliesTo == "Staff" ? StaffFields : StudentFields), .. CommonFields];

    [HttpGet("fields"), ScreenRight(Screen, Right = RightType.View)]
    public IActionResult Fields() => Ok(new { student = StudentFields, staff = StaffFields, common = CommonFields });

    [HttpGet("templates"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Templates() => Ok(await db.FetchAsync("SchoolAcad.FetchCertificateTemplate", new { }));

    [HttpPost("templates"), ScreenRight(Screen, Right = RightType.View)]   // Add / Edit checked below
    public async Task<IActionResult> SaveTemplate(CertificateTemplateRequest req)
    {
        var right = req.TemplateId > 0 ? RightType.Edit : RightType.Add;
        if (!await rights.HasAsync(User, Screen, right)) return RightsService.Forbidden(right);
        var appliesTo = req.AppliesTo == "Staff" ? "Staff" : "Student";
        var known = FieldsFor(appliesTo).Select(f => f.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var unknown = Token().Matches($"{req.Title} {req.Body}").Select(m => m.Groups[1].Value).Where(k => !known.Contains(k)).Distinct().ToList();
        if (unknown.Count > 0)
            return Bad($"These fields are not available for {appliesTo.ToLowerInvariant()} certificates: {string.Join(", ", unknown.Select(k => "{{" + k + "}}"))}.");
        var design = req.Design is { ValueKind: JsonValueKind.Object } d ? d.GetRawText() : null;
        if (design is { Length: > 20000 }) return Bad("The design is too large.");
        var p = new DynamicParameters(new
        {
            TemplateId = Math.Max(0, req.TemplateId), req.TemplateName, AppliesTo = appliesTo, req.Title, req.Body, DesignJson = design, req.NoPrefix, req.IsActive,
            CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("NewId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeCertificateTemplate", p);
        return r.Ok ? Ok(new { message = r.Message, templateId = r.Get<int?>("NewId") }) : Bad(r.Message);
    }

    [HttpGet("people"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> People([FromQuery] string? appliesTo, [FromQuery] string? q)
        => (q?.Trim().Length ?? 0) < 2 ? Ok(Array.Empty<object>())
           : Ok(await db.FetchAsync("SchoolAcad.FetchCertificatePeople", new { AppliesTo = appliesTo == "Staff" ? "Staff" : "Student", Q = q!.Trim()[..Math.Min(q.Trim().Length, 100)] }));

    /// <summary>A person's values, so the designer can preview a format with real data.</summary>
    [HttpGet("values"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Values([FromQuery] string? appliesTo, [FromQuery] int personId, [FromQuery] string? purpose)
        => await ValuesAsync(appliesTo == "Staff" ? "Staff" : "Student", personId, DateOnly.FromDateTime(DateTime.Today), purpose) is { } v ? Ok(v) : NotFound(new { message = "Not found." });

    [HttpPost("issue"), ScreenRight(Screen, Right = RightType.Add)]
    public async Task<IActionResult> Issue(CertificateDesignIssueRequest req)
    {
        var t = await db.FetchOneAsync("SchoolAcad.FetchCertificateTemplate", new { req.TemplateId });
        if (t is null) return Bad("Choose a certificate format.");
        var appliesTo = S(t["AppliesTo"]);
        var title = S(t["Title"]); var body = S(t["Body"]);
        var purpose = req.Purpose?.Trim() ?? "";
        if (purpose.Length > 200) return Bad("Keep the purpose under 200 letters.");
        if (purpose.Length < 3 && Token().Matches($"{title} {body}").Any(m => m.Groups[1].Value.Equals("Purpose", StringComparison.OrdinalIgnoreCase)))
            return Bad("Give the purpose: the certificate text prints it.");
        var issueDate = req.IssueDate ?? DateOnly.FromDateTime(DateTime.Today);
        var v = await ValuesAsync(appliesTo, req.PersonId, issueDate, purpose);
        if (v is null) return Bad(appliesTo == "Staff" ? "Choose the staff member." : "Choose the student.");
        // a field the text prints but the record leaves empty would print a blank: ask for the record to be completed
        var labels = FieldsFor(appliesTo).ToDictionary(f => f.Key, f => f.Label, StringComparer.OrdinalIgnoreCase);
        var missing = Token().Matches($"{title} {body}").Select(m => m.Groups[1].Value)
            .Where(k => !k.Equals("CertificateNo", StringComparison.OrdinalIgnoreCase) && !k.Equals("Purpose", StringComparison.OrdinalIgnoreCase)
                        && v.FirstOrDefault(x => x.Key.Equals(k, StringComparison.OrdinalIgnoreCase)) is { Key: not null } kv && kv.Value == "")
            .Select(k => labels.TryGetValue(k, out var l) ? l : k).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (missing.Count > 0)
            return Bad($"{(appliesTo == "Staff" ? v["StaffName"] : v["StudentName"])}'s record has no {string.Join(", ", missing)}. Fill it in the {(appliesTo == "Staff" ? "staff" : "student")} record first, or change the format.");
        var bold = true;
        try { if (t["DesignJson"] is string dj && JsonDocument.Parse(dj).RootElement.TryGetProperty("boldValues", out var b) && b.ValueKind == JsonValueKind.False) bold = false; }
        catch (JsonException) { /* default design */ }
        var name = appliesTo == "Staff" ? v["StaffName"] : v["StudentName"];
        var info = appliesTo == "Staff" ? string.Join(" · ", new[] { v["StaffCode"], v["Designation"] }.Where(x => x != ""))
                                        : string.Join(" · ", new[] { v["ClassSection"], v["AdmissionNo"] }.Where(x => x != ""));
        var p = new DynamicParameters(new
        {
            req.TemplateId, StudentId = appliesTo == "Student" ? req.PersonId : (int?)null, StaffId = appliesTo == "Staff" ? req.PersonId : (int?)null,
            PersonName = name, PersonInfo = info, Purpose = purpose, IssueDate = Dt.Of(issueDate),
            Title = Fill(title, v, false), Body = Fill(body, v, bold), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        });
        p.Add("IssueId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("CertificateNo", dbType: DbType.String, size: 30, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeCertificateDesignIssue", p);
        return r.Ok ? Ok(new { message = r.Message, issueId = r.Get<int?>("IssueId") }) : Bad(r.Message);
    }

    [HttpGet("issued"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Issued() => Ok(await db.FetchAsync("SchoolAcad.FetchCertificateDesignIssue", new { }));

    [HttpPost("issued/{id:int}/cancel"), ScreenRight(Screen, Right = RightType.Delete)]
    public async Task<IActionResult> Cancel(int id, CancelReasonRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeCertificateDesignCancel", new DynamicParameters(new
        {
            IssueId = id, Reason = req.Reason?.Trim() is { Length: > 0 } s ? s[..Math.Min(s.Length, 200)] : null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : Bad(r.Message);
    }
}
