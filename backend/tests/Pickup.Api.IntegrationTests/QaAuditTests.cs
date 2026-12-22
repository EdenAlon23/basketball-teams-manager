using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;

namespace Pickup.Api.IntegrationTests;

/// <summary>Edge cases found by the QA audit of 2026-12-19; each test keeps one of them from coming back.</summary>
public sealed class QaAuditTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;
    private static readonly DateOnly Tomorrow = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

    /// <summary>A clock the test moves forward, standing in for a phone locked for a while.</summary>
    private sealed class ShiftedTime : TimeProvider
    {
        public TimeSpan Offset { get; set; }

        public override DateTimeOffset GetUtcNow() => System.GetUtcNow() + Offset;
    }

    [Fact]
    public async Task ALostRefreshAnswerDoesNotSignAnyoneOutEvenMinutesLater()
    {
        var time = new ShiftedTime();
        using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(time)));
        var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), HandleCookies = false });
        var username = $"team{Guid.NewGuid():N}"[..20];
        var phoneA = CookieOf(await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(username, Password, Consent: TestConsent.Adult), Json));
        var phoneB = CookieOf(await client.PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(username, Password), Json));

        // Phone A refreshes, but the answer never arrives (the host was waking up); the phone is locked for 10 minutes.
        Assert.Equal(HttpStatusCode.OK, (await Refresh(client, phoneA)).StatusCode);
        time.Offset = TimeSpan.FromMinutes(10);
        var again = await Refresh(client, phoneA);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        var phoneANow = CookieOf(again);
        Assert.Equal(HttpStatusCode.OK, (await Refresh(client, phoneANow)).StatusCode);

        // A copy of A's first token, used after its chain moved on twice: that chain ends, phone B is untouched.
        time.Offset = TimeSpan.FromMinutes(20);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(client, phoneA)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Refresh(client, phoneB)).StatusCode);

        // A copied old token whose successor sits unused is not a key for days: past the window it is refused.
        var copied = CookieOf(await client.PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(username, Password), Json));
        Assert.Equal(HttpStatusCode.OK, (await Refresh(client, copied)).StatusCode);
        time.Offset += TimeSpan.FromMinutes(16);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Refresh(client, copied)).StatusCode);
    }

    [Fact]
    public async Task OnlyCoachesSetAPlayersLevelAndOnlyManagersRemoveOthersPlayers()
    {
        var (owner, team) = await SignUpTeamAsync();
        var url = $"/api/v1/organizations/{team.Id}/workspace";
        var doc = """{"players":[{"id":"p1","name":"A","skill":5},{"id":"p2","name":"B","skill":5}],"photos":{},"games":[]}""";
        await SaveAsync(owner, url, 0, doc, HttpStatusCode.OK);
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        var (coach, _) = await JoinAsync(owner, team, OrgRole.Coach, "מאמן");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();

        // The owner edits their details but cannot rate themselves; a coach rates any player, owned or not.
        await SaveAsync(a, url, 1, doc.Replace("\"name\":\"A\",\"skill\":5", "\"name\":\"A\",\"skill\":10", StringComparison.Ordinal), HttpStatusCode.Forbidden);
        await SaveAsync(a, url, 1, doc.Replace("\"name\":\"A\"", "\"name\":\"AA\"", StringComparison.Ordinal), HttpStatusCode.OK);
        var renamed = doc.Replace("\"name\":\"A\"", "\"name\":\"AA\"", StringComparison.Ordinal);
        await SaveAsync(coach, url, 2, renamed.Replace("\"name\":\"AA\",\"skill\":5", "\"name\":\"AA\",\"skill\":7", StringComparison.Ordinal), HttpStatusCode.OK);
        var rated = renamed.Replace("\"name\":\"AA\",\"skill\":5", "\"name\":\"AA\",\"skill\":7", StringComparison.Ordinal);

        // A, whose own player is approved, may not delete someone else's player, even one nobody owns.
        var withoutB = rated.Replace(",{\"id\":\"p2\",\"name\":\"B\",\"skill\":5}", string.Empty, StringComparison.Ordinal);
        await SaveAsync(a, url, 3, withoutB, HttpStatusCode.Forbidden);
        await SaveAsync(owner, url, 3, withoutB, HttpStatusCode.OK);
    }

    [Fact]
    public async Task AMemberRemovedByAManagerComesBackOnlyThroughAnInvitation()
    {
        var (owner, team) = await SignUpTeamAsync();
        var (player, playerId) = await JoinAsync(owner, team, OrgRole.Player, "דני");
        var token = await CreateLinkAsync(owner, team, "n1");
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{team.Id}/members/{playerId}")).StatusCode);

        Assert.Equal(HttpStatusCode.Forbidden, (await player.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json)).StatusCode);
        var invite = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        (await player.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(invite.Token), Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.OK, (await player.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json)).StatusCode);
    }

    [Fact]
    public async Task AMovedSessionKeepsItsLinkAndFarFutureDatesAreRefused()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateLinkAsync(owner, team, "n1");
        var url = $"/api/v1/organizations/{team.Id}/nights/n1/rsvp-link";
        var moved = Tomorrow.AddDays(7);
        var updated = await owner.PutAsJsonAsync(url, new UpdateRsvpLinkRequest("נדחה לשבוע הבא", moved, "אולם ב"), Json);
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        Assert.Equal(moved.AddDays(2), DateOnly.FromDateTime((await updated.Content.ReadFromJsonAsync<RsvpLinkDto>(Json))!.ExpiresAt.UtcDateTime));
        var preview = (await NewClient().GetFromJsonAsync<RsvpPreviewDto>($"/api/v1/rsvp?token={token}", Json))!;
        Assert.Equal(moved, preview.Date);
        Assert.Equal("נדחה לשבוע הבא", preview.Title);

        Assert.Equal(HttpStatusCode.NotFound, (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/nights/n2/rsvp-link", new UpdateRsvpLinkRequest("x", Tomorrow, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new UpdateRsvpLinkRequest("x", DateOnly.MaxValue, null), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(url, new CreateRsvpLinkRequest("x", new DateOnly(9999, 12, 31), null), Json)).StatusCode);
    }

    [Fact]
    public async Task ADoubleTapOnTheFirstAnswerIsNeverAServerError()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateLinkAsync(owner, team, "n1");
        for (var round = 0; round < 5; round++)
        {
            var (guest, _) = await JoinAsync(owner, team, OrgRole.Player, $"g{round}");
            var taps = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => guest.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json)));
            Assert.All(taps, t => Assert.True(t.StatusCode is HttpStatusCode.OK or HttpStatusCode.Conflict, $"got {(int)t.StatusCode}"));
            Assert.Contains(taps, t => t.StatusCode == HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task APlayerListedTwiceCannotSlipAnEditPastItsOwner()
    {
        // QA 2026-12-20: the owner check compared one copy of a duplicated id; the app shows the other.
        var (owner, team) = await SignUpTeamAsync();
        var url = $"/api/v1/organizations/{team.Id}/workspace";
        var doc = """{"players":[{"id":"p1","name":"A","skill":5}],"photos":{},"games":[]}""";
        await SaveAsync(owner, url, 0, doc, HttpStatusCode.OK);
        var (a, aId) = await JoinAsync(owner, team, OrgRole.Player, "אבי");
        var (other, _) = await JoinAsync(owner, team, OrgRole.Player, "בני");
        (await a.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();
        (await owner.PostAsync($"/api/v1/organizations/{team.Id}/player-links/{aId}/approve", null)).EnsureSuccessStatusCode();

        var twice = """{"players":[{"id":"p1","name":"HACKED","skill":5},{"id":"p1","name":"A","skill":5}],"photos":{},"games":[]}""";
        await SaveAsync(other, url, 1, twice, HttpStatusCode.BadRequest);
        await SaveAsync(owner, url, 1, twice, HttpStatusCode.BadRequest);
        await SaveAsync(other, url, 1, doc.Replace("\"name\":\"A\"", "\"name\":\"HACKED\"", StringComparison.Ordinal), HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData("""{"players":{"p1":{"name":"A"}}}""")]
    [InlineData("""{"players":[1,2]}""")]
    [InlineData("""{"games":[{"name":"no id"}]}""")]
    [InlineData("""{"nights":[{"id":""}]}""")]
    [InlineData("""{"teams":[{"id":"t"},{"id":"t"}]}""")]
    [InlineData("""{"leagues":"x"}""")]
    [InlineData("""{"photos":[]}""")]
    public async Task TeamDataThatWouldStopEveryPhoneIsRefused(string json)
    {
        // Every phone of the team loads this document: a malformed list must never be stored.
        var (owner, team) = await SignUpTeamAsync();
        await SaveAsync(owner, $"/api/v1/organizations/{team.Id}/workspace", 0, json, HttpStatusCode.BadRequest);
    }

    private static async Task SaveAsync(HttpClient client, string url, int baseVersion, string json, HttpStatusCode expected) =>
        Assert.Equal(expected, (await client.PutAsJsonAsync(url, new SaveWorkspaceRequest(baseVersion, TeamDocs.Complete(json)), Json)).StatusCode);

    private static string CookieOf(HttpResponseMessage response) =>
        response.Headers.GetValues("Set-Cookie").Single().Split(';')[0];

    private static Task<HttpResponseMessage> Refresh(HttpClient client, string cookie)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/refresh");
        request.Headers.Add("Cookie", cookie);
        return client.SendAsync(request);
    }

    private static async Task<string> CreateLinkAsync(HttpClient owner, MyOrganizationDto team, string nightRef)
    {
        var res = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/nights/{nightRef}/rsvp-link", new CreateRsvpLinkRequest("כדורסל יום שלישי", Tomorrow, null), Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<RsvpLinkCreatedDto>(Json))!.Token;
    }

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
