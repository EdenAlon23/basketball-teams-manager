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
    [HttpGet("organizations/{slug}")]
    public Task<PublicOrganizationDto> Organization(string slug, CancellationToken ct) => leagues.GetPublicAsync(slug, ct);
}
