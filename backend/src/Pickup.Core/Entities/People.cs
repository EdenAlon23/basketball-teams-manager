using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

/// <summary>A player profile inside an organization. May be linked to a login (UserId) or not (most amateurs).</summary>
public sealed class Player
{
    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }
    public Guid? UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Nickname { get; set; } = string.Empty;
    public Position Position { get; set; }
    public int? HeightCm { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>A team "brand" that lives across seasons (name, color). Its per-season entry is a SeasonTeam.</summary>
public sealed class Club
{
    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Color { get; set; } = "orange";
    /// <summary>Users with TeamManager role manage only the clubs they are assigned to.</summary>
    public ICollection<ClubManager> Managers { get; set; } = [];
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class ClubManager
{
    public Guid ClubId { get; set; }
    public Guid UserId { get; set; }
}
