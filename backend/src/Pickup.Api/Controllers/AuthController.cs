using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Core.Exceptions;
using Pickup.Services.Auth;

namespace Pickup.Api.Controllers;

/// <summary>Registration, sign-in and session refresh. Thin: the rules live in IAuthService.</summary>
[ApiController]
[Route("api/v1/auth")]
[EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
public sealed class AuthController(IAuthService authService, IIdentityService identity, IConfiguration configuration) : ControllerBase
{
    /// <summary>Creates an account and signs it in.</summary>
    [HttpPost("register")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest request, CancellationToken ct)
    {
        var result = await authService.RegisterAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Created("/api/v1/auth/me", result.Response);
    }

    /// <summary>Signs in. The access token is in the body; the refresh token is set as an HttpOnly cookie.</summary>
    [HttpPost("login")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status423Locked)]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest request, CancellationToken ct)
    {
        var result = await authService.LoginAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Ok(result.Response);
    }

    /// <summary>Creates a shared team account (one username and password for the whole team) and signs it in.</summary>
    [HttpPost("team/register")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AuthResponse>> RegisterTeam(TeamRegisterRequest request, CancellationToken ct)
    {
        var result = await authService.RegisterTeamAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Created("/api/v1/auth/me", result.Response);
    }

    /// <summary>Creates a player profile from an invite link's code, joins that team, and signs in.</summary>
    [HttpPost("invite/register")]
    [EnableRateLimiting(ApiServiceCollectionExtensions.LinkRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<ActionResult<AuthResponse>> RegisterWithInvite(InviteRegisterRequest request, CancellationToken ct)
    {
        var result = await authService.RegisterWithInviteAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Created("/api/v1/auth/me", result.Response);
    }

    /// <summary>Creates a player profile from a session's "are you coming" link, joins that team, and signs in.</summary>
    [HttpPost("rsvp/register")]
    [EnableRateLimiting(ApiServiceCollectionExtensions.LinkRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public async Task<ActionResult<AuthResponse>> RegisterWithRsvp(RsvpRegisterRequest request, CancellationToken ct)
    {
        var result = await authService.RegisterWithRsvpAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Created("/api/v1/auth/me", result.Response);
    }

    /// <summary>Signs in with a username (a person's or a shared team's) or an e-mail address, and a password.</summary>
    [HttpPost("team/login")]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status423Locked)]
    public async Task<ActionResult<AuthResponse>> LoginTeam(TeamLoginRequest request, CancellationToken ct)
    {
        var result = await authService.LoginTeamAsync(request, ClientIp, ct);
        RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
        return Ok(result.Response);
    }

    /// <summary>Rotates the refresh cookie and returns a new access token.</summary>
    [HttpPost("refresh")]
    [EnableRateLimiting(ApiServiceCollectionExtensions.LinkRateLimitPolicy)]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthResponse>> Refresh(CancellationToken ct)
    {
        if (!IsTrustedOrigin())
        {
            return Problem(statusCode: StatusCodes.Status403Forbidden, title: "Untrusted origin.");
        }

        var token = RefreshTokenCookie.Read(Request);
        if (string.IsNullOrEmpty(token))
        {
            return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Session expired.");
        }

        try
        {
            var result = await authService.RefreshAsync(token, ClientIp, ct);
            RefreshTokenCookie.Write(Response, result.RefreshToken, result.RefreshTokenExpiresAt);
            return Ok(result.Response);
        }
        catch (AuthenticationFailedException)
        {
            RefreshTokenCookie.Clear(Response);
            throw;
        }
    }

    /// <summary>Revokes the current refresh token, ends a sign-in or link left halfway, and clears both cookies.</summary>
    [HttpPost("logout")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        await authService.LogoutAsync(RefreshTokenCookie.Read(Request), ct);
        RefreshTokenCookie.Clear(Response);
        // Unlike the refresh cookie this one is sent cross-site, so another site must not be able to cancel a sign-in.
        if (IsTrustedOrigin())
        {
            await identity.AbandonAsync(SignInAttemptCookie.Read(Request), ct);
            SignInAttemptCookie.Clear(Response);
        }

        return NoContent();
    }

    /// <summary>The signed-in user.</summary>
    [Authorize]
    [HttpGet("me")]
    [ProducesResponseType<UserDto>(StatusCodes.Status200OK)]
    public Task<UserDto> Me(CancellationToken ct) => authService.GetCurrentUserAsync(User.GetUserId(), ct);

    private string? ClientIp => HttpContext.Connection.RemoteIpAddress?.ToString();

    /// <summary>Defense in depth on top of SameSite=Strict: a browser Origin on the cookie call must be ours.</summary>
    private bool IsTrustedOrigin() => TrustedOrigin.IsTrusted(Request, configuration);
}
