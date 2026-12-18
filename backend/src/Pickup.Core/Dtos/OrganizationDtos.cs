using Pickup.Core.Enums;

namespace Pickup.Core.Dtos;

public sealed record CreateOrganizationRequest(string Name, string Slug);

public sealed record UpdateOrganizationRequest(string Name, bool PublicPagesEnabled);

public sealed record OrganizationDto(Guid Id, string Name, string Slug, bool PublicPagesEnabled, OrgRole MyRole);

public sealed record MyOrganizationDto(Guid Id, string Name, string Slug, OrgRole Role);

public sealed record MemberDto(Guid UserId, string FullName, string? Email, OrgRole Role, DateTimeOffset JoinedAt);

public sealed record CreateInvitationRequest(string Email, OrgRole Role);

/// <summary>The raw token is returned once, to whoever created the invite, to send as a link. Only its hash is stored.</summary>
public sealed record InvitationCreatedDto(Guid Id, string Email, OrgRole Role, DateTimeOffset ExpiresAt, string Token);

public sealed record InvitationDto(Guid Id, string Email, OrgRole Role, DateTimeOffset ExpiresAt);

public sealed record AcceptInvitationRequest(string Token);

public sealed record ChangeMemberRoleRequest(OrgRole Role);
