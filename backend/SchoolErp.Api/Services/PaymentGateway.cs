using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace SchoolErp.Api.Services;

/// <summary>What My Fees and the office screen may know about a school's gateway (never a secret).</summary>
public record GatewayInfo(string Provider, string? KeyId, bool TestMode)
{
    public bool Enabled => Provider is PaymentGateway.Razorpay or PaymentGateway.Demo;
}

/// <summary>One payment as the gateway reports it. Amounts are in paise.</summary>
public record GatewayPayment(string Id, string? OrderId, long AmountPaise, string Status, string? Method, string? Error);

/// <summary>
/// Online fee payment through Razorpay (UPI / GPay / PhonePe, cards, net banking, wallets), phase 3D.
///
/// Keys are read from configuration, never from the database or the repository. Put them in
/// appsettings.Payments.local.json next to the API (kept out of git), one block per school or one for all:
/// <code>
/// { "Payments": { "Provider": "Razorpay",
///     "Razorpay": { "KeyId": "rzp_test_...", "KeySecret": "...", "WebhookSecret": "..." },
///     "Schools":  { "SCH00001": { "KeyId": "rzp_live_...", "KeySecret": "...", "WebhookSecret": "..." } } } }
/// </code>
/// The webhook URL to set in the Razorpay dashboard (events payment.captured, payment.failed, order.paid) is
/// https://&lt;your site&gt;/api/pay/razorpay/&lt;school code&gt;.
///
/// "Demo" (Development only, or when no keys are set on a development PC) needs no account: My Fees shows a
/// pretend checkout so the whole flow can be tried on localhost. It is refused outside Development.
/// </summary>
public class PaymentGateway(IConfiguration config, IWebHostEnvironment env, ILogger<PaymentGateway> log)
{
    public const string Razorpay = "Razorpay";
    public const string Demo = "Demo";
    public const string None = "None";
    private static readonly HttpClient Http = new() { BaseAddress = new Uri("https://api.razorpay.com/v1/"), Timeout = TimeSpan.FromSeconds(30) };

    private record Keys(string KeyId, string KeySecret, string? WebhookSecret);

