using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record RoomLayoutRequest(byte DeskRows, byte DeskColumns, byte SeatsPerDesk, string? BlockedDesks, string? Remarks, string? BlockedSeats = null);
public record SeatingPlanClass(int ClassSectionAllotmentId, byte GroupOrder);
public record SeatingPlanRoom(int RoomId, byte RoomOrder, int? InvigilatorStaffId);
public record SeatingPlanRequest(int? TestId, DateOnly ExamDate, string? ExamSession, string? PlanName, string? Pattern, byte SeatsPerDesk,
    string? SortBy, string? Remarks, List<SeatingPlanClass>? Classes, List<SeatingPlanRoom>? Rooms);
public record SeatMoveRequest(int StudentId, int RoomId, short DeskNo, byte SeatNo);
public record SeatingStatusRequest(string? Action);
public record SeatingCopyRequest(DateOnly ExamDate, string? ExamSession, string? PlanName, int? TestId);

/// <summary>
/// Exam Seating Allocation: room desk layouts (EXAM_ROOM_LAYOUT), seating plans with generated seats, moves and
/// publish / lock (EXAM_SEATING), the reports (EXAM_SEATING_REPORTS, read only) and the student's own seat
/// (MY_EXAM_SEAT). Rules: database/School/39_ExamSeating.sql; seat working-out: Services/SeatingPlanner.cs.
/// </summary>
[ApiController, Authorize, Route("api/exam-seating")]
public class ExamSeatingController(SchoolDb db, RightsService rights) : ControllerBase
{
    private const string Layout = "EXAM_ROOM_LAYOUT", Seating = "EXAM_SEATING", Reports = "EXAM_SEATING_REPORTS";

