using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>Findings of the second QA pass of 2026-12-27: many people doing the same thing at the same moment.</summary>
public sealed class QaAudit20261227SecondTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private const int Crowd = 12;
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;
    private static readonly DateOnly Tomorrow = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

    [Fact]
    public async Task AWholeHallCanRegisterThroughOneSessionLinkAtTheSameMoment()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateRsvpLinkAsync(owner, team, "n1");

        var answers = await Task.WhenAll(Enumerable.Range(0, Crowd).Select(i =>
            NewClient().PostAsJsonAsync("/api/v1/auth/rsvp/register", new RsvpRegisterRequest(token, $"שחקן {i}", NewName(), Password, Consent: TestConsent.Adult), Json)));

        Assert.All(answers, a => Assert.Equal(HttpStatusCode.Created, a.StatusCode));
        var board = (await owner.GetFromJsonAsync<RsvpBoardDto>($"/api/v1/organizations/{team.Id}/nights/n1/rsvps", Json))!;
        Assert.Equal(Crowd, board.Link!.JoinCount);
    }

    [Fact]
    public async Task PeopleOfOtherTeamsCanAnswerOneLinkAtTheSameMoment()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateRsvpLinkAsync(owner, team, "n1");
        var people = await Task.WhenAll(Enumerable.Range(0, Crowd).Select(_ => SignUpTeamAsync()));

        var answers = await Task.WhenAll(people.Select(p => p.Client.PostAsJsonAsync($"/api/v1/rsvp?token={token}", new RespondRsvpRequest(RsvpStatus.Going), Json)));

        Assert.All(answers, a => Assert.Equal(HttpStatusCode.OK, a.StatusCode));
        var board = (await owner.GetFromJsonAsync<RsvpBoardDto>($"/api/v1/organizations/{team.Id}/nights/n1/rsvps", Json))!;
        Assert.Equal(Crowd, board.Link!.JoinCount);
        Assert.Equal(Crowd, board.Responses.Count);
    }

    [Fact]
    public async Task ARushStillStopsAtTheLimitOfTheLinkAndLeavesNoAccountBehind()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await CreateRsvpLinkAsync(owner, team, "n1");
        await WithDbAsync(db => db.NightRsvpLinks.Where(l => l.OrganizationId == team.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(l => l.JoinCount, NightRsvpLink.MaxJoins - 1)));
        var names = Enumerable.Range(0, 4).Select(_ => NewName()).ToList();

        var answers = await Task.WhenAll(names.Select(n =>
            NewClient().PostAsJsonAsync("/api/v1/auth/rsvp/register", new RsvpRegisterRequest(token, "שחקן", n, Password, Consent: TestConsent.Adult), Json)));

        Assert.Single(answers, a => a.StatusCode == HttpStatusCode.Created);
        Assert.Equal(3, answers.Count(a => a.StatusCode == HttpStatusCode.UnprocessableEntity));
        Assert.Equal(1, await WithDbAsync(db => db.Users.CountAsync(u => names.Contains(u.Username!))));
    }

    [Fact]
    public async Task ARegistrationThatCannotJoinTheTeamLeavesTheUsernameFree()
    {
        // An invitation bound to an e-mail can't be used by a profile without one.
        var (owner, team) = await SignUpTeamAsync();
        var personal = await InviteAsync(owner, team, "someone@example.com");
        var open = await InviteAsync(owner, team, null);
        var name = NewName();

        Assert.Equal(HttpStatusCode.Forbidden, (await RegisterWithInviteAsync(personal, name)).StatusCode);

        // The same person tries again with the right link, under the same name.
        Assert.Equal(HttpStatusCode.Created, (await RegisterWithInviteAsync(open, name)).StatusCode);
    }

    [Fact]
    public async Task AMemberWhoTapsTheTeamLinkAgainDoesNotUseItUp()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await InviteAsync(owner, team, null);
        for (var i = 0; i < 3; i++)
        {
            (await owner.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(token), Json)).EnsureSuccessStatusCode();
        }

        Assert.Equal(0, await UsesAsync(team));
        Assert.Equal(HttpStatusCode.Created, (await RegisterWithInviteAsync(token, NewName())).StatusCode);
        Assert.Equal(1, await UsesAsync(team));
    }

    [Fact]
    public async Task OnlyOneOfTwoPeopleGetsAGameWhoseRecorderIsGone()
    {
        var (owner, team) = await SignUpTeamAsync();
        var token = await InviteAsync(owner, team, null);
        var others = new[] { await MemberAsync(token), await MemberAsync(token), await MemberAsync(token) };
        // A race can go right by luck, so it is run for many games.
        for (var i = 0; i < 25; i++)
        {
            var game = $"/api/v1/organizations/{team.Id}/recorders/game-{i}";
            (await owner.PostAsJsonAsync(game, new ClaimRecorderRequest(), Json)).EnsureSuccessStatusCode();
            await WithDbAsync(db => db.GameRecorders.Where(r => r.OrganizationId == team.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.HeartbeatAt, DateTimeOffset.UtcNow.AddMinutes(-5))));

            var claims = await Task.WhenAll(others.Select(o => o.PostAsJsonAsync(game, new ClaimRecorderRequest(), Json)));

            Assert.Single(claims, c => c.StatusCode == HttpStatusCode.OK);
            Assert.Equal(2, claims.Count(c => c.StatusCode == HttpStatusCode.Conflict));
        }
    }

    [Fact]
    public async Task TheHeartbeatsOfOnePersonsTwoTabsNeverFail()
    {
        var (owner, team) = await SignUpTeamAsync();
        var game = $"/api/v1/organizations/{team.Id}/recorders/game";
        for (var i = 0; i < 10; i++)
        {
            var beats = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => owner.PostAsJsonAsync(game, new ClaimRecorderRequest(), Json)));
            Assert.All(beats, b => Assert.Equal(HttpStatusCode.OK, b.StatusCode));
        }
    }

    [Fact]
    public async Task TheModelHasNoChangeWithoutAMigration() =>
        Assert.False(await WithDbAsync(db => Task.FromResult(db.Database.HasPendingModelChanges())));

    private static string NewName() => $"u{Guid.NewGuid():N}"[..14];

    private async Task<T> WithDbAsync<T>(Func<PickupDbContext, Task<T>> work)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await work(scope.ServiceProvider.GetRequiredService<PickupDbContext>());
    }

    private Task<int> UsesAsync(MyOrganizationDto team) =>
        WithDbAsync(db => db.Invitations.Where(i => i.OrganizationId == team.Id).Select(i => i.UseCount).SingleAsync());

    private static async Task<string> CreateRsvpLinkAsync(HttpClient owner, MyOrganizationDto team, string night)
    {
        var res = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/nights/{night}/rsvp-link", new CreateRsvpLinkRequest("כדורסל", Tomorrow, null), Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<RsvpLinkCreatedDto>(Json))!.Token;
    }

    private static async Task<string> InviteAsync(HttpClient owner, MyOrganizationDto team, string? email)
    {
        var res = await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(email, OrgRole.Player), Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!.Token;
    }

    private Task<HttpResponseMessage> RegisterWithInviteAsync(string token, string name) =>
        NewClient().PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(token, "שחקן", name, Password, Consent: TestConsent.Adult), Json);

    private async Task<HttpClient> MemberAsync(string token)
    {
        var auth = (await (await RegisterWithInviteAsync(token, NewName())).Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        var client = NewClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return client;
    }

    private HttpClient NewClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<(HttpClient Client, MyOrganizationDto Team)> SignUpTeamAsync()
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, "קבוצה", "בעלים", Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!));
    }
}
