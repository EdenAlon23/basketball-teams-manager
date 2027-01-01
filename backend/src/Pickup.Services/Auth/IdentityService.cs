using System.Globalization;
using System.Security.Cryptography;
using System.Text;

using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;
using Pickup.Services.Validation;

namespace Pickup.Services.Auth;

/// <summary>
/// Signing in with Google, Apple or a code sent by e-mail. All three end the same way: a proven identity held by one
/// browser, which then opens a session, a new account, or a link to an account that already exists.
/// </summary>
public interface IIdentityService
{
    SignInProvidersDto GetProviders();

    /// <summary>The address at Google/Apple to send the browser to, and the secret for its cookie.</summary>
    Task<(string Url, string Secret)> StartExternalAsync(SignInProvider provider, StartExternalSignInRequest request, Guid? userId, string? currentSecret, CancellationToken ct);

    /// <summary>The browser came back from Google/Apple: checks the answer and keeps the proven identity.</summary>
    Task FinishExternalAsync(SignInProvider provider, string code, string state, string? displayName, string? secret, CancellationToken ct);

    /// <summary>Sends a code. The answer is the same whether or not the address has an account here.</summary>
    Task<string> StartEmailAsync(StartEmailSignInRequest request, Guid? userId, string? currentSecret, CancellationToken ct);

    Task<SignInOutcome> VerifyEmailCodeAsync(VerifyEmailCodeRequest request, Guid? userId, string? secret, string? ipAddress, CancellationToken ct);

    /// <summary>Uses the proven identity: signs in, links, confirms, or says an account is needed.</summary>
    Task<SignInOutcome> CompleteAsync(Guid? userId, string? secret, string? ipAddress, CancellationToken ct);

    /// <summary>Signing out also ends whatever this browser left halfway, so the next person can't finish it.</summary>
    Task AbandonAsync(string? secret, CancellationToken ct);

    Task<AuthResult> RegisterAsync(IdentityRegisterRequest request, string? secret, string? ipAddress, CancellationToken ct);

    /// <summary>"I already have a user here": signs in with its password and links the proven identity to it.</summary>
    Task<AuthResult> LinkExistingAsync(TeamLoginRequest request, string? secret, string? ipAddress, CancellationToken ct);
}

