using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.Tokens;
using SchoolErp.Api.Data;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Controllers;

/*
 * Centralized AMC console for the vendor's Super Admins (never for school users).
 *  - Off unless the server is the vendor's console server: Vendor:ConsoleEnabled = true. Everywhere else every
 *    /api/vendor call answers 404, as if it did not exist. Vendor:AllowedIps (optional) limits it to office IPs.
 *  - Super Admins live in Central.SuperAdmin and get a token for a different audience (Vendor:Audience), so a
 *    school login's token is never accepted here and a Super Admin token is never accepted by school screens.
 *  - Licences are signed here with the private key at Vendor:AmcPrivateKeyPath (only on the console server).
 */
public static class VendorAuth
{
    public const string Scheme = "Vendor";
    public const string Role = "SuperAdmin";
    public static string Audience(IConfiguration c) => c["Vendor:Audience"] ?? "SchoolErp.Console";
}

/// <summary>404 unless this server is the vendor console (and, when configured, the caller's IP is allowed).</summary>
public class VendorConsoleAttribute : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext ctx, ActionExecutionDelegate next)
    {
        var config = ctx.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
        var allowed = config.GetSection("Vendor:AllowedIps").Get<string[]>() ?? [];
        var ip = ctx.HttpContext.Connection.RemoteIpAddress?.ToString() ?? "";
        if (!config.GetValue("Vendor:ConsoleEnabled", false) || (allowed.Length > 0 && !allowed.Contains(ip)))
        {
            ctx.Result = new NotFoundResult();
            return;
        }
        await next();
    }
}

public record VendorLoginRequest(string UserName, string Password);
public record AmcRecordRequest(DateOnly StartDate, DateOnly ExpiryDate, decimal Amount, decimal GstRate, string TaxMode, string? Remarks);
public record InvoiceRequest(DateOnly? InvoiceDate);
public record ReasonRequest(string Reason);
public record VerifyPaymentRequest(DateOnly PaidOn, string PaymentMode, string? PaymentReference, decimal AmountReceived);
public record SchoolDetailsRequest(string SchoolName, string? BillingName, string? Address, string? Gstin, string? StateName, string? StateCode,
    string? ContactPerson, string? Email, string? MobileNo);
public record VendorProfileRequest(string CompanyName, string? Address, string? Gstin, string? Pan, string? StateName, string? StateCode, string? Phone,
    string? Email, string? BankName, string? BankAccountName, string? BankAccountNo, string? BankIfsc, string? UpiId, string InvoicePrefix,
    decimal DefaultGstRate, string? SacCode, decimal? DefaultAmcAmount, short PaymentTermsDays, string? InvoiceNotes);

/*
 * AMC workflow per school (every step is a Super Admin action and is written to Central.AmcAudit):
 *   1. New AMC / renewal period: dates, AMC amount, GST rate, CGST + SGST or IGST -> Draft (access unchanged)
 *   2. Generate invoice (numbered per financial year, PDF made in the console)  -> Invoiced
 *   3. Upload the payment receipt / invoice copy                              -> Payment Received (still unchanged)
 *   4. Verify payment (date, mode, reference, amount)  -> licence signed, Paid + Confirmed -> access opens / extends
 * A school's access is decided only by step 4 (and the vendor command line), never by an upload.
 */
