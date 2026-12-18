using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

/// <summary>A tenant: a league, club or community. Every business row hangs off one organization.</summary>
public sealed class Organization
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    /// <summary>URL-safe unique handle for public pages, e.g. "tel-aviv-masters".</summary>
    public string Slug { get; set; } = string.Empty;
    public bool PublicPagesEnabled { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public ICollection<Membership> Memberships { get; set; } = [];
}

public sealed class Membership
{
    public Guid OrganizationId { get; set; }
    public Organization? Organization { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public OrgRole Role { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>Single-use invite link. Only the hash is stored, like refresh tokens.</summary>
public sealed class Invitation
{
    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }
    public Organization? Organization { get; set; }
    public string Email { get; set; } = string.Empty;
    public OrgRole Role { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? AcceptedAt { get; set; }
    public Guid CreatedByUserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
