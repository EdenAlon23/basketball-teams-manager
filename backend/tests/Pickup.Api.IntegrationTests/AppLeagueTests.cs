using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Dtos;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>Leagues, tournaments and cups through the API in the app's shape (stage 2 of moving them to tables).</summary>
public sealed class AppLeagueTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task ALeagueRunsFromScheduleToChampionOnTheServer()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(4);
        var created = await owner.PostAsJsonAsync(Url(team), League("league", ["t1", "t2", "t3", "t4"], playoffSize: 2), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var league = (await created.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;

        // Round robin: every pair once, three rounds; the table lists every team; no knockout game yet.
        Assert.Equal(("league", 6), (league.Kind, league.Fixtures.Count));
        Assert.All(league.Fixtures, f => Assert.Equal(("regular", "scheduled"), (f.Stage, f.Status)));
        Assert.Equal(["t1", "t2", "t3", "t4"], league.Standings.Table!.Select(r => r.TeamId));
        Assert.Equal("season", league.Standings.Phase);

        // The scores make t4 first and t3 second (every team plays each other team once).
        int Points(string teamId) => teamId switch { "t4" => 40, "t3" => 30, "t2" => 20, _ => 10 };
        foreach (var f in league.Fixtures)
        {
            league = await PlayAsync(owner, team, league, f.Id, Points(f.HomeTeamId), Points(f.AwayTeamId));
        }

        Assert.Equal(["t4", "t3", "t2", "t1"], league.Standings.Table!.Select(r => r.TeamId));
        var final = Assert.Single(league.Fixtures, f => f.Stage == "ko");
        Assert.Equal(("t4", "t3", 1, 0), (final.HomeTeamId, final.AwayTeamId, final.Round, final.Slot));
        Assert.Equal("knockout", league.Standings.Phase);

        // A knockout game needs a winner; a season result can't change once the knockout started.
        await StartAsync(owner, team, league, final.Id);
        var tie = await owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{final.Id}/result", new AppFixtureResultRequest(50, 50), Json);
        Assert.Equal(HttpStatusCode.BadRequest, tie.StatusCode);
        var reopen = await owner.DeleteAsync($"{Url(team)}/{league.Id}/fixtures/{league.Fixtures[0].Id}/result");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reopen.StatusCode);

        league = await ResultAsync(owner, team, league, final.Id, 60, 61);
        Assert.Equal(("t3", "done"), (league.Standings.ChampionId, league.Standings.Phase));

        // Every member sees the same, from the server.
        var again = (await owner.GetFromJsonAsync<List<AppLeagueDto>>(Url(team), Json))!;
        Assert.Equal("t3", Assert.Single(again).Standings.ChampionId);
    }

    [Fact]
    public async Task ATournamentSplitsGroupsAndSeedsWinnersApart()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(6);
        var league = await CreateAsync(owner, team, League("tournament", ["t1", "t2", "t3", "t4", "t5", "t6"], groupCount: 2, advance: 2));

        // Snake draft by seed: A = 1, 4, 5 and B = 2, 3, 6; three games in each group.
        Assert.Equal([["t1", "t4", "t5"], ["t2", "t3", "t6"]], league.Groups.Select(g => g.ToList()).ToList());
        Assert.Equal([3, 3], league.Fixtures.GroupBy(f => f.Group).Select(g => g.Count()));
        Assert.Equal(2, league.Standings.GroupTables!.Count);

        // The lower seed wins every game: A1 = t1, A2 = t4, B1 = t2, B2 = t3. Semis: A1 v B2 and B1 v A2.
        foreach (var f in league.Fixtures)
        {
            var homeWins = string.CompareOrdinal(f.HomeTeamId, f.AwayTeamId) < 0;
            league = await PlayAsync(owner, team, league, f.Id, homeWins ? 30 : 20, homeWins ? 20 : 30);
        }

        var semis = league.Fixtures.Where(f => f.Stage == "ko").OrderBy(f => f.Slot).Select(f => (f.HomeTeamId, f.AwayTeamId)).ToList();
        Assert.Equal([("t1", "t3"), ("t2", "t4")], semis);
    }

    [Fact]
    public async Task ACupGivesByesToTheTopSeedsAndMovesThemOn()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(5);
        var league = await CreateAsync(owner, team, League("cup", ["t1", "t2", "t3", "t4", "t5"]));

        // Eight places for five teams: seeds 1 to 3 go through and only 4 v 5 is played in round one. Seeds 2 and 3
        // meet in round two straight away, since both had a bye; seed 1 waits for the winner of 4 v 5.
        Assert.Equal(3, league.Standings.Bracket![0].Count(m => m.Bye));
        Assert.Equal([("ko", 1, "t4", "t5"), ("ko", 2, "t2", "t3")], league.Fixtures.Select(f => (f.Stage, f.Round, f.HomeTeamId, f.AwayTeamId)));
        var first = league.Fixtures[0];

        league = await PlayAsync(owner, team, league, first.Id, 10, 12);
        var next = league.Fixtures.Where(f => f.Round == 2).Select(f => (f.HomeTeamId, f.AwayTeamId)).ToList();
        Assert.Equal([("t1", "t5"), ("t2", "t3")], next.OrderBy(x => x.HomeTeamId).ToList());
    }

    [Fact]
    public async Task OnlyLeagueManagersShapeCompetitionsButEveryMemberPlays()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(4);
        var player = await JoinAsync(owner, team, OrgRole.Player);
        var manager = await JoinAsync(owner, team, OrgRole.LeagueManager);

        Assert.Equal(HttpStatusCode.Forbidden, (await player.PostAsJsonAsync(Url(team), League("league", ["t1", "t2"]), Json)).StatusCode);
        var league = await CreateAsync(manager, team, League("league", ["t1", "t2", "t3"]));
        Assert.Equal(HttpStatusCode.Forbidden, (await player.DeleteAsync($"{Url(team)}/{league.Id}")).StatusCode);

        // Any member starts a game and records it; a retry of the same start is harmless, another game is refused.
        var fixture = league.Fixtures[0];
        await StartAsync(player, team, league, fixture.Id, "game-1");
        await StartAsync(player, team, league, fixture.Id, "game-1");
        var other = await player.PostAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{fixture.Id}/start", new StartAppFixtureRequest("game-2"), Json);
        Assert.Equal(HttpStatusCode.Conflict, other.StatusCode);
        league = await ResultAsync(player, team, league, fixture.Id, 12, 10);
        Assert.Equal("final", league.Fixtures.Single(f => f.Id == fixture.Id).Status);

        // Once a game started the teams are fixed; the manager can still rename it and change the clock.
        var teams = await manager.PutAsJsonAsync($"{Url(team)}/{league.Id}/teams", new SetAppLeagueTeamsRequest(["t1", "t2", "t3", "t4"]), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, teams.StatusCode);
        var renamed = await manager.PatchAsJsonAsync($"{Url(team)}/{league.Id}", new UpdateAppLeagueRequest("ליגת החורף", null, null, 12, 4, 24), Json);
        var dto = (await renamed.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
        Assert.Equal(("ליגת החורף", 12, 4, 24), (dto.Name, dto.GameMinutes, dto.Periods, dto.ShotClockSec));

        // Deleting the game makes the fixture unplayed again; deleting the competition removes it for everyone.
        var unlinked = await player.DeleteAsync($"{Url(team)}/{league.Id}/fixtures/{fixture.Id}/game");
        Assert.Equal("scheduled", (await unlinked.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!.Fixtures.Single(f => f.Id == fixture.Id).Status);
        Assert.Equal(HttpStatusCode.NoContent, (await manager.DeleteAsync($"{Url(team)}/{league.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await player.GetAsync($"{Url(team)}/{league.Id}")).StatusCode);
    }

    [Fact]
    public async Task EveryResultChangeIsInTheHistoryWithWhoMadeIt()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(3);
        var player = await JoinAsync(owner, team, OrgRole.Player);
        var manager = await JoinAsync(owner, team, OrgRole.LeagueManager);
        var league = await CreateAsync(manager, team, League("league", ["t1", "t2", "t3"]));
        var fixture = league.Fixtures[0];
        var game = $"{Url(team)}/{league.Id}/fixtures/{fixture.Id}";

        // Finished, sent again (a retry adds nothing), corrected, reopened, finished again, then the game deleted.
        await PlayAsync(player, team, league, fixture.Id, 12, 10);
        await ResultAsync(player, team, league, fixture.Id, 12, 10);
        await ResultAsync(player, team, league, fixture.Id, 12, 11);
        Assert.Equal(HttpStatusCode.OK, (await player.DeleteAsync($"{game}/result")).StatusCode);
        await ResultAsync(player, team, league, fixture.Id, 13, 11);
        Assert.Equal(HttpStatusCode.OK, (await player.DeleteAsync($"{game}/game")).StatusCode);

        // Only league managers and up read it; it is newest first, with the fixture and its teams as the app knows them.
        Assert.Equal(HttpStatusCode.Forbidden, (await player.GetAsync($"{Url(team)}/{league.Id}/history")).StatusCode);
        var history = (await manager.GetFromJsonAsync<List<AppResultChangeDto>>($"{Url(team)}/{league.Id}/history", Json))!;
        Assert.Equal(
            [
                ("cleared", new AppScoreDto(13, 11), (AppScoreDto?)null),
                ("finished", null, new AppScoreDto(13, 11)),
                ("reopened", new AppScoreDto(12, 11), null),
                ("corrected", new AppScoreDto(12, 10), new AppScoreDto(12, 11)),
                ("finished", null, new AppScoreDto(12, 10)),
            ],
            history.Select(h => (h.Kind, h.Before, h.After)).ToList());
        Assert.All(history, h => Assert.Equal((fixture.Id, fixture.HomeTeamId, fixture.AwayTeamId, "חבר"), (h.FixtureId, h.HomeTeamId, h.AwayTeamId, h.ByName)));
        Assert.True(history.Zip(history.Skip(1)).All(p => p.First.At >= p.Second.At));

        // To another team it doesn't exist.
        var (stranger, _) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"{Url(team)}/{league.Id}/history")).StatusCode);
    }

    [Fact]
    public async Task ATeamCanShowItsCompetitionsOnAPublicPage()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(3);
        var player = await JoinAsync(owner, team, OrgRole.Player);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2", "t3"]));
        await PlayAsync(owner, team, league, league.Fixtures[0].Id, 21, 15);
        var anonymous = NewClient();
        var slug = $"team-{Guid.NewGuid():N}"[..20];
        string Page(string s) => $"/api/v1/public/organizations/{s}";

        // Off by default: the page doesn't exist, under the team's address or any other.
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(Page(team.Slug))).StatusCode);

        // Only admins turn it on and choose its address.
        var asPlayer = await player.PutAsJsonAsync($"/api/v1/organizations/{team.Id}", new UpdateOrganizationRequest(team.Name, true, slug), Json);
        Assert.Equal(HttpStatusCode.Forbidden, asPlayer.StatusCode);
        var bad = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}", new UpdateOrganizationRequest(team.Name, true, "Not A Slug!"), Json);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var on = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}", new UpdateOrganizationRequest(team.Name, true, slug), Json);
        Assert.Equal(HttpStatusCode.OK, on.StatusCode);

        // Anyone sees the table and the scores, with the teams' names; the old address is gone.
        var response = await anonymous.GetAsync(Page(slug.ToUpperInvariant()));
        // Shared in a group chat it is opened by many at once: browsers and the edge keep it for a minute.
        Assert.Equal(TimeSpan.FromSeconds(60), response.Headers.CacheControl?.MaxAge);
        var page = (await response.Content.ReadFromJsonAsync<PublicOrganizationDto>(Json))!;
        Assert.Equal((team.Name, slug), (page.Name, page.Slug));
        var shown = Assert.Single(page.Leagues);
        Assert.Equal(league.Id, shown.Id);
        Assert.Equal("final", shown.Fixtures[0].Status);
        Assert.Equal(["קבוצה 1", "קבוצה 2", "קבוצה 3"], shown.TeamIds.Select(id => page.TeamNames[id]));
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(Page(team.Slug))).StatusCode);

        // Another team can't take the address; turning the page off hides it again.
        var (other, otherTeam) = await SignUpTeamAsync();
        var taken = await other.PutAsJsonAsync($"/api/v1/organizations/{otherTeam.Id}", new UpdateOrganizationRequest(otherTeam.Name, true, slug), Json);
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}", new UpdateOrganizationRequest(team.Name, false), Json);
        Assert.Equal(HttpStatusCode.NotFound, (await anonymous.GetAsync(Page(slug))).StatusCode);
    }

    [Fact]
    public async Task TeamsCanChangeBeforeTheFirstGameAndTheScheduleFollows()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(4);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2", "t3"]));
        Assert.Equal(3, league.Fixtures.Count);
        var changed = await owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/teams", new SetAppLeagueTeamsRequest(["t4", "t3", "t2", "t1"]), Json);
        var dto = (await changed.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
        Assert.Equal(["t4", "t3", "t2", "t1"], dto.TeamIds);
        Assert.Equal(6, dto.Fixtures.Count);
    }

    [Fact]
    public async Task ATournamentsTeamsCanChangeBeforeTheFirstGameAndTheGroupsAreDrawnAgain()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(5);
        var league = await CreateAsync(owner, team, League("tournament", ["t1", "t2", "t3", "t4"], groupCount: 2, advance: 1));
        var changed = await owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/teams", new SetAppLeagueTeamsRequest(["t5", "t4", "t3", "t2", "t1"]), Json);
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        var dto = (await changed.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
        Assert.Equal(["t5", "t4", "t3", "t2", "t1"], dto.TeamIds);
        Assert.Equal(4, dto.Fixtures.Count); // groups of 3 and 2: three games and one
    }

    [Fact]
    public async Task TwoSemifinalsFinishedAtTheSameMomentStillBringTheFinal()
    {
        for (var attempt = 0; attempt < 5; attempt++)
        {
            var (owner, team) = await TeamWithSavedTeamsAsync(4);
            var league = await CreateAsync(owner, team, League("cup", ["t1", "t2", "t3", "t4"]));
            var semis = league.Fixtures.Where(f => f.Round == 1).ToList();
            Assert.Equal(2, semis.Count);
            foreach (var semi in semis)
            {
                await StartAsync(owner, team, league, semi.Id);
            }

            var results = await Task.WhenAll(semis.Select(s =>
                owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{s.Id}/result", new AppFixtureResultRequest(10, 8), Json)));
            Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
            var now = (await owner.GetFromJsonAsync<AppLeagueDto>($"{Url(team)}/{league.Id}", Json))!;
            Assert.Single(now.Fixtures, f => f.Round == 2);
        }
    }

    [Fact]
    public async Task APlayoffAddedAsTheLastLeagueGameEndsIsStillDrawn()
    {
        for (var attempt = 0; attempt < 5; attempt++)
        {
            var (owner, team) = await TeamWithSavedTeamsAsync(4);
            var league = await CreateAsync(owner, team, League("league", ["t1", "t2", "t3", "t4"]));
            var regular = league.Fixtures.Where(f => f.Stage == "regular").ToList();
            foreach (var game in regular.SkipLast(1))
            {
                await StartAsync(owner, team, league, game.Id);
                (await owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{game.Id}/result", new AppFixtureResultRequest(10, 8), Json)).EnsureSuccessStatusCode();
            }

            var last = regular[^1];
            await StartAsync(owner, team, league, last.Id);
            var responses = await Task.WhenAll(
                owner.PutAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{last.Id}/result", new AppFixtureResultRequest(10, 8), Json),
                owner.PatchAsJsonAsync($"{Url(team)}/{league.Id}", new UpdateAppLeagueRequest(null, 2, null, null, null, null), Json));
            Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
            var now = (await owner.GetFromJsonAsync<AppLeagueDto>($"{Url(team)}/{league.Id}", Json))!;
            Assert.Single(now.Fixtures, f => f.Stage == "ko");
        }
    }

    [Theory]
    [InlineData("league", new[] { "t1" }, 0, 0, 2)] // one team
    [InlineData("league", new[] { "t1", "t2", "t3" }, 4, 0, 2)] // a playoff bigger than the league
    [InlineData("tournament", new[] { "t1", "t2", "t3" }, 0, 2, 2)] // two groups need four teams
    [InlineData("league", new[] { "t1", "t1" }, 0, 0, 2)] // the same team twice
    [InlineData("league", new[] { "t1", "nope" }, 0, 0, 2)] // a team that isn't saved
    [InlineData("league", new[] { "t1", "t9" }, 0, 0, 2)] // a team that isn't in the team's data at all
    public async Task ACompetitionThatCantBePlayedIsRefused(string kind, string[] teamIds, int playoffSize, int groupCount, int advance)
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(4);
        var response = await owner.PostAsJsonAsync(Url(team), League(kind, teamIds, playoffSize, groupCount, advance), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task AnotherTeamsCompetitionsAreOutOfReach()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        var (stranger, theirs) = await TeamWithSavedTeamsAsync(2);
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"{Url(team)}/{league.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"{Url(theirs)}/{league.Id}")).StatusCode);
    }

    [Fact]
    public async Task ALeagueGameIsRecordedEventByEventAndAResendCountsOnce()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var league = await CreateAsync(owner, team, League("cup", ["t1", "t2"]));
        var final = Assert.Single(league.Fixtures);
        await StartAsync(owner, team, league, final.Id, "game-1");
        var game = $"{Url(team)}/{league.Id}/fixtures/{final.Id}/game";

        // The recorder's phone sends the game's state (sides, clock), then its events.
        var state = await owner.PutAsJsonAsync($"{game}/state", new SaveAppGameStateRequest(GameState("t1", "t2", 125)), Json);
        Assert.Equal(HttpStatusCode.OK, state.StatusCode);
        var three = Event("home", "made3");
        var two = Event("away", "made2");
        var sent = await AddEventsAsync(owner, game, [three, two, Event("away", "foul")]);
        Assert.Equal((3, 2, 3), (sent.HomeScore, sent.AwayScore, sent.EventCount));

        // The answer was lost and the phone sends everything again, plus one more: only the new one counts.
        sent = await AddEventsAsync(owner, game, [three, two, Event("home", "made2")]);
        Assert.Equal((5, 2, 4), (sent.HomeScore, sent.AwayScore, sent.EventCount));

        // Undo takes one event away; undoing it again changes nothing.
        Assert.Equal(3, (await (await owner.DeleteAsync($"{game}/events/{two.Id}")).Content.ReadFromJsonAsync<AppLeagueGameDto>(Json))!.EventCount);
        Assert.Equal(3, (await (await owner.DeleteAsync($"{game}/events/{two.Id}")).Content.ReadFromJsonAsync<AppLeagueGameDto>(Json))!.EventCount);

        // The whole game comes back in the app's shape, events included.
        var loaded = (await owner.GetFromJsonAsync<AppLeagueGameDto>(game, Json))!;
        Assert.Equal("game-1", loaded.Game!.Value.GetProperty("id").GetString());
        Assert.Equal(125, loaded.Game!.Value.GetProperty("elapsedSec").GetInt32());
        Assert.Equal(3, loaded.Game!.Value.GetProperty("events").GetArrayLength());

        // Finishing takes the score from the events: 5-0 to the home team, the cup's champion.
        var done = await owner.PostAsync($"{game}/finish", null);
        Assert.Equal(HttpStatusCode.OK, done.StatusCode);
        var result = (await done.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
        Assert.Equal((5, 0, "t1"), (result.Fixtures[0].HomeScore!.Value, result.Fixtures[0].AwayScore!.Value, result.Standings.ChampionId));

        // A finished game takes no more events until it is reopened.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.PostAsJsonAsync($"{game}/events", new AddAppGameEventsRequest([Event("away", "made3")]), Json)).StatusCode);

        // Opened again: the stored game is live again too, so a phone that loads it can go on recording.
        Assert.Equal(HttpStatusCode.OK, (await owner.DeleteAsync($"{Url(team)}/{league.Id}/fixtures/{final.Id}/result")).StatusCode);
        var reopened = (await owner.GetFromJsonAsync<AppLeagueGameDto>(game, Json))!;
        Assert.Equal("live", reopened.Game!.Value.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, reopened.Game!.Value.GetProperty("endedAt").ValueKind);
        Assert.Equal(4, (await AddEventsAsync(owner, game, [Event("away", "made3")])).EventCount);
    }

    [Fact]
    public async Task EventsSentWhileTheGameIsFinishedEitherCountOrAreRefused()
    {
        for (var attempt = 0; attempt < 5; attempt++)
        {
            var (owner, team) = await TeamWithSavedTeamsAsync(2);
            var league = await CreateAsync(owner, team, League("cup", ["t1", "t2"]));
            var final = Assert.Single(league.Fixtures);
            await StartAsync(owner, team, league, final.Id, "game-1");
            var game = $"{Url(team)}/{league.Id}/fixtures/{final.Id}/game";
            await AddEventsAsync(owner, game, [Event("home", "made2")]);

            var late = Enumerable.Range(0, 20).Select(_ => Event("away", "made3")).ToArray();
            var sending = owner.PostAsJsonAsync($"{game}/events", new AddAppGameEventsRequest(late), Json);
            var finishing = owner.PostAsync($"{game}/finish", null);
            var (sent, done) = (await sending, await finishing);
            Assert.Equal(HttpStatusCode.OK, done.StatusCode);
            var result = (await done.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!.Fixtures[0];
            var loaded = (await owner.GetFromJsonAsync<AppLeagueGameDto>(game, Json))!;

            // The final score is always the score of the events the server keeps.
            Assert.Equal((loaded.HomeScore, loaded.AwayScore), (result.HomeScore!.Value, result.AwayScore!.Value));
            Assert.Equal(sent.StatusCode == HttpStatusCode.OK ? 21 : 1, loaded.EventCount);
        }
    }

    [Fact]
    public async Task OnlyTheRecorderWritesTheGame()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var other = await JoinAsync(owner, team, OrgRole.Player);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        var fixture = league.Fixtures[0];
        await StartAsync(owner, team, league, fixture.Id, "game-7");
        var game = $"{Url(team)}/{league.Id}/fixtures/{fixture.Id}/game";

        // The owner takes the recorder lock: another member's events and finish are refused, reading is fine.
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/recorders/game-7", new ClaimRecorderRequest(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await other.PostAsJsonAsync($"{game}/events", new AddAppGameEventsRequest([Event("home", "made2")]), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await other.PostAsync($"{game}/finish", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.GetAsync(game)).StatusCode);
        Assert.Equal(1, (await AddEventsAsync(owner, game, [Event("home", "made2")])).EventCount);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync($"{game}/state", new SaveAppGameStateRequest(GameState("t1", "t2", 30)), Json)).StatusCode);

        // Deleting the game would delete its events and state: only the recorder may, and then both are gone.
        Assert.Equal(HttpStatusCode.Conflict, (await other.DeleteAsync(game)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.DeleteAsync(game)).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        var fixtureRow = await db.Fixtures.SingleAsync(f => f.AppRef == fixture.Id && f.Stage!.Competition!.AppRef == league.Id);
        Assert.False(await db.FixtureGameStates.AnyAsync(s => s.FixtureId == fixtureRow.Id));
        Assert.False(await db.GameEvents.AnyAsync(e => e.FixtureId == fixtureRow.Id));
    }

    [Fact]
    public async Task AGameLeftUnfinishedInAClosedSeasonNoLongerChanges()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var player = await JoinAsync(owner, team, OrgRole.Player);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        var fixture = league.Fixtures[0];
        await StartAsync(owner, team, league, fixture.Id, "game-9");
        var game = $"{Url(team)}/{league.Id}/fixtures/{fixture.Id}/game";
        var made = Event("home", "made2");
        await AddEventsAsync(owner, game, [made]);

        var season = Assert.Single((await owner.GetFromJsonAsync<List<SeasonDto>>($"/api/v1/organizations/{team.Id}/seasons", Json))!);
        var close = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons/{season.Id}/status", new ChangeSeasonStatusRequest(SeasonStatus.Closed), Json);
        Assert.Equal(HttpStatusCode.OK, close.StatusCode);

        // Nobody holds the recorder lock, and still no member changes the archived game: state, events or finish.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await player.PutAsJsonAsync($"{game}/state", new SaveAppGameStateRequest(GameState("t1", "t2", 30)), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await player.PostAsJsonAsync($"{game}/events", new AddAppGameEventsRequest([Event("away", "made3")]), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await player.DeleteAsync($"{game}/events/{made.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await player.PostAsync($"{game}/finish", null)).StatusCode);
        Assert.Equal(1, (await owner.GetFromJsonAsync<AppLeagueGameDto>(game, Json))!.EventCount);
    }

    [Theory]
    [InlineData("""{"id":"not-a-uuid","side":"home","playerId":null,"kind":"made2","atSec":0,"createdAt":0}""")]
    [InlineData("""{"id":"00000000-0000-4000-8000-000000000001","side":"middle","playerId":null,"kind":"made2","atSec":0,"createdAt":0}""")]
    [InlineData("""{"id":"00000000-0000-4000-8000-000000000001","side":"home","playerId":null,"kind":"dunk","atSec":0,"createdAt":0}""")]
    [InlineData("""{"id":"00000000-0000-4000-8000-000000000001","side":"home","playerId":null,"kind":"made2","atSec":-5,"createdAt":0}""")]
    public async Task AnEventTheAppCouldNotHaveMadeIsRefused(string json)
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        await StartAsync(owner, team, league, league.Fixtures[0].Id);
        var bad = JsonSerializer.Deserialize<AppGameEventDto>(json, Json)!;
        var response = await owner.PostAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{league.Fixtures[0].Id}/game/events", new AddAppGameEventsRequest([bad]), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task AGameStateMustBeTheAppsGameForThisFixture()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(3);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2", "t3"]));
        var fixture = league.Fixtures[0];
        await StartAsync(owner, team, league, fixture.Id);
        var url = $"{Url(team)}/{league.Id}/fixtures/{fixture.Id}/game/state";

        // Other teams than the fixture's, or a field the app can't load, are refused.
        var third = new[] { "t1", "t2", "t3" }.First(t => t != fixture.HomeTeamId && t != fixture.AwayTeamId);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new SaveAppGameStateRequest(GameState(fixture.HomeTeamId, third, 0)), Json)).StatusCode);
        var broken = JsonElement.Parse(GameState(fixture.HomeTeamId, fixture.AwayTeamId, 0).GetRawText().Replace("\"classic\"", "\"bowling\"", StringComparison.Ordinal));
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new SaveAppGameStateRequest(broken), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(url, new SaveAppGameStateRequest(GameState(fixture.HomeTeamId, fixture.AwayTeamId, 30)), Json)).StatusCode);
    }

    private static JsonElement GameState(string home, string away, int elapsedSec) => JsonElement.Parse($$"""
        {"id":"x","nightId":null,"format":"5v5","scoring":"classic",
         "home":{"teamId":"{{home}}","name":"H","color":"orange","playerIds":[]},
         "away":{"teamId":"{{away}}","name":"A","color":"blue","playerIds":[]},
         "durationSec":600,"targetScore":null,"elapsedSec":{{elapsedSec}},"secondsPlayed":{},"onCourt":[],
         "status":"live","startedAt":0,"endedAt":null,"createdAt":0}
        """);

    private static AppGameEventDto Event(string side, string kind) => new(Guid.NewGuid().ToString(), side, null, kind, 10, 1_766_000_000_000);

    private static async Task<AppLeagueGameDto> AddEventsAsync(HttpClient client, string game, AppGameEventDto[] events)
    {
        var response = await client.PostAsJsonAsync($"{game}/events", new AddAppGameEventsRequest(events), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<AppLeagueGameDto>(Json))!;
    }

    [Fact]
    public async Task OnlyTheGamesRecorderChangesItsResultWhileTheyRecord()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var recorder = await JoinAsync(owner, team, OrgRole.Player);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        var fixture = league.Fixtures[0].Id;
        Assert.Equal(HttpStatusCode.OK, (await recorder.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/recorders/game-1", new ClaimRecorderRequest(), Json)).StatusCode);
        await StartAsync(recorder, team, league, fixture, "game-1");

        var fixtureUrl = $"{Url(team)}/{league.Id}/fixtures/{fixture}";
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PutAsJsonAsync($"{fixtureUrl}/result", new AppFixtureResultRequest(5, 3), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await owner.DeleteAsync($"{fixtureUrl}/game")).StatusCode);
        await ResultAsync(recorder, team, league, fixture, 12, 10);
        Assert.Equal(HttpStatusCode.Conflict, (await owner.DeleteAsync($"{fixtureUrl}/result")).StatusCode);

        // Once the recorder lets go, anyone may change it again.
        Assert.Equal(HttpStatusCode.NoContent, (await recorder.DeleteAsync($"/api/v1/organizations/{team.Id}/recorders/game-1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.DeleteAsync($"{fixtureUrl}/game")).StatusCode);
    }

    [Fact]
    public async Task AClosedSeasonsCompetitionsNoLongerChange()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var league = await CreateAsync(owner, team, League("league", ["t1", "t2"]));
        var season = Assert.Single((await owner.GetFromJsonAsync<List<SeasonDto>>($"/api/v1/organizations/{team.Id}/seasons", Json))!);
        var close = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons/{season.Id}/status", new ChangeSeasonStatusRequest(SeasonStatus.Closed), Json);
        Assert.Equal(HttpStatusCode.OK, close.StatusCode);

        var fixture = league.Fixtures[0].Id;
        var start = await owner.PostAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{fixture}/start", new StartAppFixtureRequest("g"), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, start.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.PatchAsJsonAsync($"{Url(team)}/{league.Id}", new UpdateAppLeagueRequest("אחר", null, null, null, null, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.DeleteAsync($"{Url(team)}/{league.Id}")).StatusCode);
        // It stays readable, but the app's list holds only open seasons' competitions.
        Assert.Equal(HttpStatusCode.OK, (await owner.GetAsync($"{Url(team)}/{league.Id}")).StatusCode);
        Assert.Empty((await owner.GetFromJsonAsync<List<AppLeagueDto>>(Url(team), Json))!);
    }

    [Fact]
    public async Task AnAdminsSeasonKeepsItsTeamsWhenTheAppMakesALeague()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        var admins = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons", new CreateSeasonRequest("חורף", new DateOnly(2027, 1, 1), null), Json);
        Assert.Equal(HttpStatusCode.Created, admins.StatusCode);
        var adminSeason = (await admins.Content.ReadFromJsonAsync<SeasonDto>(Json))!;
        var open = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons/{adminSeason.Id}/status", new ChangeSeasonStatusRequest(SeasonStatus.Active), Json);
        Assert.Equal(HttpStatusCode.OK, open.StatusCode);

        var manager = await JoinAsync(owner, team, OrgRole.LeagueManager);
        await CreateAsync(manager, team, League("league", ["t1", "t2"]));

        // The app's league went into a season of its own, and the admin's season got none of the app's teams.
        Assert.Empty((await owner.GetFromJsonAsync<List<SeasonTeamDto>>($"/api/v1/organizations/{team.Id}/seasons/{adminSeason.Id}/teams", Json))!);
        Assert.Equal(2, (await owner.GetFromJsonAsync<List<SeasonDto>>($"/api/v1/organizations/{team.Id}/seasons", Json))!.Count);
    }

    [Fact]
    public async Task ATeamKeepsABoundedNumberOfOpenCompetitions()
    {
        var (owner, team) = await TeamWithSavedTeamsAsync(2);
        for (var i = 0; i < 30; i++)
        {
            await CreateAsync(owner, team, League("cup", ["t1", "t2"]));
        }

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.PostAsJsonAsync(Url(team), League("cup", ["t1", "t2"]), Json)).StatusCode);
    }

    private static CreateAppLeagueRequest League(string kind, string[] teamIds, int playoffSize = 0, int groupCount = 0, int advance = 2) =>
        new(null, "ליגה", kind, teamIds, "5v5", "classic", 10, null, 1, playoffSize, groupCount, advance, 1, null);

    private static async Task<AppLeagueDto> CreateAsync(HttpClient client, MyOrganizationDto team, CreateAppLeagueRequest request)
    {
        var response = await client.PostAsJsonAsync(Url(team), request, Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
    }

    private static async Task<AppLeagueDto> PlayAsync(HttpClient client, MyOrganizationDto team, AppLeagueDto league, string fixtureId, int home, int away)
    {
        await StartAsync(client, team, league, fixtureId);
        return await ResultAsync(client, team, league, fixtureId, home, away);
    }

    private static async Task StartAsync(HttpClient client, MyOrganizationDto team, AppLeagueDto league, string fixtureId, string? gameId = null)
    {
        var response = await client.PostAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{fixtureId}/start", new StartAppFixtureRequest(gameId ?? $"g-{fixtureId}"), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<AppLeagueDto> ResultAsync(HttpClient client, MyOrganizationDto team, AppLeagueDto league, string fixtureId, int home, int away)
    {
        var response = await client.PutAsJsonAsync($"{Url(team)}/{league.Id}/fixtures/{fixtureId}/result", new AppFixtureResultRequest(home, away), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<AppLeagueDto>(Json))!;
    }

    private static string Url(MyOrganizationDto team) => $"/api/v1/organizations/{team.Id}/leagues";

    /// <summary>A team whose data holds saved teams t1..tN (mirrored as clubs on save) and one team that isn't saved.</summary>
    private async Task<(HttpClient Client, MyOrganizationDto Team)> TeamWithSavedTeamsAsync(int count)
    {
        var (client, team) = await SignUpTeamAsync();
        var teams = string.Join(",", Enumerable.Range(1, count).Select(i => $$"""{"id":"t{{i}}","name":"קבוצה {{i}}","saved":true}""").Append("""{"id":"nope","name":"ערב","saved":false}"""));
        var save = await client.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/workspace", new SaveWorkspaceRequest(0, TeamDocs.Complete($$"""{"teams":[{{teams}}]}""")), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        return (client, team);
    }

    private async Task<HttpClient> JoinAsync(HttpClient owner, MyOrganizationDto team, OrgRole role)
    {
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, role), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var client = NewClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, "חבר", $"u{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        var auth = (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return client;
    }

    private HttpClient NewClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<(HttpClient Client, MyOrganizationDto Team)> SignUpTeamAsync()
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!));
    }
}