[ApiController, Route("api/vendor"), VendorConsole]
public class VendorController(CentralDb central, SchoolDirectory directory, AmcService amc, PhotoStore store, IConfiguration config) : ControllerBase
{
    private const string Super = VendorAuth.Role;
    private string Me => User.Identity?.Name ?? "?";
    private string? Ip => HttpContext.Connection.RemoteIpAddress?.ToString();
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.Now);
    private static DateOnly? D(object? v) => v switch { DateOnly d => d, DateTime t => DateOnly.FromDateTime(t), _ => null };
    private static DateTime Dt(DateOnly d) => d.ToDateTime(TimeOnly.MinValue);
    private IActionResult Done(MergeResult r, object? extra = null) => r.Ok ? Ok(extra ?? new { message = r.Message }) : BadRequest(new { message = r.Message });

    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(VendorLoginRequest req)
    {
        var fail = Unauthorized(new { message = "Invalid username or password." });
        if (string.IsNullOrWhiteSpace(req.UserName)) return fail;
        var u = await central.FetchOneAsync("Central.FetchSuperAdminForLogin", new { UserName = req.UserName.Trim() });
        if (u is not null && u["LockedUntil"] is DateTime until && until > DateTime.Now)
            return StatusCode(423, new { message = $"Too many failed attempts. Try again after {until:hh:mm tt}." });
        var ok = u is not null && (bool)u["IsActive"]! && PasswordHasher.Verify(req.Password ?? "", (string)u["PasswordHash"]!);
        await central.MergeAsync("Central.MergeSuperAdminLogin", new DynamicParameters(new { UserName = req.UserName.Trim(), Success = ok, IpAddress = Ip }));
        if (!ok) return fail;

        var expires = DateTime.UtcNow.AddHours(4);
        var token = new JwtSecurityToken(
            issuer: config["Jwt:Issuer"], audience: VendorAuth.Audience(config), expires: expires,
            claims: [new(ClaimTypes.Name, (string)u!["UserName"]!), new(ClaimTypes.Role, VendorAuth.Role), new("display_name", (string)u["DisplayName"]!)],
            signingCredentials: new SigningCredentials(TokenService.SigningKey(config), SecurityAlgorithms.HmacSha256));
        return Ok(new { token = new JwtSecurityTokenHandler().WriteToken(token), expiresUtc = expires, displayName = u["DisplayName"], canSign = CanSign() });
    }

    private bool CanSign() => System.IO.File.Exists(config["Vendor:AmcPrivateKeyPath"] ?? "");

    private static string StatusOf(IDictionary<string, object?> r, out int? left, out DateOnly? expiry)
    {
        var p = AmcLicence.Verify(r["LicenceToken"] as string);
        var ok = p is not null && string.Equals(p.SchoolCode, (string)r["SchoolCode"]!, StringComparison.OrdinalIgnoreCase);
        expiry = ok ? p!.ExpiryDate : null;
        left = ok ? p!.ExpiryDate.DayNumber - Today.DayNumber : null;
        return r["SchoolAmcId"] is null ? "NoAmc" : !ok ? "Invalid"
            : left < 0 ? "Expired" : left <= AmcService.WarningDays ? "Warning" : left <= AmcService.ReminderDays ? "Reminder" : "Active";
    }

    /// <summary>Every school: AMC dates, the status the school sees now, and its open renewal (invoice / payment).</summary>
    [HttpGet("schools"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Schools()
    {
        var rows = await central.FetchAsync("Central.FetchAmcOverview");
        var list = rows.Select(r =>
        {
            var status = StatusOf(r, out var left, out var expiry);
            return new
            {
                schoolCode = r["SchoolCode"], schoolName = r["SchoolName"], hostingType = r["HostingType"], schoolActive = r["SchoolActive"],
                email = r["Email"], mobileNo = r["MobileNo"], gstin = r["Gstin"], stateCode = r["StateCode"],
                schoolAmcId = r["SchoolAmcId"], purchaseDate = r["FirstPurchaseDate"] ?? r["PurchaseDate"], startDate = r["AmcStartDate"],
                expiryDate = expiry?.ToString("yyyy-MM-dd"), paidOn = r["PaidOn"], amount = r["Amount"], totalAmount = r["TotalAmount"],
                amcCount = r["AmcCount"], invoiceCount = r["InvoiceCount"],
                openAmcId = r["PendingAmcId"], openStartDate = r["PendingStartDate"], openExpiryDate = r["PendingExpiryDate"],
                openTotal = r["PendingTotal"], openInvoiceNo = r["PendingInvoiceNo"], openInvoiceDate = r["PendingInvoiceDate"],
                openPaymentStatus = r["PendingPaymentStatus"], openRenewalStatus = r["PendingRenewalStatus"],
                status, daysLeft = left, blocked = status is "NoAmc" or "Invalid" or "Expired",
            };
        }).ToList();
        var profile = await central.FetchOneAsync("Central.FetchVendorProfile");
        return Ok(new { schools = list, canSign = CanSign(), today = Today.ToString("yyyy-MM-dd"), vendorStateCode = profile?["StateCode"] });
    }

    /// <summary>One school: details, every AMC period, invoices and documents.</summary>
    [HttpGet("schools/{code}"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> School(string code)
    {
        var details = await central.FetchOneAsync("Central.FetchSchoolDetails", new { SchoolCode = code });
        if (details is null) return NotFound(new { message = "School not found." });
        var records = await central.FetchAsync("Central.FetchAmcRecords", new { SchoolCode = code });
        foreach (var r in records)
        {
            r["LicenceValid"] = r["LicenceToken"] is string t && AmcLicence.Verify(t) is not null;
            r.Remove("LicenceToken");
        }
        var docs = await central.FetchAsync("Central.FetchAmcDocuments", new { SchoolCode = code });
        foreach (var d in docs) d.Remove("FilePath");
        return Ok(new
        {
            details, records, documents = docs,
            invoices = await central.FetchAsync("Central.FetchAmcInvoices", new { SchoolCode = code }),
            profile = await central.FetchOneAsync("Central.FetchVendorProfile"),
        });
    }

    [HttpPut("schools/{code}"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> SaveSchool(string code, SchoolDetailsRequest req)
    {
        var r = await central.MergeAsync("Central.MergeSchoolDetails", new DynamicParameters(new
        {
            SchoolCode = code, req.SchoolName, req.BillingName, req.Address, req.Gstin, req.StateName, req.StateCode,
            req.ContactPerson, req.Email, req.MobileNo, CreatedBy = Me,
        }));
        if (r.Ok) directory.Forget(code);
        return Done(r);
    }

    /// <summary>New AMC / renewal period (Draft; access unchanged until its payment is verified).</summary>
    [HttpPost("schools/{code}/amc"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> NewAmc(string code, AmcRecordRequest req)
    {
        var p = new DynamicParameters(new
        {
            EditId = 0, SchoolCode = code, AmcStartDate = Dt(req.StartDate), AmcExpiryDate = Dt(req.ExpiryDate), req.Amount, req.GstRate, req.TaxMode,
            req.Remarks, CreatedBy = Me,
        });
        p.Add("SchoolAmcId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await central.MergeAsync("Central.MergeAmcRecord", p);
        return Done(r, new { message = r.Message, schoolAmcId = r.Ok ? r.Get<int?>("SchoolAmcId") : null });
    }

    /// <summary>Edits a period. A paid period whose dates change gets a newly signed licence (access follows at once).</summary>
    [HttpPut("amc/{id:int}"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> EditAmc(int id, AmcRecordRequest req)
    {
        var rec = await central.FetchOneAsync("Central.FetchAmcRecords", new { SchoolAmcId = id });
        if (rec is null) return NotFound(new { message = "AMC period not found." });
        var code = (string)rec["SchoolCode"]!;
        string? token = null;
        var paid = (string)rec["PaymentStatus"]! == "Paid";
        if (paid && (D(rec["AmcStartDate"]) != req.StartDate || D(rec["AmcExpiryDate"]) != req.ExpiryDate))
        {
            token = await SignAsync(new AmcPayload(code, (string)rec["LicenceNo"]!, D(rec["PurchaseDate"])!.Value is var pd && pd > req.StartDate ? req.StartDate : pd,
                req.StartDate, req.ExpiryDate, DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
            if (token is null) return BadRequest(new { message = "This server cannot sign licences (Vendor:AmcPrivateKeyPath), so the dates of a paid AMC cannot change here." });
        }
        var p = new DynamicParameters(new
        {
            EditId = id, SchoolCode = code, AmcStartDate = Dt(req.StartDate), AmcExpiryDate = Dt(req.ExpiryDate), req.Amount, req.GstRate, req.TaxMode,
            req.Remarks, LicenceToken = token, CreatedBy = Me,
        });
        p.Add("SchoolAmcId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        var r = await central.MergeAsync("Central.MergeAmcRecord", p);
        if (r.Ok && token is not null) amc.Forget(code);
        return Done(r);
    }

    [HttpPost("amc/{id:int}/cancel"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> CancelAmc(int id, ReasonRequest req)
        => Done(await central.MergeAsync("Central.MergeAmcCancel", new DynamicParameters(new { SchoolAmcId = id, req.Reason, CreatedBy = Me })));

    // ---------------- invoices ----------------

    /// <summary>Issues the invoice of a period with the seller and buyer details as they are today.</summary>
    [HttpPost("amc/{id:int}/invoice"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Invoice(int id, InvoiceRequest req)
    {
        var rec = await central.FetchOneAsync("Central.FetchAmcRecords", new { SchoolAmcId = id });
        if (rec is null) return NotFound(new { message = "AMC period not found." });
        var seller = await central.FetchOneAsync("Central.FetchVendorProfile");
        var buyer = await central.FetchOneAsync("Central.FetchSchoolDetails", new { SchoolCode = rec["SchoolCode"] });
        if (seller is null || string.IsNullOrWhiteSpace(seller["CompanyName"] as string) || (string)seller["CompanyName"]! == "Your Company Name")
            return BadRequest(new { message = "Fill in your company details first (Settings → Invoice settings)." });
        var opts = new System.Text.Json.JsonSerializerOptions { DictionaryKeyPolicy = System.Text.Json.JsonNamingPolicy.CamelCase };
        var p = new DynamicParameters(new
        {
            Action = "Generate", SchoolAmcId = id, InvoiceDate = req.InvoiceDate is { } d ? Dt(d) : (DateTime?)null,
            SellerJson = System.Text.Json.JsonSerializer.Serialize(seller, opts), BuyerJson = System.Text.Json.JsonSerializer.Serialize(buyer, opts), CreatedBy = Me,
        });
        p.Add("AmcInvoiceId", dbType: System.Data.DbType.Int32, direction: System.Data.ParameterDirection.Output);
        p.Add("InvoiceNo", dbType: System.Data.DbType.String, size: 30, direction: System.Data.ParameterDirection.Output);
        var r = await central.MergeAsync("Central.MergeAmcInvoice", p);
        return Done(r, new { message = r.Message, amcInvoiceId = r.Ok ? r.Get<int?>("AmcInvoiceId") : null, invoiceNo = r.Ok ? r.Get<string>("InvoiceNo") : null });
    }

    [HttpPost("invoices/{id:int}/cancel"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> CancelInvoice(int id, ReasonRequest req)
    {
        var p = new DynamicParameters(new { Action = "Cancel", AmcInvoiceId = id, req.Reason, CreatedBy = Me });
        p.Add("InvoiceNo", dbType: System.Data.DbType.String, size: 30, direction: System.Data.ParameterDirection.Output);
        return Done(await central.MergeAsync("Central.MergeAmcInvoice", p));
    }

    /// <summary>One invoice with its seller / buyer details, for the PDF.</summary>
    [HttpGet("invoices/{id:int}"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> InvoiceOne(int id)
        => await central.FetchOneAsync("Central.FetchAmcInvoices", new { AmcInvoiceId = id }) is { } inv ? Ok(inv) : NotFound(new { message = "Invoice not found." });

    [HttpGet("invoices"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Invoices([FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
        => Ok(await central.FetchAsync("Central.FetchAmcInvoices", new { FromDate = from is { } f ? Dt(f) : (DateTime?)null, ToDate = to is { } t ? Dt(t) : (DateTime?)null }));

    // ---------------- documents ----------------

    /// <summary>Uploads a payment receipt / invoice copy / purchase order. A receipt does NOT open access.</summary>
    [HttpPost("amc/{id:int}/documents"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super), RequestSizeLimit(6_000_000)]
    public async Task<IActionResult> Upload(int id, IFormFile? file, [FromForm] string documentType, [FromForm] string? remarks)
    {
        if (file is null || file.Length == 0) return BadRequest(new { message = "Choose the file." });
        if (file.Length > PhotoStore.MaxDocumentBytes) return BadRequest(new { message = "The file must be 5 MB or smaller." });
        var rec = await central.FetchOneAsync("Central.FetchAmcRecords", new { SchoolAmcId = id });
        if (rec is null) return NotFound(new { message = "AMC period not found." });
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var type = PhotoStore.SniffDocument(bytes);
        if (type is null) return BadRequest(new { message = "The file must be a PDF, JPG or PNG." });
        var rel = await store.SaveVendorFileAsync((string)rec["SchoolCode"]!, id, bytes, type);
        var p = new DynamicParameters(new
        {
            SchoolAmcId = id, DocumentType = documentType, FileName = Path.GetFileName(file.FileName), FilePath = rel, ContentType = type,
            SizeBytes = bytes.Length, Remarks = remarks, CreatedBy = Me,
        });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await central.MergeAsync("Central.MergeAmcDocument", p);
        if (!r.Ok) store.Delete(PhotoStore.VendorArea, rel);
        return Done(r);
    }

    [HttpGet("documents/{id:int}/file"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> DocumentFile(int id)
    {
        var d = await central.FetchOneAsync("Central.FetchAmcDocuments", new { AmcDocumentId = id });
        var full = d is null ? null : store.Find(PhotoStore.VendorArea, d["FilePath"] as string);
        if (full is null) return NotFound(new { message = "File not found." });
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(full, (string)d!["ContentType"]!);
    }

    [HttpDelete("documents/{id:int}"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> RemoveDocument(int id)
    {
        var p = new DynamicParameters(new { AmcDocumentId = id, Remove = true, CreatedBy = Me });
        p.Add("OldFilePath", dbType: System.Data.DbType.String, size: 500, direction: System.Data.ParameterDirection.Output);
        var r = await central.MergeAsync("Central.MergeAmcDocument", p);
        if (r.Ok) store.Delete(PhotoStore.VendorArea, r.Get<string>("OldFilePath"));
        return Done(r);
    }

    // ---------------- payment verification (the only step that changes access) ----------------

    [HttpPost("amc/{id:int}/verify"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Verify(int id, VerifyPaymentRequest req)
    {
        var rec = await central.FetchOneAsync("Central.FetchAmcRecords", new { SchoolAmcId = id });
        if (rec is null) return NotFound(new { message = "AMC period not found." });
        var code = (string)rec["SchoolCode"]!;
        var token = await SignAsync(new AmcPayload(code, (string)rec["LicenceNo"]!, D(rec["PurchaseDate"])!.Value, D(rec["AmcStartDate"])!.Value,
            D(rec["AmcExpiryDate"])!.Value, DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
        if (token is null) return BadRequest(new { message = "This server cannot sign licences (Vendor:AmcPrivateKeyPath is not set)." });
        var r = await central.MergeAsync("Central.MergeAmcVerifyPayment", new DynamicParameters(new
        {
            SchoolAmcId = id, PaidOn = Dt(req.PaidOn), req.PaymentMode, req.PaymentReference, req.AmountReceived, LicenceToken = token, CreatedBy = Me,
        }));
        if (r.Ok) amc.Forget(code);       // the school's access follows at once on this server
        return Done(r);
    }

    // ---------------- settings, reports, log ----------------

    [HttpGet("settings"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Settings() => Ok(await central.FetchOneAsync("Central.FetchVendorProfile"));

    [HttpPut("settings"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> SaveSettings(VendorProfileRequest req)
        => Done(await central.MergeAsync("Central.MergeVendorProfile", new DynamicParameters(new
        {
            req.CompanyName, req.Address, req.Gstin, req.Pan, req.StateName, req.StateCode, req.Phone, req.Email, req.BankName, req.BankAccountName,
            req.BankAccountNo, req.BankIfsc, req.UpiId, req.InvoicePrefix, req.DefaultGstRate, req.SacCode, req.DefaultAmcAmount,
            req.PaymentTermsDays, req.InvoiceNotes, CreatedBy = Me,
        })));

    /// <summary>
    /// Reports for a date range: payments pending (invoiced / receipt to verify), overdue (invoice past its due date,
    /// or school blocked), renewals due (current AMC ending in the next 90 days with no renewal paid), collections
    /// (payments verified in the range, with GST split) and renewal history (periods starting in the range).
    /// </summary>
    [HttpGet("reports"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> Reports([FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from) return BadRequest(new { message = "'To' date must be on or after 'From' date." });
        var all = await central.FetchAsync("Central.FetchAmcRecords");
        var overview = await central.FetchAsync("Central.FetchAmcOverview");
        object Row(IDictionary<string, object?> r, object? extra = null) => new
        {
            schoolAmcId = r["SchoolAmcId"], schoolCode = r["SchoolCode"], schoolName = r["SchoolName"], amcType = r["AmcType"],
            startDate = r["AmcStartDate"], expiryDate = r["AmcExpiryDate"], amount = r["Amount"], cgst = r["CgstAmount"], sgst = r["SgstAmount"],
            igst = r["IgstAmount"], total = r["TotalAmount"], invoiceNo = r["InvoiceNo"], invoiceDate = r["InvoiceDate"], dueDate = r["InvoiceDueDate"],
            paymentStatus = r["PaymentStatus"], renewalStatus = r["RenewalStatus"], paidOn = r["PaidOn"], paymentMode = r["PaymentMode"],
            paymentReference = r["PaymentReference"], amountReceived = r["AmountReceived"], verifiedBy = r["VerifiedBy"],
            daysOverdue = D(r["InvoiceDueDate"]) is { } due && (string)r["PaymentStatus"]! != "Paid" ? Math.Max(0, Today.DayNumber - due.DayNumber) : 0,
            extra,
        };
        var open = all.Where(r => (string)r["PaymentStatus"]! != "Paid" && (string)r["RenewalStatus"]! != "Cancelled").ToList();
        var pending = open.Where(r => r["InvoiceNo"] is not null || (string)r["PaymentStatus"]! == "Received").Select(r => Row(r)).ToList();
        var overdueInvoices = open.Where(r => D(r["InvoiceDueDate"]) is { } due && due < Today).Select(r => Row(r)).ToList();
        var blocked = overview.Select(o => new { o, status = StatusOf(o, out var left, out var exp), left, exp })
            .Where(x => x.status is "Expired" or "NoAmc" or "Invalid")
            .Select(x => new { schoolCode = x.o["SchoolCode"], schoolName = x.o["SchoolName"], status = x.status, expiryDate = x.exp?.ToString("yyyy-MM-dd"), daysLeft = x.left }).ToList();
        var renewalsDue = overview.Select(o => new { o, status = StatusOf(o, out var left, out var exp), left, exp })
            .Where(x => x.left is >= 0 and <= 90 && !all.Any(r => Equals(r["SchoolCode"], x.o["SchoolCode"]) && (string)r["PaymentStatus"]! == "Paid"
                                                              && D(r["AmcStartDate"]) > x.exp))
            .Select(x => new
            {
                schoolCode = x.o["SchoolCode"], schoolName = x.o["SchoolName"], expiryDate = x.exp?.ToString("yyyy-MM-dd"), daysLeft = x.left, status = x.status,
                openRenewal = x.o["PendingAmcId"] is not null, openInvoiceNo = x.o["PendingInvoiceNo"], openPaymentStatus = x.o["PendingPaymentStatus"],
                lastAmount = x.o["Amount"], lastTotal = x.o["TotalAmount"],
            }).OrderBy(x => x.daysLeft).ToList();
        var collections = all.Where(r => (string)r["PaymentStatus"]! == "Paid" && D(r["PaidOn"]) is { } p && p >= from && p <= to).Select(r => Row(r)).ToList();
        var history = all.Where(r => D(r["AmcStartDate"]) is { } s && s >= from && s <= to).Select(r => Row(r)).ToList();
        return Ok(new { pending, overdueInvoices, blocked, renewalsDue, collections, history });
    }

    [HttpGet("audit"), Authorize(AuthenticationSchemes = VendorAuth.Scheme, Roles = Super)]
    public async Task<IActionResult> AuditLog() => Ok(await central.FetchAsync("Central.FetchAmcAudit", new { Top = 200 }));

    private async Task<string?> SignAsync(AmcPayload payload)
    {
        var path = config["Vendor:AmcPrivateKeyPath"];
        if (string.IsNullOrWhiteSpace(path) || !System.IO.File.Exists(path)) return null;
        using var key = ECDsa.Create();
        key.ImportFromPem(await System.IO.File.ReadAllTextAsync(path));
        var token = AmcLicence.Sign(payload, key);
        return AmcLicence.Verify(token) is null ? null : token;    // wrong key: refuse rather than store a useless licence
    }
}
