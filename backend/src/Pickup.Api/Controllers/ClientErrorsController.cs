using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Core.Dtos;

namespace Pickup.Api.Controllers;

/// <summary>
/// Error monitoring without a third party: the app reports its crashes here and they go to the API's log (Render's
/// log stream), next to the server's own 500s. Open to signed-out visitors too, so a crash on the sign-in page
/// shows; the strict per-IP limit keeps it from being a way to flood the log.
/// </summary>
[ApiController]
[AllowAnonymous]
[Route("api/v1/client-errors")]
[EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
public sealed partial class ClientErrorsController(ILogger<ClientErrorsController> logger) : ControllerBase
{
    [HttpPost]
    public IActionResult Report(ClientErrorReport report)
    {
        LogClientError(
            logger,
            OneLine(report.Kind),
            OneLine(report.Message),
            Template(report.Path),
            report.AppVersion ?? 0,
            OneLine(Request.Headers.UserAgent.ToString(), 200),
            OneLine(report.Stack ?? "-"));
        return NoContent();
    }

    private static readonly HashSet<string> Words = new(StringComparer.Ordinal) { "new", "summary" };

    /// <summary>
    /// The route as a template, whatever a client sent: only the page name stays, every value under it (an invite or
    /// RSVP token, a username, an id) becomes ":id", so no link that grants access is ever written to the log.
    /// </summary>
    public static string Template(string? path)
    {
        var segments = (path ?? string.Empty).Split('?', '#')[0].Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length == 0)
        {
            return "/";
        }

        var page = segments[0].Length <= 20 && segments[0].All(c => c is >= 'a' and <= 'z' or '-' or '*') ? segments[0] : "*";
        return "/" + string.Join('/', segments.Skip(1).Select(s => Words.Contains(s) ? s : ":id").Prepend(page));
    }

    /// <summary>Keeps one report on one log line: a visitor's text can't forge another line.</summary>
    public static string OneLine(string value, int max = 4000)
    {
        var flat = string.Concat(value.Select(c => char.IsControl(c) ? ' ' : c));
        return flat.Length <= max ? flat : flat[..max];
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Client error ({Kind}) on {Path}, app v{AppVersion}: {Message} | {UserAgent} | {Stack}")]
    private static partial void LogClientError(ILogger logger, string kind, string message, string path, int appVersion, string userAgent, string stack);
}
