using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>Edge cases found by the QA audit of 2026-12-27; each test keeps one of them from coming back.</summary>
public sealed class QaAudit20261227Tests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    // ---- rate limits: a whole hall shares one address ----

    [Fact]
    public async Task EveryMemberOfAHallGetsTheirOwnRequestBudget()
    {
        // Phones on one Wi-Fi share an address. One phone that used up its minute must not block the next one.
        using var app = WithLimits(global: 100, user: 12, auth: 1000, link: 1000);
        var (first, team) = await SignUpTeamAsync(Client(app));
        var (second, secondTeam) = await SignUpTeamAsync(Client(app));

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 14; i++)
        {
            statuses.Add((await first.GetAsync(Url(team))).StatusCode);
        }

        Assert.Contains(HttpStatusCode.TooManyRequests, statuses);
        Assert.Equal(HttpStatusCode.OK, (await second.GetAsync(Url(secondTeam))).StatusCode);
    }

    [Fact]
    public async Task OpeningALinkOrStayingSignedInDoesNotSpendTheSignInBudget()
    {
        // Fifteen people open the WhatsApp link together, on the hall's Wi-Fi: every one of them sees the session.
        using var app = WithLimits(global: 1000, user: 1000, auth: 10, link: 60);
        var client = Client(app);
        for (var i = 0; i < 15; i++)
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.GetAsync("/api/v1/rsvp?token=unknown")).StatusCode);
            Assert.NotEqual(HttpStatusCode.TooManyRequests, (await client.GetAsync("/api/v1/organizations/invitations/preview?token=unknown")).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/api/v1/auth/refresh", null)).StatusCode);
        }

        // Guessing passwords is still slowed down.
        var attempts = new List<HttpStatusCode>();
        for (var i = 0; i < 12; i++)
        {
            attempts.Add((await client.PostAsJsonAsync("/api/v1/auth/team/login", new TeamLoginRequest($"nobody{i}", Password), Json)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, attempts[^1]);
    }

    [Fact]
    public async Task TheHealthCheckIsNeverRateLimited()
    {
        // The app asks it before every session refresh; a 429 there looks like a server that is down.
        using var app = WithLimits(global: 3, user: 1000, auth: 1000, link: 1000);
        var client = Client(app);
        for (var i = 0; i < 6; i++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/health")).StatusCode);
        }
    }

    // ---- what one save costs ----

    [Fact]
    public async Task ASaveNeverLoadsTheContentOfTheEarlierCopiesOrThePhotos()
    {
        // The app saves every few seconds during a game; ten copies of up to 4 MB each must stay in the database.
        using var sql = new SqlLog();
        using var app = factory.WithWebHostBuilder(b => b.ConfigureLogging(l =>
            l.AddProvider(sql).AddFilter<SqlLog>("Microsoft.EntityFrameworkCore.Database.Command", LogLevel.Information)));
        var (owner, team) = await SignUpTeamAsync(Client(app));
        await PutAsync(owner, team, 0, "{}");
        await PutAsync(owner, team, 1, "{}");
        sql.Commands.Clear();

        var saved = await PutAsync(owner, team, 2, "{}");

        Assert.Contains(sql.Commands, c => c.Contains("UPDATE team_workspaces", StringComparison.OrdinalIgnoreCase));
        var reads = sql.Commands.Where(c => c.Contains("SELECT", StringComparison.Ordinal)).ToList();
        Assert.DoesNotContain(reads, c => c.Contains("snapshots", StringComparison.OrdinalIgnoreCase) && c.Contains("data", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(reads, c => c.Contains("photos", StringComparison.OrdinalIgnoreCase));
        // The phone just sent this document; sending it back doubles the traffic for nothing.
        Assert.Equal(3, saved.Version);
        Assert.Null(saved.Data);
    }

    [Fact]
    public async Task APhoneThatIsUpToDateGetsOnlyTheVersion()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        await PutAsync(owner, team, 0, """{"players":[{"id":"p1"}]}""");

        var same = (await owner.GetFromJsonAsync<WorkspaceDto>($"{Url(team)}?since=1", Json))!;
        Assert.Equal(1, same.Version);
        Assert.Null(same.Data);

        var older = (await owner.GetFromJsonAsync<WorkspaceDto>($"{Url(team)}?since=0", Json))!;
        Assert.NotNull(older.Data);
        Assert.NotNull((await owner.GetFromJsonAsync<WorkspaceDto>(Url(team), Json))!.Data);

        // The shortcut is still for members only.
        var (stranger, _) = await SignUpTeamAsync(NewClient());
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"{Url(team)}?since=1")).StatusCode);
    }

    [Fact]
    public async Task OneMemberCannotFillTheTeamWithPhotos()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        // Photos of saved players: those of nobody would give way to a new one.
        var players = string.Join(",", Enumerable.Range(0, TeamPlayerPhoto.MaxPerTeam).Select(i => $$"""{"id":"p{{i}}"}"""));
        await PutAsync(owner, team, 0, $$"""{"players":[{{players}}]}""");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            db.TeamPlayerPhotos.AddRange(Enumerable.Range(0, TeamPlayerPhoto.MaxPerTeam).Select(i =>
                new TeamPlayerPhoto { OrganizationId = team.Id, PlayerRef = $"p{i}", DataUrl = "data:image/jpeg;base64,x", UpdatedAt = DateTimeOffset.UtcNow }));
            await db.SaveChangesAsync();
        }

        Assert.Equal(HttpStatusCode.BadRequest, (await SetPhotoAsync(owner, team, "one-too-many")).StatusCode);
        // Changing a photo that is already there still works.
        Assert.Equal(HttpStatusCode.NoContent, (await SetPhotoAsync(owner, team, "p0")).StatusCode);
    }

    // ---- deleting an account ----

    [Fact]
    public async Task ADeletedPersonsNameLeavesTheSaveHistory()
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var (member, memberId) = await JoinAsync(owner, team, "דני הנמחק");
        await PutAsync(member, team, 0, "{}");
        await PutAsync(member, team, 1, "{}");
        Assert.Equal("דני הנמחק", Assert.Single(await SnapshotsAsync(owner, team)).SavedByName);

        var deleted = await member.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);

        Assert.Equal(string.Empty, Assert.Single(await SnapshotsAsync(owner, team)).SavedByName);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        var workspace = await db.TeamWorkspaces.AsNoTracking().SingleAsync(w => w.OrganizationId == team.Id);
        Assert.Equal(string.Empty, workspace.UpdatedByName);
        Assert.NotEqual(memberId, workspace.UpdatedByUserId);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DeletingAnAccountKeepsTheSavesOfAnotherMemberWithTheSameName(bool copyFromBeforeTheIdWasKept)
    {
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var (stays, _) = await JoinAsync(owner, team, "יוסי כהן");
        var (leaves, _) = await JoinAsync(owner, team, "יוסי כהן");
        await PutAsync(stays, team, 0, "{}");
        await PutAsync(stays, team, 1, "{}");
        if (copyFromBeforeTheIdWasKept)
        {
            await using var scope = factory.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<PickupDbContext>().TeamWorkspaceSnapshots
                .Where(s => s.OrganizationId == team.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.SavedByUserId, (Guid?)null));
        }

        var deleted = await leaves.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);

        Assert.Equal("יוסי כהן", Assert.Single(await SnapshotsAsync(owner, team)).SavedByName);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ANamesakeCannotEraseTheNameOfAnAuthorWhoLeft(bool namesakeJoinedFirst)
    {
        // The author has left the team since, so nobody else in it has the name.
        var (owner, team) = await SignUpTeamAsync(NewClient());
        var namesake = namesakeJoinedFirst ? (await JoinAsync(owner, team, "נועם לוי")).Client : null;
        var (author, authorId) = await JoinAsync(owner, team, "נועם לוי");
        await PutAsync(author, team, 0, "{}");
        await PutAsync(author, team, 1, "{}");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
            await db.TeamWorkspaceSnapshots.Where(s => s.OrganizationId == team.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.SavedByUserId, (Guid?)null));
            await db.Memberships.Where(m => m.UserId == authorId && m.OrganizationId == team.Id).ExecuteDeleteAsync();
        }

        namesake ??= (await JoinAsync(owner, team, "נועם לוי")).Client;
        (await namesake.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).EnsureSuccessStatusCode();

        Assert.Equal("נועם לוי", Assert.Single(await SnapshotsAsync(owner, team)).SavedByName);
    }

    [Fact]
    public async Task CopiesFromBeforeTheIdWasKeptLoseTheirNamesInTheMigration()
    {
        // A database of its own: the schema goes back and forth.
        await using var own = new PickupApiFactory();
        try
        {
            var (owner, team) = await SignUpTeamAsync(Client(own));
            await PutAsync(owner, team, 0, "{}");
            await PutAsync(owner, team, 1, "{}");
            Assert.NotEqual(string.Empty, Assert.Single(await SnapshotsAsync(owner, team)).SavedByName);

            await using (var scope = own.Services.CreateAsyncScope())
            {
                var migrator = scope.ServiceProvider.GetRequiredService<PickupDbContext>().GetService<IMigrator>();
                await migrator.MigrateAsync("PrivacyConsentAndAccountDeletion");
                await migrator.MigrateAsync();
            }

            var copy = Assert.Single(await SnapshotsAsync(owner, team));
            Assert.Equal(string.Empty, copy.SavedByName);
            Assert.Equal(1, copy.Version);

            // The last editor is known, so that name stays.
            await using var after = own.Services.CreateAsyncScope();
            Assert.Equal("בעלים", (await after.ServiceProvider.GetRequiredService<PickupDbContext>().TeamWorkspaces.SingleAsync(w => w.OrganizationId == team.Id)).UpdatedByName);
        }
        finally
        {
            await ((IAsyncLifetime)own).DisposeAsync();
        }
    }

    /// <summary>Collects the SQL the API runs.</summary>
    private sealed class SqlLog : ILoggerProvider, ILogger
    {
        public ConcurrentQueue<string> Commands { get; } = new();

        public ILogger CreateLogger(string categoryName) => this;

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (eventId.Name?.EndsWith("CommandExecuted", StringComparison.Ordinal) == true)
            {
                Commands.Enqueue(formatter(state, exception));
            }
        }

        public void Dispose()
        {
        }
    }

    private WebApplicationFactory<Program> WithLimits(int global, int user, int auth, int link) => factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("RateLimiting:GlobalPermitPerMinute", $"{global}");
        b.UseSetting("RateLimiting:UserPermitPerMinute", $"{user}");
        b.UseSetting("RateLimiting:AuthPermitPerMinute", $"{auth}");
        b.UseSetting("RateLimiting:LinkPermitPerMinute", $"{link}");
    });

    private static string Url(MyOrganizationDto team) => $"/api/v1/organizations/{team.Id}/workspace";

    private static async Task<WorkspaceDto> PutAsync(HttpClient client, MyOrganizationDto team, long baseVersion, string json)
    {
        var response = await client.PutAsJsonAsync(Url(team), new SaveWorkspaceRequest(baseVersion, WithoutPhotos(json)), Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<WorkspaceDto>(Json))!;
    }

    /// <summary>What today's app sends: the full document, photos left out.</summary>
    private static JsonElement WithoutPhotos(string json)
    {
        var node = System.Text.Json.Nodes.JsonNode.Parse(TeamDocs.Complete(json).GetRawText())!.AsObject();
        node.Remove("photos");
        return JsonElement.Parse(node.ToJsonString());
    }

    private static Task<HttpResponseMessage> SetPhotoAsync(HttpClient client, MyOrganizationDto team, string playerRef) =>
        client.PutAsJsonAsync($"/api/v1/organizations/{team.Id}/photos/{playerRef}", new SetPlayerPhotoRequest("data:image/jpeg;base64,new"), Json);

    private static async Task<List<WorkspaceSnapshotDto>> SnapshotsAsync(HttpClient client, MyOrganizationDto team) =>
        (await client.GetFromJsonAsync<List<WorkspaceSnapshotDto>>($"{Url(team)}/snapshots", Json))!;

    private HttpClient NewClient() => Client(factory);

    private static HttpClient Client(WebApplicationFactory<Program> app) =>
        app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private async Task<(HttpClient Client, Guid UserId)> JoinAsync(HttpClient owner, MyOrganizationDto team, string name)
    {
        var link = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{team.Id}/invitations", new CreateInvitationRequest(null, OrgRole.Player), Json))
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
