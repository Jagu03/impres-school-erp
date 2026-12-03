using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record RouteChangeRequestIn(int StudentId, string? RequestType, int? RequestedAssignmentId, int? RequestedPickupStopId, int? RequestedDropStopId,
    DateOnly? EffectiveFrom, string? Reason, string? NewAddress, string? ContactNumber);
public record RouteChangeDecisionIn(string? Action, string? Remarks);

/// <summary>
/// Route / stop change requests, office side (TRANSPORT_ROUTE_REQUEST): list, enter for a parent, approve (applied on the date),
/// reject, cancel. Rules: 24_TransportRouteChange.sql. The parent side is MyTransportController below.
/// </summary>
[ApiController, Authorize, Route("api/transport/route-requests")]
public class TransportRouteChangeController(SchoolDb db) : ControllerBase
{
    private const string Screen = "TRANSPORT_ROUTE_REQUEST";
    private static readonly string[] Statuses = ["Pending", "Approved", "Rejected", "Cancelled"];
    internal static string? Clip(string? s, int max) => s?.Trim() is { Length: > 0 } t ? t[..Math.Min(t.Length, max)] : null;

    [HttpGet, ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] string? status)
        => Ok(await db.FetchAsync("Transport.FetchRouteChangeRequest", new { Status = Statuses.Contains(status) ? status : null }));

    [HttpGet("options"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Options() => Ok(await db.FetchAsync("Transport.FetchRouteOptions"));

    [HttpGet("students"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Students([FromQuery] string? q) => Ok(await db.FetchAsync("Transport.FetchRouteChangeStudents", new { Search = Clip(q, 100) }));

    [HttpGet("student/{id:int}"), ScreenRight(Screen, Right = RightType.View)]
    public async Task<IActionResult> Student(int id) => Ok(await db.FetchOneAsync("Transport.FetchStudentTransportNow", new { StudentId = id }));

    [HttpPost, ScreenRight(Screen, Right = RightType.Add)]
    public async Task<IActionResult> Raise(RouteChangeRequestIn req) => await RaiseAsync(db, this, req, req.StudentId, "Office");

    [HttpPost("{id:int}/status"), ScreenRight(Screen, Right = RightType.Edit)]
    public async Task<IActionResult> Decide(int id, RouteChangeDecisionIn req)
    {
        if (req.Action is not ("Approve" or "Reject" or "Cancel" or "Retry")) return BadRequest(new { message = "Unknown action." });
        var r = await db.MergeAsync("Transport.MergeRouteChangeStatus", new DynamicParameters(new
        {
            RequestId = id, req.Action, Remarks = Clip(req.Remarks, 500), CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }

    /// <summary>Pending / from parents / scheduled / could not be applied, for the transport dashboard.</summary>
    [HttpGet("counts"), ScreenRight("TRANSPORT_DASHBOARD", Right = RightType.View)]
    public async Task<IActionResult> Counts() => Ok(await db.FetchOneAsync("Transport.FetchRouteChangeCounts"));

    internal static async Task<IActionResult> RaiseAsync(SchoolDb db, ControllerBase c, RouteChangeRequestIn req, int studentId, string raisedBy)
    {
        var p = new DynamicParameters(new
        {
            StudentId = studentId, RequestType = Clip(req.RequestType, 10), req.RequestedAssignmentId, req.RequestedPickupStopId, req.RequestedDropStopId,
            EffectiveFrom = req.EffectiveFrom is { } d ? Dt.Of(d) : (DateTime?)null, Reason = Clip(req.Reason, 500), NewAddress = Clip(req.NewAddress, 300),
            ContactNumber = Clip(req.ContactNumber, 15), RaisedBy = raisedBy, CreatedUserId = c.User.UserId(), LoginId = c.User.LoginId(),
        });
        p.Add("NewId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await db.MergeAsync("Transport.MergeRouteChangeRequest", p);
        return r.Ok ? c.Ok(new { message = r.Message, requestId = r.Get<int?>("NewId") }) : c.BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// "My Transport" in the student login (MY_TRANSPORT): the child's bus, route, stops and times now, and their route / stop
/// change requests. A student login only ever sees and acts on its own student; staff get a pointer to the office screen.
/// </summary>
[ApiController, Authorize, Route("api/my-transport")]
public class MyTransportController(SchoolDb db) : ControllerBase
{
    private int? Me => User.IsStudent() ? User.StudentId() : null;

    [HttpGet, ScreenRight("MY_TRANSPORT", Right = RightType.View)]
    public async Task<IActionResult> Get()
    {
        if (Me is not int me) return Ok(new { forStudents = true });
        return Ok(new
        {
            now = await db.FetchOneAsync("Transport.FetchStudentTransportNow", new { StudentId = me }),
            requests = await db.FetchAsync("Transport.FetchRouteChangeRequest", new { StudentId = me }),
            options = await db.FetchAsync("Transport.FetchRouteOptions"),
        });
    }

    [HttpPost("request"), ScreenRight("MY_TRANSPORT", Right = RightType.Add)]
    public async Task<IActionResult> Raise(RouteChangeRequestIn req)
        => Me is int me ? await TransportRouteChangeController.RaiseAsync(db, this, req, me, "Parent") : BadRequest(new { message = "Only a student login can send a request here." });

    [HttpPost("request/{id:int}/cancel"), ScreenRight("MY_TRANSPORT", Right = RightType.Add)]
    public async Task<IActionResult> Cancel(int id)
    {
        if (Me is not int me) return BadRequest(new { message = "Only a student login can cancel here." });
        var r = await db.MergeAsync("Transport.MergeRouteChangeStatus", new DynamicParameters(new
        {
            RequestId = id, Action = "Cancel", Remarks = "Cancelled by the parent", StudentId = me, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}
