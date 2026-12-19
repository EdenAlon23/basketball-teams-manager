using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.Rsvps;

namespace Pickup.Api.Controllers;

/// <summary>The organizer's side of a session's "are you coming" link: create, revoke, and see the answers.</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{organizationId:guid}/nights/{nightRef}")]
[ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
public sealed class NightRsvpController(IRsvpService rsvps) : ControllerBase
{
    /// <summary>Team managers and up. A new link replaces the session's earlier one.</summary>
    [HttpPost("rsvp-link")]
    [ProducesResponseType<RsvpLinkCreatedDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public Task<RsvpLinkCreatedDto> CreateLink(Guid organizationId, string nightRef, CreateRsvpLinkRequest request, CancellationToken ct) =>
        rsvps.CreateLinkAsync(User.GetUserId(), organizationId, nightRef, request, ct);

    /// <summary>The session moved or was renamed: the shared link keeps its code and follows the new details.</summary>
    [HttpPut("rsvp-link")]
    [ProducesResponseType<RsvpLinkDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<RsvpLinkDto> UpdateLink(Guid organizationId, string nightRef, UpdateRsvpLinkRequest request, CancellationToken ct) =>
        rsvps.UpdateLinkAsync(User.GetUserId(), organizationId, nightRef, request, ct);

    [HttpDelete("rsvp-link")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> RevokeLink(Guid organizationId, string nightRef, CancellationToken ct)
    {
        await rsvps.RevokeLinkAsync(User.GetUserId(), organizationId, nightRef, ct);
        return NoContent();
    }

    [HttpGet("rsvps")]
    public Task<RsvpBoardDto> Board(Guid organizationId, string nightRef, CancellationToken ct) =>
        rsvps.GetBoardAsync(User.GetUserId(), organizationId, nightRef, ct);
}

/// <summary>The invitee's side: what the link is for, and the answer. The token travels in the query, as with invitations.</summary>
[ApiController]
[Route("api/v1/rsvp")]
public sealed class RsvpController(IRsvpService rsvps) : ControllerBase
{
    /// <summary>Open to anyone with the link; counts only, never names, so a forwarded link leaks no one.</summary>
    [AllowAnonymous]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [HttpGet]
    [ProducesResponseType<RsvpPreviewDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public Task<RsvpPreviewDto> Preview([FromQuery] string token, CancellationToken ct) => rsvps.PreviewAsync(token, User.TryGetUserId(), ct);

    /// <summary>Records (or changes) the caller's answer, joining the team as a player first if needed.</summary>
    [Authorize]
    [HttpPost]
    [ProducesResponseType<RsvpPreviewDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity)]
    public Task<RsvpPreviewDto> Respond([FromQuery] string token, RespondRsvpRequest request, CancellationToken ct) =>
        rsvps.RespondAsync(User.GetUserId(), token, request, ct);
}
