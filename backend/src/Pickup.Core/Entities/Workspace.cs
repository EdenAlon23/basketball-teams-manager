namespace Pickup.Core.Entities;

/// <summary>
/// Everything a team keeps (players, sessions, games, stats) as one JSON document.
/// The web app is local-first and owns the shape; the server stores it per team with an optimistic version,
/// so two phones saving at once can never silently overwrite each other.
/// </summary>
public sealed class TeamWorkspace
{
    public const int MaxBytes = 4 * 1024 * 1024;

    public Guid OrganizationId { get; set; }
    public string Data { get; set; } = "{}";
    public long Version { get; set; }
    public int SizeBytes { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Who saved this version (null for saves from before it was recorded, or a deleted account).</summary>
    public Guid? UpdatedByUserId { get; set; }

    public string UpdatedByName { get; set; } = string.Empty;
}

/// <summary>
/// An earlier copy of a team's data, kept so a team manager can undo a bad save. The app saves every few seconds
/// while a game runs, so copies are taken at most once per <see cref="Every"/>; the newest <see cref="Keep"/> stay.
/// </summary>
public sealed class TeamWorkspaceSnapshot
{
    public static readonly TimeSpan Every = TimeSpan.FromHours(1);

    public const int Keep = 10;

    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }

    /// <summary>The team data version this copy was.</summary>
    public long Version { get; set; }

    public string Data { get; set; } = "{}";
    public int SizeBytes { get; set; }

    /// <summary>When that version was saved, and by whom.</summary>
    public DateTimeOffset SavedAt { get; set; }

    public string SavedByName { get; set; } = string.Empty;

    /// <summary>When the copy was taken (it is replaced by a newer version at that time).</summary>
    public DateTimeOffset TakenAt { get; set; }
}
