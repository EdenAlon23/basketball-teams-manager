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

/// <summary>
/// The privacy rights the app promises: consent at sign-up (with a guardian under 18), a public page only by the
/// player's own choice, a copy of one's data, and deleting the account.
/// </summary>
public sealed class PrivacyTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task ASignUpNeedsTheCurrentPolicyAndAGuardianUnder18()
    {
        string Name() => $"team{Guid.NewGuid():N}"[..20];
        Task<HttpResponseMessage> Register(PrivacyConsent? consent) =>
            NewClient().PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest(Name(), Password, Consent: consent), Json);

        Assert.Equal(HttpStatusCode.BadRequest, (await Register(null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Register(new PrivacyConsent("2020-01-01", true, false))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Register(new PrivacyConsent(PrivacyPolicy.CurrentVersion, IsAdult: false, GuardianConsent: false))).StatusCode);

        var adult = (await (await Register(TestConsent.Adult)).Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Equal(PrivacyPolicy.CurrentVersion, adult.User.PrivacyPolicyVersion);
        Assert.False(adult.User.IsMinor);
        Assert.False(adult.User.ProfileIsPublic);

        var minor = (await (await Register(TestConsent.MinorWithGuardian)).Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.True(minor.User.IsMinor);
    }

    [Fact]
    public async Task AnInviteOrSessionLinkSignUpAlsoNeedsConsent()
    {
        var (owner, team) = await SignUpTeamAsync();
        var link = await InviteAsync(owner, team.Id);
        var noConsent = await NewClient().PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(link, "דני", $"u{Guid.NewGuid():N}"[..14], Password), Json);
        Assert.Equal(HttpStatusCode.BadRequest, noConsent.StatusCode);
        // Refused before anything was made: the team still has just its owner.
        Assert.Single((await owner.GetFromJsonAsync<List<MemberDto>>($"/api/v1/organizations/{team.Id}/members", Json))!);
    }

    [Fact]
    public async Task AMinorCanNeverHaveAPublicPage()
    {
        var (minor, _) = await SignUpTeamAsync(TestConsent.MinorWithGuardian);
        var response = await minor.PutAsJsonAsync("/api/v1/account/profile-visibility", new SetProfileVisibilityRequest(true), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);

        // An adult who goes public and then says they are under 18 is hidden again.
        var (adult, _) = await SignUpTeamAsync();
        var shown = await (await adult.PutAsJsonAsync("/api/v1/account/profile-visibility", new SetProfileVisibilityRequest(true), Json)).Content.ReadFromJsonAsync<UserDto>(Json);
        Assert.True(shown!.ProfileIsPublic);
        var accepted = await (await adult.PutAsJsonAsync("/api/v1/account/consent", TestConsent.MinorWithGuardian, Json)).Content.ReadFromJsonAsync<UserDto>(Json);
        Assert.True(accepted!.IsMinor);
        Assert.False(accepted.ProfileIsPublic);
    }

    [Fact]
    public async Task APublicPageLeavesOutTheTeamsNotesButTheExportKeepsThem()
    {
        var (owner, team) = await SignUpTeamAsync();
        var players = """{"players":[{"id":"p1","name":"יוסי","skill":8,"traits":["אל תתנו לו לזרוק"]},{"id":"p2","name":"דני","skill":3}],"games":[{"id":"g1","status":"live","home":{"playerIds":["p1"]},"away":{"playerIds":["p2"]},"events":[]}]}""";
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/workspace", new SaveWorkspaceRequest(0, TeamDocs.Complete(players)), Json)).EnsureSuccessStatusCode();
        var (player, playerId, username) = await JoinAsPlayerAsync(owner, team.Id, "p1");
        (await player.PutAsJsonAsync("/api/v1/account/profile-visibility", new SetProfileVisibilityRequest(true), Json)).EnsureSuccessStatusCode();

        var profileJson = await NewClient().GetStringAsync($"/api/v1/profiles/{username}");
        Assert.Contains("יוסי", profileJson, StringComparison.Ordinal);
        Assert.DoesNotContain("skill", profileJson, StringComparison.Ordinal);
        Assert.DoesNotContain("traits", profileJson, StringComparison.Ordinal);

        var export = (await player.GetFromJsonAsync<AccountExportDto>("/api/v1/account/export", Json))!;
        Assert.Equal(playerId, export.Account.Id);
        Assert.Equal(username, export.Account.Username);
        var mine = Assert.Single(export.Teams);
        Assert.Equal("p1", mine.PlayerRef);
        var card = mine.PlayerData!.Value.GetProperty("players")[0];
        Assert.Equal(8, card.GetProperty("skill").GetInt32());
        Assert.DoesNotContain("דני", mine.PlayerData!.Value.GetRawText(), StringComparison.Ordinal);
        Assert.Equal(1, mine.PlayerData!.Value.GetProperty("games").GetArrayLength()); // a game still being played is theirs too
        Assert.NotEmpty(export.Sessions);

        // Hiding the page again takes it offline at once.
        (await player.PutAsJsonAsync("/api/v1/account/profile-visibility", new SetProfileVisibilityRequest(false), Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await NewClient().GetAsync($"/api/v1/profiles/{username}")).StatusCode);
    }

    [Fact]
    public async Task DeletingAnAccountErasesItsPhotoAndMembershipButKeepsTheTeam()
    {
        var (owner, team) = await SignUpTeamAsync();
        var players = """{"players":[{"id":"p1","name":"יוסי"}],"games":[]}""";
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/workspace", new SaveWorkspaceRequest(0, TeamDocs.Complete(players)), Json)).EnsureSuccessStatusCode();
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/photos/p1", new SetPlayerPhotoRequest("data:image/jpeg;base64,a"), Json)).EnsureSuccessStatusCode();
        var (player, playerId, username) = await JoinAsPlayerAsync(owner, team.Id, "p1");

        var wrong = await player.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest("not-the-password"), Json);
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await player.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        Assert.False(await db.Users.AnyAsync(u => u.Id == playerId));
        Assert.False(await db.Memberships.AnyAsync(m => m.UserId == playerId));
        Assert.False(await db.RefreshTokens.AnyAsync(t => t.UserId == playerId));
        Assert.False(await db.TeamPlayerPhotos.AnyAsync(p => p.OrganizationId == team.Id && p.PlayerRef == "p1"));
        Assert.True(await db.Organizations.AnyAsync(o => o.Id == team.Id));
        // The invite link the owner made, and the owner, are untouched.
        Assert.True(await db.Invitations.AnyAsync(i => i.OrganizationId == team.Id));

        var login = await NewClient().PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest(username, Password), Json);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
    }

    [Fact]
    public async Task TheOnlyOwnerHandsTheTeamOverFirstUnlessNobodyElseIsInIt()
    {
        var (owner, team) = await SignUpTeamAsync();
        var (player, playerId, _) = await JoinAsPlayerAsync(owner, team.Id, playerRef: null);

        var blocked = await owner.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json);
        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);

        // A team nobody else is in goes with its only member.
        var (alone, aloneTeam) = await SignUpTeamAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await alone.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        Assert.False(await db.Organizations.AnyAsync(o => o.Id == aloneTeam.Id));

        // Once someone else owns the team, the first owner can go.
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/members/{playerId}/role", new ChangeMemberRoleRequest(OrgRole.Owner), Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).StatusCode);
        Assert.True(await db.Organizations.AnyAsync(o => o.Id == team.Id));
        Assert.Single((await player.GetFromJsonAsync<List<MemberDto>>($"/api/v1/organizations/{team.Id}/members", Json))!);
    }

    private HttpClient NewClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<(HttpClient Client, MyOrganizationDto Team)> SignUpTeamAsync(PrivacyConsent? consent = null)
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, Consent: consent ?? TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!));
    }

    private static async Task<string> InviteAsync(HttpClient owner, Guid teamId)
    {
        var created = await owner.PostAsJsonAsync($"/api/v1/organizations/{teamId}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json);
        return (await created.Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!.Token;
    }

    /// <summary>A new player profile from an invite, linked to playerRef and approved by the owner.</summary>
    private async Task<(HttpClient Client, Guid UserId, string Username)> JoinAsPlayerAsync(HttpClient owner, Guid teamId, string? playerRef)
    {
        var token = await InviteAsync(owner, teamId);
        var username = $"u{Guid.NewGuid():N}"[..14];
        var client = NewClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(token, "יוסי", username, Password, TestConsent.Adult), Json);
        reg.EnsureSuccessStatusCode();
        var auth = (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        if (playerRef is not null)
        {
            (await client.PutAsJsonAsync($"/api/v1/organizations/{teamId}/me/player", new SetMyPlayerRequest(playerRef), Json)).EnsureSuccessStatusCode();
            (await owner.PostAsync($"/api/v1/organizations/{teamId}/player-links/{auth.User.Id}/approve", null)).EnsureSuccessStatusCode();
        }

        return (client, auth.User.Id, username);
    }
}

public sealed class PrivacyClaimTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task AnUnconfirmedClaimNeitherExportsNorDeletesThatPlayersData()
    {
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var reg = await client.PostAsJsonAsync("/api/v1/auth/team/register", new TeamRegisterRequest($"team{Guid.NewGuid():N}"[..20], Password, Consent: TestConsent.Adult), Json);
        var ownerAuth = (await reg.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", ownerAuth.AccessToken);
        var team = Assert.Single((await client.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json))!);
        var players = """{"players":[{"id":"p1","name":"יוסי","skill":8}],"games":[]}""";
        (await client.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/workspace", new SaveWorkspaceRequest(0, TeamDocs.Complete(players)), Json)).EnsureSuccessStatusCode();
        (await client.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/photos/p1", new SetPlayerPhotoRequest("data:image/jpeg;base64,a"), Json)).EnsureSuccessStatusCode();
        var invite = (await (await client.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;

        var claimant = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var joined = await claimant.PostAsJsonAsync("/api/v1/auth/invite/register", new InviteRegisterRequest(invite.Token, "מתחזה", $"u{Guid.NewGuid():N}"[..14], Password, TestConsent.Adult), Json);
        claimant.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await joined.Content.ReadFromJsonAsync<AuthResponse>(Json))!.AccessToken);
        (await claimant.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/me/player", new SetMyPlayerRequest("p1"), Json)).EnsureSuccessStatusCode();

        var export = (await claimant.GetFromJsonAsync<AccountExportDto>("/api/v1/account/export", Json))!;
        Assert.Null(Assert.Single(export.Teams).PlayerData);

        Assert.Equal(HttpStatusCode.NoContent, (await claimant.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        Assert.True(await scope.ServiceProvider.GetRequiredService<PickupDbContext>().TeamPlayerPhotos.AnyAsync(p => p.OrganizationId == team.Id && p.PlayerRef == "p1"));
    }
}
