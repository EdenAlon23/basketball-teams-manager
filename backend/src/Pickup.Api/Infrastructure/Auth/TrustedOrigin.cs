namespace Pickup.Api.Infrastructure.Auth;

/// <summary>For calls that act on a cookie: a browser's Origin header must be the app's own.</summary>
internal static class TrustedOrigin
{
    public static bool IsTrusted(HttpRequest request, IConfiguration configuration)
    {
        var origin = request.Headers.Origin.ToString();
        if (string.IsNullOrEmpty(origin))
        {
            return true;
        }

        var allowed = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        return allowed.Contains(origin, StringComparer.OrdinalIgnoreCase);
    }
}

/// <summary>Answers 403 when a browser on another site calls the action.</summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
internal sealed class RequireTrustedOriginAttribute : Attribute, Microsoft.AspNetCore.Mvc.Filters.IResourceFilter
{
    public void OnResourceExecuting(Microsoft.AspNetCore.Mvc.Filters.ResourceExecutingContext context)
    {
        var configuration = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
        if (!TrustedOrigin.IsTrusted(context.HttpContext.Request, configuration))
        {
            context.Result = new Microsoft.AspNetCore.Mvc.ObjectResult(
                new Microsoft.AspNetCore.Mvc.ProblemDetails { Status = StatusCodes.Status403Forbidden, Title = "Untrusted origin." })
            { StatusCode = StatusCodes.Status403Forbidden };
        }
    }

    public void OnResourceExecuted(Microsoft.AspNetCore.Mvc.Filters.ResourceExecutedContext context)
    {
    }
}
