using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Pickup.Api.Infrastructure;
using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.Organizations;

namespace Pickup.Api.Controllers;

/// <summary>Organizations (tenants), their members and invitations. Role checks happen in the service, per organization.</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations")]
[ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
public sealed class OrganizationsController(IOrganizationService organizations) : ControllerBase
{
    /// <summary>Creates an organization; the caller becomes its owner.</summary>
    [HttpPost]
    [ProducesResponseType<OrganizationDto>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<OrganizationDto>> Create(CreateOrganizationRequest request, CancellationToken ct)
    {
        var org = await organizations.CreateAsync(User.GetUserId(), request, ct);
        return CreatedAtAction(nameof(Get), new { id = org.Id }, org);
    }

    /// <summary>The organizations the caller belongs to, with the caller's role in each.</summary>
    [HttpGet("mine")]
    public Task<IReadOnlyList<MyOrganizationDto>> Mine(CancellationToken ct) => organizations.ListMineAsync(User.GetUserId(), ct);

    [HttpGet("{id:guid}")]
    [ProducesResponseType<OrganizationDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<OrganizationDto> Get(Guid id, CancellationToken ct) => organizations.GetAsync(User.GetUserId(), id, ct);

    /// <summary>Admin and above.</summary>
    [HttpPut("{id:guid}")]
    public Task<OrganizationDto> Update(Guid id, UpdateOrganizationRequest request, CancellationToken ct) =>
        organizations.UpdateAsync(User.GetUserId(), id, request, ct);

    /// <summary>Admin and above.</summary>
    [HttpGet("{id:guid}/members")]
    public Task<IReadOnlyList<MemberDto>> Members(Guid id, CancellationToken ct) => organizations.ListMembersAsync(User.GetUserId(), id, ct);

    /// <summary>Admins change members below them; owners change anyone. The last owner cannot be demoted.</summary>
    [HttpPut("{id:guid}/members/{userId:guid}/role")]
    public Task<MemberDto> ChangeRole(Guid id, Guid userId, ChangeMemberRoleRequest request, CancellationToken ct) =>
        organizations.ChangeRoleAsync(User.GetUserId(), id, userId, request.Role, ct);

    /// <summary>Removes a member, or leaves when the id is the caller's own.</summary>
    [HttpDelete("{id:guid}/members/{userId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> RemoveMember(Guid id, Guid userId, CancellationToken ct)
    {
        await organizations.RemoveMemberAsync(User.GetUserId(), id, userId, ct);
        return NoContent();
    }

    /// <summary>Creates a 7-day invite. The token is returned once, to put in the link; only its hash is stored.</summary>
    [HttpPost("{id:guid}/invitations")]
    [ProducesResponseType<InvitationCreatedDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<InvitationCreatedDto>> Invite(Guid id, CreateInvitationRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await organizations.InviteAsync(User.GetUserId(), id, request, ct));

    [HttpGet("{id:guid}/invitations")]
    public Task<IReadOnlyList<InvitationDto>> Invitations(Guid id, CancellationToken ct) => organizations.ListInvitationsAsync(User.GetUserId(), id, ct);

    /// <summary>Team name and role of an invite link, so the join page can say what it is before sign-in.</summary>
    [AllowAnonymous]
    [EnableRateLimiting(ApiServiceCollectionExtensions.AuthRateLimitPolicy)]
    [HttpGet("invitations/preview")]
    public Task<InvitationPreviewDto> Preview([FromQuery] string token, CancellationToken ct) => organizations.PreviewInvitationAsync(token, ct);

    /// <summary>Says which player in the team's data is the caller ("this is me"), for their profile.</summary>
    [HttpPut("{organizationId:guid}/me/player")]
    public Task<MyOrganizationDto> SetMyPlayer(Guid organizationId, SetMyPlayerRequest request, CancellationToken ct) =>
        organizations.SetMyPlayerAsync(User.GetUserId(), organizationId, request, ct);

    /// <summary>Who claimed which player, approved or not. Any member.</summary>
    [HttpGet("{organizationId:guid}/player-links")]
    public Task<IReadOnlyList<PlayerLinkDto>> PlayerLinks(Guid organizationId, CancellationToken ct) =>
        organizations.ListPlayerLinksAsync(User.GetUserId(), organizationId, ct);

    /// <summary>Team managers and up: confirms that the member really is the player they picked.</summary>
    [HttpPost("{organizationId:guid}/player-links/{memberUserId:guid}/approve")]
    public Task<PlayerLinkDto> ApprovePlayerLink(Guid organizationId, Guid memberUserId, CancellationToken ct) =>
        organizations.ApprovePlayerLinkAsync(User.GetUserId(), organizationId, memberUserId, ct);

    /// <summary>Team managers and up: rejects a claim or unlinks a member from their player.</summary>
    [HttpDelete("{organizationId:guid}/player-links/{memberUserId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> RemovePlayerLink(Guid organizationId, Guid memberUserId, CancellationToken ct)
    {
        await organizations.RemovePlayerLinkAsync(User.GetUserId(), organizationId, memberUserId, ct);
        return NoContent();
    }

    /// <summary>Joins the organization of a team link, or of an invite sent to the caller's e-mail.</summary>
    [HttpPost("invitations/accept")]
    public Task<MyOrganizationDto> Accept(AcceptInvitationRequest request, CancellationToken ct) =>
        organizations.AcceptInvitationAsync(User.GetUserId(), request, ct);
}
