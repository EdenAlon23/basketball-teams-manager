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

    /// <summary>The member's own player in the team's data ("this is me"), linking a profile to its stats.</summary>
    public string? PlayerRef { get; set; }

    /// <summary>
    /// A team manager confirmed that this person really is that player. Until then the link gives no rights: no
    /// public stats, no editing that player. A manager's own link is approved at once.
    /// </summary>
    public bool PlayerApproved { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public const int MaxPlayerRefLength = 64;
}

/// <summary>
/// A manager removed this person from the team. A session's "are you coming" link then no longer brings them
/// back; only a new invitation from a manager does (and clears this record). Leaving on your own leaves none.
/// </summary>
public sealed class MemberRemoval
{
    public Guid OrganizationId { get; set; }
    public Guid UserId { get; set; }
    public Guid RemovedByUserId { get; set; }
    public DateTimeOffset RemovedAt { get; set; }
}

/// <summary>
/// Invite link. Only the hash is stored, like refresh tokens. With an e-mail it is personal and single use;
/// without one it is a team link to share (e.g. in WhatsApp) that anyone signed in can use until it expires.
/// </summary>
public sealed class Invitation
{
    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }
    public Organization? Organization { get; set; }
    public const int MaxLinkUses = 100;

    public string? Email { get; set; }
    public int UseCount { get; set; }
    public OrgRole Role { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? AcceptedAt { get; set; }
    /// <summary>Null once the person who made it deleted their account; the link keeps working for the team.</summary>
    public Guid? CreatedByUserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public bool IsOpenLink => Email is null;
}
