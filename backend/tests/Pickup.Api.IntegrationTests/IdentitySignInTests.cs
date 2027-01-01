using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>Sign-in with Google, Apple and e-mail codes, and linking them to an account.</summary>
public sealed class IdentitySignInTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private const string Password = "a-strong-password-1";
    private const string Auth = "/api/v1/auth";
    private static readonly JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task ANewGooglePersonOpensATeamAndComesBackToTheSameAccount()
    {
        var phone = NewClient();
        var subject = NewSubject();
        var url = await StartAsync(phone, "google");
        var query = QueryHelpers.ParseQuery(new Uri(url).Query);
        Assert.Equal($"{PickupApiFactory.AllowedOrigin}{Auth}/identity/google/callback", query["redirect_uri"]);
        Assert.Equal("S256", query["code_challenge_method"]);

        var landed = await GoogleReturnsAsync(phone, url, subject, new() { ["email"] = "Dani@gmail.com", ["email_verified"] = true, ["name"] = "דני כהן" });
        Assert.Equal("/#/auth/done", landed);
        var challenge = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(factory.IdentityServer.LastExchange["code_verifier"])));
        Assert.Equal(query["code_challenge"].ToString(), challenge);

        var outcome = await CompleteAsync(phone);
        Assert.Equal(SignInStatus.NeedsAccount, outcome.Status);
        Assert.Equal("דני כהן", outcome.DisplayName);
        Assert.Equal("dani@gmail.com", outcome.Email);

        // The same consent rules as any other sign-up.
        var noConsent = await phone.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("דני", TeamName: NewName()), Json);
        Assert.Equal(HttpStatusCode.BadRequest, noConsent.StatusCode);
        var noTeam = await phone.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("דני", Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.BadRequest, noTeam.StatusCode);

        var created = await phone.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("דני", TeamName: NewName(), Consent: TestConsent.Adult), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var user = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Contains(created.Headers.GetValues("Set-Cookie"), c => c.StartsWith("pk_refresh=", StringComparison.Ordinal));
        Assert.Equal(PrivacyPolicy.CurrentVersion, user.User.PrivacyPolicyVersion);

        var again = NewClient();
        Assert.Equal("/#/auth/done", await GoogleReturnsAsync(again, await StartAsync(again, "google"), subject));
        var back = await CompleteAsync(again);
        Assert.Equal(SignInStatus.SignedIn, back.Status);
        Assert.Equal(user.User.Id, back.Auth!.User.Id);

        // Used once: the same browser can't replay it.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await again.PostAsync($"{Auth}/identity/complete", null)).StatusCode);
    }

    [Fact]
    public async Task AnAppleReturnIsAFormPostSignedWithAFreshClientSecret()
    {
        var phone = NewClient();
        var url = await StartAsync(phone, "apple");
        Assert.Equal("form_post", QueryHelpers.ParseQuery(new Uri(url).Query)["response_mode"]);

        var code = factory.IdentityServer.Approve(url, NewSubject(), new() { ["email"] = "x1@privaterelay.appleid.com", ["email_verified"] = "true", ["is_private_email"] = "true" });
        var response = await phone.PostAsync($"{Auth}/identity/apple/callback", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["code"] = code,
            ["state"] = State(url),
            ["user"] = """{"name":{"firstName":"נועה","lastName":"לוי"},"email":"x1@privaterelay.appleid.com"}""",
        }));
        Assert.Equal(HttpStatusCode.SeeOther, response.StatusCode);
        Assert.Equal("/#/auth/done", response.Headers.Location!.ToString());

        var secret = new JsonWebTokenHandler().ReadJsonWebToken(factory.IdentityServer.LastExchange["client_secret"]);
        Assert.Equal(("ES256", "TESTTEAM01", "com.pickup.test", "TESTKEY001"), (secret.Alg, secret.Issuer, secret.Subject, secret.Kid));

        var outcome = await CompleteAsync(phone);
        Assert.Equal(SignInStatus.NeedsAccount, outcome.Status);
        Assert.Equal("נועה לוי", outcome.DisplayName);
    }

    [Fact]
    public async Task ABrokenOrForeignAnswerIsRefused()
    {
        // Another browser can't finish my sign-in, and I can't be handed someone else's.
        var mine = NewClient();
        var url = await StartAsync(mine, "google");
        var other = NewClient();
        await StartAsync(other, "google");
        Assert.Equal("/#/auth/done?error=failed", await GoogleReturnsAsync(other, url, NewSubject()));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await other.PostAsync($"{Auth}/identity/complete", null)).StatusCode);

        foreach (var claims in new Dictionary<string, object>[]
        {
            new() { ["nonce"] = "another-nonce" },
            new() { ["aud"] = "another-app" },
            new() { ["iss"] = "https://evil.example" },
            new() { ["exp"] = DateTimeOffset.UtcNow.AddMinutes(-10).ToUnixTimeSeconds(), ["iat"] = DateTimeOffset.UtcNow.AddMinutes(-20).ToUnixTimeSeconds() },
        })
        {
            var client = NewClient();
            Assert.Equal("/#/auth/done?error=failed", await GoogleReturnsAsync(client, await StartAsync(client, "google"), NewSubject(), claims));
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.PostAsync($"{Auth}/identity/complete", null)).StatusCode);
        }

        factory.IdentityServer.ForgeSignature = true;
        try
        {
            var client = NewClient();
            Assert.Equal("/#/auth/done?error=failed", await GoogleReturnsAsync(client, await StartAsync(client, "google"), NewSubject()));
        }
        finally
        {
            factory.IdentityServer.ForgeSignature = false;
        }

        var cancelled = await mine.GetAsync($"{Auth}/identity/google/callback?error=access_denied&state={State(url)}");
        Assert.Equal("/#/auth/done?error=cancelled", cancelled.Headers.Location!.ToString());

        var foreign = new HttpRequestMessage(HttpMethod.Post, $"{Auth}/identity/complete");
        foreign.Headers.Add("Origin", "https://evil.example");
        Assert.Equal(HttpStatusCode.Forbidden, (await mine.SendAsync(foreign)).StatusCode);
    }

    [Fact]
    public async Task SomeoneWithAUsernameLinksGoogleOnTheWayIn()
    {
        var name = NewName();
        var existing = await RegisterAsync(name);
        var subject = NewSubject();
        var phone = NewClient();
        await GoogleReturnsAsync(phone, await StartAsync(phone, "google"), subject);
        Assert.Equal(SignInStatus.NeedsAccount, (await CompleteAsync(phone)).Status);

        var wrong = await phone.PostAsJsonAsync($"{Auth}/identity/link-existing", new TeamLoginRequest(name, "not-the-password"), Json);
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        var linked = await phone.PostAsJsonAsync($"{Auth}/identity/link-existing", new TeamLoginRequest(name, Password), Json);
        Assert.Equal(HttpStatusCode.OK, linked.StatusCode);
        Assert.Equal(existing.Auth.User.Id, (await linked.Content.ReadFromJsonAsync<AuthResponse>(Json))!.User.Id);

        var tablet = NewClient();
        await GoogleReturnsAsync(tablet, await StartAsync(tablet, "google"), subject);
        Assert.Equal(existing.Auth.User.Id, (await CompleteAsync(tablet)).Auth!.User.Id);
    }

    [Fact]
    public async Task LinkingFromTheAccountPageNeedsThePasswordAndAFreeGoogleAccount()
    {
        var (first, _) = await RegisterAsync(NewName());
        var (second, _) = await RegisterAsync(NewName());
        var subject = NewSubject();

        Assert.Equal(HttpStatusCode.Unauthorized, (await NewClient().PostAsJsonAsync($"{Auth}/identity/google/start", new StartExternalSignInRequest(SignInPurpose.Link, Password), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await first.PostAsJsonAsync($"{Auth}/identity/google/start", new StartExternalSignInRequest(SignInPurpose.Link, "wrong-password"), Json)).StatusCode);

        await GoogleReturnsAsync(first, await StartAsync(first, "google", SignInPurpose.Link, Password), subject, new() { ["email"] = "me@gmail.com", ["email_verified"] = true });
        Assert.Equal(SignInStatus.Linked, (await CompleteAsync(first)).Status);
        var methods = (await first.GetFromJsonAsync<SignInMethodsDto>($"{Auth}/methods", Json))!;
        Assert.Equal((SignInProvider.Google, "me@gmail.com"), (methods.Linked.Single().Provider, methods.Linked.Single().Email));

        // The same Google account can't open two users.
        await GoogleReturnsAsync(second, await StartAsync(second, "google", SignInPurpose.Link, Password), subject);
        Assert.Equal(HttpStatusCode.Conflict, (await second.PostAsync($"{Auth}/identity/complete", null)).StatusCode);

        var export = await first.GetFromJsonAsync<AccountExportDto>("/api/v1/account/export", Json);
        Assert.Equal(subject, export!.LinkedAccounts.Single().Subject);

        var removed = await first.PostAsJsonAsync($"{Auth}/methods/google/remove", new RemoveSignInMethodRequest(Password), Json);
        Assert.Empty((await removed.Content.ReadFromJsonAsync<SignInMethodsDto>(Json))!.Linked);
    }

    [Fact]
    public async Task AnEmailCodeOpensAnAccountAndSignsInAgain()
    {
        var email = NewEmail();
        var phone = NewClient();
        await SendCodeAsync(phone, email.ToUpperInvariant());
        var outcome = await VerifyAsync(phone, email);
        Assert.Equal(SignInStatus.NeedsAccount, outcome.Status);
        var created = await phone.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("יעל", TeamName: NewName(), Consent: TestConsent.MinorWithGuardian), Json);
        var user = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!.User;
        Assert.Equal(email, user.Email);
        Assert.True(user.IsMinor);

        var tablet = NewClient();
        await SendCodeAsync(tablet, email);
        Assert.Equal(user.Id, (await VerifyAsync(tablet, email)).Auth!.User.Id);

        // Google with the same address: a different account, but the person is pointed to the first one.
        var google = NewClient();
        var gmail = $"{Guid.NewGuid():N}@gmail.com";
        await SendCodeAsync(google, gmail);
        await VerifyAsync(google, gmail);
        await google.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("גיל", TeamName: NewName(), Consent: TestConsent.Adult), Json);
        var fresh = NewClient();
        await GoogleReturnsAsync(fresh, await StartAsync(fresh, "google"), NewSubject(), new() { ["email"] = gmail, ["email_verified"] = true });
        var hint = await CompleteAsync(fresh);
        Assert.Equal((SignInStatus.NeedsAccount, SignInProvider.Email), (hint.Status, hint.LikelyProvider));
    }

    [Fact]
    public async Task ACodeBelongsToItsBrowserAndDiesAfterFiveWrongTries()
    {
        var email = NewEmail();
        var phone = NewClient();
        await SendCodeAsync(phone, email);
        var code = factory.Mailbox.CodeFor(email);
        var elsewhere = await NewClient().PostAsJsonAsync($"{Auth}/identity/email/verify", new VerifyEmailCodeRequest(code), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, elsewhere.StatusCode);

        var wrong = code == "000000" ? "111111" : "000000";
        for (var i = 0; i < SignInAttempt.MaxFailedCodes; i++)
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await phone.PostAsJsonAsync($"{Auth}/identity/email/verify", new VerifyEmailCodeRequest(wrong), Json)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await phone.PostAsJsonAsync($"{Auth}/identity/email/verify", new VerifyEmailCodeRequest(code), Json)).StatusCode);

        for (var i = 0; i < 4; i++)
        {
            await SendCodeAsync(NewClient(), email);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await NewClient().PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(email), Json)).StatusCode);
    }

    [Fact]
    public async Task ProvingAnAddressSomeoneElseTypedLocksThemOut()
    {
        // An attacker registers with the victim's address and a password of their own, and waits.
        var email = NewEmail();
        var (attacker, auth) = await factory.SignUpAsync(email);
        var victim = NewClient();
        await SendCodeAsync(victim, email);
        Assert.Equal(auth.User.Id, (await VerifyAsync(victim, email)).Auth!.User.Id);

        Assert.Equal(HttpStatusCode.Unauthorized, (await NewClient().PostAsJsonAsync($"{Auth}/login", new LoginRequest(email, Password), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await attacker.PostAsync($"{Auth}/refresh", null)).StatusCode);
    }

    [Fact]
    public async Task ALinkLeftHalfwayDiesWhenTheRealOwnerTakesTheAccountBack()
    {
        var email = NewEmail();
        var (attacker, auth) = await factory.SignUpAsync(email);
        var token = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var (byMail, byGoogle) = (NewClient(), NewClient());
        byMail.DefaultRequestHeaders.Authorization = byGoogle.DefaultRequestHeaders.Authorization = token;
        var attackerMail = NewEmail();
        var started = await byMail.PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(attackerMail, SignInPurpose.Link, Password), Json);
        Assert.Equal(HttpStatusCode.NoContent, started.StatusCode);
        await GoogleReturnsAsync(byGoogle, await StartAsync(byGoogle, "google", SignInPurpose.Link, Password), NewSubject());

        var victim = NewClient();
        await SendCodeAsync(victim, email);
        var back = (await VerifyAsync(victim, email)).Auth!;

        var mailLink = await byMail.PostAsJsonAsync($"{Auth}/identity/email/verify", new VerifyEmailCodeRequest(factory.Mailbox.CodeFor(attackerMail)), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, mailLink.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await byGoogle.PostAsync($"{Auth}/identity/complete", null)).StatusCode);

        victim.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", back.AccessToken);
        var methods = (await victim.GetFromJsonAsync<SignInMethodsDto>($"{Auth}/methods", Json))!;
        Assert.Equal((email, true, false), (methods.Email, methods.EmailVerified, methods.HasPassword));
        Assert.Empty(methods.Linked);
        Assert.Equal(HttpStatusCode.OK, (await victim.PostAsync($"{Auth}/refresh", null)).StatusCode);
    }

    [Fact]
    public async Task AGoogleSignInDuringTheTakeBackLeavesNoSessionBehind()
    {
        // The attacker typed the victim's address, linked their own Google account and is one tap from signing in with it.
        var email = NewEmail();
        var subject = NewSubject();
        var (_, auth) = await factory.SignUpAsync(email);
        var linking = NewClient();
        linking.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        await GoogleReturnsAsync(linking, await StartAsync(linking, "google", SignInPurpose.Link, Password), subject);
        Assert.Equal(SignInStatus.Linked, (await CompleteAsync(linking)).Status);
        var attacker = NewClient();
        await GoogleReturnsAsync(attacker, await StartAsync(attacker, "google"), subject);
        var victim = NewClient();
        await SendCodeAsync(victim, email);

        // Holding the attacker's old session stops the take-back halfway, so the sign-in lands in the middle of it.
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        await using var watch = factory.Services.CreateAsyncScope();
        var watchDb = watch.ServiceProvider.GetRequiredService<PickupDbContext>();
        Task<SignInOutcomeDto> takeBack = null!;
        Task<HttpResponseMessage> signIn = null!;
        await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var hold = await db.Database.BeginTransactionAsync();
            await db.Database.ExecuteSqlAsync($"""SELECT 1 FROM refresh_tokens WHERE "UserId" = {auth.User.Id} FOR UPDATE""");
            takeBack = VerifyAsync(victim, email);
            await WaitForBlockedAsync(watchDb, 1, takeBack);
            signIn = attacker.PostAsync($"{Auth}/identity/complete", null);
            await WaitForBlockedAsync(watchDb, 2, signIn);
            await hold.CommitAsync();
        });

        Assert.Equal(auth.User.Id, (await takeBack).Auth!.User.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await signIn).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await attacker.PostAsync($"{Auth}/refresh", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await victim.PostAsync($"{Auth}/refresh", null)).StatusCode);
    }

    [Fact]
    public async Task ALinkLeftOnASharedBrowserCantBeFinishedByTheNextPerson()
    {
        var (owner, ownerAuth) = await RegisterAsync(NewName());
        var (_, otherAuth) = await RegisterAsync(NewName());
        await GoogleReturnsAsync(owner, await StartAsync(owner, "google", SignInPurpose.Link, Password), NewSubject());

        // The cookie is still there, but the session is gone, or is someone else's.
        owner.DefaultRequestHeaders.Authorization = null;
        Assert.Equal(HttpStatusCode.Unauthorized, (await owner.PostAsync($"{Auth}/identity/complete", null)).StatusCode);
        owner.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", otherAuth.AccessToken);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.PostAsync($"{Auth}/identity/complete", null)).StatusCode);

        // The refusals didn't spend it: the person who started it can still finish.
        owner.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", ownerAuth.AccessToken);
        Assert.Equal(SignInStatus.Linked, (await CompleteAsync(owner)).Status);
    }

    [Fact]
    public async Task SigningOutEndsALinkLeftHalfway()
    {
        // The cookie is sent by hand, as a copy kept from before signing out would be.
        var (browser, auth) = await RegisterAsync(NewName());
        var started = await browser.PostAsJsonAsync($"{Auth}/identity/google/start", new StartExternalSignInRequest(SignInPurpose.Link, Password), Json);
        var cookie = started.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("pk_signin=", StringComparison.Ordinal)).Split(';')[0];
        await GoogleReturnsAsync(browser, (await started.Content.ReadFromJsonAsync<StartExternalSignInResponse>(Json))!.Url, NewSubject());

        // Another site can't cancel it.
        using var foreign = new HttpRequestMessage(HttpMethod.Post, $"{Auth}/logout");
        foreign.Headers.Add("Origin", "https://evil.example");
        Assert.DoesNotContain((await browser.SendAsync(foreign)).Headers.GetValues("Set-Cookie"), c => c.StartsWith("pk_signin=", StringComparison.Ordinal));

        var signedOut = await browser.PostAsync($"{Auth}/logout", null);
        Assert.Contains(signedOut.Headers.GetValues("Set-Cookie"), c => c.StartsWith("pk_signin=;", StringComparison.Ordinal));
        using var replay = new HttpRequestMessage(HttpMethod.Post, $"{Auth}/identity/complete");
        replay.Headers.Add("Cookie", cookie);
        replay.Headers.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var bare = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = browser.BaseAddress!, HandleCookies = false });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await bare.SendAsync(replay)).StatusCode);
    }

    [Fact]
    public async Task DeletingAnAccountOrSigningOutDoesNotResetAnAddressesCodeLimit()
    {
        var target = NewEmail();
        for (var sent = 0; sent < 5; sent++)
        {
            var (sender, _) = await RegisterAsync(NewName());
            var start = await sender.PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(target, SignInPurpose.Link, Password), Json);
            Assert.Equal(HttpStatusCode.NoContent, start.StatusCode);
            if (sent == 0)
            {
                await sender.PostAsync($"{Auth}/logout", null);
            }
            else
            {
                Assert.Equal(HttpStatusCode.NoContent, (await sender.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(Password), Json)).StatusCode);
            }
        }

        var next = await NewClient().PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(target), Json);
        Assert.Equal(HttpStatusCode.TooManyRequests, next.StatusCode);
    }

    [Fact]
    public async Task WorkThatStartedBeforeAPasswordChangeCantFinishAfterIt()
    {
        var name = NewName();
        var (phone, auth) = await RegisterAsync(name);
        var tablet = NewClient();
        await tablet.PostAsJsonAsync($"{Auth}/team/login", new TeamLoginRequest(name, Password), Json);

        // A link being finished has already read the user...
        await using var linking = factory.Services.CreateAsyncScope();
        var user = (await linking.ServiceProvider.GetRequiredService<IUserRepository>().GetByIdAsync(auth.User.Id, CancellationToken.None))!;
        Assert.Equal(HttpStatusCode.OK, (await phone.PutAsJsonAsync($"{Auth}/methods/password", new SetPasswordRequest("another-strong-1", CurrentPassword: Password), Json)).StatusCode);
        linking.ServiceProvider.GetRequiredService<IUserRepository>().RequireUnchangedCredentials(user);
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => linking.ServiceProvider.GetRequiredService<PickupDbContext>().SaveChangesAsync());

        // ...and a refresh that raced the change saved its token too late to be revoked.
        await using var scope = factory.Services.CreateAsyncScope();
        var late = await scope.ServiceProvider.GetRequiredService<PickupDbContext>().RefreshTokens
            .Where(t => t.UserId == auth.User.Id && t.ReplacedByTokenId == null && t.CredentialsVersion == 0)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, (DateTimeOffset?)null));
        Assert.True(late > 0);
        Assert.Equal(HttpStatusCode.Unauthorized, (await tablet.PostAsync($"{Auth}/refresh", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await phone.PostAsync($"{Auth}/refresh", null)).StatusCode);
    }

    [Fact]
    public async Task APasswordlessAccountConfirmsBeforeSensitiveChanges()
    {
        var (phone, _, subject) = await GoogleAccountAsync();

        Assert.Equal(HttpStatusCode.BadRequest, (await phone.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await phone.PutAsJsonAsync($"{Auth}/methods/password", new SetPasswordRequest(Password, NewName()), Json)).StatusCode);

        // Confirming with a Google account that is not this user's proves nothing.
        await GoogleReturnsAsync(phone, await StartAsync(phone, "google", SignInPurpose.Confirm), NewSubject());
        Assert.Equal(HttpStatusCode.BadRequest, (await phone.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await phone.PostAsync($"{Auth}/identity/complete", null)).StatusCode);

        await GoogleReturnsAsync(phone, await StartAsync(phone, "google", SignInPurpose.Confirm), subject);
        Assert.Equal(SignInStatus.Confirmed, (await CompleteAsync(phone)).Status);

        var onlyWayIn = await phone.PostAsJsonAsync($"{Auth}/methods/google/remove", new RemoveSignInMethodRequest(), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, onlyWayIn.StatusCode);
        Assert.Single((await phone.GetFromJsonAsync<SignInMethodsDto>($"{Auth}/methods", Json))!.Linked);

        // With a username and password of its own, Google can go.
        var name = NewName();
        var set = await phone.PutAsJsonAsync($"{Auth}/methods/password", new SetPasswordRequest(Password, name), Json);
        Assert.Equal(HttpStatusCode.OK, set.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await phone.PostAsJsonAsync($"{Auth}/methods/google/remove", new RemoveSignInMethodRequest(Password), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await NewClient().PostAsJsonAsync($"{Auth}/team/login", new TeamLoginRequest(name, Password), Json)).StatusCode);
    }

    [Fact]
    public async Task APasswordlessAccountCantBeOpenedWithAPasswordAndCanBeDeleted()
    {
        var email = NewEmail();
        var phone = NewClient();
        await SendCodeAsync(phone, email);
        await VerifyAsync(phone, email);
        var created = await phone.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("רון", TeamName: NewName(), Consent: TestConsent.Adult), Json);
        var auth = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        phone.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);

        Assert.Equal(HttpStatusCode.Unauthorized, (await NewClient().PostAsJsonAsync($"{Auth}/team/login", new TeamLoginRequest(email, "any-password-1"), Json)).StatusCode);

        var confirm = await phone.PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(null, SignInPurpose.Confirm), Json);
        Assert.Equal(HttpStatusCode.NoContent, confirm.StatusCode);
        Assert.Equal(SignInStatus.Confirmed, (await VerifyAsync(phone, email)).Status);
        Assert.Equal(HttpStatusCode.NoContent, (await phone.PostAsJsonAsync("/api/v1/account/delete", new DeleteAccountRequest(), Json)).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PickupDbContext>();
        Assert.False(await db.Users.AnyAsync(u => u.Id == auth.User.Id));
        Assert.False(await db.SignInAttempts.AnyAsync(a => a.UserId == auth.User.Id));
    }

    [Fact]
    public async Task ChangingThePasswordSignsOtherDevicesOut()
    {
        var name = NewName();
        var (phone, _) = await RegisterAsync(name);
        var tablet = NewClient();
        await tablet.PostAsJsonAsync($"{Auth}/team/login", new TeamLoginRequest(name, Password), Json);

        Assert.Equal(HttpStatusCode.BadRequest, (await phone.PutAsJsonAsync($"{Auth}/methods/password", new SetPasswordRequest("another-strong-1", CurrentPassword: "wrong"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await phone.PutAsJsonAsync($"{Auth}/methods/password", new SetPasswordRequest("another-strong-1", CurrentPassword: Password), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await tablet.PostAsync($"{Auth}/refresh", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await phone.PostAsync($"{Auth}/refresh", null)).StatusCode);
    }

    /// <summary>Until that many statements in this test's database wait for a lock, or the work ended without waiting.</summary>
    private static async Task WaitForBlockedAsync(PickupDbContext db, int count, Task work)
    {
        for (var i = 0; i < 200 && !work.IsCompleted; i++)
        {
            var blocked = await db.Database.SqlQuery<int>(
                $"""SELECT count(*)::int AS "Value" FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'""").SingleAsync();
            if (blocked >= count)
            {
                return;
            }

            await Task.Delay(25);
        }
    }

    private HttpClient NewClient() =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

    private static string NewName() => $"u{Guid.NewGuid():N}"[..20];

    private static string NewSubject() => $"sub-{Guid.NewGuid():N}";

    private static string NewEmail() => $"{Guid.NewGuid():N}@example.com";

    private static string State(string url) => QueryHelpers.ParseQuery(new Uri(url).Query)["state"].ToString();

    private async Task<(HttpClient Client, AuthResponse Auth)> RegisterAsync(string name)
    {
        var client = NewClient();
        var response = await client.PostAsJsonAsync($"{Auth}/team/register", new TeamRegisterRequest(name, Password, Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, auth);
    }

    private async Task<(HttpClient Client, AuthResponse Auth, string Subject)> GoogleAccountAsync()
    {
        var client = NewClient();
        var subject = NewSubject();
        await GoogleReturnsAsync(client, await StartAsync(client, "google"), subject);
        await CompleteAsync(client);
        var created = await client.PostAsJsonAsync($"{Auth}/identity/register", new IdentityRegisterRequest("טל", TeamName: NewName(), Consent: TestConsent.Adult), Json);
        created.EnsureSuccessStatusCode();
        var auth = (await created.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, auth, subject);
    }

    private static async Task<string> StartAsync(HttpClient client, string provider, SignInPurpose purpose = SignInPurpose.SignIn, string? password = null)
    {
        var response = await client.PostAsJsonAsync($"{Auth}/identity/{provider}/start", new StartExternalSignInRequest(purpose, password), Json);
        response.EnsureSuccessStatusCode();
        var cookie = response.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("pk_signin=", StringComparison.Ordinal));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        return (await response.Content.ReadFromJsonAsync<StartExternalSignInResponse>(Json))!.Url;
    }

    /// <summary>The person agrees at Google; returns where the browser lands.</summary>
    private async Task<string> GoogleReturnsAsync(HttpClient client, string url, string subject, Dictionary<string, object>? claims = null)
    {
        var code = factory.IdentityServer.Approve(url, subject, claims);
        var response = await client.GetAsync($"{Auth}/identity/google/callback?code={code}&state={State(url)}");
        Assert.Equal(HttpStatusCode.SeeOther, response.StatusCode);
        return response.Headers.Location!.ToString();
    }

    private static async Task<SignInOutcomeDto> CompleteAsync(HttpClient client)
    {
        var response = await client.PostAsync($"{Auth}/identity/complete", null);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<SignInOutcomeDto>(Json))!;
    }

    private static async Task SendCodeAsync(HttpClient client, string email)
    {
        var response = await client.PostAsJsonAsync($"{Auth}/identity/email/start", new StartEmailSignInRequest(email), Json);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private async Task<SignInOutcomeDto> VerifyAsync(HttpClient client, string email)
    {
        var response = await client.PostAsJsonAsync($"{Auth}/identity/email/verify", new VerifyEmailCodeRequest(factory.Mailbox.CodeFor(email)), Json);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<SignInOutcomeDto>(Json))!;
    }
}
