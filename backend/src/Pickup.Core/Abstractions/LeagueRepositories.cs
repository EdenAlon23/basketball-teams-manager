using Pickup.Core.Entities;

namespace Pickup.Core.Abstractions;

/// <summary>
/// Every lookup takes the organization id and filters by it, so a row of another tenant is "not found"
/// even when its id is known (defense in depth on top of the membership check).
/// </summary>
public interface IPeopleRepository
{
    Task<IReadOnlyList<Player>> ListPlayersAsync(Guid organizationId, CancellationToken ct);

    Task<Player?> GetPlayerAsync(Guid organizationId, Guid playerId, CancellationToken ct);

    Task<int> CountPlayersAsync(Guid organizationId, IReadOnlyCollection<Guid> playerIds, CancellationToken ct);

    Task<IReadOnlyList<Club>> ListClubsAsync(Guid organizationId, CancellationToken ct);

    Task<Club?> GetClubAsync(Guid organizationId, Guid clubId, CancellationToken ct);

    Task<bool> ClubNameExistsAsync(Guid organizationId, string name, Guid? exceptClubId, CancellationToken ct);

    Task<bool> IsClubManagerAsync(Guid clubId, Guid userId, CancellationToken ct);

    /// <summary>Players that mirror the team's data document (tracked, removed ones included).</summary>
    Task<IReadOnlyList<Player>> ListMirroredPlayersAsync(Guid organizationId, CancellationToken ct);

    /// <summary>Every club of the organization, removed ones included (tracked): mirrored names must not clash.</summary>
    Task<IReadOnlyList<Club>> ListAllClubsTrackedAsync(Guid organizationId, CancellationToken ct);

    /// <summary>Of <paramref name="clubIds"/>, the clubs a season team still refers to.</summary>
    Task<IReadOnlyList<Guid>> ReferencedClubIdsAsync(IReadOnlyCollection<Guid> clubIds, CancellationToken ct);

    /// <summary>Of <paramref name="playerIds"/>, the players a roster, game event, minutes line or award still refers to.</summary>
    Task<IReadOnlyList<Guid>> ReferencedPlayerIdsAsync(IReadOnlyCollection<Guid> playerIds, CancellationToken ct);

    void Add(Player player);

    void Add(Club club);

    void Remove(Player player);

    void Remove(Club club);
}

public interface ISeasonRepository
{
    Task<IReadOnlyList<Season>> ListAsync(Guid organizationId, CancellationToken ct);

    Task<Season?> GetAsync(Guid organizationId, Guid seasonId, CancellationToken ct);

    /// <summary>Teams with club and roster (players) loaded.</summary>
    Task<IReadOnlyList<SeasonTeam>> ListTeamsAsync(Guid seasonId, CancellationToken ct);

    Task<SeasonTeam?> GetTeamAsync(Guid seasonId, Guid seasonTeamId, CancellationToken ct);

    Task<bool> HasGeneratedScheduleAsync(Guid seasonId, CancellationToken ct);

    /// <summary>Players of <paramref name="playerIds"/> already on another team of this season.</summary>
    Task<IReadOnlyList<Guid>> PlayersOnOtherTeamsAsync(Guid seasonId, Guid exceptSeasonTeamId, IReadOnlyCollection<Guid> playerIds, CancellationToken ct);

    /// <summary>The organization's newest active season (tracked), or null.</summary>
    /// <summary>The open season the server made for the app's leagues (AppManaged), never one an admin made.</summary>
    Task<Season?> GetCurrentAppSeasonAsync(Guid organizationId, CancellationToken ct);

    void Add(Season season);

    void Add(SeasonTeam team);

    void Remove(SeasonTeam team);

    void RemoveRoster(IEnumerable<RosterEntry> entries);

    void Add(RosterEntry entry);
}

public interface ICompetitionRepository
{
    /// <summary>With season and stages loaded.</summary>
    Task<Competition?> GetAsync(Guid organizationId, Guid competitionId, CancellationToken ct);

    Task<IReadOnlyList<Competition>> ListForSeasonAsync(Guid seasonId, CancellationToken ct);

    Task<IReadOnlyList<Fixture>> ListFixturesAsync(Guid competitionId, CancellationToken ct);

    /// <summary>With stage → competition → season loaded.</summary>
    Task<Fixture?> GetFixtureAsync(Guid organizationId, Guid fixtureId, CancellationToken ct);

    /// <summary>
    /// The organization's competitions made by or for the app (those with an AppRef), tracked, with everything the
    /// rules need: season, teams in seed order with their clubs, stages with groups and fixtures.
    /// </summary>
    Task<IReadOnlyList<Competition>> ListAppCompetitionsAsync(Guid organizationId, CancellationToken ct);

    /// <summary>Like <see cref="ListAppCompetitionsAsync"/>, read only (nothing tracked): for pages anyone can open.</summary>
    Task<IReadOnlyList<Competition>> ListAppCompetitionsReadOnlyAsync(Guid organizationId, CancellationToken ct);

    /// <summary>How many app competitions the team has in seasons that are not closed.</summary>
    Task<int> CountAppCompetitionsAsync(Guid organizationId, CancellationToken ct);

    /// <summary>One app competition by its app id, loaded like <see cref="ListAppCompetitionsAsync"/>.</summary>
    Task<Competition?> GetAppCompetitionAsync(Guid organizationId, string appRef, CancellationToken ct);

    /// <summary>
    /// Like <see cref="GetAppCompetitionAsync"/>, with the competition's row locked until the current transaction
    /// ends (call it inside <see cref="IUnitOfWork.InTransactionAsync"/>), so changes to it run one at a time.
    /// </summary>
    Task<Competition?> GetAppCompetitionForChangeAsync(Guid organizationId, string appRef, CancellationToken ct);

    void Add(Competition competition);

    void Add(StageGroup group);

    void Remove(Competition competition);

    void AddRange(IEnumerable<Fixture> fixtures);

    void RemoveRange(IEnumerable<Fixture> fixtures);

    /// <summary>A fixture's game events in the order they happened (tracked).</summary>
    Task<IReadOnlyList<GameEvent>> ListEventsAsync(Guid fixtureId, CancellationToken ct);

    /// <summary>Which of these event ids are already taken by another fixture's events.</summary>
    Task<IReadOnlyList<Guid>> EventIdsElsewhereAsync(Guid fixtureId, IReadOnlyCollection<Guid> ids, CancellationToken ct);

    void AddEvents(IEnumerable<GameEvent> events);

    void RemoveEvent(GameEvent gameEvent);

    void AddResultChange(FixtureResultChange change);

    /// <summary>A competition's result history, newest first, with each change's user loaded.</summary>
    Task<IReadOnlyList<FixtureResultChange>> ListResultChangesAsync(Guid competitionId, int limit, CancellationToken ct);

    /// <summary>The fixture's game state, tracked, or null before the recorder's first save.</summary>
    Task<FixtureGameState?> GetGameStateAsync(Guid fixtureId, CancellationToken ct);

    void Add(FixtureGameState state);

    void Remove(FixtureGameState state);
}
