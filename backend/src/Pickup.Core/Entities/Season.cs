using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

public sealed class Season
{
    public Guid Id { get; set; }
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public DateOnly StartsOn { get; set; }
    public DateOnly? EndsOn { get; set; }
    public SeasonStatus Status { get; set; }
    public DateTimeOffset? ClosedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public ICollection<SeasonTeam> Teams { get; set; } = [];
    public ICollection<Competition> Competitions { get; set; } = [];
    public ICollection<SeasonAward> Awards { get; set; } = [];
}

/// <summary>A club's entry in one season, with that season's roster.</summary>
public sealed class SeasonTeam
{
    public Guid Id { get; set; }
    public Guid SeasonId { get; set; }
    public Season? Season { get; set; }
    public Guid ClubId { get; set; }
    public Club? Club { get; set; }
    public ICollection<RosterEntry> Roster { get; set; } = [];
}

public sealed class RosterEntry
{
    public Guid SeasonTeamId { get; set; }
    public Guid PlayerId { get; set; }
    public Player? Player { get; set; }
    public int? JerseyNumber { get; set; }
}

public sealed class SeasonAward
{
    public Guid Id { get; set; }
    public Guid SeasonId { get; set; }
    public AwardKind Kind { get; set; }
    public Guid? PlayerId { get; set; }
    public Guid? SeasonTeamId { get; set; }
    /// <summary>The number behind the award (points per game, impact score...), for display.</summary>
    public decimal? Value { get; set; }
}
