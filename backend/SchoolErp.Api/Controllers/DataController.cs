using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/// <summary>
/// One Fetch + Merge procedure pair per master screen. Adding a master screen = write its two procedures,
/// add a line here, and add its fields to frontend/src/screens.jsx.
/// </summary>
public static class MasterRegistry
{
    /// <param name="FetchDefaults">Fetch parameters used when the query string doesn't give them (the grid shows everything).</param>
    public record Master(string FetchProc, string MergeProc, string KeyColumn, object? FetchDefaults = null);

    private static readonly object AllRows = new { ActiveOnly = false };

    public static readonly Dictionary<string, Master> Screens = new(StringComparer.OrdinalIgnoreCase)
    {
        ["ACADEMIC_YEAR"]       = new("SchoolAcad.FetchAllAcadYear",             "SchoolAcad.MergeAcademicYears",            "AcadYearId", AllRows),
        ["CLASS"]               = new("SchoolAcad.FetchClassMaster",             "SchoolAcad.MergeClassMaster",              "ClassId", AllRows),
        ["SECTION"]             = new("SchoolAcad.FetchSectionMaster",           "SchoolAcad.MergeSectionMaster",            "SectionId", AllRows),
        ["CLASS_SECTION"]       = new("SchoolAcad.FetchClassSectionAllotment",   "SchoolAcad.MergeClassSectionAllotment",    "ClassSectionAllotmentId", AllRows),
        ["SUBJECT_TYPE"]        = new("SchoolAcad.FetchSubjectTypeMaster",       "SchoolAcad.MergeSubjectTypeMaster",        "SubjectTypeId", AllRows),
        ["SUBJECT"]             = new("SchoolAcad.FetchSubjectMaster",           "SchoolAcad.MergeSubjectMaster",            "SubjectId", AllRows),
        ["CLASS_SUBJECT"]       = new("SchoolAcad.FetchClassSubjectAllotment",   "SchoolAcad.MergeClassSubjectAllotment",    "ClassSubjectAllotmentId", AllRows),
        ["ROOM_TYPE"]           = new("SchoolAcad.FetchRoomTypeMaster",          "SchoolAcad.MergeRoomTypeMaster",           "RoomTypeId", AllRows),
        ["ROOM"]                = new("SchoolAcad.FetchRoomMaster",              "SchoolAcad.MergeRoomMaster",               "RoomId", AllRows),
        ["PERIOD"]              = new("SchoolAcad.FetchPeriodMaster",            "SchoolAcad.MergePeriodMaster",             "PeriodId", AllRows),
        ["TEACHER_SUBJECT"]     = new("SchoolAcad.FetchTeacherSubjectAllotment", "SchoolAcad.MergeTeacherSubjectAllotment",  "TeacherSubjectAllotmentId", AllRows),
        ["STUDENT_APPLICATION"] = new("SchoolAcad.FetchAdmissionApplication",    "SchoolAcad.MergeAdmissionApplication",     "ApplicationId"),
        ["SUBJECT_COMPONENT"]   = new("SchoolAcad.FetchSubjectComponentMapping", "SchoolAcad.MergeSubjectComponentMapping",  "SubjectComponentId", AllRows),
        ["ELECTIVE_ALLOCATION"] = new("SchoolAcad.FetchElectiveGroupMaster",     "SchoolAcad.MergeElectiveGroupMaster",      "ElectiveGroupId", AllRows),
        ["FACILITY"]            = new("SchoolAcad.FetchFacilityMaster",          "SchoolAcad.MergeFacilityMaster",           "FacilityId", AllRows),
        ["ROOM_FACILITY"]       = new("SchoolAcad.FetchRoomFacilityMapping",     "SchoolAcad.MergeRoomFacilityMapping",      "RoomFacilityId", AllRows),
        ["GRADE"]               = new("SchoolAcad.FetchGradeMaster",             "SchoolAcad.MergeGradeMaster",              "GradeId", AllRows),
        ["TEST"]                = new("SchoolAcad.FetchTestMaster",              "SchoolAcad.MergeTestMaster",               "TestId", AllRows),
        ["TEST_SCHEDULE"]       = new("SchoolAcad.FetchTestSchedule",            "SchoolAcad.MergeTestSchedule",             "TestScheduleId", new { ActiveOnly = false, IsRetest = false }),
        ["RETEST_SCHEDULE"]     = new("SchoolAcad.FetchTestSchedule",            "SchoolAcad.MergeRetestSchedule",           "TestScheduleId", new { ActiveOnly = false, IsRetest = true }),
        ["ASSIGNMENT"]          = new("SchoolAcad.FetchAssignment",              "SchoolAcad.MergeAssignment",               "AssignmentId", AllRows),
        ["CIRCULAR"]            = new("SchoolAcad.FetchCircular",                "SchoolAcad.MergeCircular",                 "CircularId", AllRows),
        ["ANNOUNCEMENT"]        = new("SchoolAcad.FetchAnnouncement",            "SchoolAcad.MergeAnnouncement",             "AnnouncementId", AllRows),
        ["CALENDAR"]            = new("SchoolAcad.FetchEventCategoryMaster",     "SchoolAcad.MergeEventCategoryMaster",      "EventCategoryId", AllRows),
        ["ALUMNI"]              = new("SchoolAcad.FetchAlumni",                  "SchoolAcad.MergeAlumni",                   "AlumniId", AllRows),
        ["LEAVE_TYPE"]          = new("Staff.FetchLeaveType",                    "Staff.MergeLeaveType",                     "LeaveTypeId", AllRows),
        ["LETTER_TEMPLATE"]     = new("SchoolAcad.FetchLetterTemplate",          "SchoolAcad.MergeLetterTemplate",           "LetterTemplateId", AllRows),
        ["ID_CARD"]             = new("SchoolAcad.FetchIdCardTemplate",          "SchoolAcad.MergeIdCardTemplate",           "IdCardTemplateId", AllRows),
        ["DOCUMENT_TYPE"]       = new("SchoolAcad.FetchDocumentTypeMaster",      "SchoolAcad.MergeDocumentTypeMaster",       "DocumentTypeId", AllRows),
        ["EVENT"]               = new("SchoolAcad.FetchAcademicCalendarEvent",   "SchoolAcad.MergeAcademicCalendarEvent",    "EventId", AllRows),
        // Hostel Management
        ["HOSTEL"]              = new("Hostel.FetchHostelMaster",                "Hostel.MergeHostelMaster",                 "HostelId", AllRows),
        ["HOSTEL_ROOM_TYPE"]    = new("Hostel.FetchRoomType",                    "Hostel.MergeRoomType",                     "HostelRoomTypeId", AllRows),
        ["HOSTEL_ROOM"]         = new("Hostel.FetchRoom",                        "Hostel.MergeRoom",                         "HostelRoomId", AllRows),
        ["HOSTEL_SHIFT"]        = new("Hostel.FetchShift",                       "Hostel.MergeShift",                        "ShiftId", AllRows),
        ["HOSTEL_WARDEN"]       = new("Hostel.FetchWarden",                      "Hostel.MergeWarden",                       "WardenId", AllRows),
        // Transport Management
        ["TRANSPORT_ROUTE"]     = new("Transport.FetchRoute",                    "Transport.MergeRoute",                     "RouteId", AllRows),
        ["TRANSPORT_STOP"]      = new("Transport.FetchStop",                     "Transport.MergeStop",                      "StopId", AllRows),
        ["TRANSPORT_VEHICLE"]   = new("Transport.FetchVehicle",                  "Transport.MergeVehicle",                   "VehicleId", AllRows),
        ["TRANSPORT_DRIVER"]    = new("Transport.FetchDriver",                   "Transport.MergeDriver",                    "DriverId", AllRows),
        ["TRANSPORT_ASSIGNMENT"] = new("Transport.FetchAssignment",              "Transport.MergeAssignment",                "AssignmentId", AllRows),
        ["TRANSPORT_ATTENDANT"] = new("Transport.FetchAttendant",                "Transport.MergeAttendant",                 "AttendantId", AllRows),
    };

