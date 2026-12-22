using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;

using Pickup.Core.Dtos;
using Pickup.Core.Enums;

namespace Pickup.Api.IntegrationTests;

public sealed class TeamAccountTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task HebrewTeamNameRegistersAndSignsInCaseInsensitively()
    {
        var name = $"שלישיסל{Random.Shared.Next(100000)}";
        var client = NewClient();
        var created = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(name, Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var auth = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Null(auth.User.Email);
        Assert.Equal(name, auth.User.FullName);

        var again = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"  {name} ", Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);

        var login = await NewClient().PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(name, Password), Json);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var wrong = await NewClient().PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(name, "not-the-password"), Json);
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
    }

    [Theory]
    [InlineData("ab")]
    [InlineData("<script>")]
    [InlineData("a  b")]
    public async Task InvalidTeamNamesAreRejected(string name)
    {
        var response = await NewClient().PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(name, Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task WorkspaceSavesWithVersionsAndRefusesStaleWrites()
    {
        var (client, team) = await SignUpTeamAsync();
        var url = $"/api/v1/organizations/{team.Id}/workspace";
        var empty = await client.GetFromJsonAsync<WorkspaceDto>(url, Json);
        Assert.Equal(0, empty!.Version);
        Assert.Null(empty.Data);

        var data = TeamDocs.Complete("""{"players":[{"id":"p1","name":"רוי"}],"nights":[]}""");
        var saved = await client.PutAsJsonAsync(url, new SaveWorkspaceRequest(0, data), Json);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var v1 = (await saved.Content.ReadFromJsonAsync<WorkspaceDto>(Json))!;
        Assert.Equal(1, v1.Version);

        // A second device that still thinks the version is 0 must not overwrite version 1.
        var stale = await client.PutAsJsonAsync(url, new SaveWorkspaceRequest(0, data), Json);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);

        var read = await client.GetFromJsonAsync<WorkspaceDto>(url, Json);
        Assert.Equal(1, read!.Version);
        Assert.Equal("רוי", read.Data!.Value.GetProperty("players")[0].GetProperty("name").GetString());

        var notObject = await client.PutAsJsonAsync(url, new SaveWorkspaceRequest(1, JsonElement.Parse("[1,2]")), Json);
        Assert.Equal(HttpStatusCode.BadRequest, notObject.StatusCode);
    }

    [Fact]
    public async Task OtherTeamsCannotReadOrWriteATeamsData()
    {
        var (first, firstTeam) = await SignUpTeamAsync();
        var (second, secondTeam) = await SignUpTeamAsync();
        var url = $"/api/v1/organizations/{firstTeam.Id}/workspace";
        var data = TeamDocs.Complete("""{"secret":"first team"}""");
        (await first.PutAsJsonAsync(url, new SaveWorkspaceRequest(0, data), Json)).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync(url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await second.PutAsJsonAsync(url, new SaveWorkspaceRequest(1, data), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await NewClient().GetAsync(url)).StatusCode);
        var own = await second.GetFromJsonAsync<WorkspaceDto>($"/api/v1/organizations/{secondTeam.Id}/workspace", Json);
        Assert.Equal(0, own!.Version);
    }

    [Fact]
    public async Task ATeamLinkLetsPeopleJoinWithTheOfferedRole()
    {
        var (owner, team) = await SignUpTeamAsync();
        var created = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var link = (await created.Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;

        var preview = await NewClient().GetFromJsonAsync<InvitationPreviewDto>($"/api/v1/organizations/invitations/preview?token={link.Token}", Json);
        Assert.Equal(team.Name, preview!.OrganizationName);

        // The same link works for several people, each on their own account.
        foreach (var _ in Enumerable.Range(0, 2))
        {
            var (member, _) = await factory.SignUpAsync();
            var joined = await member.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(link.Token), Json);
            joined.EnsureSuccessStatusCode();
            Assert.Equal(OrgRole.Player, (await joined.Content.ReadFromJsonAsync<MyOrganizationDto>(Json))!.Role);

            // A player sees the team's data and can record games in it.
            var url = $"/api/v1/organizations/{team.Id}/workspace";
            var current = (await member.GetFromJsonAsync<WorkspaceDto>(url, Json))!;
            var data = TeamDocs.Complete("""{"x":1}""");
            Assert.Equal(HttpStatusCode.OK, (await member.PutAsJsonAsync(url, new SaveWorkspaceRequest(current.Version, data), Json)).StatusCode);
        }

        var ownerLink = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Owner), Json);
        Assert.Equal(HttpStatusCode.BadRequest, ownerLink.StatusCode);
        var bogus = await NewClient().GetAsync("/api/v1/organizations/invitations/preview?token=nope");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, bogus.StatusCode);
    }

    [Fact]
    public async Task AnInviteLinkCreatesAProfileThatLinksToAPlayerAndSharesOnlyThatPlayer()
    {
        var (owner, team) = await SignUpTeamAsync();
        var data = TeamDocs.Complete("""
            {"players":[{"id":"p1","name":"יוסי"},{"id":"p2","name":"דני"}],
             "photos":{"p1":"data:image/jpeg;base64,a","p2":"data:image/jpeg;base64,b"},
             "nights":[{"id":"n1","attendeeIds":["p1","p2"]}],
             "games":[
               {"id":"g1","status":"final","home":{"teamId":"t1","name":"A","playerIds":["p1"]},"away":{"teamId":"t2","name":"B","playerIds":["p2"]},
                "secondsPlayed":{"p1":60,"p2":60},"onCourt":["p1","p2"],
                "events":[{"side":"home","playerId":"p1","kind":"made2"},{"side":"away","playerId":"p2","kind":"made3"}]},
               {"id":"g2","status":"final","home":{"playerIds":["p2"]},"away":{"playerIds":[]},"events":[]}
             ]}
            """);
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/workspace", new SaveWorkspaceRequest(0, data), Json)).EnsureSuccessStatusCode();
        var created = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json);
        var link = (await created.Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;

        var username = $"yossi{Guid.NewGuid():N}"[..16];
        var guest = NewClient();
        var response = await guest.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, "  יוסי  ", username, Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Equal("יוסי", auth.User.FullName);
        guest.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        Assert.Equal(team.Id, Assert.Single((await guest.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!).Id);

        // Nothing to share until the person says which player is them.
        Assert.Equal(HttpStatusCode.NotFound, (await NewClient().GetAsync($"/api/v1/profiles/{username}")).StatusCode);
        var linked = await guest.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json);
        Assert.Equal("p1", (await linked.Content.ReadFromJsonAsync<MyOrganizationDto>(Json))!.PlayerRef);
        Assert.Equal(HttpStatusCode.BadRequest, (await guest.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("bad id!"), Json)).StatusCode);

        // The claim waits for a team manager: until then the public profile shows nothing.
        Assert.Equal(HttpStatusCode.NotFound, (await NewClient().GetAsync($"/api/v1/profiles/{username}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await guest.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{auth.User.Id}/approve", null)).StatusCode);
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{auth.User.Id}/approve", null)).EnsureSuccessStatusCode();

        // A manager's approval alone publishes nothing: only the person can make their page public.
        Assert.Equal(HttpStatusCode.NotFound, (await NewClient().GetAsync($"/api/v1/profiles/{username}")).StatusCode);
        (await guest.PutAsJsonAsync("/api/v1/account/profile-visibility", new SetProfileVisibilityRequest(true), Json)).EnsureSuccessStatusCode();

        // The public profile holds this player and their games, never the other player.
        var profileJson = await NewClient().GetStringAsync($"/api/v1/profiles/{username.ToUpperInvariant()}");
        Assert.DoesNotContain("p2", profileJson, StringComparison.Ordinal);
        Assert.DoesNotContain("דני", profileJson, StringComparison.Ordinal);
        Assert.DoesNotContain("attendeeIds", profileJson, StringComparison.Ordinal);
        var profile = JsonSerializer.Deserialize<PublicProfileDto>(profileJson, Json)!;
        Assert.Equal("יוסי", profile.DisplayName);
        var shared = Assert.Single(profile.Teams);
        Assert.Equal(team.Name, shared.TeamName);
        var games = shared.Data!.Value.GetProperty("games");
        Assert.Equal(1, games.GetArrayLength());
        Assert.Equal(2, games[0].GetProperty("events").GetArrayLength()); // team totals stay: the score is still 2-3
        var photos = shared.Data!.Value.GetProperty("photos"); // photos live in their own table now; only this player's is shared
        Assert.Equal("data:image/jpeg;base64,a", photos.GetProperty("p1").GetString());
        Assert.False(photos.TryGetProperty("p2", out _));

        // The profile signs in again with its username and password on any device.
        var again = await NewClient().PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(username, Password), Json);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);

        // Taken username, wrong code and missing name are refused.
        Assert.Equal(HttpStatusCode.Conflict, (await NewClient().PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, "אחר", username, Password, Consent: TestConsent.Adult), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await NewClient().PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest("not-a-real-code", "דני", "danny123", Password, Consent: TestConsent.Adult), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await NewClient().PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, " ", "danny124", Password, Consent: TestConsent.Adult), Json)).StatusCode);
    }

    [Fact]
    public async Task AnApprovedPlayerBelongsToThatPersonOnly()
    {
        var (owner, team) = await SignUpTeamAsync();
        var players = """{"players":[{"id":"p1","name":"A"},{"id":"p2","name":"B"}],"photos":{"p1":"data:image/jpeg;base64,a"},"games":[]}""";
        var url = $"/api/v1/organizations/{team.Id}/workspace";
        (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(0, TeamDocs.Complete(players)), Json)).EnsureSuccessStatusCode();
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var (a, aId) = await RegisterAsync(link.Token, "אבי");
        var (b, _) = await RegisterAsync(link.Token, "בני");

        // A player's claim waits, a manager's own does not. A waiting claim blocks nobody (no squatting on
        // someone else's player): the manager approves one, and the other claims on that player are dropped.
        var claim = (await (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).Content.ReadFromJsonAsync<MyOrganizationDto>(Json))!;
        Assert.False(claim.PlayerApproved);
        Assert.Equal(HttpStatusCode.OK, (await b.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).StatusCode);
        var mine = (await (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p2"), Json)).Content.ReadFromJsonAsync<MyOrganizationDto>(Json))!;
        Assert.True(mine.PlayerApproved);
        var links = (await b.GetFromJsonAsync<List<PlayerLinkDto>>($"/api/v1/organizations/{team.Id}/player-links", Json))!;
        Assert.Equal(3, links.Count);

        // While pending, others may still edit p1; once approved, only A may.
        var v = (await b.GetFromJsonAsync<WorkspaceDto>(url, Json))!.Version;
        var renamed = players.Replace("\"name\":\"A\"", "\"name\":\"AA\"", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, (await b.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(renamed)), Json)).StatusCode);
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();
        v++;
        links = (await b.GetFromJsonAsync<List<PlayerLinkDto>>($"/api/v1/organizations/{team.Id}/player-links", Json))!;
        Assert.Equal(2, links.Count);
        Assert.DoesNotContain(links, l => l.PlayerRef == "p1" && l.UserId != aId);
        Assert.Equal(HttpStatusCode.Conflict, (await b.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(players)), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(renamed.Replace("data:image/jpeg;base64,a", "data:image/jpeg;base64,x", StringComparison.Ordinal))), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(players)), Json)).StatusCode);
        v++;

        // Other parts of the data stay open to everyone; removing A's player takes a team manager.
        var withGame = players.Replace("\"games\":[]", "\"games\":[{\"id\":\"g1\"}]", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, (await b.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(withGame)), Json)).StatusCode);
        v++;
        var withoutA = """{"players":[{"id":"p2","name":"B"}],"photos":{},"games":[]}""";
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(withoutA)), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(withoutA)), Json)).StatusCode);
        v++;

        // A member whose own player is approved edits only that one (A may add a player, not change another),
        // but a team manager keeps editing the players nobody owns, own player or not (Eden, 2026-12-20).
        var withNew = withoutA.Replace("[{\"id\":\"p2\",\"name\":\"B\"}]", "[{\"id\":\"p2\",\"name\":\"B\"},{\"id\":\"p3\",\"name\":\"C\"}]", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(withNew)), Json)).StatusCode);
        v++;
        var renamedNew = withNew.Replace("\"name\":\"C\"", "\"name\":\"CC\"", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Forbidden, (await a.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(renamedNew)), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(renamedNew)), Json)).StatusCode);
        v++;
        var renamedOwn = renamedNew.Replace("\"name\":\"B\"", "\"name\":\"BB\"", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(url, new SaveWorkspaceRequest(v, TeamDocs.Complete(renamedOwn)), Json)).StatusCode);

        // A manager can unlink a member, who can then pick again.
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}")).StatusCode);
        Assert.Single((await b.GetFromJsonAsync<List<PlayerLinkDto>>($"/api/v1/organizations/{team.Id}/player-links", Json))!);
    }

    private async Task<(HttpClient Client, Guid UserId)> RegisterAsync(string token, string name)
    {
        var client = NewClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(token, name, $"u{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        var auth = (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, auth.User.Id);
    }

    [Fact]
    public async Task AManagerProfileOpensANamedTeam()
    {
        var client = NewClient();
        var username = $"eden{Guid.NewGuid():N}"[..14];
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(username, Password, "שלישיסל בדיקה", "עדן", Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Equal("עדן", auth.User.FullName);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var team = Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!);
        Assert.Equal("שלישיסל בדיקה", team.Name);
        Assert.Equal(OrgRole.Owner, team.Role);
        Assert.Equal(HttpStatusCode.BadRequest, (await NewClient().PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest("other" + username, Password, "x", "עדן", Consent: TestConsent.Adult), Json)).StatusCode);
    }

    [Fact]
    public async Task OnlyOnePersonRecordsAGameAtATime()
    {
        var (owner, team) = await SignUpTeamAsync();
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var player = NewClient();
        var reg = await player.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, "דני", $"dani{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        player.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!.AccessToken);
        var url = $"/api/v1/organizations/{team.Id}/recorders";

        // The player takes the game; a heartbeat keeps it.
        var mine = await player.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(), Json);
        Assert.Equal(HttpStatusCode.OK, mine.StatusCode);
        Assert.Equal("דני", (await mine.Content.ReadFromJsonAsync<GameRecorderDto>(Json))!.DisplayName);
        Assert.Equal(HttpStatusCode.OK, (await player.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(), Json)).StatusCode);

        // Someone else is told who records it, and sees it in the list.
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(), Json)).StatusCode);
        var list = (await owner.GetFromJsonAsync<List<GameRecorderDto>>(url, Json))!;
        Assert.True(Assert.Single(list).Active);

        // The manager can take over; then the player cannot take it back without force (and has no right to force).
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(Force: true), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await player.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await player.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(Force: true), Json)).StatusCode);

        // Releasing frees it for anyone; a strange game id is refused.
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"{url}/game-1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await player.PostAsJsonAsync($"{url}/game-1", new ClaimRecorderRequest(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await player.PostAsJsonAsync($"{url}/bad%20id", new ClaimRecorderRequest(), Json)).StatusCode);
    }

    [Fact]
    public async Task ASignedInPersonCanCreateMoreTeamsAndSwitchBetweenThem()
    {
        var (client, first) = await SignUpTeamAsync();
        var created = await client.PostAsJsonAsync("/api/v1/organizations", new CreateOrganizationRequest("ליגת שישי"), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var mine = await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json);
        Assert.Equal(2, mine!.Count);
        Assert.Contains(mine, o => o.Id == first.Id && o.Role == OrgRole.Owner);
        Assert.Contains(mine, o => o.Name == "ליגת שישי" && o.Slug.StartsWith("team-", StringComparison.Ordinal));
    }

    private HttpClient NewClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    /// <summary>A new team account and the team that comes with it.</summary>
    private async Task<(HttpClient Client, MyOrganizationDto Team)> SignUpTeamAsync()
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var teams = (await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!;
        return (client, Assert.Single(teams));
    }
}
