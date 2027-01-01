namespace Pickup.Api.Infrastructure.Auth;

/// <summary>
/// The secret of a sign-in in progress (Google, Apple or an e-mail code). HttpOnly, so scripts never see it, and short
/// lived. SameSite=None because Apple returns with a cross-site POST, which would drop a Lax or Strict cookie; the
/// state check on the return and the Origin check on every other call do the CSRF work instead.
/// </summary>
internal static class SignInAttemptCookie
{
    public const string Name = "pk_signin";
    public const string Path = "/api/v1";

    // Covers starting (10 minutes) and then filling in the sign-up form (20 more). The server enforces its own limits.
    private static readonly TimeSpan MaxAge = TimeSpan.FromMinutes(30);

    public static void Write(HttpResponse response, string secret) => response.Cookies.Append(Name, secret, Options(MaxAge));

    public static string? Read(HttpRequest request) => request.Cookies[Name] is { Length: > 0 and <= 100 } value ? value : null;

    public static void Clear(HttpResponse response) => response.Cookies.Delete(Name, Options(null));

    private static CookieOptions Options(TimeSpan? maxAge) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.None,
        Path = Path,
        MaxAge = maxAge,
        IsEssential = true,
    };
}
