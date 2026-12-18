namespace Pickup.Core.Entities;

/// <summary>
/// Everything a team account keeps (players, sessions, games, stats) as one JSON document.
/// The web app is local-first and owns the shape; the server stores it per account with an optimistic version,
/// so two phones saving at once can never silently overwrite each other.
/// </summary>
public sealed class TeamWorkspace
{
    public const int MaxBytes = 4 * 1024 * 1024;

    public Guid UserId { get; set; }
    public string Data { get; set; } = "{}";
    public long Version { get; set; }
    public int SizeBytes { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
