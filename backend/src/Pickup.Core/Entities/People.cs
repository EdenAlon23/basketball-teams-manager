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

    /// <summary>The player's id in the team's data document, when this row mirrors it (null for players made here).</summary>
    public string? AppRef { get; set; }

    /// <summary>Set when the player left the team's data. Kept, because league games may still refer to them.</summary>
    public DateTimeOffset? RemovedAt { get; set; }

    public const int MaxAppRefLength = 64;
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

    /// <summary>The saved team's id in the team's data document, when this row mirrors it.</summary>
    public string? AppRef { get; set; }

    /// <summary>Set when the saved team left the team's data; its name is free again.</summary>
    public DateTimeOffset? RemovedAt { get; set; }
}

public sealed class ClubManager
{
    public Guid ClubId { get; set; }
    public Guid UserId { get; set; }
}
