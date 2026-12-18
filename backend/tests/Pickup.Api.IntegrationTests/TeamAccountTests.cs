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
        var created = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(name, Password), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var auth = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Null(auth.User.Email);
        Assert.Equal(name, auth.User.FullName);

        var again = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"  {name} ", Password), Json);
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
        var response = await NewClient().PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(name, Password), Json);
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

        var data = JsonDocument.Parse("""{"players":[{"id":"p1","name":"רוי"}],"nights":[]}""").RootElement;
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

        var notObject = await client.PutAsJsonAsync(url, new SaveWorkspaceRequest(1, JsonDocument.Parse("[1,2]").RootElement), Json);
        Assert.Equal(HttpStatusCode.BadRequest, notObject.StatusCode);
    }

    [Fact]
    public async Task OtherTeamsCannotReadOrWriteATeamsData()
    {
        var (first, firstTeam) = await SignUpTeamAsync();
        var (second, secondTeam) = await SignUpTeamAsync();
        var url = $"/api/v1/organizations/{firstTeam.Id}/workspace";
        var data = JsonDocument.Parse("""{"secret":"first team"}""").RootElement;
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

            // A player sees the team's data but cannot change it.
            var url = $"/api/v1/organizations/{team.Id}/workspace";
            Assert.Equal(HttpStatusCode.OK, (await member.GetAsync(url)).StatusCode);
            var data = JsonDocument.Parse("""{"x":1}""").RootElement;
            Assert.Equal(HttpStatusCode.Forbidden, (await member.PutAsJsonAsync(url, new SaveWorkspaceRequest(0, data), Json)).StatusCode);
        }

        var ownerLink = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Owner), Json);
        Assert.Equal(HttpStatusCode.BadRequest, ownerLink.StatusCode);
        var bogus = await NewClient().GetAsync("/api/v1/organizations/invitations/preview?token=nope");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, bogus.StatusCode);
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
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var teams = (await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!;
        return (client, Assert.Single(teams));
    }
}
