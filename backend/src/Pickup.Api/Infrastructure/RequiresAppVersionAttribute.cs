using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Pickup.Api.Infrastructure;

/// <summary>
/// Refuses a write from an app older than the server needs (426 Upgrade Required), so a phone that still has an
/// older version of the site open cannot save data in a shape the server has moved on from. The app sends its
/// version in <see cref="Header"/> and offers a reload when it gets 426.
/// </summary>
/// <remarks>
/// Version 2 (stage 5 of moving leagues to tables): leagues live on the server, and an older app would keep saving
/// them, and their games, inside the team's data.
/// </remarks>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class RequiresAppVersionAttribute : ActionFilterAttribute
{
    public const string Header = "X-App-Version";
    public const int Minimum = 2;

    public override void OnActionExecuting(ActionExecutingContext context)
    {
        var sent = context.HttpContext.Request.Headers[Header].ToString();
        if (int.TryParse(sent, out var version) && version >= Minimum)
        {
            return;
        }

        context.Result = new ObjectResult(new ProblemDetails
        {
            Status = StatusCodes.Status426UpgradeRequired,
            Title = "This version of the app is out of date. Reload the page to update it.",
        })
        { StatusCode = StatusCodes.Status426UpgradeRequired };
    }
}