    private Keys? KeysFor(string? schoolCode)
    {
        foreach (var path in new[] { $"Payments:Schools:{schoolCode}", "Payments:Razorpay" })
        {
            if (schoolCode is null && path.Contains("Schools")) continue;
            var s = config.GetSection(path);
            var id = s["KeyId"]?.Trim(); var secret = s["KeySecret"]?.Trim();
            if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(secret)) return new Keys(id, secret, s["WebhookSecret"]?.Trim());
        }
        return null;
    }

    public GatewayInfo Info(string? schoolCode)
    {
        var wanted = config["Payments:Provider"]?.Trim();
        var keys = KeysFor(schoolCode);
        if (env.IsDevelopment() && (string.Equals(wanted, Demo, StringComparison.OrdinalIgnoreCase) || (keys is null && string.IsNullOrEmpty(wanted))))
            return new GatewayInfo(Demo, null, true);
        if (keys is not null && !string.Equals(wanted, None, StringComparison.OrdinalIgnoreCase))
            return new GatewayInfo(Razorpay, keys.KeyId, keys.KeyId.StartsWith("rzp_test_", StringComparison.Ordinal));
        return new GatewayInfo(None, null, false);
    }

    public bool HasWebhookSecret(string? schoolCode) => !string.IsNullOrEmpty(KeysFor(schoolCode)?.WebhookSecret);

    // ------------------------------------------------------------------------------------------------ Razorpay API
    private HttpRequestMessage Request(HttpMethod method, string path, Keys k, object? body = null)
    {
        var msg = new HttpRequestMessage(method, path);
        msg.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{k.KeyId}:{k.KeySecret}")));
        if (body is not null) msg.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        return msg;
    }

    private async Task<(JsonElement? Json, string? Error)> SendAsync(HttpRequestMessage msg)
    {
        try
        {
            using var res = await Http.SendAsync(msg);
            var text = await res.Content.ReadAsStringAsync();
            var json = text.Length > 0 ? JsonSerializer.Deserialize<JsonElement>(text) : default;
            if (res.IsSuccessStatusCode) return (json, null);
            var why = json.ValueKind == JsonValueKind.Object && json.TryGetProperty("error", out var e) && e.TryGetProperty("description", out var d) ? d.GetString() : res.ReasonPhrase;
            log.LogWarning("Razorpay {Path} refused: {Status} {Why}", msg.RequestUri, (int)res.StatusCode, why);
            return (null, why ?? "The payment gateway refused the request.");
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            log.LogWarning("Razorpay {Path} not reachable: {Message}", msg.RequestUri, ex.Message);
            return (null, "The payment gateway could not be reached. Please try again in a few minutes.");
        }
    }

    /// <summary>Opens a Razorpay order for the amount (paise). Returns its id, or why not.</summary>
    public async Task<(string? OrderId, string? Error)> CreateOrderAsync(string? schoolCode, long amountPaise, string receipt, IDictionary<string, string> notes)
    {
        if (KeysFor(schoolCode) is not { } k) return (null, "Online payment is not set up for this school.");
        var (json, error) = await SendAsync(Request(HttpMethod.Post, "orders", k, new { amount = amountPaise, currency = "INR", receipt = receipt.Length > 40 ? receipt[..40] : receipt, notes }));
        return json?.TryGetProperty("id", out var id) == true ? (id.GetString(), null) : (null, error);
    }

    public async Task<GatewayPayment?> FetchPaymentAsync(string? schoolCode, string paymentId)
    {
        if (KeysFor(schoolCode) is not { } k || !SafeId(paymentId)) return null;
        var (json, _) = await SendAsync(Request(HttpMethod.Get, $"payments/{paymentId}", k));
        return json is { } j ? ToPayment(j) : null;
    }

    /// <summary>Captures an authorised payment (when auto-capture is off in the Razorpay dashboard).</summary>
    public async Task<GatewayPayment?> CaptureAsync(string? schoolCode, string paymentId, long amountPaise)
    {
        if (KeysFor(schoolCode) is not { } k || !SafeId(paymentId)) return null;
        var (json, _) = await SendAsync(Request(HttpMethod.Post, $"payments/{paymentId}/capture", k, new { amount = amountPaise, currency = "INR" }));
        return json is { } j ? ToPayment(j) : await FetchPaymentAsync(schoolCode, paymentId);
    }

    public async Task<List<GatewayPayment>> OrderPaymentsAsync(string? schoolCode, string orderId)
    {
        if (KeysFor(schoolCode) is not { } k || !SafeId(orderId)) return [];
        var (json, _) = await SendAsync(Request(HttpMethod.Get, $"orders/{orderId}/payments", k));
        return json is { } j && j.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(ToPayment).ToList() : [];
    }

    public static GatewayPayment ToPayment(JsonElement p) => new(
        Str(p, "id") ?? "", Str(p, "order_id"),
        p.TryGetProperty("amount", out var a) && a.TryGetInt64(out var paise) ? paise : 0,
        Str(p, "status") ?? "", Str(p, "method"), Str(p, "error_description"));

    private static string? Str(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static bool SafeId(string id) => id.Length is > 3 and < 60 && id.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');

    // ------------------------------------------------------------------------------------------------ signatures
    /// <summary>Checkout's signature: HMAC-SHA256(order_id + "|" + payment_id) with the key secret.</summary>
    public bool CheckoutSignatureOk(string? schoolCode, string orderId, string paymentId, string? signature)
        => KeysFor(schoolCode) is { } k && SameHex(Hmac(k.KeySecret, $"{orderId}|{paymentId}"), signature);

    /// <summary>Webhook signature (X-Razorpay-Signature): HMAC-SHA256 of the raw body with the webhook secret.</summary>
    public bool WebhookSignatureOk(string? schoolCode, byte[] body, string? signature)
        => KeysFor(schoolCode) is { WebhookSecret: { Length: > 0 } secret } && SameHex(Hmac(secret, body), signature);

    private static byte[] Hmac(string secret, string text) => Hmac(secret, Encoding.UTF8.GetBytes(text));
    private static byte[] Hmac(string secret, byte[] data) => HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), data);
    private static bool SameHex(byte[] expected, string? given)
    {
        if (string.IsNullOrEmpty(given) || given.Length != expected.Length * 2) return false;
        try { return CryptographicOperations.FixedTimeEquals(expected, Convert.FromHexString(given)); }
        catch (FormatException) { return false; }
    }
}
