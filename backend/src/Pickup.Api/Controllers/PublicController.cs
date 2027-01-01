using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Core.Dtos;
using Pickup.Services.League;

namespace Pickup.Api.Controllers;

/// <summary>Pages anyone can open without an account: a team's competitions, when its admins made them public.</summary>
[ApiController]
[AllowAnonymous]
[Route("api/v1/public")]
public sealed class PublicController(IAppLeagueService leagues) : ControllerBase
{
    /// <summary>Kept for a minute by browsers and the edge: a page shared in a group chat is opened by many at once.</summary>
    [HttpGet("organizations/{slug}")]
    [ResponseCache(Duration = 60, Location = ResponseCacheLocation.Any)]
    public Task<PublicOrganizationDto> Organization(string slug, CancellationToken ct) => leagues.GetPublicAsync(slug, ct);
}
