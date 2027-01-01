using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Api.Infrastructure;
using Pickup.Core.Dtos;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;
using Pickup.Services.Workspaces;

namespace Pickup.Api.IntegrationTests;

/// <summary>
/// Stage 5: leagues still saved inside a team's data move to the competition tables. The team data and what the app
/// showed for each league come from the app's own rules (frontend/tests/leagueImport.test.ts); the server must show
/// the same fixtures, tables, champion and phase, with every game's events.
/// </summary>
public sealed class LeagueImportTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    private sealed record ExpectedFixture(string Id, string Stage, int Round, int? Slot, int? Group, string Home, string Away, string? GameId);

    private sealed record ExpectedRow(string TeamId, int Played, int Wins, int Losses, int PointsFor, int PointsAgainst);

    private sealed record ExpectedLeague(
        string Id, List<ExpectedFixture> Fixtures, List<ExpectedRow>? Table, List<List<ExpectedRow>>? GroupTables, string? Champion, string Phase,
        Dictionary<string, int> Events);

    private sealed record ImportCase(JsonElement Doc, List<string> KeptGameIds, string LiveGameId, List<ExpectedLeague> Leagues);

    private static ImportCase Case() =>
        JsonSerializer.Deserialize<ImportCase>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "league-import.json")), Json)!;

    [Fact]
    public async Task ALeagueManagersSaveMovesTheLeaguesToTheTablesAsTheAppShowedThem()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        var save = await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, data.Doc), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);

        await AssertMovedAsync(owner, team, data);
    }

    [Fact]
    public async Task TheMoveAtStartupKeepsACopyAndGivesTheDataANewVersion()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        // An empty save makes the team's data row; the leagues then go straight into it, as they are in the database today.
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            var row = await db.TeamWorkspaces.SingleAsync(w => w.OrganizationId == team.Id);
            row.Data = data.Doc.GetRawText();
            await db.SaveChangesAsync();
        }

        // Data saved before players and saved teams had rows: the startup move makes them first.
        var problems = await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        Assert.DoesNotContain(problems, p => p.Contains(team.Id.ToString(), StringComparison.Ordinal));

        var ws = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!;
        Assert.Equal(2, ws.Version);
        var copies = (await owner.GetFromJsonAsync<List<WorkspaceSnapshotDto>>($"{Workspace(team)}/snapshots", Json))!;
        Assert.Contains(copies, c => c.Version == 1);
        await AssertMovedAsync(owner, team, data);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            var savedTeams = data.Doc.GetProperty("teams").EnumerateArray().Where(t => t.GetProperty("saved").GetBoolean()).Select(t => t.GetProperty("id").GetString()).ToList();
            var clubs = await db.Clubs.Where(c => c.OrganizationId == team.Id && c.AppRef != null).ToListAsync();
            Assert.All(savedTeams, id => Assert.Contains(clubs, c => c.AppRef == id && c.RemovedAt == null));
        }


        // Running it again finds nothing to move.
        await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);

        Assert.Equal(2, (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Version);
    }

    [Fact]
    public async Task ATeamWhoseLeaguesBreakARuleKeepsThemAndTheOthersStillMoveAtStartup()
    {
        var data = Case();
        var (sameTeamOwner, sameTeam) = await SeedAsync(data.Doc, doc =>
        {
            // A game of a team against itself: the tables refuse it, and it must not stop the API from starting.
            var fixture = doc["leagues"]![0]!["fixtures"]![0]!;
            fixture["awayTeamId"] = fixture["homeTeamId"]!.GetValue<string>();
        });
        var (sharedOwner, shared) = await SeedAsync(data.Doc, doc =>
        {
            // One game linked to two fixtures would count its events twice.
            var fixtures = doc["leagues"]!.AsArray().SelectMany(l => l!["fixtures"]!.AsArray()).ToList();
            var played = fixtures.First(f => f!["gameId"] is not null)!["gameId"]!.GetValue<string>();
            fixtures.First(f => f!["gameId"]?.GetValue<string>() != played)!["gameId"] = played;
        });
        var (casedOwner, cased) = await SeedAsync(data.Doc, doc =>
        {
            // "ID" is not the app's "id": read case-insensitively it would move, and stay in the data to move again.
            var league = doc["leagues"]![0]!.AsObject();
            league["ID"] = league["id"]!.DeepClone();
            league.Remove("id");
        });
        var (fineOwner, fine) = await SeedAsync(data.Doc, _ => { });

        var problems = await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        Assert.Contains(problems, p => p.Contains(sameTeam.Id.ToString(), StringComparison.Ordinal) && p.Contains("two different teams", StringComparison.Ordinal));
        Assert.Contains(problems, p => p.Contains(shared.Id.ToString(), StringComparison.Ordinal) && p.Contains("more than one fixture", StringComparison.Ordinal));
        Assert.Contains(problems, p => p.Contains(cased.Id.ToString(), StringComparison.Ordinal) && p.Contains("no usable id", StringComparison.Ordinal));
        Assert.DoesNotContain(problems, p => p.Contains(fine.Id.ToString(), StringComparison.Ordinal));
        await AssertMovedAsync(fineOwner, fine, data);

        // The league that broke a rule is still in its team's data, and nothing of it reached the tables.
        foreach (var (owner, team, firstLeague) in new[] { (sameTeamOwner, sameTeam, 0), (sharedOwner, shared, -1), (casedOwner, cased, 0) })
        {
            var ws = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!;
            Assert.True(ws.Data!.Value.TryGetProperty("leagues", out var left) && left.GetArrayLength() > 0);
            var onServer = (await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!;
            if (firstLeague == 0)
            {
                var broken = data.Doc.GetProperty("leagues")[0].GetProperty("id").GetString();
                Assert.DoesNotContain(onServer, l => l.Id == broken);
            }
        }
    }

    /// <summary>A team whose data, as stored, holds the import case changed by <paramref name="change"/>.</summary>
    private async Task<(HttpClient Owner, MyOrganizationDto Team)> SeedAsync(JsonElement doc, Action<JsonObject> change)
    {
        var (owner, team) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json)).StatusCode);
        var node = JsonNode.Parse(doc.GetRawText())!.AsObject();
        change(node);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        var row = await db.TeamWorkspaces.SingleAsync(w => w.OrganizationId == team.Id);
        row.Data = node.ToJsonString();
        await db.SaveChangesAsync();
        return (owner, team);
    }

    [Fact]
    public async Task AGamePlayedWithTheSidesTheOtherWayRoundMovesWithTheSameResultAndCanGoOn()
    {
        var data = Case();
        var doc = JsonNode.Parse(data.Doc.GetRawText())!.AsObject();
        var fixtures = doc["leagues"]!.AsArray().SelectMany(l => l!["fixtures"]!.AsArray()).Select(f => f!.AsObject()).ToList();
        var games = doc["games"]!.AsArray().Select(g => g!.AsObject()).ToDictionary(g => g["id"]!.GetValue<string>());
        var played = fixtures.Where(f => f["gameId"]?.GetValue<string>() is { } id && games.ContainsKey(id)).Select(f => games[f["gameId"]!.GetValue<string>()]).ToList();
        var final = played.First(g => g["status"]!.GetValue<string>() == "final" && g["events"]!.AsArray().Count > 0);
        var live = games[data.LiveGameId];

        // The same games, kept with home and away the other way round: the result each team got does not change.
        foreach (var turned in new[] { final, live })
        {
            var home = turned["home"]!.DeepClone();
            turned["home"] = turned["away"]!.DeepClone();
            turned["away"] = home;
            foreach (var e in turned["events"]!.AsArray())
            {
                e!["side"] = e["side"]!.GetValue<string>() == "home" ? "away" : "home";
            }
        }

        var (owner, team) = await SignUpTeamAsync();
        var save = await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, JsonElement.Parse(doc.ToJsonString())), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        await AssertMovedAsync(owner, team, data);

        // The live game goes on: the server's copy has the fixture's sides, so a phone can save it back.
        var league = (await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!.Single(l => l.Fixtures.Any(f => f.GameId == data.LiveGameId));
        var fixture = league.Fixtures.Single(f => f.GameId == data.LiveGameId);
        var url = $"{Leagues(team)}/{league.Id}/fixtures/{fixture.Id}/game";
        var game = (await owner.GetFromJsonAsync<AppLeagueGameDto>(url, Json))!.Game!.Value;
        Assert.Equal((fixture.HomeTeamId, fixture.AwayTeamId), (game.GetProperty("home").GetProperty("teamId").GetString(), game.GetProperty("away").GetProperty("teamId").GetString()));
        var state = await owner.PutAsJsonAsync($"{url}/state", new SaveAppGameStateRequest(game), Json);
        Assert.Equal(HttpStatusCode.OK, state.StatusCode);
    }

    [Fact]
    public async Task AnOldPhoneThatSavesTheLeaguesAgainDoesNotChangeTheServersCopy()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, data.Doc), Json)).StatusCode);
        var before = await owner.GetStringAsync(Leagues(team));

        // The old phone's copy: the same leagues, and the live game with an extra event.
        var stale = JsonNode.Parse(data.Doc.GetRawText())!.AsObject();
        var live = stale["games"]!.AsArray().Single(g => g!["id"]!.GetValue<string>() == data.LiveGameId)!.AsObject();
        live["events"]!.AsArray().Add(JsonNode.Parse("""{"id":"11111111-1111-4111-8111-111111111111","side":"home","playerId":null,"kind":"made3","atSec":5,"createdAt":0}"""));
        var save = await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(1, JsonElement.Parse(stale.ToJsonString())), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);

        Assert.Equal(before, await owner.GetStringAsync(Leagues(team)));
        var doc = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Data!.Value;
        Assert.False(doc.TryGetProperty("leagues", out _));
        Assert.Equal(data.KeptGameIds, doc.GetProperty("games").EnumerateArray().Select(g => g.GetProperty("id").GetString()!));
    }

    [Fact]
    public async Task APlayersSaveDoesNotMakeCompetitions()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json)).StatusCode);
        var player = await JoinAsync(owner, team, OrgRole.Player);

        var save = await player.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(1, data.Doc), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);

        Assert.Empty((await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!);
        var doc = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Data!.Value;
        Assert.False(doc.TryGetProperty("leagues", out _));
        // Their games stay in the data as ordinary games, so players' stats keep them.
        Assert.Equal(data.Doc.GetProperty("games").GetArrayLength(), doc.GetProperty("games").GetArrayLength());
    }

    [Fact]
    public async Task APlayersLeagueTheImportCannotReadIsNotStoredForTheStartupMove()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json)).StatusCode);
        var player = await JoinAsync(owner, team, OrgRole.Player);

        // "1e0" is a valid JSON number the import cannot read as a whole number; the database would store it as 1.
        var raw = data.Doc.GetRawText();
        var odd = Regex.Replace(raw, "\"legs\":\\s*1\\b", "\"legs\":1e0");
        Assert.NotEqual(raw, odd);
        var save = await player.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(1, JsonElement.Parse(odd)), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        Assert.False((await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Data!.Value.TryGetProperty("leagues", out _));

        await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        Assert.Empty((await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!);
    }

    [Fact]
    public async Task APlayersCopyOfALeagueTheServerHoldsIsNotStoredAndCannotBringItBackAtStartup()
    {
        var data = Case();
        var (owner, team) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            var row = await db.TeamWorkspaces.SingleAsync(w => w.OrganizationId == team.Id);
            row.Data = data.Doc.GetRawText();
            await db.SaveChangesAsync();
        }

        await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        var onServer = (await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!;
        Assert.NotEmpty(onServer);
        var player = await JoinAsync(owner, team, OrgRole.Player);

        // The player sends the leagues back under their server ids, one number written so the import cannot read it.
        var version = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Version;
        var odd = Regex.Replace(data.Doc.GetRawText(), "\"legs\":\\s*1\\b", "\"legs\":1e0");
        Assert.NotEqual(data.Doc.GetRawText(), odd);
        var save = await player.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(version, JsonElement.Parse(odd)), Json);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        Assert.False((await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Data!.Value.TryGetProperty("leagues", out _));

        // A manager deletes the leagues; the next startup finds nothing to bring back.
        foreach (var league in onServer)
        {
            Assert.True((await owner.DeleteAsync($"{Leagues(team)}/{league.Id}")).IsSuccessStatusCode);
        }

        await LeagueMove.MoveAllAsync(factory.Services.GetRequiredService<IServiceScopeFactory>(), CancellationToken.None);
        Assert.Empty((await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("1")]
    [InlineData("abc")]
    public async Task AnAppOlderThanTheMoveMayNotSaveTeamData(string? version)
    {
        var (owner, team) = await SignUpTeamAsync();
        owner.DefaultRequestHeaders.Remove(Infrastructure.RequiresAppVersionAttribute.Header);
        if (version is not null)
        {
            owner.DefaultRequestHeaders.Add(Infrastructure.RequiresAppVersionAttribute.Header, version);
        }

        var save = await owner.PutAsJsonAsync(Workspace(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{}")), Json);
        Assert.Equal(HttpStatusCode.UpgradeRequired, save.StatusCode);
        Assert.Equal(0, (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Version);
    }

    private async Task AssertMovedAsync(HttpClient owner, MyOrganizationDto team, ImportCase data)
    {
        var doc = (await owner.GetFromJsonAsync<WorkspaceDto>(Workspace(team), Json))!.Data!.Value;
        Assert.False(doc.TryGetProperty("leagues", out _));
        Assert.Equal(data.KeptGameIds, doc.GetProperty("games").EnumerateArray().Select(g => g.GetProperty("id").GetString()!));

        var leagues = (await owner.GetFromJsonAsync<List<AppLeagueDto>>(Leagues(team), Json))!;
        Assert.Equal(data.Leagues.Select(l => l.Id).Order(), leagues.Select(l => l.Id).Order());
        foreach (var expected in data.Leagues)
        {
            var league = leagues.Single(l => l.Id == expected.Id);
            var fixtures = league.Fixtures
                .Select(f => new ExpectedFixture(f.Id, f.Stage, f.Round, f.Stage == "ko" ? f.Slot : null, f.Group, f.HomeTeamId, f.AwayTeamId, f.GameId))
                .OrderBy(f => f.Id, StringComparer.Ordinal);
            var wanted = expected.Fixtures
                .Select(f => f with { Slot = f.Stage == "ko" ? f.Slot ?? 0 : null })
                .OrderBy(f => f.Id, StringComparer.Ordinal);
            Assert.Equal(wanted, fixtures);
            Assert.Equal(expected.Table?.Select(Row), league.Standings.Table);
            Assert.Equal(expected.GroupTables?.Select(t => t.Select(Row).ToList()).ToList(), league.Standings.GroupTables?.Select(t => t.ToList()).ToList(), new GroupTablesComparer());
            Assert.Equal((expected.Champion, expected.Phase), (league.Standings.ChampionId, league.Standings.Phase));

            foreach (var (fixtureId, count) in expected.Events)
            {
                var game = (await owner.GetFromJsonAsync<AppLeagueGameDto>($"{Leagues(team)}/{league.Id}/fixtures/{fixtureId}/game", Json))!;
                Assert.Equal(count, game.EventCount);
                var events = game.Game!.Value.GetProperty("events").EnumerateArray().ToList();
                Assert.Equal(count, events.Count);
                if (game.GameId == data.LiveGameId)
                {
                    Assert.Equal(("live", 130), (game.Game!.Value.GetProperty("status").GetString(), game.Game!.Value.GetProperty("elapsedSec").GetInt32()));
                    Assert.Equal("live", league.Fixtures.Single(f => f.Id == fixtureId).Status);
                }
            }
        }

        // One event per scored game of the first team carries a player; the server linked it to the player's row.
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        var withPlayer = await db.GameEvents.Where(e => e.PlayerRef != null).ToListAsync();
        Assert.NotEmpty(withPlayer);
        Assert.All(withPlayer, e => Assert.NotNull(e.PlayerId));
    }

    private static AppTableRowDto Row(ExpectedRow r) => new(r.TeamId, r.Played, r.Wins, r.Losses, r.PointsFor, r.PointsAgainst);

    private sealed class GroupTablesComparer : IEqualityComparer<List<List<AppTableRowDto>>?>
    {
        public bool Equals(List<List<AppTableRowDto>>? x, List<List<AppTableRowDto>>? y) =>
            x is null || y is null ? x is null && y is null : x.Count == y.Count && x.Zip(y).All(p => p.First.SequenceEqual(p.Second));

        public int GetHashCode(List<List<AppTableRowDto>>? obj) => obj?.Count ?? 0;
    }

    private static string Workspace(MyOrganizationDto team) => $"/api/v1/organizations/{team.Id}/workspace";

    private static string Leagues(MyOrganizationDto team) => $"/api/v1/organizations/{team.Id}/leagues";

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
}
