using System.Text.Json;

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;
using Pickup.Services.Auth;

namespace Pickup.Api.Controllers;

/// <summary>Sign-in with Google, Apple or an e-mail code, and the account's ways in. The rules live in the services.</summary>
[ApiController]
[Route("api/v1/auth")]
public sealed class IdentityController(IIdentityService identity, ISignInMethodsService methods) : ControllerBase
{
    /// <summary>Which ways to sign in are set up on this server.</summary>
    [HttpGet("providers")]
    public SignInProvidersDto Providers() => identity.GetProviders();

    /// <summary>Starts a sign-in with Google or Apple; the app then sends the browser to the returned address.</summary>
    [HttpPost("identity/{provider:regex(^(google|apple)$)}/start")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<StartExternalSignInResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<StartExternalSignInResponse> StartExternal(string provider, StartExternalSignInRequest request, CancellationToken ct)
    {
        var (url, secret) = await identity.StartExternalAsync(Parse(provider), request, User.TryGetUserId(), SignInAttemptCookie.Read(Request), ct);
        SignInAttemptCookie.Write(Response, secret);
        return new StartExternalSignInResponse(url);
    }

    /// <summary>Google sends the browser back here.</summary>
    [HttpGet("identity/google/callback")]
    [ApiExplorerSettings(IgnoreApi = true)]
    public Task<IActionResult> GoogleCallback([FromQuery] string? code, [FromQuery] string? state, [FromQuery] string? error, CancellationToken ct) =>
        FinishAsync(SignInProvider.Google, code, state, error, null, ct);

    /// <summary>Apple sends the browser back here, with a form POST. The name comes only the first time.</summary>
    [HttpPost("identity/apple/callback")]
    [Consumes("application/x-www-form-urlencoded")]
    [ApiExplorerSettings(IgnoreApi = true)]
    public Task<IActionResult> AppleCallback([FromForm] string? code, [FromForm] string? state, [FromForm] string? error, [FromForm] string? user, CancellationToken ct) =>
        FinishAsync(SignInProvider.Apple, code, state, error, AppleName(user), ct);

    /// <summary>Uses the identity just proven at Google or Apple: signs in, links, confirms, or asks for an account.</summary>
    [HttpPost("identity/complete")]
    [RequireTrustedOrigin]
    [ProducesResponseType<SignInOutcomeDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<SignInOutcomeDto> Complete(CancellationToken ct) =>
        Deliver(await identity.CompleteAsync(User.TryGetUserId(), SignInAttemptCookie.Read(Request), ClientIp, ct));

    /// <summary>Sends a 6-digit code. The answer never says whether the address has an account.</summary>
    [HttpPost("identity/email/start")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> StartEmail(StartEmailSignInRequest request, CancellationToken ct)
    {
        SignInAttemptCookie.Write(Response, await identity.StartEmailAsync(request, User.TryGetUserId(), SignInAttemptCookie.Read(Request), ct));
        return NoContent();
    }

    [HttpPost("identity/email/verify")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<SignInOutcomeDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<SignInOutcomeDto> VerifyEmail(VerifyEmailCodeRequest request, CancellationToken ct) =>
        Deliver(await identity.VerifyEmailCodeAsync(request, User.TryGetUserId(), SignInAttemptCookie.Read(Request), ClientIp, ct));

    /// <summary>Opens a new account for the proven identity (no password) with a new team, an invite or a session link.</summary>
    [HttpPost("identity/register")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<ActionResult<AuthResponse>> Register(IdentityRegisterRequest request, CancellationToken ct)
    {
        var result = await identity.RegisterAsync(request, SignInAttemptCookie.Read(Request), ClientIp, ct);
        return Created("/api/v1/auth/me", OpenSession(result));
    }

    /// <summary>Signs in with an existing username and password, and links the proven identity to that account.</summary>
    [HttpPost("identity/link-existing")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<AuthResponse> LinkExisting(TeamLoginRequest request, CancellationToken ct) =>
        OpenSession(await identity.LinkExistingAsync(request, SignInAttemptCookie.Read(Request), ClientIp, ct));

    /// <summary>The caller's ways in: password, e-mail, Google, Apple.</summary>
    [Authorize]
    [HttpGet("methods")]
    public Task<SignInMethodsDto> Methods(CancellationToken ct) => methods.GetAsync(User.GetUserId(), ct);

    /// <summary>Sets or changes the password. Every other device is signed out.</summary>
    [Authorize]
    [HttpPut("methods/password")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<AuthResponse> SetPassword(SetPasswordRequest request, CancellationToken ct)
    {
        var result = await methods.SetPasswordAsync(User.GetUserId(), request, SignInAttemptCookie.Read(Request), ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return result.Response;
    }

    /// <summary>Removes a way in. The last one can't be removed.</summary>
    [Authorize]
    [HttpPost("methods/{provider:regex(^(email|google|apple)$)}/remove")]
    [RequireTrustedOrigin]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType<SignInMethodsDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public Task<SignInMethodsDto> Remove(string provider, RemoveSignInMethodRequest request, CancellationToken ct) =>
        methods.RemoveAsync(User.GetUserId(), Parse(provider), request, SignInAttemptCookie.Read(Request), ct);

    private static readonly string[] AppleNameParts = ["firstName", "lastName"];

    private string? ClientIp => HttpContext.Connection.RemoteIpAddress?.ToString();

    private static SignInProvider Parse(string provider) => Enum.Parse<SignInProvider>(provider, ignoreCase: true);

    /// <summary>
    /// Always ends in a redirect to a fixed page of the app (a relative address, so never another site). Nothing
    /// secret is in it: the proven identity stays on the server, tied to this browser's cookie.
    /// </summary>
    private async Task<IActionResult> FinishAsync(SignInProvider provider, string? code, string? state, string? error, string? name, CancellationToken ct)
    {
        var problem = "failed";
        if (error is "access_denied" or "user_cancelled_authorize")
        {
            problem = "cancelled";
        }
        else if (!string.IsNullOrEmpty(code) && !string.IsNullOrEmpty(state))
        {
            try
            {
                await identity.FinishExternalAsync(provider, code, state, name, SignInAttemptCookie.Read(Request), ct);
                return SeeOther("/#/auth/done");
            }
            catch (DomainException)
            {
                // Expired, already used, or refused by the provider (logged there): the app offers to try again.
            }
        }

        return SeeOther($"/#/auth/done?error={problem}");
    }

    /// <summary>303, so the browser follows Apple's POST with a GET.</summary>
    private StatusCodeResult SeeOther(string location)
    {
        Response.Headers.Location = location;
        Response.Headers.CacheControl = "no-store";
        return StatusCode(StatusCodes.Status303SeeOther);
    }

    private SignInOutcomeDto Deliver(SignInOutcome outcome)
    {
        if (outcome.Session is { } session)
        {
            OpenSession(session);
        }
        else if (outcome.Body.Status == SignInStatus.Linked)
        {
            SignInAttemptCookie.Clear(Response);
        }

        return outcome.Body;
    }

    private AuthResponse OpenSession(AuthResult result)
    {
        SignInAttemptCookie.Clear(Response);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return result.Response;
    }

    /// <summary>{"name":{"firstName":"…","lastName":"…"}}. It passes through the browser, so it only pre-fills a form.</summary>
    private static string? AppleName(string? user)
    {
        if (string.IsNullOrEmpty(user) || user.Length > 2000)
        {
            return null;
        }

        try
        {
            using var json = JsonDocument.Parse(user);
            return json.RootElement.ValueKind == JsonValueKind.Object && json.RootElement.TryGetProperty("name", out var name) && name.ValueKind == JsonValueKind.Object
                ? string.Join(' ', AppleNameParts.Select(k => name.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null).Where(v => !string.IsNullOrWhiteSpace(v)))
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
