using System.Text.Json;
using System.Text.Json.Nodes;

using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Services.Competitions;

namespace Pickup.Services.League;

/// <summary>
/// Stage 5 of moving leagues to tables: a league still saved inside a team's data moves into the competition tables
/// with its ids, its fixtures as they were (the knockout games the app had set included) and its games' state and
/// events, so every phone shows the same table, bracket and champion as before. The team's data then goes on
/// without it. A league the server already has is only taken out of the data: the server's copy is the newer one.
/// </summary>
internal sealed partial class AppLeagueService
{
    private const string DeletedTeamName = "קבוצה שנמחקה";

    // camelCase like the app, and case-sensitive: "ID" is not "id". The data is stripped of a moved league by its
    // exact "id", so reading it any other way could move one league and leave a copy that moves again.
    private static readonly JsonSerializerOptions DocJson = new(JsonSerializerDefaults.Web) { PropertyNameCaseInsensitive = false };

    /// <summary>The most fixtures a league the app could make has (16 teams, two legs, a 16-team playoff), with room.</summary>
    private const int MaxImportedFixtures = 600;

    // The app's saved shapes (frontend/src/services/backup.ts), before and after tournaments existed.
    private sealed record DocFixture(string Id, string Stage, int Round, string HomeTeamId, string AwayTeamId, string? GameId, int? Group, int? Slot);

    private sealed record DocLeague(
        string Id, string Name, string? Kind, List<string> TeamIds, string Format, string Scoring, double GameMinutes, int? TargetScore,
        int Legs, int PlayoffSize, List<List<string>>? Groups, int? Advance, List<DocFixture> Fixtures, int? Periods, int? ShotClockSec);

    private sealed record DocSide(string TeamId);

    private sealed record DocEvent(string Id, string Side, string? PlayerId, string Kind, double AtSec, double CreatedAt);

    private sealed record DocGame(string Id, DocSide Home, string Status, double? EndedAt, List<DocEvent> Events);

    private static readonly HashSet<int> PlayoffSizes = [0, 2, 4, 6, 8, 16];

    public async Task<LeagueImportResult> ImportFromTeamDataAsync(Guid organizationId, JsonElement document, bool mayCreate, CancellationToken ct)
    {
        if (!document.TryGetProperty("leagues", out var leaguesElement) || leaguesElement.ValueKind != JsonValueKind.Array || leaguesElement.GetArrayLength() == 0)
        {
            return new LeagueImportResult(null, []);
        }

        var problems = new List<string>();
        var known = (await competitions.ListAppCompetitionsAsync(organizationId, ct)).Select(c => c.AppRef).ToHashSet(StringComparer.Ordinal);
        var open = known.Count;
        var games = ReadGames(document);
        var moved = new HashSet<string>(StringComparer.Ordinal);
        var movedGames = new HashSet<string>(StringComparer.Ordinal);
        var context = new ImportContext(organizationId, games);
        foreach (var item in leaguesElement.EnumerateArray())
        {
            DocLeague league;
            try
            {
                league = item.Deserialize<DocLeague>(DocJson) ?? throw new JsonException("Empty league.");
            }
            catch (JsonException e)
            {
                problems.Add($"A league could not be read: {e.Message}");
                continue;
            }

            if (string.IsNullOrEmpty(league.Id) || league.Id.Length > Player.MaxAppRefLength)
            {
                problems.Add("A league has no usable id.");
                continue;
            }

            // A competition of a closed season is not listed with the open ones, but it is the same league.
            if (!known.Contains(league.Id) && await competitions.GetAppCompetitionAsync(organizationId, league.Id, ct) is not null)
            {
                known.Add(league.Id);
            }

            if (!known.Contains(league.Id))
            {
                // Only someone who may make leagues turns one into a competition; for anyone else it leaves the data.
                if (mayCreate)
                {
                    try
                    {
                        if (open >= MaxOpenCompetitions)
                        {
                            throw new InvalidOperationException($"the team already keeps {MaxOpenCompetitions} competitions.");
                        }

                        await ImportAsync(context, Normalize(league), ct);
                        known.Add(league.Id);
                        open++;
                    }
                    catch (Exception e) when (e is not OperationCanceledException)
                    {
                        problems.Add($"League {league.Id}: {e.Message}");
                        continue;
                    }
                }
            }

            moved.Add(league.Id);
            if (known.Contains(league.Id))
            {
                movedGames.UnionWith(league.Fixtures.Where(f => f.GameId is not null).Select(f => f.GameId!));
            }
        }

        return new LeagueImportResult(moved.Count == 0 ? null : Without(document, moved, movedGames), problems);
    }

