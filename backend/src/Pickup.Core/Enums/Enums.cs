namespace Pickup.Core.Enums;

/// <summary>Role inside one organization. Ordered by privilege so "at least X" checks are a comparison.</summary>
public enum OrgRole
{
    // Stored by name, so the numbers only set the order. Every member can record games in the team's data.
    Player = 0,
    Coach = 1,
    TeamManager = 2,
    LeagueManager = 3,
    Admin = 4,
    Owner = 5,
}

public enum Position
{
    PG,
    SG,
    SF,
    PF,
    C,
}

public enum GameFormat
{
    OneOnOne,
    TwoOnTwo,
    ThreeOnThree,
    FourOnFour,
    FiveOnFive,
}

/// <summary>Classic counts 1/2/3; street (3x3 / half court) counts 1/2.</summary>
public enum ScoringSystem
{
    Classic,
    Street,
}

public enum SeasonStatus
{
    Draft,
    Active,
    Closed,
}

public enum CompetitionKind
{
    League,
    /// <summary>Groups, then a knockout.</summary>
    Tournament,
    /// <summary>A knockout only; byes go to the top seeds.</summary>
    Cup,
}

public enum StageKind
{
    /// <summary>Everyone in a group plays everyone (league table or tournament groups).</summary>
    RoundRobin,
    /// <summary>Single-elimination bracket; each tie can be a best-of-N series.</summary>
    Knockout,
}

public enum FixtureStatus
{
    Scheduled,
    Live,
    Final,
    Forfeit,
    /// <summary>A bracket slot whose opponent is a bye: the other team advances without playing.</summary>
    Bye,
    /// <summary>A later game of a best-of-N series that was already decided.</summary>
    NotNeeded,
}

public enum Side
{
    Home,
    Away,
}

public enum StatKind
{
    Made1,
    Made2,
    Made3,
    Miss2,
    Miss3,
    Rebound,
    Assist,
    Steal,
    Block,
    Turnover,
    Foul,
}

public enum AwardKind
{
    Champion,
    RunnerUp,
    Mvp,
    TopScorer,
    TopRebounder,
    TopAssists,
}

/// <summary>What happened to a league game's result (the result history a manager reads).</summary>
public enum ResultChangeKind
{
    /// <summary>The game ended and its result counts.</summary>
    Finished,
    /// <summary>A result that already counted was replaced by another score.</summary>
    Corrected,
    /// <summary>A finished game was opened again; its result no longer counts.</summary>
    Reopened,
    /// <summary>The game was deleted; the fixture is unplayed again.</summary>
    Cleared,
}
