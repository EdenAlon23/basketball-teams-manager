using Pickup.Core.Enums;

namespace Pickup.Core.Entities;

/// <summary>
/// One game slot. In a bracket the teams may be unknown yet: the slot then points at the earlier tie whose
/// winner (or loser, for the third-place game) fills it.
/// </summary>
public sealed class Fixture
{
    public Guid Id { get; set; }
    public Guid StageId { get; set; }
    public Stage? Stage { get; set; }
    public Guid? GroupId { get; set; }
    public int Round { get; set; }
    /// <summary>Knockout: position of the tie in its round (0-based, top to bottom of the bracket).</summary>
    public int Slot { get; set; }
    /// <summary>Knockout series: game number inside the tie (1..BestOf).</summary>
    public int GameNumber { get; set; } = 1;
    public bool IsThirdPlace { get; set; }

    public Guid? HomeTeamId { get; set; }
    public Guid? AwayTeamId { get; set; }

    public DateTimeOffset? ScheduledAt { get; set; }
    public string Venue { get; set; } = string.Empty;
    public FixtureStatus Status { get; set; }
    public int HomeScore { get; set; }
    public int AwayScore { get; set; }
    public int ElapsedSeconds { get; set; }
    public Guid? ScorekeeperUserId { get; set; }
    public DateTimeOffset? FinalizedAt { get; set; }

    /// <summary>The fixture's id in the app, when the competition came from or is used by the app.</summary>
    public string? AppRef { get; set; }

    /// <summary>
    /// The id of the app game started for this fixture. Until league games move to the server (stage 3 of the move to
    /// tables), the game itself lives in the team's data and this links the two.
    /// </summary>
    public string? GameRef { get; set; }

    /// <summary>The most a game's <see cref="FixtureGameState.State"/> may hold.</summary>
    public const int MaxGameStateBytes = 64 * 1024;

    /// <summary>A game was started for it: a later game may depend on it, and the team list is fixed.</summary>
    public bool IsStarted => GameRef is not null || Status is not FixtureStatus.Scheduled;

    public ICollection<GameEvent> Events { get; set; } = [];
    public ICollection<PlayerMinutes> Minutes { get; set; } = [];

    public Guid? WinnerTeamId => Status switch
    {
        FixtureStatus.Final or FixtureStatus.Forfeit when HomeScore > AwayScore => HomeTeamId,
        FixtureStatus.Final or FixtureStatus.Forfeit when AwayScore > HomeScore => AwayTeamId,
        FixtureStatus.Bye => HomeTeamId ?? AwayTeamId,
        _ => null,
    };

    public bool IsDecided => Status is FixtureStatus.Final or FixtureStatus.Forfeit or FixtureStatus.Bye;
}

/// <summary>Event-sourced scoring: the id comes from the scorekeeper's device, so offline retries are idempotent.</summary>
public sealed class GameEvent
{
    public Guid Id { get; set; }
    public Guid FixtureId { get; set; }
    public Side Side { get; set; }
    public Guid? PlayerId { get; set; }

    /// <summary>The player's id in the app (kept even before the player's row is mirrored); null = a team event.</summary>
    public string? PlayerRef { get; set; }

    public const int MaxPerFixture = 2000;
    public StatKind Kind { get; set; }
    public int AtSecond { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class PlayerMinutes
{
    public Guid FixtureId { get; set; }
    public Guid PlayerId { get; set; }
    public int Seconds { get; set; }
}

/// <summary>
/// The app game's state apart from its events (sides and lineups, clock, minutes, on court, status), as the app's
/// JSON. The recorder's phone sends it as the game goes; the events are rows of their own. It lives apart from the
/// fixture so loading a competition's schedule never loads every game's state.
/// </summary>
public sealed class FixtureGameState
{
    public Guid FixtureId { get; set; }

    public string State { get; set; } = string.Empty;
}