    /// <summary>
    /// Values the server always supplies (a client can never set them): who is looking, so Fetch procedures can
    /// limit a teacher to their own records (@ActingStaffId) and a student to theirs (@ViewerStudentId).
    /// Procedures without these parameters simply ignore them.
    /// </summary>
    public static Dictionary<string, object?> Viewer(System.Security.Claims.ClaimsPrincipal user) => new(StringComparer.OrdinalIgnoreCase)
    {
        ["ActingStaffId"] = user.ActingStaffId(),
        ["ViewerStudentId"] = user.IsStudent() ? user.StudentId() ?? -1 : null,
    };
}

/// <summary>GET runs the screen's Fetch procedure; POST runs its Merge procedure (insert when the key is 0, else update).</summary>
[ApiController, Authorize, Route("api/data/{screen}")]
public class DataController(SchoolDb db, RightsService rights) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Fetch(string screen)
    {
        if (!MasterRegistry.Screens.TryGetValue(screen, out var m)) return NotFound(new { message = $"Unknown screen '{screen}'." });
        if (!await rights.HasAsync(User, screen, RightType.View)) return RightsService.Forbidden(RightType.View);

        var query = Request.Query.ToDictionary(q => q.Key, q => (string?)q.Value.ToString());
        if (m.FetchDefaults is not null)
            foreach (var p in m.FetchDefaults.GetType().GetProperties())
                query.TryAdd(p.Name, p.GetValue(m.FetchDefaults)?.ToString());
        var args = await db.BindQueryAsync(m.FetchProc, query, MasterRegistry.Viewer(User));
        return Ok(await db.FetchAsync(m.FetchProc, args));
    }

    [HttpPost]
    public async Task<IActionResult> Merge(string screen, [FromBody] JsonElement body)
    {
        if (!MasterRegistry.Screens.TryGetValue(screen, out var m)) return NotFound(new { message = $"Unknown screen '{screen}'." });

        var editId = 0L;
        foreach (var prop in body.EnumerateObject())
            if (string.Equals(prop.Name, m.KeyColumn, StringComparison.OrdinalIgnoreCase) && ProcDb.Convert(prop.Value, "int") is long id)
                editId = id;

        var right = editId == 0 ? RightType.Add : RightType.Edit;
        if (!await rights.HasAsync(User, screen, right)) return RightsService.Forbidden(right);

        if (User.IsStudent()) return RightsService.Forbidden(right);   // students only ever read masters
        var server = User.Audit();
        server["EditId"] = editId;
        server["ActingStaffId"] = User.ActingStaffId();
        var r = await db.MergeAsync(m.MergeProc, await db.BindAsync(m.MergeProc, body, server));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>Id/name lists for dropdowns. Any signed-in user can read them.</summary>
[ApiController, Authorize, Route("api/lookups")]
public class LookupsController(SchoolDb db) : ControllerBase
{
    /// <param name="ForUser">Builds the arguments from the signed-in user (e.g. a teacher sees only their own allotments).</param>
    private record Lookup(string Proc, object? Args, string Id, string Name, Func<System.Security.Claims.ClaimsPrincipal, object?>? ForUser = null);

    private static readonly Dictionary<string, Lookup> Lookups = new(StringComparer.OrdinalIgnoreCase)
    {
        ["alumni-candidates"] = new("SchoolAcad.FetchAlumniCandidates", null, "StudentId", "CandidateName"),
        ["leave-types"]    = new("Staff.FetchLeaveType", new { ActiveOnly = true }, "LeaveTypeId", "LeaveTypeDisplayName"),
        ["facilities"]     = new("SchoolAcad.FetchFacilityMaster", null, "FacilityId", "FacilityName"),
        ["grades"]         = new("SchoolAcad.FetchGradeMaster", null, "GradeId", "GradeRange"),
        ["tests"]          = new("SchoolAcad.FetchTestMaster", null, "TestId", "TestDisplayName"),
        ["event-categories"] = new("SchoolAcad.FetchEventCategoryMaster", null, "EventCategoryId", "CategoryName"),
        // current-year teacher-subject pairs; a teacher gets only their own
        ["teacher-allotments"] = new("SchoolAcad.FetchTeacherSubjectAllotment", null, "TeacherSubjectAllotmentId", "AllotmentDisplayName",
            u => new { ActiveOnly = true, StaffId = u.ActingStaffId() }),
        // test papers whose marks are submitted (a re-test can be scheduled for them)
        ["retest-papers"]  = new("SchoolAcad.FetchTestSchedule", null, "TestScheduleId", "ScheduleDisplayName",
            u => new { ActiveOnly = true, IsRetest = false }),
        ["academic-years"] = new("SchoolAcad.FetchAllAcadYear", new { ActiveOnly = false }, "AcadYearId", "YearName"),
        ["classes"]        = new("SchoolAcad.FetchClassMaster", null, "ClassId", "ClassName"),
        ["sections"]       = new("SchoolAcad.FetchSectionMaster", null, "SectionId", "SectionName"),
        ["class-sections"] = new("SchoolAcad.FetchClassSectionAllotment", null, "ClassSectionAllotmentId", "ClassSectionName"),
        ["subject-types"]  = new("SchoolAcad.FetchSubjectTypeMaster", null, "SubjectTypeId", "SubjectTypeName"),
        ["subjects"]       = new("SchoolAcad.FetchSubjectMaster", null, "SubjectId", "SubjectDisplayName"),
        ["elective-subjects"]  = new("SchoolAcad.FetchSubjectMaster", new { ActiveOnly = true, IsElective = true }, "SubjectId", "SubjectDisplayName"),
        ["component-subjects"] = new("SchoolAcad.FetchSubjectMaster", new { ActiveOnly = true, HasComponents = true }, "SubjectId", "SubjectDisplayName"),
        ["elective-groups"] = new("SchoolAcad.FetchElectiveGroupMaster", null, "ElectiveGroupId", "GroupName"),
        ["room-types"]     = new("SchoolAcad.FetchRoomTypeMaster", null, "RoomTypeId", "RoomTypeName"),
        ["rooms"]          = new("SchoolAcad.FetchRoomMaster", null, "RoomId", "RoomDisplayName"),
        ["periods"]        = new("SchoolAcad.FetchPeriodMaster", new { ActiveOnly = true, TeachingOnly = true }, "PeriodId", "PeriodName"),
        ["teachers"]       = new("Staff.FetchBasicInfo", new { ActiveOnly = true, StaffType = "Teaching" }, "StaffId", "StaffDisplayName"),
        ["staff"]          = new("Staff.FetchBasicInfo", new { ActiveOnly = true }, "StaffId", "StaffDisplayName"),
        ["roles"]          = new("HR.FetchRoleMaster", null, "RoleId", "RoleName"),
        ["religions"]      = new("Academic.FetchReligionMaster", null, "ReligionId", "ReligionName"),
        ["communities"]    = new("Academic.FetchCommunityMaster", null, "CommunityId", "CommunityName"),
        ["hostels"]        = new("Hostel.FetchHostelMaster", new { ActiveOnly = true }, "HostelId", "HostelDisplayName"),
        ["hostel-room-types"] = new("Hostel.FetchRoomType", new { ActiveOnly = true }, "HostelRoomTypeId", "RoomTypeName"),
        ["hostel-shifts"]  = new("Hostel.FetchShift", new { ActiveOnly = true }, "ShiftId", "ShiftDisplayName"),
        ["transport-routes"]   = new("Transport.FetchRoute", new { ActiveOnly = true }, "RouteId", "RouteDisplayName"),
        ["transport-vehicles"] = new("Transport.FetchVehicle", new { ActiveOnly = true }, "VehicleId", "VehicleDisplayName"),
        ["transport-drivers"]  = new("Transport.FetchDriver", new { ActiveOnly = true }, "DriverId", "DriverDisplayName"),
        ["transport-runs"]     = new("Transport.FetchAssignment", new { ActiveOnly = true }, "AssignmentId", "AssignmentDisplayName"),
        ["transport-attendants"] = new("Transport.FetchAttendant", new { ActiveOnly = true }, "AttendantId", "AttendantDisplayName"),
    };

    [HttpGet("{name}")]
    public async Task<IActionResult> Get(string name)
    {
        if (!Lookups.TryGetValue(name, out var l)) return NotFound(new { message = $"Unknown lookup '{name}'." });
        var rows = await db.FetchAsync(l.Proc, l.ForUser?.Invoke(User) ?? l.Args);
        if (name.Equals("teacher-allotments", StringComparison.OrdinalIgnoreCase))
            rows = rows.Where(r => r["IsCurrentYear"] is true).ToList();
        if (name.Equals("retest-papers", StringComparison.OrdinalIgnoreCase))
            rows = rows.Where(r => r["MarkStatus"] is "Submitted" or "Verified").ToList();
        return Ok(rows.Select(r => new { id = r[l.Id], name = r[l.Name] }));
    }
}
