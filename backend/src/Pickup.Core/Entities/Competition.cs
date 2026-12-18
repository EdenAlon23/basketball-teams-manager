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

    public ICollection<Stage> Stages { get; set; } = [];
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
