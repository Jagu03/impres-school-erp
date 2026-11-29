using System.Security.Cryptography;
using System.Text;
using SchoolErp.Api.Data;
using SchoolErp.Shared;

namespace SchoolErp.Api.Services;

/// <summary>The monitoring database (SchoolErp_Monitor). Empty connection string = monitoring not set up.</summary>
public class MonitorDb(string connectionString) : ProcDb(connectionString)
{
    public bool Configured => !string.IsNullOrWhiteSpace(ConnectionString);
}

/// <summary>Tells the gateway whose sign-in this was (the gateway removes the header before the browser sees it).</summary>
public static class GatewayContext
{
    public static void Set(HttpResponse res, string school, LoginUser? user = null, IpDecision? ip = null)
    {
        string E(string? s) => Uri.EscapeDataString(s ?? "");
        res.Headers["X-Erp-Context"] = $"{E(school)}|{user?.UserId}|{E(user?.UserName)}|{E(user?.RoleName)}|{E(ip?.Reason)}|{(ip?.Blocked == true ? "B" : ip?.WouldBlock == true ? "W" : "")}";
    }
}

/// <summary>
/// When Gateway:SharedKey is set, only the gateway may call the API: a request without the key is refused, so nobody can go
/// around the gateway's IP control.
/// </summary>
public class GatewayKeyMiddleware(RequestDelegate next, IConfiguration config)
{
    private readonly byte[] _key = Encoding.UTF8.GetBytes(config["Gateway:SharedKey"] ?? "");

    public async Task InvokeAsync(HttpContext http)
    {
        if (_key.Length > 0 && !CryptographicOperations.FixedTimeEquals(_key, Encoding.UTF8.GetBytes(http.Request.Headers["X-Gateway-Key"].ToString())))
        {
            http.Response.StatusCode = StatusCodes.Status403Forbidden;
            await http.Response.WriteAsJsonAsync(new { message = "Open School ERP through its normal address." });
            return;
        }
        await next(http);
    }
}
