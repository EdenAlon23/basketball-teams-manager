using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Core.Dtos;
using Pickup.Services.Profiles;

namespace Pickup.Api.Controllers;

/// <summary>Shareable player profiles. Public by design: they show only the player's own line in each team.</summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
[Route("api/v1/profiles")]
public sealed class ProfilesController(IProfileService profiles) : ControllerBase
{
    [HttpGet("{username}")]
    [ProducesResponseType<PublicProfileDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<PublicProfileDto> Get(string username, CancellationToken ct) => profiles.GetPublicAsync(username, ct);
}