    public async Task<JsonElement?> WithoutLeaguesOnlyManagersAddAsync(Guid organizationId, JsonElement document, JsonElement? stored, CancellationToken ct)
    {
        if (!document.TryGetProperty("leagues", out var sent) || sent.ValueKind != JsonValueKind.Array || sent.GetArrayLength() == 0)
        {
            return null;
        }

        // Read as raw JSON, not as a league: a league that the import could not read (a number written another way,
        // say) is dropped here too, instead of slipping past as "not a league".
        var before = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (stored is { } s && s.TryGetProperty("leagues", out var old) && old.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in old.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String)
                {
                    before.TryAdd(id.GetString()!, item);
                }
            }
        }

        var known = (await competitions.ListAppCompetitionsAsync(organizationId, ct)).Select(c => c.AppRef).ToHashSet(StringComparer.Ordinal);
        var keep = new JsonArray();
        var dropped = false;
        foreach (var item in sent.EnumerateArray())
        {
            var id = item.ValueKind == JsonValueKind.Object && item.TryGetProperty("id", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            // A league the server holds belongs to the server: a member's copy of it is never stored, changed or not,
            // so it can neither replace the league's settings nor bring it back at startup once a manager deletes it.
            // Any other league stays only as the team's data already had it (one the startup move has yet to read).
            var onServer = id is { Length: > 0 } &&
                           (known.Contains(id) ||
                            (id.Length <= Player.MaxAppRefLength && await competitions.GetAppCompetitionAsync(organizationId, id, ct) is not null));
            var allowed = id is { Length: > 0 } && !onServer &&
                          before.TryGetValue(id, out var was) && JsonElement.DeepEquals(was, item);
            if (allowed)
            {
                keep.Add(JsonNode.Parse(item.GetRawText()));
            }
            else
            {
                dropped = true;
            }
        }

        if (!dropped)
        {
            return null;
        }

        var node = JsonNode.Parse(document.GetRawText())!.AsObject();
        if (keep.Count == 0)
        {
            node.Remove("leagues");
        }
        else
        {
            node["leagues"] = keep;
        }

        return JsonElement.Parse(node.ToJsonString());
    }

    private sealed class ImportContext(Guid organizationId, Dictionary<string, (DocGame Game, JsonElement Raw)> games)
    {
        public Guid OrganizationId { get; } = organizationId;

        public Dictionary<string, (DocGame Game, JsonElement Raw)> Games { get; } = games;

        public Season? Season { get; set; }

        public Dictionary<string, Club>? Clubs { get; set; }

        public Dictionary<string, Guid>? Players { get; set; }

        /// <summary>The season's teams by club, the ones this move adds included (they are not saved yet).</summary>
        public Dictionary<Guid, SeasonTeam>? SeasonTeams { get; set; }

        public HashSet<Guid> EventIds { get; } = [];

        /// <summary>The app games already given to a fixture by this move: a game belongs to one fixture.</summary>
        public HashSet<string> GameIds { get; } = new(StringComparer.Ordinal);
    }

    private async Task ImportAsync(ImportContext context, DocLeague league, CancellationToken ct)
    {
        var kind = ParseKind(league.Kind);
        // Everything is checked before anything is added, so a league that can't move adds no row at all (and no
        // database rule can fail later, when the rows are saved).
        var states = Validate(context, league, kind);
        var format = ParseFormat(league.Format);
        var scoring = ParseScoring(league.Scoring);
        context.Season ??= await CurrentSeasonAsync(context.OrganizationId, ct);
        context.Clubs ??= (await people.ListAllClubsTrackedAsync(context.OrganizationId, ct))
            .Where(c => c.AppRef is not null)
            .ToDictionary(c => c.AppRef!, StringComparer.Ordinal);
        context.Players ??= (await people.ListMirroredPlayersAsync(context.OrganizationId, ct)).ToDictionary(p => p.AppRef!, p => p.Id, StringComparer.Ordinal);

        var allTeamIds = league.TeamIds.Concat(league.Fixtures.SelectMany(f => new[] { f.HomeTeamId, f.AwayTeamId })).Distinct(StringComparer.Ordinal).ToList();
        var seasonTeams = await ImportTeamsAsync(context, allTeamIds, ct);
        var competition = new Competition
        {
            Id = Guid.CreateVersion7(),
            SeasonId = context.Season.Id,
            Season = context.Season,
            AppRef = league.Id,
            Name = Cut(league.Name.Trim() is { Length: > 0 } n ? n : "ליגה", MaxNameLength),
            Kind = kind,
            Format = format,
            Scoring = scoring,
            GameMinutes = (int)Math.Clamp(Math.Round(league.GameMinutes), 0, 60),
            TargetScore = league.TargetScore,
            Periods = league.Periods is 2 or 4 ? league.Periods.Value : 1,
            ShotClockSec = league.ShotClockSec,
            PlayoffSize = kind == CompetitionKind.League ? league.PlayoffSize : 0,
            CreatedAt = clock.UtcNow,
        };

        if (kind != CompetitionKind.Cup)
        {
            competition.Stages.Add(new Stage
            {
                Id = Guid.CreateVersion7(),
                CompetitionId = competition.Id,
                Order = 1,
                Name = kind == CompetitionKind.League ? "Regular season" : "Groups",
                Kind = StageKind.RoundRobin,
                Legs = league.Legs is 2 ? 2 : 1,
                AdvancePerGroup = kind == CompetitionKind.Tournament ? (league.Advance is 1 ? 1 : 2) : 0,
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

        for (var i = 0; i < league.TeamIds.Count; i++)
        {
            var team = seasonTeams[league.TeamIds[i]];
            competition.Teams.Add(new CompetitionTeam { CompetitionId = competition.Id, SeasonTeamId = team.Id, SeasonTeam = team, Seed = i + 1 });
        }

        if (kind == CompetitionKind.Tournament)
        {
            var stage = QualifyingStage(competition)!;
            var groups = league.Groups is { Count: > 0 } g ? g : throw new InvalidOperationException("A tournament without groups.");
            for (var i = 0; i < groups.Count; i++)
            {
                var group = new StageGroup { Id = Guid.CreateVersion7(), StageId = stage.Id, Name = GroupName(i) };
                for (var j = 0; j < groups[i].Count; j++)
                {
                    group.Teams.Add(new StageGroupTeam { StageGroupId = group.Id, SeasonTeamId = seasonTeams[groups[i][j]].Id, Seed = j + 1 });
                }

                stage.Groups.Add(group);
            }
        }

        var events = new List<GameEvent>();
        var gameStates = new List<FixtureGameState>();
        foreach (var f in league.Fixtures)
        {
            var stage = f.Stage == "ko" ? KnockoutStage(competition) : QualifyingStage(competition) ?? throw new InvalidOperationException($"A {f.Stage} game in a cup.");
            var fixture = new Fixture
            {
                Id = Guid.CreateVersion7(),
                StageId = stage.Id,
                Stage = stage,
                AppRef = f.Id,
                GroupId = f.Stage == "group" && f.Group is { } gi ? OrderedGroups(stage)[gi].Id : null,
                Round = f.Round,
                Slot = f.Slot ?? 0,
                HomeTeamId = seasonTeams[f.HomeTeamId].Id,
                AwayTeamId = seasonTeams[f.AwayTeamId].Id,
                GameRef = f.GameId,
                Status = FixtureStatus.Scheduled,
            };
            if (f.GameId is not null && context.Games.TryGetValue(f.GameId, out var played))
            {
                // A game played with the fixture's sides the other way round is turned to the fixture's sides: the
                // server keeps a game's home as its fixture's home (state saves check it, finish scores by it).
                var flipped = played.Game.Home.TeamId != f.HomeTeamId;
                var gameEvents = ImportEvents(context, fixture, played.Game, flipped);
                events.AddRange(gameEvents);
                gameStates.Add(new FixtureGameState { FixtureId = fixture.Id, State = states[f.Id] });
                var score = GameScore.Of(gameEvents, competition.Scoring);
                if (played.Game.Status == "final")
                {
                    fixture.Status = FixtureStatus.Final;
                    fixture.HomeScore = score.Home;
                    fixture.AwayScore = score.Away;
                    fixture.FinalizedAt = played.Game.EndedAt is { } ended ? DateTimeOffset.FromUnixTimeMilliseconds((long)ended) : clock.UtcNow;
                }
                else
                {
                    fixture.Status = FixtureStatus.Live;
                }
            }

            stage.Fixtures.Add(fixture);
        }

        // The app keeps its knockout games in step on every load; this does the same, and with the app's rules it
        // changes nothing for a league the app last saved (see the import test).
        Sync(competition);

        // Event ids are the app's (random UUIDs); one the database already holds gets a new id rather than fail the move.
        var taken = (await competitions.EventIdsElsewhereAsync(Guid.Empty, [.. events.Select(e => e.Id)], ct)).ToHashSet();
        foreach (var e in events.Where(e => taken.Contains(e.Id)))
        {
            e.Id = Guid.CreateVersion7();
        }

        competitions.Add(competition);
        competitions.AddEvents(events);
        gameStates.ForEach(competitions.Add);
    }

    /// <summary>
    /// The rules the competition tables keep, checked on the league as saved: its teams, each fixture's two different
    /// teams of the league, groups and stages that exist, and each game in one fixture only. Returns each played
    /// fixture's game state, which must fit what a phone may save.
    /// </summary>
    private static Dictionary<string, string> Validate(ImportContext context, DocLeague league, CompetitionKind kind)
    {
        if (league.TeamIds is null || league.Fixtures is null || league.Name is null || league.Format is null || league.Scoring is null)
        {
            throw new InvalidOperationException("the league is missing a field.");
        }

        var teams = league.TeamIds.ToHashSet(StringComparer.Ordinal);
        if (teams.Count != league.TeamIds.Count || league.TeamIds.Count is < 2 or > LeagueRules.MaxCompetitionTeams
            || league.TeamIds.Any(t => string.IsNullOrEmpty(t) || t.Length > Player.MaxAppRefLength))
        {
            throw new InvalidOperationException($"a league has 2 to {LeagueRules.MaxCompetitionTeams} different teams.");
        }

        if (league.Fixtures.Count > MaxImportedFixtures)
        {
            throw new InvalidOperationException($"a league has at most {MaxImportedFixtures} games.");
        }

        var groupCount = 0;
        if (kind == CompetitionKind.Tournament)
        {
            var groups = league.Groups ?? [];
            var placed = groups.SelectMany(g => g ?? []).ToList();
            if (groups.Count == 0 || groups.Any(g => g is null || g.Count == 0) || placed.Count != teams.Count || !placed.All(teams.Contains) || placed.Distinct(StringComparer.Ordinal).Count() != placed.Count)
            {
                throw new InvalidOperationException("every team of a tournament is in exactly one group.");
            }

            groupCount = groups.Count;
        }

        var fixtureIds = new HashSet<string>(StringComparer.Ordinal);
        var states = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var f in league.Fixtures)
        {
            if (f is null || string.IsNullOrEmpty(f.Id) || f.Id.Length > Player.MaxAppRefLength || !fixtureIds.Add(f.Id))
            {
                throw new InvalidOperationException("each game of a league needs an id of its own.");
            }

            if (f.HomeTeamId is null || f.AwayTeamId is null || f.HomeTeamId == f.AwayTeamId || !teams.Contains(f.HomeTeamId) || !teams.Contains(f.AwayTeamId))
            {
                throw new InvalidOperationException($"game {f.Id} must be between two different teams of the league.");
            }

            var stageOk = f.Stage switch
            {
                "ko" => true,
                "regular" => kind == CompetitionKind.League,
                "group" => kind == CompetitionKind.Tournament && f.Group is { } g && g >= 0 && g < groupCount,
                _ => false,
            };
            if (!stageOk || f.Round is < 1 or > 64 || f.Slot is < 0 or > 1024)
            {
                throw new InvalidOperationException($"game {f.Id} is not a game this league can have.");
            }

            if (f.GameId is null)
            {
                continue;
            }

            if (f.GameId.Length > Player.MaxAppRefLength || !context.GameIds.Add(f.GameId))
            {
                throw new InvalidOperationException($"game {f.GameId} is linked to more than one fixture.");
            }

            if (context.Games.TryGetValue(f.GameId, out var played))
            {
                if (played.Game.Home?.TeamId is not { } homeTeam || (homeTeam != f.HomeTeamId && homeTeam != f.AwayTeamId) || played.Game.Events is null)
                {
                    throw new InvalidOperationException($"game {f.GameId} is not between the fixture's teams.");
                }

                var state = StateOf(played.Raw, homeTeam != f.HomeTeamId);
                if (System.Text.Encoding.UTF8.GetByteCount(state) > Fixture.MaxGameStateBytes)
                {
                    throw new InvalidOperationException($"game {f.GameId} is larger than a game may be.");
                }

                states[f.Id] = state;
            }
        }

        return states;
    }

    private async Task<Dictionary<string, SeasonTeam>> ImportTeamsAsync(ImportContext context, IReadOnlyList<string> teamIds, CancellationToken ct)
    {
        var entered = context.SeasonTeams ??= (await seasons.ListTeamsAsync(context.Season!.Id, ct)).ToDictionary(t => t.ClubId);
        var result = new Dictionary<string, SeasonTeam>(StringComparer.Ordinal);
        foreach (var id in teamIds)
        {
            if (!context.Clubs!.TryGetValue(id, out var club))
            {
                // A saved team deleted after the league began: the league still shows its games.
                club = new Club
                {
                    Id = Guid.CreateVersion7(),
                    OrganizationId = context.OrganizationId,
                    AppRef = id,
                    Name = DeletedTeamName,
                    Color = "orange",
                    CreatedAt = clock.UtcNow,
                    RemovedAt = clock.UtcNow,
                };
                people.Add(club);
                context.Clubs[id] = club;
            }

            if (!entered.TryGetValue(club.Id, out var team))
            {
                team = new SeasonTeam { Id = Guid.CreateVersion7(), SeasonId = context.Season!.Id, ClubId = club.Id };
                seasons.Add(team);
                entered[club.Id] = team;
            }

            team.Club ??= club;
            result[id] = team;
        }

        return result;
    }

    private static List<GameEvent> ImportEvents(ImportContext context, Fixture fixture, DocGame game, bool flipped)
    {
        var events = new List<GameEvent>(game.Events.Count);
        foreach (var e in game.Events.Take(GameEvent.MaxPerFixture))
        {
            if (AppLeagueGameService.ParseKind(e.Kind) is not { } kind)
            {
                continue;
            }

            var id = Guid.TryParse(e.Id, out var parsed) && context.EventIds.Add(parsed) ? parsed : Guid.CreateVersion7();
            events.Add(new GameEvent
            {
                Id = id,
                FixtureId = fixture.Id,
                Side = (e.Side == "away") != flipped ? Side.Away : Side.Home,
                PlayerRef = e.PlayerId is { Length: > 0 and <= Player.MaxAppRefLength } ? e.PlayerId : null,
                PlayerId = e.PlayerId is not null && context.Players!.TryGetValue(e.PlayerId, out var playerId) ? playerId : null,
                Kind = kind,
                AtSecond = (int)Math.Clamp(Math.Round(e.AtSec), 0, 36000),
                CreatedAt = DateTimeOffset.FromUnixTimeMilliseconds((long)Math.Clamp(e.CreatedAt, 0, 253402300799999)),
            });
        }

        return events;
    }

    /// <summary>
    /// Leagues from before tournaments: no kind, groups or advance, and the playoff saved as 'semi' and 'final'.
    /// Semis become knockout round 1 (in the order they were made, the bracket order); the final the last round.
    /// The same rules as the app's normalizeLeague.
    /// </summary>
    private static DocLeague Normalize(DocLeague league)
    {
        var playoffSize = PlayoffSizes.Contains(league.PlayoffSize) ? league.PlayoffSize : 0;
        var lastRound = playoffSize >= 2 ? (int)Math.Log2(LeagueRules.BracketSize(playoffSize)) : 1;
        var semiSlot = 0;
        var fixtures = league.Fixtures.Select(f => f.Stage switch
        {
            "semi" => f with { Stage = "ko", Round = 1, Slot = semiSlot++ },
            "final" => f with { Stage = "ko", Round = lastRound, Slot = 0 },
            _ => f,
        }).ToList();
        return league with { Kind = league.Kind ?? "league", Groups = league.Groups ?? [], Advance = league.Advance ?? 2, PlayoffSize = playoffSize, Fixtures = fixtures };
    }

    private static Dictionary<string, (DocGame Game, JsonElement Raw)> ReadGames(JsonElement document)
    {
        var games = new Dictionary<string, (DocGame, JsonElement)>(StringComparer.Ordinal);
        if (!document.TryGetProperty("games", out var list) || list.ValueKind != JsonValueKind.Array)
        {
            return games;
        }

        foreach (var raw in list.EnumerateArray())
        {
            try
            {
                if (raw.Deserialize<DocGame>(DocJson) is { } game)
                {
                    games.TryAdd(game.Id, (game, raw));
                }
            }
            catch (JsonException)
            {
                // The document passed the app's schema, so this does not happen; a game that can't be read stays out.
            }
        }

        return games;
    }

    /// <summary>The game as the app keeps it, without its events (those are rows now), and turned to the fixture's sides.</summary>
    private static string StateOf(JsonElement game, bool flipped)
    {
        var node = JsonNode.Parse(game.GetRawText())!.AsObject();
        node["events"] = new JsonArray();
        if (flipped)
        {
            var home = node["home"]?.DeepClone();
            node["home"] = node["away"]?.DeepClone();
            node["away"] = home;
        }

        return node.ToJsonString();
    }

    private static JsonElement Without(JsonElement document, HashSet<string> leagues, HashSet<string> games)
    {
        var node = JsonNode.Parse(document.GetRawText())!.AsObject();
        var left = node["leagues"]!.AsArray().Where(l => l?["id"]?.GetValue<string>() is not { } id || !leagues.Contains(id)).Select(l => l?.DeepClone()).ToList();
        if (left.Count == 0)
        {
            node.Remove("leagues");
        }
        else
        {
            node["leagues"] = new JsonArray([.. left]);
        }

        if (node["games"] is JsonArray all)
        {
            node["games"] = new JsonArray([.. all.Where(g => g?["id"]?.GetValue<string>() is not { } id || !games.Contains(id)).Select(g => g?.DeepClone())]);
        }

        return JsonElement.Parse(node.ToJsonString());
    }

    private static string Cut(string text, int max) => text.Length > max ? text[..max] : text;
}
