using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

/// <summary>A league or a tournament inside a season. Made of ordered stages (groups → knockout ...).</summary>
public sealed class Competition
{
    public Guid Id { get; set; }
    public Guid SeasonId { get; set; }
    public Season? Season { get; set; }
    public string Name { get; set; } = string.Empty;
    public CompetitionKind Kind { get; set; }
    public GameFormat Format { get; set; }
    public ScoringSystem Scoring { get; set; }
    public int GameMinutes { get; set; }
    /// <summary>Score recorded for a forfeit (winner gets this, loser 0).</summary>
    public int ForfeitScore { get; set; } = 20;
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>The competition's id in the app (a UUID string), unique in its season. Null for ones made by the older API.</summary>
    public string? AppRef { get; set; }

    /// <summary>First to this score wins (null = play the clock).</summary>
    public int? TargetScore { get; set; }

    /// <summary>1, 2 (halves) or 4 (quarters); <see cref="GameMinutes"/> is the length of each.</summary>
    public int Periods { get; set; } = 1;

    /// <summary>Seconds, 0 = off, null = each phone's own setting.</summary>
    public int? ShotClockSec { get; set; }

    /// <summary>League only: 0 = table only, otherwise the top N go to a knockout.</summary>
    public int PlayoffSize { get; set; }

    public ICollection<Stage> Stages { get; set; } = [];

    /// <summary>The teams in seed order (Seed 1 first).</summary>
    public ICollection<CompetitionTeam> Teams { get; set; } = [];

    public const int MaxNameLength = 80;
}

/// <summary>A season team's place in one competition: its seed (cups are drawn by it, and it breaks full ties).</summary>
public sealed class CompetitionTeam
{
    public Guid CompetitionId { get; set; }
    public Guid SeasonTeamId { get; set; }
    public SeasonTeam? SeasonTeam { get; set; }
    public int Seed { get; set; }
}

public sealed class Stage
{
    public Guid Id { get; set; }
    public Guid CompetitionId { get; set; }
    public Competition? Competition { get; set; }
    public int Order { get; set; }
    public string Name { get; set; } = string.Empty;
    public StageKind Kind { get; set; }
    /// <summary>Round robin: 1 = single, 2 = home and away.</summary>
    public int Legs { get; set; } = 1;
    /// <summary>Round robin used as tournament groups: how many per group go to the next stage.</summary>
    public int AdvancePerGroup { get; set; }
    /// <summary>Knockout: games per tie (1, 3, 5, 7). The final can differ.</summary>
    public int BestOf { get; set; } = 1;
    public int FinalBestOf { get; set; } = 1;
    public bool ThirdPlaceGame { get; set; }
    public bool Generated { get; set; }

    public ICollection<StageGroup> Groups { get; set; } = [];
    public ICollection<Fixture> Fixtures { get; set; } = [];
}

public sealed class StageGroup
{
    public Guid Id { get; set; }
    public Guid StageId { get; set; }
    public string Name { get; set; } = string.Empty;
    public ICollection<StageGroupTeam> Teams { get; set; } = [];
}

public sealed class StageGroupTeam
{
    public Guid StageGroupId { get; set; }
    public Guid SeasonTeamId { get; set; }
    public int Seed { get; set; }
}
