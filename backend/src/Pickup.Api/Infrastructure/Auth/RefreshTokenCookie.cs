namespace Pickup.Api.Infrastructure.Auth;

/// <summary>
/// The refresh token lives only in this cookie: HttpOnly (JavaScript, and therefore XSS, cannot read it),
/// Secure, SameSite=Strict (not sent on cross-site requests, which blocks CSRF) and scoped to the auth routes.
/// </summary>
internal static class RefreshTokenCookie
{
    public const string Name = "pk_refresh";
    public const string Path = "/api/v1/auth";

    public static void Write(HttpResponse response, string token, DateTimeOffset expires) =>
        response.Cookies.Append(Name, token, Options(expires));

    public static string? Read(HttpRequest request) => request.Cookies[Name];

    public static void Clear(HttpResponse response) =>
        response.Cookies.Delete(Name, Options(DateTimeOffset.UnixEpoch));

    private static CookieOptions Options(DateTimeOffset expires) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.Strict,
        Path = Path,
        Expires = expires,
        IsEssential = true,
    };
}
