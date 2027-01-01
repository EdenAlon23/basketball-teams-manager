using System.ComponentModel.DataAnnotations;

namespace Pickup.Core.Dtos;

/// <summary>A crash in the app, as the browser saw it. Holds no personal data: no user, no query string.</summary>
/// <param name="Kind">"render" (a page crashed), "error" or "rejection" (an uncaught error in the page).</param>
/// <param name="Message">The error's message.</param>
/// <param name="Stack">Where it happened in the app's code.</param>
/// <param name="Path">The page's route, e.g. "/leagues/abc" (without query string).</param>
/// <param name="AppVersion">The app's data version (api.ts APP_VERSION).</param>
public sealed record ClientErrorReport(
    [Required, MaxLength(16)] string Kind,
    [Required, MaxLength(500)] string Message,
    [MaxLength(4000)] string? Stack,
    [MaxLength(200)] string? Path,
    int? AppVersion);
