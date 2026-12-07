using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SchoolErp.Api.Data;
using SchoolErp.Api.Security;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

public record OnlinePayRequest(List<int>? DemandIds);
public record OnlinePayVerifyRequest(string? GatewayOrderId, string? GatewayPaymentId, string? Signature);
public record OnlinePayFailedRequest(string? Message);
public record OnlinePayDemoRequest(string? Method, bool Succeed);
public record OnlinePayResolveRequest(string? Note);

/// <summary>
/// The receipt for a confirmed gateway payment, shared by My Fees, the office screen and the webhook
/// (database/School/38_FeesOnlinePayment.sql does the work; one receipt per payment whoever calls first).
/// </summary>
public static class OnlinePayments
{
    public record Outcome(bool Ok, string Message, string? Status, int? ReceiptId, string? ReceiptNo);

    public static async Task<Outcome> CompleteAsync(SchoolDb db, int onlinePaymentId, string gatewayPaymentId, string? method, decimal paidAmount)
    {
        var p = new DynamicParameters(new { OnlinePaymentId = onlinePaymentId, GatewayPaymentId = gatewayPaymentId, PayMethod = method, PaidAmount = paidAmount });
        p.Add("ReceiptId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("ReceiptNo", dbType: DbType.String, size: 40, direction: ParameterDirection.Output);
        p.Add("Status", dbType: DbType.String, size: 10, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeOnlinePaymentComplete", p);
        return new Outcome(r.Ok, r.Message, r.Get<string?>("Status"), r.Get<int?>("ReceiptId"), r.Get<string?>("ReceiptNo"));
    }

    /// <summary>
    /// Asks Razorpay whether a waiting (or failed-looking) order was paid after all, and makes the receipt if so.
    /// Captures an authorised payment first. Returns null when there is nothing new.
    /// </summary>
    public static async Task<Outcome?> ReconcileAsync(SchoolDb db, PaymentGateway gateway, string? schoolCode, Dictionary<string, object?> row)
    {
        if (row["Status"] is not ("Created" or "Failed") || row["Provider"] is not PaymentGateway.Razorpay || row["GatewayOrderId"] is not string orderId) return null;
        foreach (var pay in await gateway.OrderPaymentsAsync(schoolCode, orderId))
        {
            var p = pay;
            if (p.Status == "authorized") p = await gateway.CaptureAsync(schoolCode, p.Id, p.AmountPaise) ?? p;
            if (p.Status == "captured" && p.OrderId == orderId)
                return await CompleteAsync(db, Convert.ToInt32(row["OnlinePaymentId"]), p.Id, p.Method, p.AmountPaise / 100m);
        }
        return null;
    }
}

/// <summary>
/// "My Fees" in the student login (MY_FEES): the child's fees to pay, online payment through the school's gateway,
/// the receipts to download and the online payment history. A student login only ever sees and pays its own fees;
/// the amount is always the balance worked out on the server.
/// </summary>
[ApiController, Authorize, Route("api/my-fees")]
public class MyFeesController(SchoolDb db, PaymentGateway gateway, IWebHostEnvironment env) : ControllerBase
{
    private int? Me => User.IsStudent() ? User.StudentId() : null;
    private static readonly object NotStudent = new { message = "Only a student login can pay fees here." };

    [HttpGet, ScreenRight("MY_FEES", Right = RightType.View)]
    public async Task<IActionResult> Get()
    {
        if (Me is not int me) return Ok(new { forStudents = true });
        // the late fee earned up to today is added first (when the school charges it at collection), as at the counter
        var fineNote = "";
        var s = await db.FetchOneAsync("Fees.FetchFeeSetting");
        if (s is not null && s["FinesOnCollect"] is true && s["ActiveRules"] is not 0)
        {
            var p = new DynamicParameters(new { AsOn = (DateTime?)null, ClassId = (int?)null, StudentId = me, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
            p.Add("Added", dbType: DbType.Int32, direction: ParameterDirection.Output);
            var r = await db.MergeAsync("Fees.MergeFineApply", p);
            if (r.Ok && (r.Get<int?>("Added") ?? 0) > 0) fineNote = r.Message;
        }
        var info = gateway.Info(User.SchoolCode());
        return Ok(new
        {
            dues = await db.FetchAsync("Fees.FetchStudentDues", new { StudentId = me, OpenOnly = true }),
            receipts = await db.FetchAsync("Fees.FetchFeeReceipts", new { FromDate = (DateTime?)null, ToDate = (DateTime?)null, CounterId = (short?)null, StudentId = me }),
            payments = (await db.FetchAsync("Fees.FetchOnlinePayments", new { StudentId = me })).Take(30),
            gateway = new { provider = info.Provider, enabled = info.Enabled, keyId = info.KeyId, testMode = info.TestMode },
            fineNote,
        });
    }

    /// <summary>The student's own receipt, for the PDF download.</summary>
    [HttpGet("receipts/{receiptId:int}"), ScreenRight("MY_FEES", Right = RightType.View)]
    public async Task<IActionResult> Receipt(int receiptId)
    {
        if (Me is not int me) return BadRequest(NotStudent);
        var head = await db.FetchOneAsync("Fees.FetchFeeReceipt", new { ReceiptId = receiptId });
        if (head is null || Convert.ToInt32(head["StudentId"]) != me) return NotFound(new { message = "Receipt not found." });
        return Ok(new
        {
            receipt = head,
            lines = await db.FetchAsync("Fees.FetchFeeReceiptLines", new { ReceiptId = receiptId }),
            payments = await db.FetchAsync("Fees.FetchFeeReceiptPayments", new { ReceiptId = receiptId }),
        });
    }

    /// <summary>Starts a payment for the ticked fee lines and opens the gateway order.</summary>
    [HttpPost("pay"), ScreenRight("MY_FEES", Right = RightType.Add)]
    public async Task<IActionResult> Pay(OnlinePayRequest req)
    {
        if (Me is not int me) return BadRequest(NotStudent);
        var school = User.SchoolCode();
        var info = gateway.Info(school);
        if (!info.Enabled) return BadRequest(new { message = "Online payment is not available yet. Please pay at the school office." });
        var ids = (req.DemandIds ?? []).Distinct().Take(101).ToList();

        var p = new DynamicParameters(new { StudentId = me, DemandIdsJson = JsonSerializer.Serialize(ids), info.Provider, CreatedUserId = User.UserId(), LoginId = User.LoginId() });
        p.Add("OnlinePaymentId", dbType: DbType.Int32, direction: ParameterDirection.Output);
        p.Add("OrderNo", dbType: DbType.String, size: 30, direction: ParameterDirection.Output);
        p.Add("Amount", dbType: DbType.Decimal, precision: 12, scale: 2, direction: ParameterDirection.Output);
        var r = await db.MergeAsync("Fees.MergeOnlinePaymentCreate", p);
        if (!r.Ok) return BadRequest(new { message = r.Message });
        var id = r.Get<int>("OnlinePaymentId");
        var orderNo = r.Get<string?>("OrderNo") ?? $"OP-{id}";
        var amount = r.Get<decimal>("Amount");

        string orderId;
        if (info.Provider == PaymentGateway.Demo) orderId = $"demo_order_{Guid.NewGuid():N}"[..30];
        else
        {
            var (gid, error) = await gateway.CreateOrderAsync(school, (long)Math.Round(amount * 100), orderNo,
                new Dictionary<string, string> { ["school"] = school ?? "", ["order"] = orderNo, ["studentId"] = me.ToString() });
            if (gid is null)
            {
                await db.MergeAsync("Fees.MergeOnlinePaymentOrder", new DynamicParameters(new { OnlinePaymentId = id, GatewayOrderId = (string?)null, FailMessage = error }));
                return BadRequest(new { message = error ?? "The payment gateway did not accept the order." });
            }
            orderId = gid;
        }
        var o = await db.MergeAsync("Fees.MergeOnlinePaymentOrder", new DynamicParameters(new { OnlinePaymentId = id, GatewayOrderId = orderId, FailMessage = (string?)null }));
        if (!o.Ok) return BadRequest(new { message = o.Message });
        return Ok(new { onlinePaymentId = id, orderNo, amount, amountPaise = (long)Math.Round(amount * 100), provider = info.Provider, keyId = info.KeyId, gatewayOrderId = orderId });
    }

    private async Task<Dictionary<string, object?>?> MineAsync(int id)
    {
        var row = await db.FetchOneAsync("Fees.FetchOnlinePayment", new { OnlinePaymentId = id, GatewayOrderId = (string?)null });
        return row is not null && Me is int me && Convert.ToInt32(row["StudentId"]) == me ? row : null;
    }

    private IActionResult Answer(OnlinePayments.Outcome x)
        => x.Ok ? Ok(new { message = x.Message, status = x.Status, receiptId = x.ReceiptId, receiptNo = x.ReceiptNo }) : BadRequest(new { message = x.Message });

    /// <summary>
    /// The checkout came back with a payment. Its signature is checked, then the payment is read from Razorpay itself
    /// (status, order, amount) before any receipt is made; an authorised payment is captured first.
    /// </summary>
    [HttpPost("pay/{id:int}/verify"), ScreenRight("MY_FEES", Right = RightType.Add)]
    public async Task<IActionResult> Verify(int id, OnlinePayVerifyRequest req)
    {
        if (await MineAsync(id) is not { } row) return NotFound(new { message = "Payment not found." });
        var school = User.SchoolCode();
        var orderId = row["GatewayOrderId"] as string;
        if (row["Provider"] is not PaymentGateway.Razorpay || orderId is null || req.GatewayOrderId != orderId || string.IsNullOrWhiteSpace(req.GatewayPaymentId)
            || !gateway.CheckoutSignatureOk(school, orderId, req.GatewayPaymentId, req.Signature))
            return BadRequest(new { message = "The payment could not be confirmed. If money was taken, it will show here within a few minutes." });

        var pay = await gateway.FetchPaymentAsync(school, req.GatewayPaymentId);
        if (pay is { Status: "authorized" }) pay = await gateway.CaptureAsync(school, pay.Id, pay.AmountPaise);
        if (pay is null || pay.OrderId != orderId || pay.Status != "captured")
            return Ok(new { message = "The bank is still confirming the payment. It will show here within a few minutes.", status = "Created" });
        return Answer(await OnlinePayments.CompleteAsync(db, id, pay.Id, pay.Method, pay.AmountPaise / 100m));
    }

    /// <summary>The checkout was closed or the payment failed.</summary>
    [HttpPost("pay/{id:int}/failed"), ScreenRight("MY_FEES", Right = RightType.Add)]
    public async Task<IActionResult> Failed(int id, OnlinePayFailedRequest req)
    {
        if (Me is not int me) return BadRequest(NotStudent);
        var r = await db.MergeAsync("Fees.MergeOnlinePaymentFailed", new DynamicParameters(new { OnlinePaymentId = id, StudentId = me, Message = req.Message?.Trim() is { Length: > 0 } m ? m[..Math.Min(m.Length, 250)] : null }));
        return Ok(new { message = r.Message });
    }

    /// <summary>"Check again": asks the gateway whether a waiting payment went through.</summary>
    [HttpPost("pay/{id:int}/check"), ScreenRight("MY_FEES", Right = RightType.View)]
    public async Task<IActionResult> Check(int id)
    {
        if (await MineAsync(id) is not { } row) return NotFound(new { message = "Payment not found." });
        var x = await OnlinePayments.ReconcileAsync(db, gateway, User.SchoolCode(), row);
        if (x is not null) return Answer(x);
        var now = await db.FetchOneAsync("Fees.FetchOnlinePayment", new { OnlinePaymentId = id, GatewayOrderId = (string?)null });
        return Ok(new { message = now?["Status"] is "Created" ? "No payment has reached the school for this yet." : "Nothing new.", status = now?["Status"], receiptId = now?["ReceiptId"], receiptNo = now?["ReceiptNo"] });
    }

    /// <summary>Development only: the pretend checkout of the Demo gateway (no money moves).</summary>
    [HttpPost("pay/{id:int}/demo"), ScreenRight("MY_FEES", Right = RightType.Add)]
    public async Task<IActionResult> DemoPay(int id, OnlinePayDemoRequest req)
    {
        if (!env.IsDevelopment() || gateway.Info(User.SchoolCode()).Provider != PaymentGateway.Demo) return NotFound(new { message = "This is not available on this server." });
        if (await MineAsync(id) is not { } row || row["Provider"] is not PaymentGateway.Demo) return NotFound(new { message = "Payment not found." });
        if (!req.Succeed) return await Failed(id, new OnlinePayFailedRequest("Payment cancelled (demo)."));
        var method = (req.Method ?? "upi").ToLowerInvariant() switch { "gpay" or "phonepe" or "paytm" or "upi" => "upi", "card" or "debit" or "credit" => "card", "netbanking" => "netbanking", "wallet" => "wallet", _ => "upi" };
        return Answer(await OnlinePayments.CompleteAsync(db, id, $"demo_pay_{Guid.NewGuid():N}"[..30], method, Convert.ToDecimal(row["Amount"])));
    }
}

/// <summary>
/// Online Payments for the office (FEE_ONLINE_PAYMENTS): every online payment with its receipt, payments still
/// waiting, those kept as credit and those the office must look at; "Check with the gateway" and "Close".
/// </summary>
[ApiController, Authorize, Route("api/fees/online")]
public class FeeOnlinePaymentsController(SchoolDb db, PaymentGateway gateway) : ControllerBase
{
    [HttpGet, ScreenRight("FEE_ONLINE_PAYMENTS", Right = RightType.View)]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
    {
        var t = to ?? DateOnly.FromDateTime(DateTime.Today);
        var f = from ?? t.AddDays(-30);
        if (f > t || t > f.AddDays(370)) return BadRequest(new { message = "Choose a date range of at most a year." });
        var school = User.SchoolCode();
        var info = gateway.Info(school);
        return Ok(new
        {
            rows = await db.FetchAsync("Fees.FetchOnlinePayments", new { StudentId = (int?)null, FromDate = Dt.Of(f), ToDate = Dt.Of(t) }),
            gateway = new
            {
                provider = info.Provider, enabled = info.Enabled, testMode = info.TestMode,
                keyId = info.KeyId is { Length: > 12 } k ? $"{k[..12]}…" : info.KeyId,
                webhookSecret = gateway.HasWebhookSecret(school), webhookPath = $"/api/pay/razorpay/{school}",
            },
        });
    }

    [HttpPost("{id:int}/check"), ScreenRight("FEE_ONLINE_PAYMENTS", Right = RightType.Edit)]
    public async Task<IActionResult> Check(int id)
    {
        var row = await db.FetchOneAsync("Fees.FetchOnlinePayment", new { OnlinePaymentId = id, GatewayOrderId = (string?)null });
        if (row is null) return NotFound(new { message = "Payment not found." });
        var x = await OnlinePayments.ReconcileAsync(db, gateway, User.SchoolCode(), row);
        if (x is null) return Ok(new { message = row["Provider"] is PaymentGateway.Razorpay ? "The gateway has no completed payment for this order." : "Nothing to check for this payment." });
        return x.Ok ? Ok(new { message = x.Message }) : BadRequest(new { message = x.Message });
    }

    [HttpPost("{id:int}/resolve"), ScreenRight("FEE_ONLINE_PAYMENTS", Right = RightType.Edit)]
    public async Task<IActionResult> Resolve(int id, OnlinePayResolveRequest req)
    {
        var r = await db.MergeAsync("Fees.MergeOnlinePaymentResolve", new DynamicParameters(new
        {
            OnlinePaymentId = id, Note = req.Note?.Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, 250)] : null, CreatedUserId = User.UserId(), LoginId = User.LoginId(),
        }));
        return r.Ok ? Ok(new { message = r.Message }) : BadRequest(new { message = r.Message });
    }
}

/// <summary>
/// Razorpay webhook (payment.captured, order.paid, payment.failed). No sign-in: the body's HMAC with the school's webhook
/// secret proves it came from Razorpay. This is what makes the receipt when the parent closes the browser right after paying.
/// Unknown orders are acknowledged (200) so Razorpay stops retrying; a bad signature is refused.
/// </summary>
[ApiController, AllowAnonymous, Route("api/pay/razorpay")]
public class RazorpayWebhookController(SchoolDirectory directory, PaymentGateway gateway, ILogger<RazorpayWebhookController> log) : ControllerBase
{
    [HttpPost("{schoolCode}"), RequestSizeLimit(256_000)]
    public async Task<IActionResult> Webhook(string schoolCode)
    {
        if (schoolCode.Length is < 3 or > 20) return NotFound();
        using var ms = new MemoryStream();
        await Request.Body.CopyToAsync(ms);
        var body = ms.ToArray();
        var school = await directory.FindAsync(schoolCode);
        if (school is null || !gateway.WebhookSignatureOk(school.SchoolCode, body, Request.Headers["X-Razorpay-Signature"].ToString()))
            return BadRequest(new { message = "Signature not valid." });

        JsonElement json;
        try { json = JsonSerializer.Deserialize<JsonElement>(body); } catch (JsonException) { return BadRequest(new { message = "Not JSON." }); }
        var evt = json.TryGetProperty("event", out var e) ? e.GetString() : null;
        if (!json.TryGetProperty("payload", out var payload) || !payload.TryGetProperty("payment", out var pw) || !pw.TryGetProperty("entity", out var entity))
            return Ok(new { ok = true });
        var pay = PaymentGateway.ToPayment(entity);
        if (pay.OrderId is null) return Ok(new { ok = true });

        var db = new SchoolDb(directory.ConnectionStringFor(school));
        var row = await db.FetchOneAsync("Fees.FetchOnlinePayment", new { OnlinePaymentId = (int?)null, GatewayOrderId = pay.OrderId });
        if (row is null) return Ok(new { ok = true });
        var id = Convert.ToInt32(row["OnlinePaymentId"]);

        if (evt is "payment.captured" or "order.paid" && pay.Status == "captured")
        {
            var x = await OnlinePayments.CompleteAsync(db, id, pay.Id, pay.Method, pay.AmountPaise / 100m);
            if (!x.Ok) log.LogWarning("Online payment {Id} ({School}): {Message}", id, school.SchoolCode, x.Message);
        }
        else if (evt == "payment.failed")
            await db.MergeAsync("Fees.MergeOnlinePaymentFailed", new DynamicParameters(new { OnlinePaymentId = id, StudentId = (int?)null, Message = pay.Error ?? "Payment failed at the bank." }));
        return Ok(new { ok = true });
    }
}