internal sealed class IdentityService(
    IUserRepository users,
    ISignInAttemptRepository attempts,
    IOrganizationRepository organizations,
    IRefreshTokenRepository refreshTokens,
    IUnitOfWork unitOfWork,
    IEnumerable<IExternalIdentityProvider> providers,
    IEmailSender emailSender,
    ISecretTokenFactory tokenFactory,
    ISessionIssuer sessions,
    IReauthentication reauthentication,
    IAuthService authService,
    Organizations.IOrganizationService organizationService,
    Rsvps.IRsvpService rsvpService,
    IValidator<StartEmailSignInRequest> emailValidator,
    IValidator<IdentityRegisterRequest> registerValidator,
    IClock clock) : IIdentityService
{
    public const int MaxCodesPerHour = 5;
    public const int MaxCodesPerDay = 10;
    private const string ExpiredMessage = "This sign-in expired. Start again.";

    public SignInProvidersDto GetProviders() =>
        new(IsConfigured(SignInProvider.Google), IsConfigured(SignInProvider.Apple), emailSender.IsConfigured);

    public async Task<(string Url, string Secret)> StartExternalAsync(SignInProvider provider, StartExternalSignInRequest request, Guid? userId, string? currentSecret, CancellationToken ct)
    {
        var external = RequireProvider(provider);
        await EnsureMayStartAsync(request.Purpose, userId, request.Password, currentSecret, ct);
        var (secret, attempt) = await NewAttemptAsync(provider, request.Purpose, userId, ct);
        var url = await external.BuildSignInUrlAsync(ChallengeFor(secret), ct);
        attempts.Add(attempt);
        await unitOfWork.SaveChangesAsync(ct);
        return (url, secret);
    }

    public async Task FinishExternalAsync(SignInProvider provider, string code, string state, string? displayName, string? secret, CancellationToken ct)
    {
        var external = RequireProvider(provider);
        var attempt = await RequireAttemptAsync(secret, ct);
        var challenge = ChallengeFor(secret!);
        // The state ties the answer to the browser that asked, so nobody can feed it someone else's sign-in.
        if (attempt.Provider != provider || attempt.VerifiedAt is not null || !SameText(state, challenge.State))
        {
            throw new AuthenticationFailedException(ExpiredMessage);
        }

        var identity = await external.RedeemAsync(code, challenge, ct);
        attempt.Subject = identity.Subject;
        attempt.Email = identity.Email is null ? null : AuthService.NormalizeEmail(identity.Email);
        attempt.EmailIsProven = identity.Email is not null && identity.EmailIsProven;
        attempt.DisplayName = CleanName(identity.DisplayName ?? displayName);
        attempt.MarkVerified(clock.UtcNow);
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<string> StartEmailAsync(StartEmailSignInRequest request, Guid? userId, string? currentSecret, CancellationToken ct)
    {
        if (!emailSender.IsConfigured)
        {
            throw new InvalidStateException("E-mail sign-in is not set up.");
        }

        string email;
        if (request.Purpose == SignInPurpose.Confirm)
        {
            var user = await RequireUserAsync(userId, ct);
            email = user is { Email: { } own, EmailVerifiedAt: not null } ? own : throw new InvalidStateException("This account has no verified e-mail.");
        }
        else
        {
            await emailValidator.EnsureValidAsync(request, ct);
            await EnsureMayStartAsync(request.Purpose, userId, request.Password, currentSecret, ct);
            email = AuthService.NormalizeEmail(request.Email!);
        }

        var now = clock.UtcNow;
        // Limits both flooding someone's inbox and guessing: at most 10 codes a day, 5 tries each, out of a million.
        if (await attempts.CountForEmailAsync(email, now.AddHours(-1), ct) >= MaxCodesPerHour
            || await attempts.CountForEmailAsync(email, now.AddDays(-1), ct) >= MaxCodesPerDay)
        {
            throw new TooManyRequestsException("Too many codes were sent to this address. Try again later.");
        }

        var (secret, attempt) = await NewAttemptAsync(SignInProvider.Email, request.Purpose, userId, ct);
        var code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        attempt.Email = email;
        attempt.CodeHash = HashCode(secret, code);
        attempts.Add(attempt);
        await unitOfWork.SaveChangesAsync(ct);

        var (subject, text, html) = SignInEmail.Compose(code, (int)SignInAttempt.Lifetime.TotalMinutes);
        // A failed send still counts towards the limit, so a broken mail service isn't hammered.
        if (!await emailSender.SendAsync(email, subject, text, html, ct))
        {
            throw new InvalidStateException("The e-mail could not be sent.");
        }

        return secret;
    }

    public async Task<SignInOutcome> VerifyEmailCodeAsync(VerifyEmailCodeRequest request, Guid? userId, string? secret, string? ipAddress, CancellationToken ct)
    {
        var attempt = await RequireAttemptAsync(secret, ct);
        RequireSameCaller(attempt, userId);
        if (attempt.CodeHash is null || attempt.FailedCodes >= SignInAttempt.MaxFailedCodes)
        {
            throw new InvalidStateException("This code can't be used any more. Ask for a new one.");
        }

        if (!SameText(HashCode(secret!, request.Code?.Trim() ?? string.Empty), attempt.CodeHash))
        {
            attempt.FailedCodes++;
            await unitOfWork.SaveChangesAsync(ct);
            throw new RequestValidationException(new Dictionary<string, string[]> { ["code"] = ["The code is wrong."] });
        }

        attempt.EmailIsProven = true;
        attempt.MarkVerified(clock.UtcNow);
        await unitOfWork.SaveChangesAsync(ct);
        return await CompleteAsync(userId, secret, ipAddress, ct);
    }

    public async Task<SignInOutcome> CompleteAsync(Guid? userId, string? secret, string? ipAddress, CancellationToken ct)
    {
        var attempt = await RequireVerifiedAsync(secret, ct);
        RequireSameCaller(attempt, userId);
        return attempt.Purpose switch
        {
            SignInPurpose.Link => await LinkAsync(attempt, ct),
            SignInPurpose.Confirm => await ConfirmAsync(attempt, ct),
            _ => await SignInAsync(attempt, ipAddress, ct),
        };
    }

    public Task AbandonAsync(string? secret, CancellationToken ct) =>
        string.IsNullOrEmpty(secret) ? Task.CompletedTask : attempts.ExpireAsync(tokenFactory.Hash(secret), clock.UtcNow, ct);

    public async Task<AuthResult> RegisterAsync(IdentityRegisterRequest request, string? secret, string? ipAddress, CancellationToken ct)
    {
        await registerValidator.EnsureValidAsync(request, ct);
        var attempt = await RequireVerifiedAsync(secret, ct);
        if (attempt.Purpose != SignInPurpose.SignIn)
        {
            throw new AuthenticationFailedException(ExpiredMessage);
        }

        // Check the link before creating anything, so a wrong or expired one leaves no account behind.
        if (request.InviteToken is not null)
        {
            await organizationService.PreviewInvitationAsync(request.InviteToken, ct);
        }
        else if (request.RsvpToken is not null)
        {
            await rsvpService.EnsureUsableAsync(request.RsvpToken, ct);
        }

        var now = clock.UtcNow;
        var user = new User { Id = Guid.CreateVersion7(), FullName = request.DisplayName.Trim(), CreatedAt = now, LastLoginAt = now };
        AuthService.ApplyConsent(user, request.Consent!, now);
        await AttachAsync(user, attempt, now, ct);
        users.Add(user);
        if (request.TeamName is not null)
        {
            Organizations.OrganizationService.AddWithOwner(organizations, user.Id, request.TeamName.Trim(), tokenFactory.CreateSlug(), now);
        }

        attempts.Remove(attempt);
        var result = sessions.Issue(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);

        if (request.InviteToken is not null)
        {
            await organizationService.AcceptInvitationAsync(user.Id, new AcceptInvitationRequest(request.InviteToken), ct);
        }
        else if (request.RsvpToken is not null)
        {
            await rsvpService.JoinAsync(user.Id, request.RsvpToken, ct);
        }

        return result;
    }

    public async Task<AuthResult> LinkExistingAsync(TeamLoginRequest request, string? secret, string? ipAddress, CancellationToken ct)
    {
        var attempt = await RequireVerifiedAsync(secret, ct);
        if (attempt.Purpose != SignInPurpose.SignIn)
        {
            throw new AuthenticationFailedException(ExpiredMessage);
        }

        // The ordinary password sign-in, with its lockout and timing rules.
        var result = await authService.LoginTeamAsync(request, ipAddress, ct);
        var user = await RequireUserAsync(result.Response.User.Id, ct);
        await AttachAsync(user, attempt, clock.UtcNow, ct);
        users.RequireUnchangedCredentials(user);
        attempts.Remove(attempt);
        await unitOfWork.SaveChangesAsync(ct);
        return result with { Response = result.Response with { User = AuthService.ToDto(user) } };
    }

    private async Task<SignInOutcome> SignInAsync(SignInAttempt attempt, string? ipAddress, CancellationToken ct)
    {
        var now = clock.UtcNow;
        User? user;
        ExternalLogin? login = null;
        if (attempt.Provider == SignInProvider.Email)
        {
            user = await users.GetByEmailAsync(attempt.Email!, ct);
            if (user is { EmailVerifiedAt: null })
            {
                await ReclaimAsync(user, now, ct);
            }
        }
        else
        {
            login = await users.GetExternalLoginAsync(attempt.Provider, attempt.Subject!, ct);
            user = login?.User;
        }

        if (user is null)
        {
            return new SignInOutcome(new SignInOutcomeDto(SignInStatus.NeedsAccount, attempt.Provider, null, attempt.DisplayName, attempt.Email, await LikelyProviderAsync(attempt, ct)));
        }

        if (!user.IsActive)
        {
            throw new AuthenticationFailedException();
        }

        AuthResult session = null!;
        await unitOfWork.InTransactionAsync(async () =>
        {
            // The user's row first, the same order as ReclaimAsync, so the two wait for each other and never deadlock.
            user.LastLoginAt = now;
            await unitOfWork.SaveChangesAsync(ct);

            if (login is not null)
            {
                login.LastUsedAt = now;
                login.Email = attempt.Email ?? login.Email;
            }

            attempts.Remove(attempt);
            session = sessions.Issue(user, ipAddress, now, out _);
            await unitOfWork.SaveChangesAsync(ct);
        }, ct);
        return new SignInOutcome(new SignInOutcomeDto(SignInStatus.SignedIn, attempt.Provider, session.Response), session);
    }

    private async Task<SignInOutcome> LinkAsync(SignInAttempt attempt, CancellationToken ct)
    {
        var user = await RequireUserAsync(attempt.UserId, ct);
        if (attempt.CredentialsVersion != user.CredentialsVersion)
        {
            throw new InvalidStateException(ExpiredMessage);
        }

        await AttachAsync(user, attempt, clock.UtcNow, ct);
        users.RequireUnchangedCredentials(user);
        attempts.Remove(attempt);
        await unitOfWork.SaveChangesAsync(ct);
        return new SignInOutcome(new SignInOutcomeDto(SignInStatus.Linked, attempt.Provider, Email: attempt.Email));
    }

    private async Task<SignInOutcome> ConfirmAsync(SignInAttempt attempt, CancellationToken ct)
    {
        if (attempt.Provider != SignInProvider.Email)
        {
            var login = await users.GetExternalLoginAsync(attempt.Provider, attempt.Subject!, ct);
            if (login is null || login.UserId != attempt.UserId)
            {
                attempts.Remove(attempt);
                await unitOfWork.SaveChangesAsync(ct);
                throw new ConflictException("That is not the account linked to this user.");
            }
        }

        // The attempt stays, verified, as the proof IReauthentication looks for.
        return new SignInOutcome(new SignInOutcomeDto(SignInStatus.Confirmed, attempt.Provider));
    }

    /// <summary>Makes the proven identity a way into this account.</summary>
    private async Task AttachAsync(User user, SignInAttempt attempt, DateTimeOffset now, CancellationToken ct)
    {
        if (attempt.Provider == SignInProvider.Email)
        {
            var holder = await users.GetByEmailAsync(attempt.Email!, ct);
            if (holder is not null && holder.Id != user.Id)
            {
                throw new ConflictException("This e-mail already belongs to another account.");
            }

            user.Email = attempt.Email;
            user.EmailVerifiedAt = now;
            return;
        }

        if (await users.GetExternalLoginAsync(attempt.Provider, attempt.Subject!, ct) is { } taken)
        {
            if (taken.UserId == user.Id)
            {
                return;
            }

            throw new ConflictException($"This {attempt.Provider} account is already linked to another user.");
        }

        if ((await users.ListExternalLoginsAsync(user.Id, ct)).Any(l => l.Provider == attempt.Provider))
        {
            throw new ConflictException($"Another {attempt.Provider} account is linked. Remove it first.");
        }

        users.Add(new ExternalLogin
        {
            Id = Guid.CreateVersion7(),
            UserId = user.Id,
            Provider = attempt.Provider,
            Subject = attempt.Subject!,
            Email = attempt.Email,
            CreatedAt = now,
            LastUsedAt = now,
        });
    }

    /// <summary>
    /// Someone typed this address at sign-up and never proved it. Now its real owner did, so whatever the first person
    /// set up to get in (a password, links, half-finished links, open sessions) stops working.
    /// </summary>
    private Task ReclaimAsync(User user, DateTimeOffset now, CancellationToken ct) =>
        // One transaction, so nobody sees the new version while an old link can still sign in with it.
        unitOfWork.InTransactionAsync(async () =>
        {
            // Saved first, which locks the user's row: a link or sign-in finishing right now was either saved before
            // (and is undone below) or waits, and then fails on the new version.
            user.PasswordHash = string.Empty;
            user.EmailVerifiedAt = now;
            user.CredentialsVersion++;
            await unitOfWork.SaveChangesAsync(ct);

            foreach (var login in await users.ListExternalLoginsAsync(user.Id, ct))
            {
                users.Remove(login);
            }

            await refreshTokens.RevokeAllForUserAsync(user.Id, now, ct);
            await unitOfWork.SaveChangesAsync(ct);
        }, ct);

    /// <summary>Only for an address the caller proved, so it tells nobody about someone else's account.</summary>
    private async Task<SignInProvider?> LikelyProviderAsync(SignInAttempt attempt, CancellationToken ct)
    {
        if (attempt.Email is null || !attempt.EmailIsProven)
        {
            return null;
        }

        if (attempt.Provider != SignInProvider.Email && await users.EmailExistsAsync(attempt.Email, ct))
        {
            return SignInProvider.Email;
        }

        return await users.FindProviderByEmailAsync(attempt.Email, ct);
    }

    private async Task EnsureMayStartAsync(SignInPurpose purpose, Guid? userId, string? password, string? currentSecret, CancellationToken ct)
    {
        if (purpose == SignInPurpose.SignIn)
        {
            return;
        }

        var user = await RequireUserAsync(userId, ct);
        if (purpose == SignInPurpose.Link)
        {
            await reauthentication.EnsureAsync(user, password, currentSecret, ct);
        }
    }

    private async Task<(string Secret, SignInAttempt Attempt)> NewAttemptAsync(SignInProvider provider, SignInPurpose purpose, Guid? userId, CancellationToken ct)
    {
        var now = clock.UtcNow;
        await attempts.DeleteOlderThanAsync(now - SignInAttempt.Retention, ct);
        var user = purpose == SignInPurpose.SignIn ? null : await RequireUserAsync(userId, ct);
        var (secret, hash) = tokenFactory.Create();
        return (secret, new SignInAttempt
        {
            Id = Guid.CreateVersion7(),
            SecretHash = hash,
            Provider = provider,
            Purpose = purpose,
            UserId = user?.Id,
            CredentialsVersion = user?.CredentialsVersion ?? 0,
            CreatedAt = now,
            ExpiresAt = now.Add(SignInAttempt.Lifetime),
        });
    }

    private async Task<SignInAttempt> RequireAttemptAsync(string? secret, CancellationToken ct)
    {
        var attempt = string.IsNullOrEmpty(secret) ? null : await attempts.GetByHashAsync(tokenFactory.Hash(secret), ct);
        // 422, not 401: a 401 would make the app think a signed-in session ended.
        return attempt is not null && attempt.IsLive(clock.UtcNow) ? attempt : throw new InvalidStateException(ExpiredMessage);
    }

    private async Task<SignInAttempt> RequireVerifiedAsync(string? secret, CancellationToken ct)
    {
        var attempt = await RequireAttemptAsync(secret, ct);
        return attempt.VerifiedAt is not null ? attempt : throw new InvalidStateException(ExpiredMessage);
    }

    /// <summary>
    /// A link or a confirmation acts on the account that started it, so the cookie alone is not enough: on a shared
    /// browser it may outlive that person's session, and the next person's Google account would open their user.
    /// </summary>
    private static void RequireSameCaller(SignInAttempt attempt, Guid? userId)
    {
        if (attempt.Purpose == SignInPurpose.SignIn)
        {
            return;
        }

        if (userId is null)
        {
            // 401, so the app renews an access token that ran out meanwhile and asks again.
            throw new AuthenticationFailedException("Sign in first.");
        }

        if (attempt.UserId != userId)
        {
            throw new InvalidStateException(ExpiredMessage);
        }
    }

    private async Task<User> RequireUserAsync(Guid? userId, CancellationToken ct) =>
        (userId is { } id ? await users.GetByIdAsync(id, ct) : null) ?? throw new AuthenticationFailedException("Sign in first.");

    private bool IsConfigured(SignInProvider provider) => providers.Any(p => p.Provider == provider && p.IsConfigured);

    private IExternalIdentityProvider RequireProvider(SignInProvider provider) =>
        providers.FirstOrDefault(p => p.Provider == provider && p.IsConfigured) ?? throw new InvalidStateException($"{provider} sign-in is not set up.");

    /// <summary>
    /// State, nonce and PKCE verifier are all derived from the one secret in the browser's cookie, so none is stored
    /// and none of them reveals the secret or each other.
    /// </summary>
    private ExternalChallenge ChallengeFor(string secret) =>
        new(tokenFactory.Hash($"state:{secret}"), tokenFactory.Hash($"nonce:{secret}"), tokenFactory.Hash($"pkce:{secret}"));

    private string HashCode(string secret, string code) => tokenFactory.Hash($"code:{secret}:{code}");

    private static bool SameText(string a, string b) => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    /// <summary>A suggestion for the sign-up form only; Apple's comes through the browser, so it is not trusted.</summary>
    private static string? CleanName(string? name)
    {
        var clean = name is null ? string.Empty : new string([.. name.Where(c => !char.IsControl(c))]).Trim();
        return clean.Length switch { 0 => null, > 40 => clean[..40].Trim(), _ => clean };
    }
}
