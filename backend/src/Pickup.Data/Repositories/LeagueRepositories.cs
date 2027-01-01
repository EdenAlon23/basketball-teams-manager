using Microsoft.EntityFrameworkCore;

using Pickup.Core.Abstractions;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Data.Repositories;

internal sealed class PeopleRepository(PickupDbContext db) : IPeopleRepository
{
    public async Task<IReadOnlyList<Player>> ListPlayersAsync(Guid organizationId, CancellationToken ct) =>
        await db.Players.AsNoTracking().Where(p => p.OrganizationId == organizationId && p.RemovedAt == null).OrderBy(p => p.FullName).ToListAsync(ct);

    public Task<Player?> GetPlayerAsync(Guid organizationId, Guid playerId, CancellationToken ct) =>
        db.Players.FirstOrDefaultAsync(p => p.OrganizationId == organizationId && p.Id == playerId, ct);

    public Task<int> CountPlayersAsync(Guid organizationId, IReadOnlyCollection<Guid> playerIds, CancellationToken ct) =>
        db.Players.CountAsync(p => p.OrganizationId == organizationId && playerIds.Contains(p.Id), ct);

    public async Task<IReadOnlyList<Club>> ListClubsAsync(Guid organizationId, CancellationToken ct) =>
        await db.Clubs.AsNoTracking().Where(c => c.OrganizationId == organizationId && c.RemovedAt == null).OrderBy(c => c.Name).ToListAsync(ct);

    public Task<Club?> GetClubAsync(Guid organizationId, Guid clubId, CancellationToken ct) =>
        db.Clubs.FirstOrDefaultAsync(c => c.OrganizationId == organizationId && c.Id == clubId, ct);

    public Task<bool> ClubNameExistsAsync(Guid organizationId, string name, Guid? exceptClubId, CancellationToken ct) =>
        db.Clubs.AnyAsync(c => c.OrganizationId == organizationId && c.Name == name && c.Id != exceptClubId && c.RemovedAt == null, ct);

    public async Task<IReadOnlyList<Player>> ListMirroredPlayersAsync(Guid organizationId, CancellationToken ct) =>
        await db.Players.Where(p => p.OrganizationId == organizationId && p.AppRef != null).ToListAsync(ct);

    public async Task<IReadOnlyList<Club>> ListAllClubsTrackedAsync(Guid organizationId, CancellationToken ct) =>
        await db.Clubs.Where(c => c.OrganizationId == organizationId).ToListAsync(ct);

    public Task<bool> IsClubManagerAsync(Guid clubId, Guid userId, CancellationToken ct) =>
        db.ClubManagers.AnyAsync(m => m.ClubId == clubId && m.UserId == userId, ct);

    public async Task<IReadOnlyList<Guid>> ReferencedClubIdsAsync(IReadOnlyCollection<Guid> clubIds, CancellationToken ct) =>
        clubIds.Count == 0 ? [] : await db.SeasonTeams.Where(t => clubIds.Contains(t.ClubId)).Select(t => t.ClubId).Distinct().ToListAsync(ct);

    public async Task<IReadOnlyList<Guid>> ReferencedPlayerIdsAsync(IReadOnlyCollection<Guid> playerIds, CancellationToken ct)
    {
        if (playerIds.Count == 0)
        {
            return [];
        }

        var ids = await db.RosterEntries.Where(r => playerIds.Contains(r.PlayerId)).Select(r => r.PlayerId)
            .Union(db.GameEvents.Where(e => e.PlayerId != null && playerIds.Contains(e.PlayerId.Value)).Select(e => e.PlayerId!.Value))
            .Union(db.PlayerMinutes.Where(m => playerIds.Contains(m.PlayerId)).Select(m => m.PlayerId))
            .Union(db.SeasonAwards.Where(a => a.PlayerId != null && playerIds.Contains(a.PlayerId.Value)).Select(a => a.PlayerId!.Value))
            .ToListAsync(ct);
        return ids;
    }

    public void Add(Player player) => db.Players.Add(player);

    public void Add(Club club) => db.Clubs.Add(club);

    public void Remove(Player player) => db.Players.Remove(player);

    public void Remove(Club club) => db.Clubs.Remove(club);
}

internal sealed class SeasonRepository(PickupDbContext db) : ISeasonRepository
{
    public async Task<IReadOnlyList<Season>> ListAsync(Guid organizationId, CancellationToken ct) =>
        await db.Seasons.AsNoTracking().Where(s => s.OrganizationId == organizationId).OrderByDescending(s => s.StartsOn).ToListAsync(ct);

