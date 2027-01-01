using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>
/// Every field of a save is checked by the app's own schema (QA 2026-12-20, item 5), and a team manager can put an
/// earlier copy of the team's data back after a bad save.
/// </summary>
public sealed class WorkspaceHistoryTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    private sealed class MovableTime : TimeProvider
    {
        public TimeSpan Offset { get; set; }

        public override DateTimeOffset GetUtcNow() => System.GetUtcNow() + Offset;
    }

    [Fact]
    public async Task ARealTeamDocumentFromTheAppIsAccepted()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var demo = JsonElement.Parse(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Fixtures", "demo-team-data.json")));
        var saved = await owner.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(0, demo), Json);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
    }

    [Theory]
    [InlineData("""{"players":[{"id":"p1","skill":99}]}""", "/players/0/skill")]
    [InlineData("""{"players":[{"id":"p1","name":""}]}""", "/players/0/name")]
    [InlineData("""{"players":[{"id":"p1","position":"QB"}]}""", "/players/0/position")]
    [InlineData("""{"nights":[{"id":"n1","date":"21/12/2026"}]}""", "/nights/0/date")]
    [InlineData("""{"nights":[{"id":"n1","date":"٢٠٢٦-١٢-٢١"}]}""", "/nights/0/date")]
    [InlineData("""{"games":[{"id":"g1","status":"paused"}]}""", "/games/0/status")]
    [InlineData("""{"games":[{"id":"g1","events":[{"side":"home","playerId":null,"kind":"made4"}]}]}""", "/games/0/events/0/kind")]
    [InlineData("""{"photos":{"p1":"https://evil.example/x.png"}}""", "/photos/p1")]
    [InlineData("""{"version":2}""", "/version")]
    [InlineData("""{"settings":{"foulLimit":5}}""", "/settings")]
    public async Task AFieldThePhonesWouldRefuseIsRefusedAndNamed(string json, string location)
    {
        // Each of these used to be stored and then stopped every phone of the team from loading it.
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var response = await owner.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(0, TeamDocs.Complete(json)), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(location, await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ADocumentMissingAListTheAppNeedsIsRefused()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var complete = TeamDocs.Complete("{}").GetRawText();
        var withoutGames = complete.Replace("\"games\":[],", string.Empty, StringComparison.Ordinal);
        Assert.NotEqual(complete, withoutGames);
        var response = await owner.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(0, JsonElement.Parse(withoutGames)), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task CopiesAreTakenAtMostHourlyAndOnlyTheNewestStay()
    {
        var time = new MovableTime();
        using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(time)));
        var (owner, team) = await SignUpTeamAsync(Client(app));

        // The first save has nothing to keep; the second keeps version 1; saves within the hour keep nothing more.
        await SaveAsync(owner, team, 0, "v1");
        Assert.Empty(await SnapshotsAsync(owner, team));
        await SaveAsync(owner, team, 1, "v2");
        await SaveAsync(owner, team, 2, "v3");
        var copies = await SnapshotsAsync(owner, team);
        Assert.Equal(1, Assert.Single(copies).Version);
        Assert.Equal("בעלים", copies[0].SavedByName);

        time.Offset = TimeSpan.FromMinutes(61);
        await SaveAsync(owner, team, 3, "v4");
        Assert.Equal([3L, 1L], (await SnapshotsAsync(owner, team)).Select(c => c.Version));

        // Many hours of play later only the newest copies are left.
        var version = 4;
        for (var hour = 2; hour < 2 + TeamWorkspaceSnapshot.Keep + 3; hour++)
        {
            time.Offset = TimeSpan.FromHours(hour) + TimeSpan.FromMinutes(1);
            await SaveAsync(owner, team, version, $"v{version + 1}");
            version++;
        }

        copies = await SnapshotsAsync(owner, team);
        Assert.Equal(TeamWorkspaceSnapshot.Keep, copies.Count);
        Assert.Equal(version - 1, copies[0].Version);
    }

    [Fact]
    public async Task ATeamManagerPutsAnEarlierCopyBackAndCanUndoThat()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await SaveAsync(owner, team, 0, "good");
        await SaveAsync(owner, team, 1, "broken by mistake");
        var copy = Assert.Single(await SnapshotsAsync(owner, team));

        // Only team managers see or use the copies.
        var (player, _) = await JoinAsync(owner, team, OrgRole.Player, "שחקן");
        Assert.Equal(HttpStatusCode.Forbidden, (await player.GetAsync($"{Url(team)}/snapshots")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await RestoreAsync(player, team, copy.Id, 2)).StatusCode);

        // A stale version is refused like a save; the right one becomes a new version with the old content.
        Assert.Equal(HttpStatusCode.Conflict, (await RestoreAsync(owner, team, copy.Id, 1)).StatusCode);
        var restored = await RestoreAsync(owner, team, copy.Id, 2);
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var now = (await restored.Content.ReadFromJsonAsync<WorkspaceDto>(Json))!;
        Assert.Equal(3, now.Version);
        Assert.Equal("good", now.Data!.Value.GetProperty("nights")[0].GetProperty("title").GetString());

        // The replaced version was kept, so the restore itself can be undone.
        var copies = await SnapshotsAsync(owner, team);
        Assert.Contains(copies, c => c.Version == 2);
        Assert.Equal(HttpStatusCode.NotFound, (await RestoreAsync(owner, team, Guid.NewGuid(), 3)).StatusCode);
    }

    [Fact]
    public async Task ARestoreKeepsEveryOtherMembersOwnPlayerAsItIsNow()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var before = """{"players":[{"id":"p1","name":"A"},{"id":"p2","name":"B"}],"photos":{"p1":"data:image/jpeg;base64,old"}}""";
        await PutAsync(owner, team, 0, before);
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();

        // A edits their own player; the manager renames B. Then the manager puts the first copy back.
        var mine = before.Replace("\"name\":\"A\"", "\"name\":\"אבי החדש\"", StringComparison.Ordinal).Replace("base64,old", "base64,new", StringComparison.Ordinal);
        await PutAsync(a, team, 1, mine);
        await PutAsync(owner, team, 2, mine.Replace("\"name\":\"B\"", "\"name\":\"BB\"", StringComparison.Ordinal));
        var copy = Assert.Single(await SnapshotsAsync(owner, team));
        var restored = (await (await RestoreAsync(owner, team, copy.Id, 3)).Content.ReadFromJsonAsync<WorkspaceDto>(Json))!;

        var players = restored.Data!.Value.GetProperty("players");
        Assert.Equal("אבי החדש", players.EnumerateArray().Single(p => p.GetProperty("id").GetString() == "p1").GetProperty("name").GetString());
        Assert.Equal("B", players.EnumerateArray().Single(p => p.GetProperty("id").GetString() == "p2").GetProperty("name").GetString());
        Assert.Equal("data:image/jpeg;base64,new", restored.Data!.Value.GetProperty("photos").GetProperty("p1").GetString());
    }

    [Fact]
    public async Task PhotosAreSavedApartAndComeBackWithTheTeamData()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"players":[{"id":"p1"},{"id":"p2"}]}""");

        // A save without photos (today's app) leaves them alone; each photo goes to its own address.
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, "p1", "data:image/jpeg;base64,one")).StatusCode);
        await SaveWithoutPhotosAsync(owner, team, 1, """{"players":[{"id":"p1","name":"A"},{"id":"p2"}]}""");
        Assert.Equal("data:image/jpeg;base64,one", (await LoadAsync(owner, team)).GetProperty("photos").GetProperty("p1").GetString());

        // A photo that is not a small JPEG data URL is refused.
        Assert.Equal(HttpStatusCode.BadRequest, (await SetPhotoAsync(owner, team, "p2", "https://evil.example/x.jpg")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SetPhotoAsync(owner, team, "p2", "data:image/jpeg;base64," + new string('A', TeamPlayerPhoto.MaxLength))).StatusCode);

        // A save from an older app still carries the full set of photos: a missing one was removed.
        await PutAsync(owner, team, 2, """{"players":[{"id":"p1"},{"id":"p2"}],"photos":{"p2":"data:image/jpeg;base64,two"}}""");
        var photos = (await LoadAsync(owner, team)).GetProperty("photos");
        Assert.False(photos.TryGetProperty("p1", out _));
        Assert.Equal("data:image/jpeg;base64,two", photos.GetProperty("p2").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/photos/p2")).StatusCode);
        Assert.Empty((await LoadAsync(owner, team)).GetProperty("photos").EnumerateObject());
    }

    [Fact]
    public async Task ATeamsPhotosStayWithinTheirLimitAndPhotosOfNoSavedPlayerGiveWayFirst()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var players = string.Join(",", Enumerable.Range(0, 130).Select(i => $$"""{"id":"p{{i}}"}"""));
        await PutAsync(owner, team, 0, $$"""{"players":[{{players}}]}""");
        var big = "data:image/jpeg;base64," + new string('A', TeamPlayerPhoto.MaxLength - 23);
        var fit = (int)(TeamPlayerPhoto.MaxTotalLength / TeamPlayerPhoto.MaxLength);

        // Photos sent for players that were never saved fill the room...
        for (var i = 0; i < fit; i++)
        {
            Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, $"ghost{i}", big)).StatusCode);
        }

        // ...and give way to the photos of the team's real players.
        for (var i = 0; i < fit; i++)
        {
            Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, $"p{i}", big)).StatusCode);
        }

        var photos = (await LoadAsync(owner, team)).GetProperty("photos");
        Assert.DoesNotContain(photos.EnumerateObject(), p => p.Name.StartsWith("ghost", StringComparison.Ordinal));
        Assert.Equal(fit, photos.EnumerateObject().Count());

        // Once the real players' photos fill it, one more is refused, while replacing one still works.
        Assert.Equal(HttpStatusCode.BadRequest, (await SetPhotoAsync(owner, team, $"p{fit}", big)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SetPhotoAsync(owner, team, "ghost", "data:image/jpeg;base64,small")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, "p0", "data:image/jpeg;base64,small")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, $"p{fit}", "data:image/jpeg;base64,small")).StatusCode);
    }

    [Fact]
    public async Task ASaveFromAnOlderAppCannotCarryMorePhotosThanATeamKeeps()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var photos = string.Join(",", Enumerable.Range(0, TeamPlayerPhoto.MaxPerTeam + 1).Select(i => $$"""
            "p{{i}}":"data:image/jpeg;base64,x"
            """));
        var response = await owner.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(0, TeamDocs.Complete("{\"photos\":{" + photos + "}}")), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task OnlyAPlayersOwnerChangesTheirPhoto()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"players":[{"id":"p1"},{"id":"p2"}]}""");
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        var (b, _) = await JoinAsync(owner, team, OrgRole.Player, "בני");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.Forbidden, (await SetPhotoAsync(b, team, "p1", "data:image/jpeg;base64,x")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await SetPhotoAsync(owner, team, "p1", "data:image/jpeg;base64,x")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.DeleteAsync($"/api/v1/organizations/{team.Id}/photos/p1")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(a, team, "p1", "data:image/jpeg;base64,mine")).StatusCode);

        // A member with their own approved player sets only that photo, and photos of players not saved yet.
        Assert.Equal(HttpStatusCode.Forbidden, (await SetPhotoAsync(a, team, "p2", "data:image/jpeg;base64,x")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(a, team, "p9", "data:image/jpeg;base64,new")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(b, team, "p2", "data:image/jpeg;base64,b")).StatusCode);

        // An older app's save that changes A's photo is refused like any edit of A's player.
        var v = (await owner.GetFromJsonAsync<WorkspaceDto>(Url(team), Json))!.Version;
        var legacy = TeamDocs.Complete("""{"players":[{"id":"p1"},{"id":"p2"}],"photos":{"p1":"data:image/jpeg;base64,stolen","p2":"data:image/jpeg;base64,b","p9":"data:image/jpeg;base64,new"}}""");
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(v, legacy), Json)).StatusCode);
        Assert.Equal("data:image/jpeg;base64,mine", (await LoadAsync(owner, team)).GetProperty("photos").GetProperty("p1").GetString());

        // Outsiders reach nothing.
        var (stranger, _) = await SignUpTeamAsync(NewClient());
        Assert.Equal(HttpStatusCode.NotFound, (await SetPhotoAsync(stranger, team, "p2", "data:image/jpeg;base64,x")).StatusCode);
    }

    [Fact]
    public async Task AManagerRemovesAnotherMembersPhotoOnceTheirPlayerIsDeleted()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"players":[{"id":"p1"},{"id":"p2"}]}""");
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(a, team, "p1", "data:image/jpeg;base64,mine")).StatusCode);

        // The app removes photos after the save: while p1 is saved, its photo is A's alone; once the manager's save
        // deleted p1, the photo left behind is the manager's to remove.
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/photos/p1")).StatusCode);
        var v = (await owner.GetFromJsonAsync<WorkspaceDto>(Url(team), Json))!.Version;
        await SaveWithoutPhotosAsync(owner, team, v, """{"players":[{"id":"p2"}]}""");
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/photos/p1")).StatusCode);
        Assert.Empty((await LoadAsync(owner, team)).GetProperty("photos").EnumerateObject());
    }

    private static Task<HttpResponseMessage> SetPhotoAsync(HttpClient client, MyOrganizationDto team, string playerRef, string dataUrl) =>
        client.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/photos/{playerRef}", new SetPlayerPhotoRequest(dataUrl), Json);

    private static async Task<JsonElement> LoadAsync(HttpClient client, MyOrganizationDto team) =>
        (await client.GetFromJsonAsync<WorkspaceDto>(Url(team), Json))!.Data!.Value;

    private static async Task SaveWithoutPhotosAsync(HttpClient client, MyOrganizationDto team, long baseVersion, string json)
    {
        var node = System.Text.Json.Nodes.JsonNode.Parse(TeamDocs.Complete(json).GetRawText())!.AsObject();
        node.Remove("photos");
        var response = await client.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(baseVersion, JsonElement.Parse(node.ToJsonString())), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task EverySaveMirrorsPlayersAndSavedTeamsAsRows()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """
            {"players":[{"id":"p1","name":"רוי","position":"PG"},{"id":"p2","name":"דני","position":"C"}],
             "teams":[{"id":"t1","name":"שלישיסל","color":"orange","saved":true,"playerIds":["p1","p2"]},{"id":"t2","name":"ערב","saved":false}]}
            """);
        var players = (await owner.GetFromJsonAsync<List<PlayerDto>>($"/api/v1/organizations/{team.Id}/players", Json))!;
        Assert.Equal(["דני", "רוי"], players.Select(p => p.FullName));
        var clubs = (await owner.GetFromJsonAsync<List<ClubDto>>($"/api/v1/organizations/{team.Id}/clubs", Json))!;
        Assert.Equal("שלישיסל", Assert.Single(clubs).Name);

        // A rename follows; a player who left disappears (the row is kept only while league history refers to it).
        var ids = players.ToDictionary(p => p.FullName, p => p.Id);
        await PutAsync(owner, team, 1, """{"players":[{"id":"p1","name":"רועי","position":"PG"}],"teams":[]}""");
        players = (await owner.GetFromJsonAsync<List<PlayerDto>>($"/api/v1/organizations/{team.Id}/players", Json))!;
        var roy = Assert.Single(players);
        Assert.Equal(("רועי", ids["רוי"]), (roy.FullName, roy.Id));
        Assert.Empty((await owner.GetFromJsonAsync<List<ClubDto>>($"/api/v1/organizations/{team.Id}/clubs", Json))!);
    }

    [Fact]
    public async Task ASavedTeamCanComeBackUnderANameAnotherTeamJustGaveUp()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"teams":[{"id":"t1","name":"הכתומים","saved":true}]}""");
        // t1 leaves and a new saved team takes its name...
        await PutAsync(owner, team, 1, """{"teams":[{"id":"t2","name":"הכתומים","saved":true}]}""");
        // ...then t1 comes back (as a restored copy would bring it) while t2 leaves, in one save.
        await PutAsync(owner, team, 2, """{"teams":[{"id":"t1","name":"הכתומים","saved":true}]}""");
        // Two saved teams swap names in one save.
        await PutAsync(owner, team, 3, """{"teams":[{"id":"t1","name":"א","saved":true},{"id":"t2","name":"ב","saved":true}]}""");
        await PutAsync(owner, team, 4, """{"teams":[{"id":"t1","name":"ב","saved":true},{"id":"t2","name":"א","saved":true}]}""");

        var clubs = (await owner.GetFromJsonAsync<List<ClubDto>>($"/api/v1/organizations/{team.Id}/clubs", Json))!;
        Assert.Equal(["א", "ב"], clubs.Select(c => c.Name).Order());
    }

    [Fact]
    public async Task TheAppsSavedTeamsAndPlayersAreChangedOnlyThroughTheApp()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """
            {"players":[{"id":"p1","name":"רוי","position":"PG"}],"teams":[{"id":"t1","name":"הכתומים","color":"orange","saved":true,"playerIds":["p1"]}]}
            """);
        var club = Assert.Single((await owner.GetFromJsonAsync<List<ClubDto>>($"/api/v1/organizations/{team.Id}/clubs", Json))!);
        var player = Assert.Single((await owner.GetFromJsonAsync<List<PlayerDto>>($"/api/v1/organizations/{team.Id}/players", Json))!);

        // Any member may rename a saved team in the app, so the admin-only API must not edit it or put it in a season.
        var rename = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/clubs/{club.Id}", new UpsertClubRequest("אחר", "blue"), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, rename.StatusCode);
        var edit = await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/players/{player.Id}",
            new UpsertPlayerRequest("אחר", null, Position.C, null), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, edit.StatusCode);
        var season = await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons",
            new CreateSeasonRequest("Winter 2027", new DateOnly(2027, 1, 1), null), Json)).Content.ReadFromJsonAsync<SeasonDto>(Json);
        var add = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/seasons/{season!.Id}/teams", new AddSeasonTeamRequest(club.Id), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, add.StatusCode);
    }

    [Fact]
    public async Task RecordsThatLeaveTheDocumentAreDeletedWhenNoHistoryNeedsThem()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        // Each save replaces every id: without clean-up every save would leave rows behind for good.
        for (var version = 0; version < 5; version++)
        {
            await PutAsync(owner, team, version,
                $$"""{"players":[{"id":"p{{version}}","name":"רוי","position":"PG"}],"teams":[{"id":"t{{version}}","name":"הכתומים","saved":true}]}""");
        }

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        Assert.Equal(["p4"], await db.Players.Where(p => p.OrganizationId == team.Id).Select(p => p.AppRef).ToListAsync());
        Assert.Equal(["t4"], await db.Clubs.Where(c => c.OrganizationId == team.Id).Select(c => c.AppRef).ToListAsync());
    }

    [Fact]
    public async Task AMemberCannotBringBackARemovedPlayerUnderItsOldId()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"players":[{"id":"p1","name":"אבי"},{"id":"p2","name":"רוי"}]}""");
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        var (b, _) = await JoinAsync(owner, team, OrgRole.Player, "בני");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();

        // A manager removes both cards; p2's row stays, as league history that refers to it would keep it.
        var v = (await owner.GetFromJsonAsync<WorkspaceDto>(Url(team), Json))!.Version;
        await PutAsync(owner, team, v, """{"players":[]}""");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            db.Players.Add(new Player { Id = Guid.CreateVersion7(), OrganizationId = team.Id, AppRef = "p2", FullName = "רוי", RemovedAt = DateTimeOffset.UtcNow, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
        }

        // Another member sends them back under their old ids with other details: refused, and nothing changes.
        foreach (var forged in new[] { """{"players":[{"id":"p1","name":"מזויף"}]}""", """{"players":[{"id":"p2","name":"מזויף"}]}""" })
        {
            var save = await b.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(v + 1, TeamDocs.Complete(forged)), Json);
            Assert.Equal(HttpStatusCode.Forbidden, save.StatusCode);
        }

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            Assert.Equal("רוי", (await db.Players.SingleAsync(p => p.OrganizationId == team.Id && p.AppRef == "p2")).FullName);
        }

        // A new player under a new id is fine, and a team manager may restore the old one.
        await PutAsync(b, team, v + 1, """{"players":[{"id":"p3","name":"חדש"}]}""");
        await PutAsync(owner, team, v + 2, """{"players":[{"id":"p3","name":"חדש"},{"id":"p2","name":"רוי"}]}""");
    }

    private static string Url(MyOrganizationDto team) => $"/api/v1/organizations/{team.Id}/workspace";

    private static Task SaveAsync(HttpClient client, MyOrganizationDto team, long baseVersion, string title) =>
        PutAsync(client, team, baseVersion, $$"""{"nights":[{"id":"n1","title":"{{title}}"}]}""");

    private static async Task PutAsync(HttpClient client, MyOrganizationDto team, long baseVersion, string json)
    {
        var response = await client.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(baseVersion, TeamDocs.Complete(json)), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<List<WorkspaceSnapshotDto>> SnapshotsAsync(HttpClient client, MyOrganizationDto team) =>
        (await client.GetFromJsonAsync<List<WorkspaceSnapshotDto>>($"{Url(team)}/snapshots", Json))!;

    private static Task<HttpResponseMessage> RestoreAsync(HttpClient client, MyOrganizationDto team, Guid snapshotId, long baseVersion) =>
        client.PostAsJsonAsync($"{Url(team)}/snapshots/{snapshotId}/restore", new RestoreWorkspaceRequest(baseVersion), Json);

    private HttpClient NewClient() => Client(factory);

    private static HttpClient Client(WebApplicationFactory<Program> app) =>
        app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<(HttpClient Client, Guid UserId)> JoinAsync(HttpClient owner, MyOrganizationDto team, OrgRole role, string name)
    {
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, role), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var client = NewClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, name, $"u{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        var auth = (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, auth.User.Id);
    }

    private static async Task<(HttpClient Client, MyOrganizationDto Team)> SignUpTeamAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, "קבוצה", "בעלים", Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!));
    }
}
