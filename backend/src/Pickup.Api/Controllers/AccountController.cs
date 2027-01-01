using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.Account;

namespace Pickup.Api.Controllers;

/// <summary>The signed-in person's own privacy controls. Thin: the rules live in IAccountService.</summary>
[ApiController]
[Authorize]
[Route("api/v1/account")]
public sealed class AccountController(IAccountService accountService) : ControllerBase
{
    /// <summary>Accepts the current privacy policy and records the age group.</summary>
    [HttpPut("consent")]
    [ProducesResponseType<UserDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<UserDto> AcceptPrivacyPolicy(PrivacyConsent consent, CancellationToken ct) =>
        accountService.AcceptPrivacyPolicyAsync(User.GetUserId(), consent, ct);

    /// <summary>Shows or hides the public player page. Under 18 it stays hidden.</summary>
    [HttpPut("profile-visibility")]
    [ProducesResponseType<UserDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public Task<UserDto> SetProfileVisibility(SetProfileVisibilityRequest request, CancellationToken ct) =>
        accountService.SetProfileVisibilityAsync(User.GetUserId(), request.IsPublic, ct);

    /// <summary>A copy of everything the server keeps about the caller, as JSON.</summary>
    [HttpGet("export")]
    [ProducesResponseType<AccountExportDto>(StatusCodes.Status200OK)]
    public async Task<ActionResult<AccountExportDto>> Export(CancellationToken ct)
    {
        var export = await accountService.ExportAsync(User.GetUserId(), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(export);
    }

    /// <summary>Deletes the account for good (password again, or a fresh confirmation without one). Teams only this person belonged to go with it.</summary>
    [HttpPost("delete")]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Delete(DeleteAccountRequest request, CancellationToken ct)
    {
        await accountService.DeleteAsync(User.GetUserId(), request, SignInAttemptCookie.Read(Request), ct);
        RefreshTokenCookie.Clear(Response);
        SignInAttemptCookie.Clear(Response);
        return NoContent();
    }
}