    public Task<Season?> GetAsync(Guid organizationId, Guid seasonId, CancellationToken ct) =>
        db.Seasons.FirstOrDefaultAsync(s => s.OrganizationId == organizationId && s.Id == seasonId, ct);

    public async Task<IReadOnlyList<SeasonTeam>> ListTeamsAsync(Guid seasonId, CancellationToken ct) =>
        await db.SeasonTeams
            .Include(t => t.Club)
            .Include(t => t.Roster).ThenInclude(r => r.Player)
            .Where(t => t.SeasonId == seasonId)
            .OrderBy(t => t.Id) // version-7 ids sort by creation time: the order teams joined
            .AsSplitQuery()
            .ToListAsync(ct);

    public Task<SeasonTeam?> GetTeamAsync(Guid seasonId, Guid seasonTeamId, CancellationToken ct) =>
        db.SeasonTeams
            .Include(t => t.Club)
            .Include(t => t.Roster).ThenInclude(r => r.Player)
            .AsSplitQuery()
            .FirstOrDefaultAsync(t => t.SeasonId == seasonId && t.Id == seasonTeamId, ct);

    public Task<bool> HasGeneratedScheduleAsync(Guid seasonId, CancellationToken ct) =>
        db.Stages.AnyAsync(s => s.Competition!.SeasonId == seasonId && s.Generated, ct);

    public async Task<IReadOnlyList<Guid>> PlayersOnOtherTeamsAsync(Guid seasonId, Guid exceptSeasonTeamId, IReadOnlyCollection<Guid> playerIds, CancellationToken ct) =>
        await db.RosterEntries
            .Where(r => playerIds.Contains(r.PlayerId) && r.SeasonTeamId != exceptSeasonTeamId &&
                        db.SeasonTeams.Any(t => t.Id == r.SeasonTeamId && t.SeasonId == seasonId))
            .Select(r => r.PlayerId)
            .ToListAsync(ct);

    public Task<Season?> GetCurrentAppSeasonAsync(Guid organizationId, CancellationToken ct) =>
        db.Seasons
            .Where(s => s.OrganizationId == organizationId && s.AppManaged && s.Status == SeasonStatus.Active)
            .OrderByDescending(s => s.StartsOn).ThenByDescending(s => s.CreatedAt)
            .FirstOrDefaultAsync(ct);

    public void Add(Season season) => db.Seasons.Add(season);

    public void Add(SeasonTeam team) => db.SeasonTeams.Add(team);

    public void Remove(SeasonTeam team) => db.SeasonTeams.Remove(team);

    public void RemoveRoster(IEnumerable<RosterEntry> entries) => db.RosterEntries.RemoveRange(entries);

    public void Add(RosterEntry entry) => db.RosterEntries.Add(entry);
}

internal sealed class CompetitionRepository(PickupDbContext db) : ICompetitionRepository
{
    public Task<Competition?> GetAsync(Guid organizationId, Guid competitionId, CancellationToken ct) =>
        db.Competitions
            .Include(c => c.Season)
            .Include(c => c.Stages)
            .FirstOrDefaultAsync(c => c.Id == competitionId && c.Season!.OrganizationId == organizationId, ct);

    public async Task<IReadOnlyList<Competition>> ListForSeasonAsync(Guid seasonId, CancellationToken ct) =>
        await db.Competitions.AsNoTracking().Include(c => c.Stages).Where(c => c.SeasonId == seasonId).OrderBy(c => c.CreatedAt).ToListAsync(ct);

    public async Task<IReadOnlyList<Fixture>> ListFixturesAsync(Guid competitionId, CancellationToken ct) =>
        await db.Fixtures.AsNoTracking()
            .Where(f => f.Stage!.CompetitionId == competitionId)
            .OrderBy(f => f.Stage!.Order).ThenBy(f => f.Round).ThenBy(f => f.Slot).ThenBy(f => f.GameNumber).ThenBy(f => f.Id)
            .ToListAsync(ct);

    public Task<Fixture?> GetFixtureAsync(Guid organizationId, Guid fixtureId, CancellationToken ct) =>
        db.Fixtures
            .Include(f => f.Stage).ThenInclude(s => s!.Competition).ThenInclude(c => c!.Season)
            .FirstOrDefaultAsync(f => f.Id == fixtureId && f.Stage!.Competition!.Season!.OrganizationId == organizationId, ct);

