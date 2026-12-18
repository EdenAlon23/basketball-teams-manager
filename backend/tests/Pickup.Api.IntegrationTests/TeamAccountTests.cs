using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;

using Pickup.Core.Dtos;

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
        var client = await SignUpTeamAsync();
        var empty = await client.GetFromJsonAsync<WorkspaceDto>("/api/v1/workspace", Json);
        Assert.Equal(0, empty!.Version);
        Assert.Null(empty.Data);

        var data = JsonDocument.Parse("""{"players":[{"id":"p1","name":"רוי"}],"nights":[]}""").RootElement;
        var saved = await client.PutAsJsonAsync("/api/v1/workspace", new SaveWorkspaceRequest(0, data), Json);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var v1 = (await saved.Content.ReadFromJsonAsync<WorkspaceDto>(Json))!;
        Assert.Equal(1, v1.Version);

        // A second device that still thinks the version is 0 must not overwrite version 1.
        var stale = await client.PutAsJsonAsync("/api/v1/workspace", new SaveWorkspaceRequest(0, data), Json);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);

        var read = await client.GetFromJsonAsync<WorkspaceDto>("/api/v1/workspace", Json);
        Assert.Equal(1, read!.Version);
        Assert.Equal("רוי", read.Data!.Value.GetProperty("players")[0].GetProperty("name").GetString());

        var notObject = await client.PutAsJsonAsync("/api/v1/workspace", new SaveWorkspaceRequest(1, JsonDocument.Parse("[1,2]").RootElement), Json);
        Assert.Equal(HttpStatusCode.BadRequest, notObject.StatusCode);
    }

    [Fact]
    public async Task EachAccountSeesOnlyItsOwnData()
    {
        var first = await SignUpTeamAsync();
        var second = await SignUpTeamAsync();
        var data = JsonDocument.Parse("""{"secret":"first team"}""").RootElement;
        (await first.PutAsJsonAsync("/api/v1/workspace", new SaveWorkspaceRequest(0, data), Json)).EnsureSuccessStatusCode();

        var other = await second.GetFromJsonAsync<WorkspaceDto>("/api/v1/workspace", Json);
        Assert.Equal(0, other!.Version);
        Assert.Null(other.Data);

        var anonymous = await NewClient().GetAsync("/api/v1/workspace");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
    }

    private HttpClient NewClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<HttpClient> SignUpTeamAsync()
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return client;
    }
}
