using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

/// <summary>
/// One change to a league game's result: who finished, corrected, reopened or cleared it, and the score before and
/// after. Rows are only ever added. The fixture and its teams are kept as the app's ids, not as foreign keys, because
/// a knockout fixture can be rebuilt while its history must stay.
/// </summary>
public sealed class FixtureResultChange
{
    public Guid Id { get; set; }
    public Guid CompetitionId { get; set; }
    public string FixtureRef { get; set; } = string.Empty;
    public string HomeTeamRef { get; set; } = string.Empty;
    public string AwayTeamRef { get; set; } = string.Empty;
    public ResultChangeKind Kind { get; set; }
    public int? HomeBefore { get; set; }
    public int? AwayBefore { get; set; }
    public int? HomeAfter { get; set; }
    public int? AwayAfter { get; set; }

    /// <summary>Null when the change was made by the server itself, or the account was later deleted.</summary>
    public Guid? UserId { get; set; }
    public User? User { get; set; }
    public DateTimeOffset At { get; set; }
}