    public async Task<IReadOnlyList<Competition>> ListAppCompetitionsAsync(Guid organizationId, CancellationToken ct) =>
        await AppGraph().Where(OpenAppCompetitionOf(organizationId)).OrderBy(c => c.CreatedAt).ToListAsync(ct);

    public async Task<IReadOnlyList<Competition>> ListAppCompetitionsReadOnlyAsync(Guid organizationId, CancellationToken ct) =>
        await AppGraph().AsNoTracking().AsSplitQuery().Where(OpenAppCompetitionOf(organizationId)).OrderBy(c => c.CreatedAt).ToListAsync(ct);

    public Task<int> CountAppCompetitionsAsync(Guid organizationId, CancellationToken ct) =>
        db.Competitions.Where(OpenAppCompetitionOf(organizationId)).CountAsync(ct);

    /// <summary>The app lists the competitions of seasons still open; a closed season's are read one at a time.</summary>
    private static System.Linq.Expressions.Expression<Func<Competition, bool>> OpenAppCompetitionOf(Guid organizationId) =>
        c => c.Season!.OrganizationId == organizationId && c.AppRef != null && c.Season.Status != SeasonStatus.Closed;

    public Task<Competition?> GetAppCompetitionAsync(Guid organizationId, string appRef, CancellationToken ct) =>
        AppGraph().FirstOrDefaultAsync(c => c.Season!.OrganizationId == organizationId && c.AppRef == appRef, ct);

    public async Task<Competition?> GetAppCompetitionForChangeAsync(Guid organizationId, string appRef, CancellationToken ct)
    {
        var id = await db.Competitions
            .Where(c => c.Season!.OrganizationId == organizationId && c.AppRef == appRef)
            .Select(c => (Guid?)c.Id)
            .FirstOrDefaultAsync(ct);
        if (id is null)
        {
            return null;
        }

        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM competitions WHERE \"Id\" = {id.Value} FOR UPDATE", ct);
        return await AppGraph().FirstOrDefaultAsync(c => c.Id == id.Value, ct);
    }

    public void Add(Competition competition) => db.Competitions.Add(competition);

    public void Add(StageGroup group) => db.StageGroups.Add(group);

    public void Remove(Competition competition) => db.Competitions.Remove(competition);

    public void AddRange(IEnumerable<Fixture> fixtures) => db.Fixtures.AddRange(fixtures);

    public void RemoveRange(IEnumerable<Fixture> fixtures) => db.Fixtures.RemoveRange(fixtures);

    public async Task<IReadOnlyList<GameEvent>> ListEventsAsync(Guid fixtureId, CancellationToken ct) =>
        await db.GameEvents.Where(e => e.FixtureId == fixtureId).OrderBy(e => e.CreatedAt).ThenBy(e => e.Id).ToListAsync(ct);

    public async Task<IReadOnlyList<Guid>> EventIdsElsewhereAsync(Guid fixtureId, IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        await db.GameEvents.Where(e => ids.Contains(e.Id) && e.FixtureId != fixtureId).Select(e => e.Id).ToListAsync(ct);

    public void AddEvents(IEnumerable<GameEvent> events) => db.GameEvents.AddRange(events);

    public void RemoveEvent(GameEvent gameEvent) => db.GameEvents.Remove(gameEvent);

    public void AddResultChange(FixtureResultChange change) => db.FixtureResultChanges.Add(change);

    public async Task<IReadOnlyList<FixtureResultChange>> ListResultChangesAsync(Guid competitionId, int limit, CancellationToken ct) =>
        await db.FixtureResultChanges.AsNoTracking().Include(c => c.User)
            .Where(c => c.CompetitionId == competitionId)
            .OrderByDescending(c => c.At).ThenByDescending(c => c.Id)
            .Take(limit)
            .ToListAsync(ct);

    public Task<FixtureGameState?> GetGameStateAsync(Guid fixtureId, CancellationToken ct) =>
        db.FixtureGameStates.FirstOrDefaultAsync(s => s.FixtureId == fixtureId, ct);

    public void Add(FixtureGameState state) => db.FixtureGameStates.Add(state);

    public void Remove(FixtureGameState state) => db.FixtureGameStates.Remove(state);

    private IQueryable<Competition> AppGraph() =>
        db.Competitions
            .Include(c => c.Season)
            .Include(c => c.Teams).ThenInclude(t => t.SeasonTeam).ThenInclude(t => t!.Club)
            .Include(c => c.Stages).ThenInclude(s => s.Groups).ThenInclude(g => g.Teams)
            .Include(c => c.Stages).ThenInclude(s => s.Fixtures)
            .AsSplitQuery();
}