    private IActionResult Done(MergeResult r) => r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    private static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;
    private DynamicParameters P(object values)
    {
        var p = new DynamicParameters(values);
        p.AddDynamicParams(new { CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        return p;
    }
    /// <summary>The plan screens and the reports both read plans and seats.</summary>
    private async Task<bool> CanRead()
        => await rights.HasAsync(User, Seating, RightType.View) || await rights.HasAsync(User, Reports, RightType.View);

    // ----------------------------------------------------------------------------------------------- room layout
    [HttpGet("rooms")]
    public async Task<IActionResult> Rooms()
    {
        if (!await rights.HasAsync(User, Layout, RightType.View) && !await CanRead()) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("SchoolAcad.FetchExamRoomLayout"));
    }

    [HttpPost("rooms/{roomId:int}"), ScreenRight(Layout, Right = RightType.Edit)]
    public async Task<IActionResult> SaveLayout(int roomId, RoomLayoutRequest req)
        => Done(await db.MergeAsync("SchoolAcad.MergeExamRoomLayout", P(new
        {
            RoomId = roomId, req.DeskRows, req.DeskColumns, req.SeatsPerDesk, BlockedDesks = Clip(req.BlockedDesks, 400), Remarks = Clip(req.Remarks, 300),
            BlockedSeats = Clip(req.BlockedSeats, 1000),
        })));

    // ---------------------------------------------------------------------------------------------------- plans
    /// <summary>Tests, this year's class-sections (with strength) and staff for the plan form.</summary>
    [HttpGet("lookups"), ScreenRight(Seating, Right = RightType.View)]
    public async Task<IActionResult> Lookups()
    {
        var years = await db.FetchAsync("SchoolAcad.FetchAllAcadYear", new { ActiveOnly = false });
        return Ok(new
        {
            tests = await db.FetchAsync("SchoolAcad.FetchTestMaster", new { ActiveOnly = true }),
            classSections = await db.FetchAsync("SchoolAcad.FetchClassSectionAllotment", new { ActiveOnly = true }),
            staff = (await db.FetchAsync("Staff.FetchBasicInfo", new { ActiveOnly = true }))
                .Select(r => new { staffId = r["StaffId"], name = r["StaffDisplayName"] }),
            years,
        });
    }

    [HttpGet("plans")]
    public async Task<IActionResult> Plans([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
    {
        if (!await CanRead()) return RightsService.Forbidden(RightType.View);
        return Ok(await db.FetchAsync("SchoolAcad.FetchExamSeatingPlans", new { FromDate = from is { } f ? Dt.Of(f) : (DateTime?)null, ToDate = to is { } t ? Dt.Of(t) : (DateTime?)null }));
    }

    /// <summary>One plan with its classes, rooms and seats.</summary>
    [HttpGet("plans/{id:int}")]
    public async Task<IActionResult> Plan(int id)
    {
        if (!await CanRead()) return RightsService.Forbidden(RightType.View);
        var head = await db.FetchOneAsync("SchoolAcad.FetchExamSeatingPlans", new { SeatingPlanId = id });
        if (head is null) return NotFound(new { message = "Seating plan not found." });
        var candidates = await db.FetchAsync("SchoolAcad.FetchExamSeatingCandidates", new { SeatingPlanId = id });
        return Ok(new
        {
            plan = head,
            classes = await db.FetchAsync("SchoolAcad.FetchExamSeatingPlanClasses", new { SeatingPlanId = id }),
            rooms = await db.FetchAsync("SchoolAcad.FetchExamSeatingPlanRooms", new { SeatingPlanId = id }),
            seats = await db.FetchAsync("SchoolAcad.FetchExamSeatAllocation", new { SeatingPlanId = id }),
            students = candidates.Count,
            busy = candidates.Where(c => c["BusyPlan"] is string).Select(c => new { studentId = c["StudentId"], studentName = c["StudentName"], busyPlan = c["BusyPlan"] }),
        });
    }

    private DynamicParameters PlanParams(int id, SeatingPlanRequest req)
    {
        var p = P(new
        {
            SeatingPlanId = id, req.TestId, ExamDate = Dt.Of(req.ExamDate), ExamSession = Clip(req.ExamSession, 10), PlanName = Clip(req.PlanName, 100),
            Pattern = Clip(req.Pattern, 15), req.SeatsPerDesk, SortBy = Clip(req.SortBy, 5) ?? "Roll", Remarks = Clip(req.Remarks, 500),
            ClassesJson = JsonSerializer.Serialize((req.Classes ?? []).Take(100).Select(c => new { c.ClassSectionAllotmentId, c.GroupOrder })),
            RoomsJson = JsonSerializer.Serialize((req.Rooms ?? []).Take(100).Select(r => new { r.RoomId, r.RoomOrder, r.InvigilatorStaffId })),
        });
        p.Add("NewId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        return p;
    }

    [HttpPost("plans"), ScreenRight(Seating, Right = RightType.Add)]
    public async Task<IActionResult> Add(SeatingPlanRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeExamSeatingPlan", PlanParams(0, req));
        return r.Ok ? Ok(new { message = r.Message, seatingPlanId = r.Get<int?>("NewId") }) : BadRequest(new { message = r.Message });
    }

    [HttpPut("plans/{id:int}"), ScreenRight(Seating, Right = RightType.Edit)]
    public async Task<IActionResult> Change(int id, SeatingPlanRequest req)
    {
        var r = await db.MergeAsync("SchoolAcad.MergeExamSeatingPlan", PlanParams(id, req));
        return r.Ok ? Ok(new { message = r.Message, seatingPlanId = id }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Works out every seat with the plan's pattern and saves them (replacing the seats there were).</summary>
    [HttpPost("plans/{id:int}/generate"), ScreenRight(Seating, Right = RightType.Edit)]
    public async Task<IActionResult> Generate(int id)
    {
        var head = await db.FetchOneAsync("SchoolAcad.FetchExamSeatingPlans", new { SeatingPlanId = id });
        if (head is null) return NotFound(new { message = "Seating plan not found." });
        if (head["Status"] is "Locked") return BadRequest(new { message = "This plan is locked: the seats cannot change." });
        var pattern = (string)head["Pattern"]!;
        var seatsPerDesk = Convert.ToInt32(head["SeatsPerDesk"]);

        var candidates = await db.FetchAsync("SchoolAcad.FetchExamSeatingCandidates", new { SeatingPlanId = id });
        var busy = candidates.Count(c => c["BusyPlan"] is string);
        var students = candidates.Where(c => c["BusyPlan"] is not string)
            .Select(c => new SeatingPlanner.Student(Convert.ToInt32(c["StudentId"]), Convert.ToInt32(c["GroupOrder"]))).ToList();
        if (students.Count == 0) return BadRequest(new { message = busy > 0 ? "Every student of these classes is already seated by another plan of this session." : "No students study in the ticked classes." });

        var roomRows = await db.FetchAsync("SchoolAcad.FetchExamSeatingPlanRooms", new { SeatingPlanId = id });
        if (roomRows.FirstOrDefault(r => r["DeskRows"] is null) is { } bare) return BadRequest(new { message = $"Room {bare["RoomNo"]} has no desk layout yet. Set it in Exam Room Layout." });
        var rooms = roomRows.Select(r => new SeatingPlanner.Room(Convert.ToInt32(r["RoomId"]), Convert.ToInt32(r["DeskRows"]), Convert.ToInt32(r["DeskColumns"]),
            SeatingPlanner.ParseBlocked(r["BlockedDesks"] as string), SeatingPlanner.ParseDamaged(r["BlockedSeats"] as string))).ToList();

        var capacity = SeatingPlanner.Capacity(rooms, seatsPerDesk);
        if (capacity < students.Count)
        {
            var perRoom = rooms.Count > 0 ? Math.Max(1, capacity / rooms.Count) : 40;
            var short_ = students.Count - capacity;
            return BadRequest(new { message = $"{students.Count} students but only {capacity} seats in the ticked rooms. Add about {Math.Ceiling(short_ / (double)perRoom)} more room(s) ({short_} more seats), or use more seats per desk." });
        }

        var plan = SeatingPlanner.Plan(students, rooms, pattern, seatsPerDesk);
        var seatsJson = JsonSerializer.Serialize(plan.Seats.Select(x => new { x.StudentId, x.RoomId, x.DeskNo, x.SeatNo }));
        var r = await db.MergeAsync("SchoolAcad.MergeExamSeatAllocation", P(new { SeatingPlanId = id, SeatsJson = seatsJson }));
        if (!r.Ok) return BadRequest(new { message = r.Message });
        var notes = new List<string>();
        if (plan.SameSideBySide > 0) notes.Add($"{plan.SameSideBySide} seat(s) have the same standard beside or in front (not enough of the other standards). They are marked in the room plan.");
        if (busy > 0) notes.Add($"{busy} student(s) were left out: another plan of this session already seats them.");
        return Ok(new { message = r.Message, notes, capacity = plan.Capacity, seated = plan.Seats.Count, clashes = plan.SameSideBySide });
    }

    [HttpPost("plans/{id:int}/move"), ScreenRight(Seating, Right = RightType.Edit)]
    public async Task<IActionResult> Move(int id, SeatMoveRequest req)
        => Done(await db.MergeAsync("SchoolAcad.MergeExamSeatMove", P(new { SeatingPlanId = id, req.StudentId, req.RoomId, req.DeskNo, req.SeatNo })));

    /// <summary>Publish / Unpublish / Lock need Edit; Unlock needs Delete (D6: a locked plan is view only).</summary>
    [HttpPost("plans/{id:int}/status")]
    public async Task<IActionResult> Status(int id, SeatingStatusRequest req)
    {
        var action = req.Action is "Publish" or "Unpublish" or "Lock" or "Unlock" ? req.Action : null;
        if (action is null) return BadRequest(new { message = "Unknown action." });
        var need = action == "Unlock" ? RightType.Delete : RightType.Edit;
        if (!await rights.HasAsync(User, Seating, need)) return RightsService.Forbidden(need);
        return Done(await db.MergeAsync("SchoolAcad.MergeExamSeatingPlanStatus", P(new { SeatingPlanId = id, Action = action })));
    }

    [HttpDelete("plans/{id:int}"), ScreenRight(Seating, Right = RightType.Delete)]
    public async Task<IActionResult> Delete(int id) => Done(await db.MergeAsync("SchoolAcad.MergeExamSeatingPlanDelete", P(new { SeatingPlanId = id })));

    [HttpPost("plans/{id:int}/copy"), ScreenRight(Seating, Right = RightType.Add)]
    public async Task<IActionResult> Copy(int id, SeatingCopyRequest req)
    {
        var p = P(new { FromPlanId = id, ExamDate = Dt.Of(req.ExamDate), ExamSession = Clip(req.ExamSession, 10), PlanName = Clip(req.PlanName, 100), req.TestId });
        p.Add("NewId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("SchoolAcad.MergeExamSeatingPlanCopy", p);
        return r.Ok ? Ok(new { message = r.Message, seatingPlanId = r.Get<int?>("NewId") }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>My Exam Seat (student login, D5): the student's seats in published plans, with the room's desk map.</summary>
[ApiController, Authorize, Route("api/my-exam-seats")]
public class MyExamSeatController(SchoolDb db) : ControllerBase
{
    [HttpGet, ScreenRight("MY_EXAM_SEAT", Right = RightType.View)]
    public async Task<IActionResult> Get()
        => User.IsStudent() && User.StudentId() is int me
            ? Ok(new { seats = await db.FetchAsync("SchoolAcad.FetchMyExamSeats", new { StudentId = me }) })
            : Ok(new { forStudents = true });
}
