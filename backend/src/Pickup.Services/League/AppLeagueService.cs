using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Competitions;
using Pickup.Services.Organizations;

namespace Pickup.Services.League;

/// <summary>
/// Leagues, tournaments and cups in the app's shape, stored in the competition tables. The server owns the schedule,
/// the tables and the knockout tree (<see cref="LeagueRules"/>); a phone sends what happened (a game started, a
/// result) and gets back the whole competition as every phone will see it.
/// </summary>
/// <param name="Document">The team's data without the leagues that moved and their games; null when nothing moved.</param>
/// <param name="Problems">Leagues that stayed in the data, and why (for the log).</param>
public sealed record LeagueImportResult(System.Text.Json.JsonElement? Document, IReadOnlyList<string> Problems);

public interface IAppLeagueService
{
    Task<IReadOnlyList<AppLeagueDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<AppLeagueDto> GetAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct);

    Task<AppLeagueDto> CreateAsync(Guid userId, Guid organizationId, CreateAppLeagueRequest request, CancellationToken ct);

    /// <summary>Until the first game starts; the schedule is made again for the new list.</summary>
    Task<AppLeagueDto> SetTeamsAsync(Guid userId, Guid organizationId, string leagueId, SetAppLeagueTeamsRequest request, CancellationToken ct);

    Task<AppLeagueDto> UpdateAsync(Guid userId, Guid organizationId, string leagueId, UpdateAppLeagueRequest request, CancellationToken ct);

    /// <summary>Removes the competition; its games stay in the team's data and keep counting in players' stats.</summary>
    Task DeleteAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct);

    /// <summary>Links the app game started for a fixture. Sending the same game again is fine (a retry).</summary>
    Task<AppLeagueDto> StartFixtureAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, StartAppFixtureRequest request, CancellationToken ct);

    /// <summary>The finished game's score; a knockout game needs a winner.</summary>
    Task<AppLeagueDto> RecordResultAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, AppFixtureResultRequest request, CancellationToken ct);

    /// <summary>
    /// Finishes a league game recorded on the server: its result is what its events add up to (stage 3), so no phone
    /// sends a score. A knockout game needs a winner.
    /// </summary>
    Task<AppLeagueDto> FinishGameAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct);

    /// <summary>Opens a finished game again (its result no longer counts), unless a later game already depends on it.</summary>
    Task<AppLeagueDto> ReopenAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct);

    /// <summary>
    /// The team's public page, for anyone, when its admins turned public pages on; otherwise it doesn't exist (404).
    /// </summary>
    Task<PublicOrganizationDto> GetPublicAsync(string slug, CancellationToken ct);

    /// <summary>Who finished, corrected, reopened or cleared which result, newest first (league managers and up).</summary>
    Task<IReadOnlyList<AppResultChangeDto>> HistoryAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct);

    /// <summary>The game was deleted: the fixture is unplayed again, unless a later game already depends on it.</summary>
    Task<AppLeagueDto> UnlinkGameAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct);

    /// <summary>
    /// Moves leagues saved inside the team's data into the tables (stage 5) and returns the data without them and
    /// their games, or null when it holds none. With <paramref name="mayCreate"/> false (the saver may not make
    /// leagues) a league the server does not have leaves the data without becoming a competition. The caller saves.
    /// </summary>
    /// <returns>The data without the moved leagues (null when nothing moved), and why any league could not move.</returns>
    Task<LeagueImportResult> ImportFromTeamDataAsync(Guid organizationId, System.Text.Json.JsonElement document, bool mayCreate, CancellationToken ct);

    /// <summary>
    /// The data a member who may not make leagues saves: without any league they added or changed that the server
    /// does not have (null when there is none). A league already on the server stays, for the move to take out with
    /// its games, and so does one the stored data already held as it is. Run before the data is saved, so no
    /// league of theirs is ever stored for a later move (the one at startup may make leagues) to pick up.
    /// </summary>
    Task<System.Text.Json.JsonElement?> WithoutLeaguesOnlyManagersAddAsync(
        Guid organizationId, System.Text.Json.JsonElement document, System.Text.Json.JsonElement? stored, CancellationToken ct);
}

