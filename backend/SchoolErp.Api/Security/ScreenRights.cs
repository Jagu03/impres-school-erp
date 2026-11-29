using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using SchoolErp.Api.Data;
using SchoolErp.Api.Services;

namespace SchoolErp.Api.Security;

public enum RightType { FromHttpMethod, View, Add, Edit, Delete }

/// <summary>Checks a login's rights on a screen: its own list when the admin assigned one, else its role's (HR.FetchScreenRight). Admin always passes. Cached per request.</summary>
public class RightsService(SchoolDb db)
{
    private record Rights(bool CanView, bool CanAdd, bool CanEdit, bool CanDelete);
    private readonly Dictionary<string, Rights?> _cache = new(StringComparer.OrdinalIgnoreCase);

    public async Task<bool> HasAsync(ClaimsPrincipal user, string screenCode, RightType right)
    {
        if (user.Identity?.IsAuthenticated != true) return false;
        if (user.IsAdmin()) return true;
        if (!_cache.TryGetValue(screenCode, out var r))
        {
            r = await db.FetchOneAsync<Rights>("HR.FetchScreenRight", new { RoleId = user.RoleId(), ScreenCode = screenCode, UserId = user.UserId() });
            _cache[screenCode] = r;
        }
        return r is not null && right switch
        {
            RightType.View => r.CanView,
            RightType.Add => r.CanAdd,
            RightType.Edit => r.CanEdit,
            RightType.Delete => r.CanDelete,
            _ => false,
        };
    }

    public static RightType FromMethod(string method) => method.ToUpperInvariant() switch
    {
        "POST" => RightType.Add,
        "PUT" or "PATCH" => RightType.Edit,
        "DELETE" => RightType.Delete,
        _ => RightType.View,
    };

    public static ObjectResult Forbidden(RightType right) =>
        new(new { message = $"You do not have {right} rights on this screen." }) { StatusCode = StatusCodes.Status403Forbidden };
}

/// <summary>
/// Enforces Screen Rights on a controller or action. The right needed comes from the HTTP method
/// (GET = View, POST = Add, PUT/PATCH = Edit, DELETE = Delete) unless <see cref="Right"/> names one.
/// An action-level attribute overrides the controller-level one.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = false)]
public class ScreenRightAttribute(string screenCode) : Attribute, IAsyncAuthorizationFilter
{
    public string ScreenCode { get; } = screenCode;
    public RightType Right { get; set; } = RightType.FromHttpMethod;

    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var effective = context.ActionDescriptor.EndpointMetadata.OfType<ScreenRightAttribute>().Last();
        if (!ReferenceEquals(effective, this)) return;

        var user = context.HttpContext.User;
        if (user.Identity?.IsAuthenticated != true) { context.Result = new UnauthorizedResult(); return; }

        var right = Right != RightType.FromHttpMethod ? Right : RightsService.FromMethod(context.HttpContext.Request.Method);
        var rights = context.HttpContext.RequestServices.GetRequiredService<RightsService>();
        if (!await rights.HasAsync(user, ScreenCode, right))
            context.Result = RightsService.Forbidden(right);
    }
}
