using Pickup.Core.Enums;

namespace Pickup.Core.Dtos;

/// <summary>Slug is optional: without one the server makes a random handle (team names are often Hebrew).</summary>
public sealed record CreateOrganizationRequest(string Name, string? Slug = null);

/// <param name="Slug">The public page's address (#/o/slug); null keeps the current one.</param>
public sealed record UpdateOrganizationRequest(string Name, bool PublicPagesEnabled, string? Slug = null);

public sealed record OrganizationDto(Guid Id, string Name, string Slug, bool PublicPagesEnabled, OrgRole MyRole);

public sealed record MyOrganizationDto(Guid Id, string Name, string Slug, OrgRole Role, string? PlayerRef = null, bool PlayerApproved = false);

/// <summary>Who said which player is them, and whether a team manager confirmed it.</summary>
public sealed record PlayerLinkDto(Guid UserId, string DisplayName, string PlayerRef, bool Approved);

/// <summary>Links the caller to their player in the team's data; null unlinks.</summary>
public sealed record SetMyPlayerRequest(string? PlayerRef);

public sealed record MemberDto(Guid UserId, string FullName, string? Email, OrgRole Role, DateTimeOffset JoinedAt);

/// <summary>Email null creates a shareable team link instead of a personal invitation.</summary>
public sealed record CreateInvitationRequest(string? Email, OrgRole Role);

/// <summary>The raw token is returned once, to whoever created the invite, to send as a link. Only its hash is stored.</summary>
public sealed record InvitationCreatedDto(Guid Id, string? Email, OrgRole Role, DateTimeOffset ExpiresAt, string Token);

public sealed record InvitationDto(Guid Id, string? Email, OrgRole Role, DateTimeOffset ExpiresAt, int UseCount);

/// <summary>What a join page may show before the visitor signs in: only the team name and the offered role.</summary>
public sealed record InvitationPreviewDto(string OrganizationName, OrgRole Role, DateTimeOffset ExpiresAt);

public sealed record AcceptInvitationRequest(string Token);

public sealed record ChangeMemberRoleRequest(OrgRole Role);