internal sealed partial class AppLeagueService(
    ICompetitionRepository competitions,
    ISeasonRepository seasons,
    IPeopleRepository people,
    IGameRecorderRepository recorders,
    IOrganizationRepository organizations,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IClock clock) : IAppLeagueService
{
    /// <summary>Open competitions a team keeps at once, so the list every phone loads stays small.</summary>
    public const int MaxOpenCompetitions = 30;

    /// <summary>The app's rule: league managers and up make and change competitions (permissionsOf.manageLeagues).</summary>
    public const OrgRole ManageRole = OrgRole.LeagueManager;

    /// <summary>Every member records games, as in the app (one recorder per game is the recorder lock's job).</summary>
    public const OrgRole PlayRole = OrgRole.Player;

    private const string CurrentSeasonName = "העונה הנוכחית";
    private const int MaxNameLength = 60;

    public async Task<IReadOnlyList<AppLeagueDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        return [.. (await competitions.ListAppCompetitionsAsync(organizationId, ct)).Select(ToDto)];
    }

    public async Task<AppLeagueDto> GetAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        return ToDto(await RequireAsync(organizationId, leagueId, ct));
    }

    public async Task<AppLeagueDto> CreateAsync(Guid userId, Guid organizationId, CreateAppLeagueRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ManageRole, ct);
        var kind = ParseKind(request.Kind);
        var format = ParseFormat(request.Format);
        var scoring = ParseScoring(request.Scoring);
        var name = RequireName(request.Name);
        RequireClock(request.GameMinutes, request.Periods, request.ShotClockSec);
        if (request.TargetScore is { } target && target is < 1 or > 200)
        {
            throw Invalid("targetScore", "A target score is 1 to 200, or none.");
        }

        if (request.Legs is not (1 or 2))
        {
            throw Invalid("legs", "A round robin has one or two legs.");
        }

        var playoffSize = kind == CompetitionKind.League ? request.PlayoffSize : 0;
        var advance = kind == CompetitionKind.Tournament ? request.Advance : 2;
        var groupCount = kind == CompetitionKind.Tournament ? request.GroupCount : 0;
        if (LeagueRules.ShapeError(kind, request.TeamIds.Count, playoffSize, groupCount, advance) is { } shapeError)
        {
            throw Invalid("teamIds", shapeError);
        }

        var appRef = request.Id is null ? Guid.CreateVersion7().ToString() : RequireRef(request.Id, "id");
        if (await competitions.GetAppCompetitionAsync(organizationId, appRef, ct) is not null)
        {
            throw new ConflictException("A competition with this id already exists.");
        }

        if (await competitions.CountAppCompetitionsAsync(organizationId, ct) >= MaxOpenCompetitions)
        {
            throw new InvalidStateException($"A team keeps at most {MaxOpenCompetitions} competitions; delete an old one first.");
        }

        var season = await CurrentSeasonAsync(organizationId, ct);
        var teams = await SeasonTeamsAsync(organizationId, season, request.TeamIds, ct);
        var competition = new Competition
        {
            Id = Guid.CreateVersion7(),
            SeasonId = season.Id,
            Season = season,
            AppRef = appRef,
            Name = name,
            Kind = kind,
            Format = format,
            Scoring = scoring,
            GameMinutes = request.GameMinutes,
            TargetScore = request.TargetScore,
            Periods = request.Periods,
            ShotClockSec = request.ShotClockSec,
            PlayoffSize = playoffSize,
            CreatedAt = clock.UtcNow,
        };

        // League: a season stage, then its playoff. Tournament: groups, then the knockout. Cup: the knockout only.
        if (kind != CompetitionKind.Cup)
        {
            competition.Stages.Add(new Stage
            {
                Id = Guid.CreateVersion7(),
                CompetitionId = competition.Id,
                Order = 1,
                Name = kind == CompetitionKind.League ? "Regular season" : "Groups",
                Kind = StageKind.RoundRobin,
                Legs = request.Legs,
                AdvancePerGroup = kind == CompetitionKind.Tournament ? advance : 0,
                Generated = true,
            });
        }

        competition.Stages.Add(new Stage
        {
            Id = Guid.CreateVersion7(),
            CompetitionId = competition.Id,
            Order = competition.Stages.Count + 1,
            Name = kind == CompetitionKind.League ? "Playoff" : "Knockout",
            Kind = StageKind.Knockout,
            Legs = 1,
            Generated = true,
        });

        competitions.Add(competition);
        PlaceTeams(competition, teams, groupCount);
        Schedule(competition);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(competition);
    }

    public async Task<AppLeagueDto> SetTeamsAsync(Guid userId, Guid organizationId, string leagueId, SetAppLeagueTeamsRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ManageRole, ct);
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            if (AllFixtures(competition).Any(f => f.IsStarted))
            {
                throw new InvalidStateException("The teams are fixed once the first game has started.");
            }

            var groupStage = QualifyingStage(competition);
            var groupCount = competition.Kind == CompetitionKind.Tournament ? groupStage!.Groups.Count : 0;
            if (LeagueRules.ShapeError(competition.Kind, request.TeamIds.Count, competition.PlayoffSize, groupCount, Advance(competition)) is { } shapeError)
            {
                throw Invalid("teamIds", shapeError);
            }

            var teams = await SeasonTeamsAsync(organizationId, competition.Season!, request.TeamIds, ct);
            competitions.RemoveRange(AllFixtures(competition));
            foreach (var stage in competition.Stages)
            {
                stage.Fixtures.Clear();
                stage.Groups.Clear();
            }

            PlaceTeams(competition, teams, groupCount);
            Schedule(competition);
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public async Task<AppLeagueDto> UpdateAsync(Guid userId, Guid organizationId, string leagueId, UpdateAppLeagueRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ManageRole, ct);
        // Under the competition's lock, like every change to its games: a reshape and a result saved at the same
        // moment run one after the other, so the knockout is drawn from the final table.
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            // Clock rules shape only the games started from now on: each game keeps a copy of its own.
            RequireClock(request.GameMinutes ?? competition.GameMinutes, request.Periods ?? competition.Periods, request.ShotClockSec ?? competition.ShotClockSec);
            if (!string.IsNullOrWhiteSpace(request.Name))
            {
                competition.Name = RequireName(request.Name);
            }

            competition.GameMinutes = request.GameMinutes ?? competition.GameMinutes;
            competition.Periods = request.Periods ?? competition.Periods;
            competition.ShotClockSec = request.ShotClockSec ?? competition.ShotClockSec;

            var playoffSize = competition.Kind == CompetitionKind.League ? request.PlayoffSize ?? competition.PlayoffSize : 0;
            var advance = competition.Kind == CompetitionKind.Tournament ? request.Advance ?? Advance(competition) : Advance(competition);
            var reshape = playoffSize != competition.PlayoffSize || advance != Advance(competition);
            if (reshape)
            {
                if (AllFixtures(competition).Any(f => KnockoutStage(competition).Id == f.StageId && f.IsStarted))
                {
                    throw new InvalidStateException("The knockout's shape is fixed once a knockout game has started.");
                }

                var groupCount = competition.Kind == CompetitionKind.Tournament ? QualifyingStage(competition)!.Groups.Count : 0;
                if (LeagueRules.ShapeError(competition.Kind, competition.Teams.Count, playoffSize, groupCount, advance) is { } shapeError)
                {
                    throw Invalid(competition.Kind == CompetitionKind.League ? "playoffSize" : "advance", shapeError);
                }

                competition.PlayoffSize = playoffSize;
                if (QualifyingStage(competition) is { } qualifying && competition.Kind == CompetitionKind.Tournament)
                {
                    qualifying.AdvancePerGroup = advance;
                }

                var knockout = KnockoutStage(competition);
                competitions.RemoveRange(knockout.Fixtures);
                knockout.Fixtures.Clear();
                Sync(competition);
            }

            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public async Task DeleteAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ManageRole, ct);
        var competition = await RequireAsync(organizationId, leagueId, ct);
        EnsureSeasonOpen(competition);
        competitions.Remove(competition);
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<AppLeagueDto> StartFixtureAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, StartAppFixtureRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        var gameRef = RequireRef(request.GameId, "gameId");
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            var fixture = RequireFixture(competition, fixtureId);
            if (fixture.GameRef == gameRef)
            {
                return ToDto(competition);
            }

            if (fixture.IsStarted)
            {
                throw new ConflictException("Another game was already started for this fixture.");
            }

            fixture.GameRef = gameRef;
            fixture.Status = FixtureStatus.Live;
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public async Task<AppLeagueDto> RecordResultAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, AppFixtureResultRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        if (request.HomeScore is < 0 or > 300 || request.AwayScore is < 0 or > 300)
        {
            throw Invalid("score", "A score is 0 to 300.");
        }

        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            var fixture = RequireFixture(competition, fixtureId);
            if (!fixture.IsStarted)
            {
                throw new InvalidStateException("Start the game before recording its result.");
            }

            await EnsureRecorderAsync(organizationId, fixture, userId, ct);
            ApplyResult(competition, fixture, request.HomeScore, request.AwayScore, userId);
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public async Task<AppLeagueDto> FinishGameAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            var fixture = RequireFixture(competition, fixtureId);
            if (fixture.GameRef is null)
            {
                throw new InvalidStateException("Start the game first.");
            }

            await AppLeagueGameService.EnsureRecorderAsync(recorders, clock, organizationId, fixture.GameRef, userId, ct);
            var score = GameScore.Of(await competitions.ListEventsAsync(fixture.Id, ct), competition.Scoring);
            ApplyResult(competition, fixture, score.Home, score.Away, userId);
            await SetGameStatusAsync(fixture, "final", clock.UtcNow.ToUnixTimeMilliseconds(), ct);
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    /// <summary>Keeps the stored game in step with the fixture, so a phone that loads it sees the same status.</summary>
    private async Task SetGameStatusAsync(Fixture fixture, string status, long? endedAt, CancellationToken ct)
    {
        if (await competitions.GetGameStateAsync(fixture.Id, ct) is not { } stored)
        {
            return;
        }

        var state = System.Text.Json.Nodes.JsonNode.Parse(stored.State)!.AsObject();
        state["status"] = status;
        state["endedAt"] = status == "final" ? state["endedAt"]?.DeepClone() ?? endedAt : null;
        stored.State = state.ToJsonString();
    }

    /// <summary>Records a final score and moves the knockout on. A changed result must not undo a later game.</summary>
    private void ApplyResult(Competition competition, Fixture fixture, int homeScore, int awayScore, Guid userId)
    {
        if (fixture.StageId == KnockoutStage(competition).Id && homeScore == awayScore)
        {
            throw Invalid("score", "A knockout game needs a winner: play on until one team leads.");
        }

        var wasFinal = fixture.Status == FixtureStatus.Final;
        var changed = !wasFinal || fixture.HomeScore != homeScore || fixture.AwayScore != awayScore;
        if (wasFinal && changed)
        {
            EnsureNothingDependsOn(competition, fixture);
        }

        if (changed)
        {
            RecordChange(
                competition,
                fixture,
                wasFinal ? ResultChangeKind.Corrected : ResultChangeKind.Finished,
                wasFinal ? (fixture.HomeScore, fixture.AwayScore) : null,
                (homeScore, awayScore),
                userId);
        }

        fixture.HomeScore = homeScore;
        fixture.AwayScore = awayScore;
        fixture.Status = FixtureStatus.Final;
        fixture.ScorekeeperUserId = userId;
        fixture.FinalizedAt = clock.UtcNow;
        Sync(competition);
    }

    public async Task<AppLeagueDto> ReopenAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            var fixture = RequireFixture(competition, fixtureId);
            if (fixture.Status != FixtureStatus.Final)
            {
                return ToDto(competition);
            }

            await EnsureRecorderAsync(organizationId, fixture, userId, ct);

            EnsureNothingDependsOn(competition, fixture);
            RecordChange(competition, fixture, ResultChangeKind.Reopened, (fixture.HomeScore, fixture.AwayScore), null, userId);
            fixture.Status = FixtureStatus.Live;
            fixture.FinalizedAt = null;
            await SetGameStatusAsync(fixture, "live", null, ct);
            Sync(competition);
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public async Task<AppLeagueDto> UnlinkGameAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayRole, ct);
        return await ChangeAsync(organizationId, leagueId, async competition =>
        {
            var fixture = RequireFixture(competition, fixtureId);
            if (!fixture.IsStarted)
            {
                return ToDto(competition);
            }

            await EnsureRecorderAsync(organizationId, fixture, userId, ct);
            EnsureNothingDependsOn(competition, fixture);
            if (fixture.Status == FixtureStatus.Final)
            {
                RecordChange(competition, fixture, ResultChangeKind.Cleared, (fixture.HomeScore, fixture.AwayScore), null, userId);
            }

            foreach (var e in await competitions.ListEventsAsync(fixture.Id, ct))
            {
                competitions.RemoveEvent(e);
            }

            if (await competitions.GetGameStateAsync(fixture.Id, ct) is { } stored)
            {
                competitions.Remove(stored);
            }

            fixture.GameRef = null;
            fixture.Status = FixtureStatus.Scheduled;
            fixture.HomeScore = 0;
            fixture.AwayScore = 0;
            fixture.FinalizedAt = null;
            fixture.ScorekeeperUserId = null;
            Sync(competition);
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition);
        }, ct);
    }

    public const int HistoryLimit = 200;

    public async Task<PublicOrganizationDto> GetPublicAsync(string slug, CancellationToken ct)
    {
        var org = await organizations.GetBySlugAsync(slug.Trim().ToLowerInvariant(), ct);
        if (org is not { PublicPagesEnabled: true })
        {
            // Off and unknown look the same, so a page that was turned off gives nothing away.
            throw new NotFoundException(nameof(Organization), slug);
        }

        // Anyone can open this page, so it reads the schedule only (never a game's state) and tracks nothing.
        var list = await competitions.ListAppCompetitionsReadOnlyAsync(org.Id, ct);
        var names = new Dictionary<string, string>();
        foreach (var team in list.SelectMany(c => c.Teams).Select(t => t.SeasonTeam).OfType<SeasonTeam>())
        {
            var id = team.Club?.AppRef ?? team.ClubId.ToString();
            names.TryAdd(id, team.Club?.Name ?? string.Empty);
        }

        return new PublicOrganizationDto(org.Name, org.Slug, names, [.. list.Select(ToDto)]);
    }

    public async Task<IReadOnlyList<AppResultChangeDto>> HistoryAsync(Guid userId, Guid organizationId, string leagueId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ManageRole, ct);
        var competition = await RequireAsync(organizationId, leagueId, ct);
        static AppScoreDto? Score(int? home, int? away) => home is { } h && away is { } a ? new AppScoreDto(h, a) : null;
        return [.. (await competitions.ListResultChangesAsync(competition.Id, HistoryLimit, ct)).Select(c => new AppResultChangeDto(
            c.Id.ToString(),
            c.Kind.ToString().ToLowerInvariant(),
            c.FixtureRef,
            c.HomeTeamRef,
            c.AwayTeamRef,
            Score(c.HomeBefore, c.AwayBefore),
            Score(c.HomeAfter, c.AwayAfter),
            c.User?.FullName,
            c.At.ToUnixTimeMilliseconds()))];
    }

    /// <summary>Adds a line to the result history, with the fixture and its teams as the app knows them.</summary>
    private void RecordChange(Competition competition, Fixture fixture, ResultChangeKind kind, (int Home, int Away)? before, (int Home, int Away)? after, Guid? userId)
    {
        string TeamRef(Guid? seasonTeamId)
        {
            var team = competition.Teams.FirstOrDefault(t => t.SeasonTeamId == seasonTeamId)?.SeasonTeam;
            return team?.Club?.AppRef ?? team?.ClubId.ToString() ?? seasonTeamId?.ToString() ?? string.Empty;
        }

        competitions.AddResultChange(new FixtureResultChange
        {
            Id = Guid.CreateVersion7(),
            CompetitionId = competition.Id,
            FixtureRef = fixture.AppRef ?? fixture.Id.ToString(),
            HomeTeamRef = TeamRef(fixture.HomeTeamId),
            AwayTeamRef = TeamRef(fixture.AwayTeamId),
            Kind = kind,
            HomeBefore = before?.Home,
            AwayBefore = before?.Away,
            HomeAfter = after?.Home,
            AwayAfter = after?.Away,
            UserId = userId,
            At = clock.UtcNow,
        });
    }

    // ---- shape and schedule ----

    /// <summary>Sets the seed order (teams that stay keep their row) and, for a tournament, draws the groups again.</summary>
    private void PlaceTeams(Competition competition, IReadOnlyList<SeasonTeam> teams, int groupCount)
    {
        var seeds = teams.Select((t, i) => (t.Id, Seed: i + 1)).ToDictionary(x => x.Id, x => x.Seed);
        foreach (var gone in competition.Teams.Where(t => !seeds.ContainsKey(t.SeasonTeamId)).ToList())
        {
            competition.Teams.Remove(gone);
        }

        var kept = competition.Teams.ToDictionary(t => t.SeasonTeamId);
        foreach (var team in teams)
        {
            if (kept.TryGetValue(team.Id, out var entry))
            {
                entry.Seed = seeds[team.Id];
            }
            else
            {
                competition.Teams.Add(new CompetitionTeam { CompetitionId = competition.Id, SeasonTeamId = team.Id, SeasonTeam = team, Seed = seeds[team.Id] });
            }
        }

        if (competition.Kind != CompetitionKind.Tournament)
        {
            return;
        }

        var stage = QualifyingStage(competition)!;
        var groups = LeagueRules.SplitGroups([.. teams.Select(t => t.Id)], groupCount);
        for (var g = 0; g < groups.Count; g++)
        {
            var group = new StageGroup { Id = Guid.CreateVersion7(), StageId = stage.Id, Name = GroupName(g) };
            for (var i = 0; i < groups[g].Count; i++)
            {
                group.Teams.Add(new StageGroupTeam { StageGroupId = group.Id, SeasonTeamId = groups[g][i], Seed = i + 1 });
            }

            stage.Groups.Add(group);
            // Added explicitly: a new group found only through a tracked stage, with its id already set, would be
            // taken for an existing row and updated instead of inserted.
            competitions.Add(group);
        }
    }

    /// <summary>The first schedule, then whatever knockout games can already be set (a cup's first round).</summary>
    private void Schedule(Competition competition)
    {
        foreach (var draft in LeagueRules.InitialFixtures(Spec(competition)))
        {
            AddFixture(competition, draft);
        }

        Sync(competition);
    }

    /// <summary>Drops knockout games that no longer match the results and adds every one that can be played now.</summary>
    private void Sync(Competition competition)
    {
        var (stale, added) = LeagueRules.SyncKnockout(Spec(competition), States(competition));
        if (stale.Count > 0)
        {
            var knockout = KnockoutStage(competition);
            var gone = knockout.Fixtures.Where(f => stale.Contains(f.Id)).ToList();
            competitions.RemoveRange(gone);
            foreach (var f in gone)
            {
                knockout.Fixtures.Remove(f);
            }
        }

        foreach (var draft in added)
        {
            AddFixture(competition, draft);
        }
    }

    private void AddFixture(Competition competition, LeagueFixtureDraft draft)
    {
        var stage = draft.Stage == LeagueStage.Knockout ? KnockoutStage(competition) : QualifyingStage(competition)!;
        var id = Guid.CreateVersion7();
        var fixture = new Fixture
        {
            Id = id,
            StageId = stage.Id,
            Stage = stage,
            AppRef = id.ToString(),
            GroupId = draft.Group is { } g ? OrderedGroups(stage)[g].Id : null,
            Round = draft.Round,
            Slot = draft.Slot,
            HomeTeamId = draft.Home,
            AwayTeamId = draft.Away,
            Status = FixtureStatus.Scheduled,
        };
        stage.Fixtures.Add(fixture);
        competitions.AddRange([fixture]);
    }

    private static void EnsureNothingDependsOn(Competition competition, Fixture fixture)
    {
        var states = States(competition);
        if (LeagueRules.LaterGameStarted(states, states.Single(s => s.Id == fixture.Id)))
        {
            throw new InvalidStateException("A later game already depends on this result, so it can't change.");
        }
    }

    // ---- reading the stored competition for the rules ----

    private static LeagueSpec Spec(Competition c)
    {
        var teamIds = c.Teams.OrderBy(t => t.Seed).Select(t => t.SeasonTeamId).ToList();
        var groups = c.Kind == CompetitionKind.Tournament
            ? OrderedGroups(QualifyingStage(c)!).Select(g => (IReadOnlyList<Guid>)[.. g.Teams.OrderBy(t => t.Seed).Select(t => t.SeasonTeamId)]).ToList()
            : [];
        var legs = QualifyingStage(c)?.Legs ?? 1;
        return new LeagueSpec(c.Kind, teamIds, groups, legs, c.PlayoffSize, Advance(c));
    }

    private static List<LeagueFixtureState> States(Competition c)
    {
        var knockoutId = KnockoutStage(c).Id;
        var qualifying = QualifyingStage(c);
        var groupIndex = qualifying is null ? [] : OrderedGroups(qualifying).Select((g, i) => (g.Id, i)).ToDictionary(x => x.Id, x => x.i);
        var stage = c.Kind == CompetitionKind.League ? LeagueStage.Regular : LeagueStage.Group;
        return [.. AllFixtures(c)
            .Where(f => f.HomeTeamId is not null && f.AwayTeamId is not null)
            .OrderBy(f => f.StageId == knockoutId ? 1 : 0).ThenBy(f => f.Round).ThenBy(f => f.Slot).ThenBy(f => f.Id)
            .Select(f => new LeagueFixtureState(
                f.Id,
                f.StageId == knockoutId ? LeagueStage.Knockout : stage,
                f.Round,
                f.Slot,
                f.GroupId is { } gid ? groupIndex[gid] : null,
                f.HomeTeamId!.Value,
                f.AwayTeamId!.Value,
                f.IsStarted,
                f.Status is FixtureStatus.Final or FixtureStatus.Forfeit ? new FixtureScore(f.HomeScore, f.AwayScore) : null))];
    }

    private static IEnumerable<Fixture> AllFixtures(Competition c) => c.Stages.SelectMany(s => s.Fixtures);

    private static Stage? QualifyingStage(Competition c) => c.Stages.FirstOrDefault(s => s.Kind == StageKind.RoundRobin);

    private static Stage KnockoutStage(Competition c) => c.Stages.First(s => s.Kind == StageKind.Knockout);

    private static List<StageGroup> OrderedGroups(Stage stage) => [.. stage.Groups.OrderBy(g => g.Name, StringComparer.Ordinal)];

    private static int Advance(Competition c) => c.Kind == CompetitionKind.Tournament ? QualifyingStage(c)!.AdvancePerGroup : 2;

    private static string GroupName(int index) => ((char)('A' + index)).ToString();

    // ---- lookups ----

    /// <summary>
    /// Runs a change to one competition with its row locked until the change is saved, so changes to the same
    /// competition happen one at a time: two semifinals finished at the same moment each see the other's result,
    /// and the second one schedules the final.
    /// </summary>
    private async Task<AppLeagueDto> ChangeAsync(Guid organizationId, string leagueId, Func<Competition, Task<AppLeagueDto>> change, CancellationToken ct)
    {
        AppLeagueDto? result = null;
        await unitOfWork.InTransactionAsync(async () =>
        {
            var competition = await competitions.GetAppCompetitionForChangeAsync(organizationId, leagueId, ct)
                ?? throw new NotFoundException(nameof(Competition), leagueId);
            EnsureSeasonOpen(competition);
            result = await change(competition);
        }, ct);
        return result!;
    }

    /// <summary>A closed season is history: its competitions no longer change.</summary>
    internal static void EnsureSeasonOpen(Competition competition)
    {
        if (competition.Season?.Status == SeasonStatus.Closed)
        {
            throw new InvalidStateException("This competition's season is closed; it can no longer change.");
        }
    }

    /// <summary>Someone else holding a live recorder lock on the fixture's game means this phone must not change it.</summary>
    private Task EnsureRecorderAsync(Guid organizationId, Fixture fixture, Guid userId, CancellationToken ct) =>
        fixture.GameRef is null ? Task.CompletedTask : AppLeagueGameService.EnsureRecorderAsync(recorders, clock, organizationId, fixture.GameRef, userId, ct);

    private async Task<Competition> RequireAsync(Guid organizationId, string leagueId, CancellationToken ct) =>
        await competitions.GetAppCompetitionAsync(organizationId, leagueId, ct) ?? throw new NotFoundException(nameof(Competition), leagueId);

    private static Fixture RequireFixture(Competition c, string fixtureId) =>
        AllFixtures(c).FirstOrDefault(f => f.AppRef == fixtureId) ?? throw new NotFoundException(nameof(Fixture), fixtureId);

    /// <summary>
    /// The season app competitions live in: one the server made for them (AppManaged), never a season an admin made,
    /// so app leagues cannot add teams to an admin's season or its standings. Closing a season and starting the next
    /// comes with season close.
    /// </summary>
    private async Task<Season> CurrentSeasonAsync(Guid organizationId, CancellationToken ct)
    {
        if (await seasons.GetCurrentAppSeasonAsync(organizationId, ct) is { } season)
        {
            return season;
        }

        var now = clock.UtcNow;
        season = new Season
        {
            Id = Guid.CreateVersion7(),
            OrganizationId = organizationId,
            Name = CurrentSeasonName,
            StartsOn = DateOnly.FromDateTime(now.UtcDateTime),
            Status = SeasonStatus.Active,
            CreatedAt = now,
            AppManaged = true,
        };
        seasons.Add(season);
        return season;
    }

    /// <summary>
    /// The season teams for the app's saved team ids, in the given order. A saved team is a club row mirrored from the
    /// team's data (stage 1); a club enters the season the first time a competition uses it.
    /// </summary>
    private async Task<IReadOnlyList<SeasonTeam>> SeasonTeamsAsync(Guid organizationId, Season season, IReadOnlyList<string> teamIds, CancellationToken ct)
    {
        if (teamIds.Distinct(StringComparer.Ordinal).Count() != teamIds.Count)
        {
            throw Invalid("teamIds", "A team can be in a competition only once.");
        }

        var clubs = (await people.ListClubsAsync(organizationId, ct))
            .Where(c => c.AppRef is not null)
            .ToDictionary(c => c.AppRef!, StringComparer.Ordinal);
        var unknown = teamIds.Where(id => !clubs.ContainsKey(id)).ToList();
        if (unknown.Count > 0)
        {
            throw Invalid("teamIds", $"Unknown saved team: {unknown[0]}. Save the team first.");
        }

        var entered = (await seasons.ListTeamsAsync(season.Id, ct)).ToDictionary(t => t.ClubId);
        var result = new List<SeasonTeam>(teamIds.Count);
        foreach (var id in teamIds)
        {
            var club = clubs[id];
            if (!entered.TryGetValue(club.Id, out var team))
            {
                team = new SeasonTeam { Id = Guid.CreateVersion7(), SeasonId = season.Id, ClubId = club.Id };
                seasons.Add(team);
                entered[club.Id] = team;
            }

            team.Club ??= club;
            result.Add(team);
        }

        return result;
    }

    // ---- requests ----

    private static string RequireName(string? name)
    {
        var trimmed = name?.Trim() ?? string.Empty;
        return trimmed.Length is 0 or > MaxNameLength ? throw Invalid("name", $"A name is 1 to {MaxNameLength} characters.") : trimmed;
    }

    private static void RequireClock(int gameMinutes, int periods, int? shotClockSec)
    {
        if (gameMinutes is < 0 or > 60)
        {
            throw Invalid("gameMinutes", "Game minutes are 0 (no clock, play to the target score) to 60.");
        }

        if (periods is not (1 or 2 or 4))
        {
            throw Invalid("periods", "A game has 1, 2 or 4 periods.");
        }

        if (shotClockSec is < 0 or > 60)
        {
            throw Invalid("shotClockSec", "The shot clock is 0 (off) to 60 seconds.");
        }
    }

    private static string RequireRef(string? value, string field) =>
        value is { Length: > 0 and <= Player.MaxAppRefLength } && value.All(ch => ch is (>= 'a' and <= 'z') or (>= 'A' and <= 'Z') or (>= '0' and <= '9') or '-' or '_')
            ? value
            : throw Invalid(field, "An id is 1 to 64 letters, digits, '-' or '_'.");

    private static CompetitionKind ParseKind(string? kind) => kind switch
    {
        "league" => CompetitionKind.League,
        "tournament" => CompetitionKind.Tournament,
        "cup" => CompetitionKind.Cup,
        _ => throw Invalid("kind", "A competition is a league, a tournament or a cup."),
    };

    private static GameFormat ParseFormat(string? format) => format switch
    {
        "1v1" => GameFormat.OneOnOne,
        "2v2" => GameFormat.TwoOnTwo,
        "3v3" => GameFormat.ThreeOnThree,
        "4v4" => GameFormat.FourOnFour,
        "5v5" => GameFormat.FiveOnFive,
        _ => throw Invalid("format", "A format is 1v1 to 5v5."),
    };

    private static ScoringSystem ParseScoring(string? scoring) => scoring switch
    {
        "classic" => ScoringSystem.Classic,
        "street" => ScoringSystem.Street,
        _ => throw Invalid("scoring", "Scoring is classic or street."),
    };

    private static RequestValidationException Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });

    // ---- the app's shape ----

    private static AppLeagueDto ToDto(Competition c)
    {
        var spec = Spec(c);
        var states = States(c);
        var refs = c.Teams.ToDictionary(t => t.SeasonTeamId, t => t.SeasonTeam?.Club?.AppRef ?? t.SeasonTeam?.ClubId.ToString() ?? t.SeasonTeamId.ToString());
        var fixtureRefs = AllFixtures(c).ToDictionary(f => f.Id, f => f.AppRef ?? f.Id.ToString());
        string Team(Guid id) => refs.GetValueOrDefault(id) ?? id.ToString();
        string? TeamOrNull(Guid? id) => id is { } v ? Team(v) : null;
        AppTableRowDto Row(StandingRow r) => new(Team(r.TeamId), r.Played, r.Wins, r.Losses, r.PointsFor, r.PointsAgainst);
        AppBracketSideDto Side(BracketSide s) => new(TeamOrNull(s.TeamId), s.Seed, TeamOrNull(s.Projected));

        var stageOf = states.ToDictionary(s => s.Id);
        var fixtures = AllFixtures(c)
            .Where(f => stageOf.ContainsKey(f.Id))
            .Select(f => (Fixture: f, State: stageOf[f.Id]))
            .OrderBy(x => x.State.Stage == LeagueStage.Knockout ? 1 : 0).ThenBy(x => x.State.Group ?? 0).ThenBy(x => x.Fixture.Round).ThenBy(x => x.Fixture.Slot).ThenBy(x => x.Fixture.Id)
            .Select(x => new AppFixtureDto(
                fixtureRefs[x.Fixture.Id],
                x.State.Stage switch { LeagueStage.Regular => "regular", LeagueStage.Group => "group", _ => "ko" },
                x.Fixture.Round,
                Team(x.Fixture.HomeTeamId!.Value),
                Team(x.Fixture.AwayTeamId!.Value),
                x.Fixture.GameRef,
                x.State.Group,
                x.State.Stage == LeagueStage.Knockout ? x.Fixture.Slot : null,
                x.Fixture.Status switch { FixtureStatus.Final or FixtureStatus.Forfeit => "final", FixtureStatus.Scheduled => "scheduled", _ => "live" },
                x.State.Final?.Home,
                x.State.Final?.Away,
                x.Fixture.FinalizedAt?.ToUnixTimeMilliseconds()))
            .ToList();

        var bracket = LeagueRules.BuildBracket(spec, states);
        var standings = new AppLeagueStandingsDto(
            c.Kind == CompetitionKind.League ? [.. LeagueRules.LeagueTable(spec, states).Select(Row)] : null,
            c.Kind == CompetitionKind.Tournament ? [.. LeagueRules.GroupTables(spec, states).Select(t => (IReadOnlyList<AppTableRowDto>)[.. t.Select(Row)])] : null,
            bracket is null ? null : [.. bracket.Select(r => (IReadOnlyList<AppBracketMatchDto>)[.. r.Select(m =>
                new AppBracketMatchDto(m.Round, m.Slot, Side(m.Home), Side(m.Away), m.Fixture is null ? null : fixtureRefs[m.Fixture.Id], TeamOrNull(m.Winner), m.Bye))])],
            TeamOrNull(LeagueRules.Champion(spec, states)),
            LeagueRules.Phase(spec, states).ToString().ToLowerInvariant());

        return new AppLeagueDto(
            c.AppRef ?? c.Id.ToString(),
            c.Name,
            c.Kind switch { CompetitionKind.League => "league", CompetitionKind.Tournament => "tournament", _ => "cup" },
            [.. spec.TeamIds.Select(Team)],
            c.Format switch
            {
                GameFormat.OneOnOne => "1v1",
                GameFormat.TwoOnTwo => "2v2",
                GameFormat.ThreeOnThree => "3v3",
                GameFormat.FourOnFour => "4v4",
                _ => "5v5",
            },
            c.Scoring == ScoringSystem.Street ? "street" : "classic",
            c.GameMinutes,
            c.TargetScore,
            spec.Legs,
            c.PlayoffSize,
            [.. spec.Groups.Select(g => (IReadOnlyList<string>)[.. g.Select(Team)])],
            spec.Advance,
            fixtures,
            c.CreatedAt.ToUnixTimeMilliseconds(),
            c.Periods,
            c.ShotClockSec,
            standings);
    }
}
