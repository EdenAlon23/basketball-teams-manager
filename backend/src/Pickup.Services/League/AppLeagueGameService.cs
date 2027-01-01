using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Competitions;
using Pickup.Services.Organizations;
using Pickup.Services.Workspaces;

namespace Pickup.Services.League;

/// <summary>
/// A league game while it is played: the recorder's phone sends each event with its own id (a resend is ignored) and
/// the game's state (clock, lineups, minutes) as it goes. Only the member holding the game's recorder lock writes, as
/// with games in the team's data. Finishing the game is <see cref="IAppLeagueService.FinishGameAsync"/>, which also
/// moves the knockout on.
/// </summary>
public interface IAppLeagueGameService
{
    Task<AppLeagueGameDto> GetAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct);

    Task<AppLeagueGameDto> SaveStateAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, SaveAppGameStateRequest request, CancellationToken ct);

    Task<AppLeagueGameDto> AddEventsAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, AddAppGameEventsRequest request, CancellationToken ct);

    /// <summary>Undo: removes one event. Removing one that is already gone is fine (a retry).</summary>
    Task<AppLeagueGameDto> RemoveEventAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, string eventId, CancellationToken ct);
}

internal sealed class AppLeagueGameService(
    ICompetitionRepository competitions,
    IPeopleRepository people,
    IGameRecorderRepository recorders,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IClock clock) : IAppLeagueGameService
{
    /// <summary>Events in one request: a long offline stretch is sent in a few batches.</summary>
    public const int MaxEventsPerRequest = 500;

    public async Task<AppLeagueGameDto> GetAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, AppLeagueService.PlayRole, ct);
        var (competition, fixture) = await RequireAsync(organizationId, leagueId, fixtureId, ct);
        return ToDto(competition, fixture, (await competitions.GetGameStateAsync(fixture.Id, ct))?.State, await competitions.ListEventsAsync(fixture.Id, ct));
    }

    public async Task<AppLeagueGameDto> SaveStateAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, SaveAppGameStateRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, AppLeagueService.PlayRole, ct);
        return await LockedAsync(async () =>
        {
            var (competition, fixture) = await RequirePlayableAsync(userId, organizationId, leagueId, fixtureId, ct);
            if (request.State.ValueKind != JsonValueKind.Object || Encoding.UTF8.GetByteCount(request.State.GetRawText()) > Fixture.MaxGameStateBytes)
            {
                throw Invalid("state", $"The game's state is a JSON object of at most {Fixture.MaxGameStateBytes / 1024} KB.");
            }

            // The state is the app's game without its events, which travel apart; it is checked as the app's game.
            var state = JsonNode.Parse(request.State.GetRawText())!.AsObject();
            state.Remove("events");
            state["id"] = fixture.GameRef;
            var asGame = state.DeepClone().AsObject();
            asGame["events"] = new JsonArray();
            using (var check = JsonDocument.Parse(asGame.ToJsonString()))
            {
                var problems = TeamDataSchema.CheckGame(check.RootElement);
                if (problems.Count > 0)
                {
                    throw new RequestValidationException(new Dictionary<string, string[]> { ["state"] = [.. problems] });
                }
            }

            var (home, away) = TeamRefs(competition, fixture);
            if ((string?)state["home"]?["teamId"] != home || (string?)state["away"]?["teamId"] != away)
            {
                throw Invalid("state", "The game's teams must be the fixture's teams, home and away.");
            }

            var stored = await competitions.GetGameStateAsync(fixture.Id, ct);
            if (stored is null)
            {
                stored = new FixtureGameState { FixtureId = fixture.Id };
                competitions.Add(stored);
            }

            stored.State = state.ToJsonString();
            fixture.ElapsedSeconds = (int)Math.Min(int.MaxValue, Math.Floor((double?)state["elapsedSec"] ?? 0));
            await unitOfWork.SaveChangesAsync(ct);
            return ToDto(competition, fixture, stored.State, await competitions.ListEventsAsync(fixture.Id, ct));
        }, ct);
    }

    public async Task<AppLeagueGameDto> AddEventsAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, AddAppGameEventsRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, AppLeagueService.PlayRole, ct);
        if (request.Events.Count > MaxEventsPerRequest)
        {
            throw Invalid("events", $"At most {MaxEventsPerRequest} events at a time.");
        }

        return await LockedAsync(async () =>
        {
            var (competition, fixture) = await RequirePlayableAsync(userId, organizationId, leagueId, fixtureId, ct);
            var parsed = request.Events.Select((e, i) => Parse(e, i)).ToList();
            var events = await competitions.ListEventsAsync(fixture.Id, ct);
            var known = events.Select(e => e.Id).ToHashSet();

            // A resend of an event the server already has is skipped, so a phone may send again whenever it isn't sure.
            var fresh = parsed.Where(e => known.Add(e.Id)).ToList();
            if (events.Count + fresh.Count > GameEvent.MaxPerFixture)
            {
                throw Invalid("events", $"A game has at most {GameEvent.MaxPerFixture} events.");
            }

            if (fresh.Count > 0)
            {
                var taken = await competitions.EventIdsElsewhereAsync(fixture.Id, [.. fresh.Select(e => e.Id)], ct);
                if (taken.Count > 0)
                {
                    throw new ConflictException($"Event id {taken[0]} belongs to another game.");
                }

                var players = (await people.ListMirroredPlayersAsync(organizationId, ct)).ToDictionary(p => p.AppRef!, p => p.Id, StringComparer.Ordinal);
                foreach (var e in fresh)
                {
                    e.FixtureId = fixture.Id;
                    e.PlayerId = e.PlayerRef is { } r && players.TryGetValue(r, out var id) ? id : null;
                }

                competitions.AddEvents(fresh);
                await unitOfWork.SaveChangesAsync(ct);
                events = await competitions.ListEventsAsync(fixture.Id, ct);
            }

            return ToDto(competition, fixture, (await competitions.GetGameStateAsync(fixture.Id, ct))?.State, events);
        }, ct);
    }

    public async Task<AppLeagueGameDto> RemoveEventAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, string eventId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, AppLeagueService.PlayRole, ct);
        return await LockedAsync(async () =>
        {
            var (competition, fixture) = await RequirePlayableAsync(userId, organizationId, leagueId, fixtureId, ct);
            var events = await competitions.ListEventsAsync(fixture.Id, ct);
            if (Guid.TryParse(eventId, out var id) && events.FirstOrDefault(e => e.Id == id) is { } found)
            {
                competitions.RemoveEvent(found);
                await unitOfWork.SaveChangesAsync(ct);
                events = [.. events.Where(e => e.Id != id)];
            }

            return ToDto(competition, fixture, (await competitions.GetGameStateAsync(fixture.Id, ct))?.State, events);
        }, ct);
    }

    // ---- rules ----

    /// <summary>
    /// Runs a write to a game in one transaction with its competition's row locked (see RequirePlayableAsync), so an
    /// event upload or undo and a finish of the same game run one after the other: events can't land after the
    /// game was finished, and the finish counts every event saved before it.
    /// </summary>
    private async Task<T> LockedAsync<T>(Func<Task<T>> work, CancellationToken ct)
    {
        T result = default!;
        await unitOfWork.InTransactionAsync(async () => result = await work(), ct);
        return result;
    }

    private async Task<(Competition, Fixture)> RequireAsync(Guid organizationId, string leagueId, string fixtureId, CancellationToken ct, bool forChange = false)
    {
        var competition = await (forChange
                ? competitions.GetAppCompetitionForChangeAsync(organizationId, leagueId, ct)
                : competitions.GetAppCompetitionAsync(organizationId, leagueId, ct))
            ?? throw new NotFoundException(nameof(Competition), leagueId);
        var fixture = competition.Stages.SelectMany(s => s.Fixtures).FirstOrDefault(f => f.AppRef == fixtureId) ?? throw new NotFoundException(nameof(Fixture), fixtureId);
        return (competition, fixture);
    }

    /// <summary>
    /// A started, unfinished game, and the caller holds its recorder lock (or nobody does). Its competition's row
    /// stays locked until the caller's transaction ends.
    /// </summary>
    private async Task<(Competition, Fixture)> RequirePlayableAsync(Guid userId, Guid organizationId, string leagueId, string fixtureId, CancellationToken ct)
    {
        var (competition, fixture) = await RequireAsync(organizationId, leagueId, fixtureId, ct, forChange: true);
        // A closed season is history, a game left unfinished in it too: its recording no longer changes.
        AppLeagueService.EnsureSeasonOpen(competition);
        if (fixture.GameRef is null)
        {
            throw new InvalidStateException("Start the game first.");
        }

        if (fixture.Status is FixtureStatus.Final or FixtureStatus.Forfeit)
        {
            throw new InvalidStateException("The game is finished. Reopen it to change it.");
        }

        await EnsureRecorderAsync(recorders, clock, organizationId, fixture.GameRef, userId, ct);
        return (competition, fixture);
    }

    /// <summary>Someone else holding a live recorder lock on the game means this phone must not write to it.</summary>
    internal static async Task EnsureRecorderAsync(IGameRecorderRepository recorders, IClock clock, Guid organizationId, string gameId, Guid userId, CancellationToken ct)
    {
        var recorder = await recorders.GetAsync(organizationId, gameId, ct);
        if (recorder is not null && recorder.UserId != userId && recorder.IsActive(clock.UtcNow))
        {
            throw new ConflictException($"{recorder.DisplayName} is recording this game.");
        }
    }

    private static (string Home, string Away) TeamRefs(Competition competition, Fixture fixture)
    {
        var refs = competition.Teams.ToDictionary(t => t.SeasonTeamId, t => t.SeasonTeam?.Club?.AppRef ?? t.SeasonTeamId.ToString());
        return (refs[fixture.HomeTeamId!.Value], refs[fixture.AwayTeamId!.Value]);
    }

    private static GameEvent Parse(AppGameEventDto e, int index)
    {
        string At(string field) => $"events[{index}].{field}";
        if (!Guid.TryParse(e.Id, out var id))
        {
            throw Invalid(At("id"), "An event id is a UUID.");
        }

        var side = e.Side switch
        {
            "home" => Side.Home,
            "away" => Side.Away,
            _ => throw Invalid(At("side"), "Side is home or away."),
        };
        if (e.PlayerId is { Length: 0 or > Player.MaxAppRefLength })
        {
            throw Invalid(At("playerId"), "A player id is 1 to 64 characters, or null for a team event.");
        }

        if (e.AtSec is < 0 or > 36000)
        {
            throw Invalid(At("atSec"), "The game second is 0 to 36000.");
        }

        return new GameEvent
        {
            Id = id,
            Side = side,
            PlayerRef = e.PlayerId,
            Kind = ParseKind(e.Kind) ?? throw Invalid(At("kind"), "Unknown stat."),
            AtSecond = e.AtSec,
            CreatedAt = DateTimeOffset.FromUnixTimeMilliseconds(Math.Clamp(e.CreatedAt, 0, 253402300799999)),
        };
    }

    internal static StatKind? ParseKind(string? kind) => kind switch
    {
        "made1" => StatKind.Made1,
        "made2" => StatKind.Made2,
        "made3" => StatKind.Made3,
        "miss2" => StatKind.Miss2,
        "miss3" => StatKind.Miss3,
        "reb" => StatKind.Rebound,
        "ast" => StatKind.Assist,
        "stl" => StatKind.Steal,
        "blk" => StatKind.Block,
        "tov" => StatKind.Turnover,
        "foul" => StatKind.Foul,
        _ => null,
    };

    private static string KindWord(StatKind kind) => kind switch
    {
        StatKind.Made1 => "made1",
        StatKind.Made2 => "made2",
        StatKind.Made3 => "made3",
        StatKind.Miss2 => "miss2",
        StatKind.Miss3 => "miss3",
        StatKind.Rebound => "reb",
        StatKind.Assist => "ast",
        StatKind.Steal => "stl",
        StatKind.Block => "blk",
        StatKind.Turnover => "tov",
        _ => "foul",
    };

    private static AppLeagueGameDto ToDto(Competition competition, Fixture fixture, string? state, IReadOnlyList<GameEvent> events)
    {
        var score = GameScore.Of(events, competition.Scoring);
        JsonElement? game = null;
        if (state is { } stored)
        {
            var node = JsonNode.Parse(stored)!.AsObject();
            node["events"] = new JsonArray([.. events.Select(e => (JsonNode)new JsonObject
            {
                ["id"] = e.Id.ToString(),
                ["side"] = e.Side == Side.Home ? "home" : "away",
                ["playerId"] = e.PlayerRef,
                ["kind"] = KindWord(e.Kind),
                ["atSec"] = e.AtSecond,
                ["createdAt"] = e.CreatedAt.ToUnixTimeMilliseconds(),
            })]);
            using var doc = JsonDocument.Parse(node.ToJsonString());
            game = doc.RootElement.Clone();
        }

        return new AppLeagueGameDto(fixture.AppRef ?? fixture.Id.ToString(), fixture.GameRef, game, score.Home, score.Away, events.Count);
    }

    private static RequestValidationException Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });
}
