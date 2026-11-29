using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace SchoolErp.Api.Services;

/// <summary>
/// Sends e-mail through SMTP (Gmail: smtp.gmail.com, port 587, an app password). Settings in "Email"; with no Host or
/// password the feature reports that e-mail is not set up. Sending runs in the background, so a request never waits on it.
/// </summary>
public class EmailSender(IConfiguration config, ILogger<EmailSender> log)
{
    private string? Host => config["Email:Host"];
    public bool Configured => !string.IsNullOrWhiteSpace(Host) && !string.IsNullOrWhiteSpace(config["Email:UserName"]) && !string.IsNullOrWhiteSpace(config["Email:Password"]);

    public void SendLater(string to, string subject, string text, string html) => _ = Task.Run(async () =>
    {
        try
        {
            using var mail = new MailMessage { From = new MailAddress(config["Email:FromAddress"] is { Length: > 0 } f ? f : config["Email:UserName"]!, config["Email:FromName"] ?? "School ERP"), Subject = subject, Body = text };
            mail.To.Add(to);
            mail.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(html, Encoding.UTF8, "text/html"));
            using var smtp = new SmtpClient(Host, config.GetValue("Email:Port", 587))
            {
                EnableSsl = config.GetValue("Email:EnableSsl", true),
                Credentials = new NetworkCredential(config["Email:UserName"], config["Email:Password"]),
                Timeout = 20000,
            };
            await smtp.SendMailAsync(mail);
        }
        catch (Exception ex) { log.LogError("E-mail to {Domain} not sent: {Message}", to[(to.IndexOf('@') + 1)..], ex.Message); }
    });
}

/// <summary>Codes, their hashes and the short ticket between "code verified" and "new password".</summary>
public class PasswordResetService(IConfiguration config)
{
    private const string Audience = "SchoolErp.Reset";
    private readonly byte[] _key = HKDF.DeriveKey(HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(config["Jwt:Key"]!), 32, null, "school-erp-reset"u8.ToArray());

    public static string NewCode() => RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");

    public byte[] Hash(string school, short userId, string code)
        => HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes($"{school.ToUpperInvariant()}|{userId}|{new string((code ?? "").Where(char.IsAsciiDigit).ToArray())}"));

    public string Fingerprint(LoginUser user) => Convert.ToHexString(HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes("pw|" + user.PasswordHash)))[..32];

    public string Ticket(string school, LoginUser user, int codeId, string sentTo) => new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(config["Jwt:Issuer"], Audience,
        [new("sub", user.UserId.ToString()), new("sc", school), new("un", user.UserName), new("cid", codeId.ToString()), new("pw", Fingerprint(user)), new("em", sentTo)],
        expires: DateTime.UtcNow.AddMinutes(15), signingCredentials: new SigningCredentials(TokenService.SigningKey(config), SecurityAlgorithms.HmacSha256)));

    public record TicketData(short UserId, string SchoolCode, string UserName, int CodeId, string Password, string Email);

    public TicketData? Read(string? ticket)
    {
        if (string.IsNullOrEmpty(ticket) || ticket.Length > 2000) return null;
        try
        {
            var p = new JwtSecurityTokenHandler { MapInboundClaims = false }.ValidateToken(ticket, new TokenValidationParameters
            {
                ValidateIssuer = true, ValidIssuer = config["Jwt:Issuer"], ValidateAudience = true, ValidAudience = Audience, ValidateIssuerSigningKey = true,
                IssuerSigningKey = TokenService.SigningKey(config), ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ValidateLifetime = true, ClockSkew = TimeSpan.Zero,
            }, out _);
            return new(short.Parse(p.FindFirstValue("sub")!), p.FindFirstValue("sc")!, p.FindFirstValue("un")!, int.Parse(p.FindFirstValue("cid")!), p.FindFirstValue("pw")!, p.FindFirstValue("em")!);
        }
        catch (Exception ex) when (ex is SecurityTokenException or ArgumentException or FormatException or OverflowException) { return null; }
    }

    public static (string Text, string Html) CodeMail(string name, string school, string code) => (
        $"Dear {name},\n\nYour School ERP password reset code for {school} is: {code}\n\nIt works once, for 10 minutes. If you did not ask for it, ignore this e-mail; your password stays the same.\n\nSchool ERP",
        $"<div style='font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1c2333'><p>Dear {WebUtility.HtmlEncode(name)},</p><p>Your School ERP password reset code for <b>{WebUtility.HtmlEncode(school)}</b> is:</p>"
        + $"<p style='font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0'>{code}</p><p>It works once, for 10 minutes.</p><p style='color:#667085'>If you did not ask for it, ignore this e-mail; your password stays the same. Never share this code.</p><p>School ERP</p></div>");

    public static (string Text, string Html) ChangedMail(string name, string school, string when, string ip) => (
        $"Dear {name},\n\nThe password of your School ERP login at {school} was changed on {when} from IP address {ip}.\n\nIf this was not you, contact the school administrator at once.\n\nSchool ERP",
        $"<div style='font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1c2333'><p>Dear {WebUtility.HtmlEncode(name)},</p><p>The password of your School ERP login at <b>{WebUtility.HtmlEncode(school)}</b> was changed on {when} from IP address {WebUtility.HtmlEncode(ip)}.</p>"
        + "<p><b>If this was not you, contact the school administrator at once.</b></p><p>School ERP</p></div>");
}
