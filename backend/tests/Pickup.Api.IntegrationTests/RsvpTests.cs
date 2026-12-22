using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;

namespace Pickup.Api.IntegrationTests;

public sealed class RsvpTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;
    private static readonly DateOnly Tomorrow = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

    [Fact]
    public async Task OnlyTeamManagersAndUpCreateSessionLinks()
    {
        var (owner, team) = await SignUpTeamAsync();
        var player = await JoinAsPlayerAsync(owner, team);
        var url = $"/api/v1/organizations/{team.Id}/nights/n1/rsvp-link";
        Assert.Equal(HttpStatusCode.Forbidden, (await player.PostAsJsonAsync(url, new CreateRsvpLinkRequest("כדורסל יום שלישי", Tomorrow, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await NewClient().PostAsJsonAsync(url, new CreateRsvpLinkRequest("x", Tomorrow, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(url, new CreateRsvpLinkRequest(" ", Tomorrow, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(url, new CreateRsvpLinkRequest("x", Tomorrow.AddDays(-10), null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync(url, new CreateRsvpLinkRequest("x", Tomorrow, "אולם"), Json)).StatusCode);
    }

    [Fact]
    public async Task ANewPersonMakesAProfileJoinsAsAPlayerAndAnswers()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateLinkAsync(owner, team, "n1");

        // Anyone with the link sees what it is for and how many are coming, never who.
        var anon = await NewClient().GetFromJsonAsync<RsvpPreviewDto>($"/api/v1/rsvp?token={token}", Json);
        Assert.Equal("כדורסל יום שלישי", anon!.Title);
        Assert.Equal(team.Name, anon.TeamName);
        Assert.False(anon.Member);
        Assert.Null(anon.OrganizationId);

        var guest = NewClient();
        var reg = await guest.PostAsJsonAsync("/api/v1/auth/rsvp/register", new RsvpRegisterRequest(token, "דני", $"dani{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Created, reg.StatusCode);
        guest.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!.AccessToken);
        var joined = Assert.Single((await guest.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!);
        Assert.Equal(OrgRole.Player, joined.Role);

        var answered = await guest.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json);
        Assert.Equal(HttpStatusCode.OK, answered.StatusCode);
        var after = (await answered.Content.ReadFromJsonAsync<RsvpPreviewDto>(Json))!;
        Assert.Equal(1, after.Going);
        Assert.Equal(RsvpStatus.Going, after.MyStatus);
        Assert.Equal(team.Id, after.OrganizationId);

        // Changing the answer replaces it rather than adding a second one.
        await guest.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Maybe), Json);
        var board = (await owner.GetFromJsonAsync<RsvpBoardDto>($"/api/v1/organizations/{team.Id}/nights/n1/rsvps", Json))!;
        var answer = Assert.Single(board.Responses);
        Assert.Equal("דני", answer.DisplayName);
        Assert.Equal(RsvpStatus.Maybe, answer.Status);
        Assert.Equal(1, board.Link!.JoinCount);
        Assert.True(board.Link.Active);

        // An outsider cannot read the board.
        var (outsider, _) = await factory.SignUpAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await outsider.GetAsync($"/api/v1/organizations/{team.Id}/nights/n1/rsvps")).StatusCode);
    }

    [Fact]
    public async Task AnExistingMemberJustAnswersWithoutJoiningAgain()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateLinkAsync(owner, team, "n2");
        var res = await owner.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json);
        res.EnsureSuccessStatusCode();
        var board = (await owner.GetFromJsonAsync<RsvpBoardDto>($"/api/v1/organizations/{team.Id}/nights/n2/rsvps", Json))!;
        Assert.Equal(0, board.Link!.JoinCount);
        Assert.Equal(OrgRole.Owner, Assert.Single((await owner.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!).Role);
    }

    [Fact]
    public async Task ANewLinkOrARevokeStopsTheOldOne()
    {
        var (owner, team) = await SignUpTeamAsync();
        var first = await CreateLinkAsync(owner, team, "n3");
        var second = await CreateLinkAsync(owner, team, "n3");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await NewClient().GetAsync($"/api/v1/rsvp?token={first}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await NewClient().GetAsync($"/api/v1/rsvp?token={second}")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/nights/n3/rsvp-link")).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await NewClient().GetAsync($"/api/v1/rsvp?token={second}")).StatusCode);
        var reg = await NewClient().PostAsJsonAsync("/api/v1/auth/rsvp/register", new RsvpRegisterRequest(second, "דני", $"dani{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reg.StatusCode);
        Assert.False((await owner.GetFromJsonAsync<RsvpBoardDto>($"/api/v1/organizations/{team.Id}/nights/n3/rsvps", Json))!.Link!.Active);
    }

    private static async Task<string> CreateLinkAsync(HttpClient owner, MyOrganizationDto team, string nightRef)
    {
        var res = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/nights/{nightRef}/rsvp-link", new CreateRsvpLinkRequest("כדורסל יום שלישי", Tomorrow, null), Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<RsvpLinkCreatedDto>(Json))!.Token;
    }

    private async Task<HttpClient> JoinAsPlayerAsync(HttpClient owner, MyOrganizationDto team)
    {
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var player = NewClient();
        var reg = await player.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link.Token, "דני", $"dani{Guid.NewGuid():N}"[..14], Password, Consent: TestConsent.Adult), Json);
        player.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!.AccessToken);
        return player;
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
