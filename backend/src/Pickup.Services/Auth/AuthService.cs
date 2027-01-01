using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;
using Pickup.Services.Validation;

namespace Pickup.Services.Auth;

public interface IAuthService
{
    Task<AuthResult> RegisterAsync(RegisterRequest request, string? ipAddress, CancellationToken ct);

    Task<AuthResult> LoginAsync(LoginRequest request, string? ipAddress, CancellationToken ct);

    Task<AuthResult> RegisterTeamAsync(TeamRegisterRequest request, string? ipAddress, CancellationToken ct);

    Task<AuthResult> LoginTeamAsync(TeamLoginRequest request, string? ipAddress, CancellationToken ct);

    /// <summary>Creates a personal player profile from an invite link, joins that team, and signs in.</summary>
    Task<AuthResult> RegisterWithInviteAsync(InviteRegisterRequest request, string? ipAddress, CancellationToken ct);

    /// <summary>A new profile from a session's "are you coming" link: creates it and joins that team.</summary>
    Task<AuthResult> RegisterWithRsvpAsync(RsvpRegisterRequest request, string? ipAddress, CancellationToken ct);

    Task<AuthResult> RefreshAsync(string rawRefreshToken, string? ipAddress, CancellationToken ct);

    Task LogoutAsync(string? rawRefreshToken, CancellationToken ct);

    Task<UserDto> GetCurrentUserAsync(Guid userId, CancellationToken ct);
}

internal sealed class AuthService(
    IUserRepository users,
    IOrganizationRepository organizations,
    IRefreshTokenRepository refreshTokens,
    IUnitOfWork unitOfWork,
    IPasswordHasher passwordHasher,
    IAccessTokenIssuer accessTokenIssuer,
    ISecretTokenFactory tokenFactory,
    IValidator<RegisterRequest> registerValidator,
    IValidator<LoginRequest> loginValidator,
    IValidator<TeamRegisterRequest> teamRegisterValidator,
    IValidator<TeamLoginRequest> teamLoginValidator,
    IValidator<InviteRegisterRequest> inviteRegisterValidator,
    IValidator<RsvpRegisterRequest> rsvpRegisterValidator,
    Organizations.IOrganizationService organizationService,
    Rsvps.IRsvpService rsvpService,
    IClock clock) : IAuthService
{
    public static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(14);

    /// <summary>
    /// A rotated token presented again this soon is a race, not theft (two requests refreshed at once), even when
    /// its successor was already rotated once more.
    /// </summary>
    public static readonly TimeSpan RotationGrace = TimeSpan.FromSeconds(120);

    /// <summary>
    /// How long a rotated token still works when its successor was never used: the answer to its refresh was lost
    /// (the host was waking up) and the phone retries once it is unlocked. Bounded, so a copied old token can't be
    /// cashed in for days; the web app also checks the host is awake before it refreshes, so such losses are rare.
    /// </summary>
    public static readonly TimeSpan LostAnswerWindow = TimeSpan.FromMinutes(15);

    // Verifying against a real hash when the e-mail is unknown keeps the response time equal to a wrong
    // password, so the login endpoint cannot be used to discover which e-mails are registered.
    private static readonly Lazy<string> DummyHash = new(() => new Security.Argon2PasswordHasher().Hash(Guid.NewGuid().ToString()));

    public async Task<AuthResult> RegisterAsync(RegisterRequest request, string? ipAddress, CancellationToken ct)
    {
        await registerValidator.EnsureValidAsync(request, ct);
        var email = NormalizeEmail(request.Email);
        if (await users.EmailExistsAsync(email, ct))
        {
            throw new ConflictException("An account with this e-mail already exists.");
        }

        var now = clock.UtcNow;
        var user = new User
        {
            Id = Guid.CreateVersion7(),
            Email = email,
            FullName = request.FullName.Trim(),
            PasswordHash = passwordHasher.Hash(request.Password),
            CreatedAt = now,
            LastLoginAt = now,
        };
        ApplyConsent(user, request.Consent!, now);
        users.Add(user);
        var result = IssueTokens(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);
        return result;
    }

    public async Task<AuthResult> LoginAsync(LoginRequest request, string? ipAddress, CancellationToken ct)
    {
        await loginValidator.EnsureValidAsync(request, ct);
        var user = await users.GetByEmailAsync(NormalizeEmail(request.Email), ct);
        return await SignInAsync(user, request.Password, ipAddress, ct);
    }

    public async Task<AuthResult> RegisterTeamAsync(TeamRegisterRequest request, string? ipAddress, CancellationToken ct)
    {
        await teamRegisterValidator.EnsureValidAsync(request, ct);
        var displayName = string.IsNullOrWhiteSpace(request.DisplayName) ? request.Username.Trim() : request.DisplayName.Trim();
        var teamName = string.IsNullOrWhiteSpace(request.TeamName) ? request.Username.Trim() : request.TeamName.Trim();
        var username = NormalizeUsername(request.Username.Trim());
        if (await users.UsernameExistsAsync(username, ct))
        {
            throw new ConflictException(request.TeamName is null ? "This team name is already taken." : "This username is already taken.");
        }

        var now = clock.UtcNow;
        var user = new User
        {
            Id = Guid.CreateVersion7(),
            Username = username,
            FullName = displayName,
            PasswordHash = passwordHasher.Hash(request.Password),
            CreatedAt = now,
            LastLoginAt = now,
        };
        ApplyConsent(user, request.Consent!, now);
        users.Add(user);
        // The new team is owned by this login (the manager), so it can invite the players right away.
        Organizations.OrganizationService.AddWithOwner(organizations, user.Id, teamName, tokenFactory.CreateSlug(), now);
        var result = IssueTokens(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);
        return result;
    }

    public async Task<AuthResult> LoginTeamAsync(TeamLoginRequest request, string? ipAddress, CancellationToken ct)
    {
        await teamLoginValidator.EnsureValidAsync(request, ct);
        var user = await users.GetByUsernameAsync(NormalizeUsername(request.Username), ct);
        return await SignInAsync(user, request.Password, ipAddress, ct);
    }

    public async Task<AuthResult> RegisterWithInviteAsync(InviteRegisterRequest request, string? ipAddress, CancellationToken ct)
    {
        await inviteRegisterValidator.EnsureValidAsync(request, ct);
        // Check the link before creating anything, so a wrong or expired code leaves no account behind.
        await organizationService.PreviewInvitationAsync(request.Token, ct);
        return await CreateProfileAsync(request.DisplayName, request.Username, request.Password, request.Consent!, ipAddress, user => organizationService.AddToTeamAsync(user, request.Token, ct), ct);
    }

    public async Task<AuthResult> RegisterWithRsvpAsync(RsvpRegisterRequest request, string? ipAddress, CancellationToken ct)
    {
        await rsvpRegisterValidator.EnsureValidAsync(request, ct);
        await rsvpService.EnsureUsableAsync(request.Token, ct);
        return await CreateProfileAsync(request.DisplayName, request.Username, request.Password, request.Consent!, ipAddress, user => rsvpService.AddToTeamAsync(user.Id, request.Token, ct), ct);
    }

    /// <summary>
    /// Creates a profile and its place in a team (<paramref name="addToTeam"/>) in one save. If the team can't take
    /// the person, no account stays behind holding the username; and when a whole team opens one link at the same
    /// moment, the ones who collided are tried again instead of being refused.
    /// </summary>
    private Task<AuthResult> CreateProfileAsync(string displayName, string rawUsername, string password, PrivacyConsent consent, string? ipAddress, Func<User, Task> addToTeam, CancellationToken ct)
    {
        // Slow on purpose, so done once and not on every try.
        var passwordHash = new Lazy<string>(() => passwordHasher.Hash(password));
        return unitOfWork.RetryOnConflictAsync(() => CreateProfileOnceAsync(displayName, rawUsername, passwordHash, consent, ipAddress, addToTeam, ct), ct);
    }

    private async Task<AuthResult> CreateProfileOnceAsync(string displayName, string rawUsername, Lazy<string> passwordHash, PrivacyConsent consent, string? ipAddress, Func<User, Task> addToTeam, CancellationToken ct)
    {
        var username = NormalizeUsername(rawUsername.Trim());
        if (await users.UsernameExistsAsync(username, ct))
        {
            throw new ConflictException("This username is already taken.");
        }

        var now = clock.UtcNow;
        var user = new User
        {
            Id = Guid.CreateVersion7(),
            Username = username,
            FullName = displayName.Trim(),
            PasswordHash = passwordHash.Value,
            CreatedAt = now,
            LastLoginAt = now,
        };
        ApplyConsent(user, consent, now);
        users.Add(user);
        await addToTeam(user);
        var result = IssueTokens(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);
        return result;
    }

    public async Task<AuthResult> RefreshAsync(string rawRefreshToken, string? ipAddress, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var stored = await refreshTokens.GetByHashAsync(tokenFactory.Hash(rawRefreshToken), ct)
            ?? throw new AuthenticationFailedException("Session expired.");
        var user = stored.User;
        if (user is null || !user.IsActive)
        {
            throw new AuthenticationFailedException("Session expired.");
        }

        if (stored.IsActive(now))
        {
            var result = IssueTokens(user, ipAddress, now, out var replacement);
            stored.RevokedAt = now;
            stored.ReplacedByTokenId = replacement.Id;
            await unitOfWork.SaveChangesAsync(ct);
            return result;
        }

        // Ended by signing out (no successor) or past its lifetime: that session is over.
        if (stored.RevokedAt is not { } revokedAt || stored.ReplacedByTokenId is not { } nextId || stored.ExpiresAt <= now)
        {
            throw new AuthenticationFailedException("Session expired.");
        }

        // A rotated token came back. Find the newest token of its chain.
        var tip = await refreshTokens.GetByIdAsync(nextId, ct);
        var successorNeverUsed = true;
        for (var hops = 0; tip is { RevokedAt: not null, ReplacedByTokenId: { } after } && hops < MaxChainHops; hops++)
        {
            tip = await refreshTokens.GetByIdAsync(after, ct);
            successorNeverUsed = false;
        }

        // The device never got (or never used) the token that replaced this one: the answer to its last refresh
        // was lost, say while the host was waking up, and the phone retries within the window. Two refreshes
        // racing are the same case. Either way the session goes on and the chain keeps one live token.
        var since = now - revokedAt;
        if (tip is not null && tip.IsActive(now) && (since <= RotationGrace || (successorNeverUsed && since <= LostAnswerWindow)))
        {
            var result = IssueTokens(user, ipAddress, now, out var replacement);
            tip.RevokedAt = now;
            tip.ReplacedByTokenId = replacement.Id;
            await unitOfWork.SaveChangesAsync(ct);
            return result;
        }

        // An old token whose successor was already used again: it was probably copied. End this chain only, so
        // the other devices of a shared team login stay signed in.
        if (tip is not null && tip.IsActive(now))
        {
            tip.RevokedAt = now;
            await unitOfWork.SaveChangesAsync(ct);
        }

        throw new AuthenticationFailedException("Session expired.");
    }

    /// <summary>A bound on following a token chain, so a corrupt chain cannot loop.</summary>
    private const int MaxChainHops = 64;

    public async Task LogoutAsync(string? rawRefreshToken, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(rawRefreshToken))
        {
            return;
        }

        var stored = await refreshTokens.GetByHashAsync(tokenFactory.Hash(rawRefreshToken), ct);
        if (stored is { RevokedAt: null })
        {
            stored.RevokedAt = clock.UtcNow;
            await unitOfWork.SaveChangesAsync(ct);
        }
    }

    public async Task<UserDto> GetCurrentUserAsync(Guid userId, CancellationToken ct)
    {
        var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
        return ToDto(user);
    }

    internal static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();

    /// <summary>NFKC so look-alike Unicode forms of the same name collide; lower case so "Team" equals "team".</summary>
    internal static string NormalizeUsername(string username) =>
        username.Trim().Normalize(System.Text.NormalizationForm.FormKC).ToLowerInvariant();

    internal static UserDto ToDto(User user) =>
        new(user.Id, user.FullName, user.Email, user.Username, user.PrivacyPolicyVersion, user.IsMinor, user.ProfileIsPublic && !user.IsMinor);

    /// <summary>Records an accepted (already validated) consent. Becoming a minor hides the public profile.</summary>
    internal static void ApplyConsent(User user, PrivacyConsent consent, DateTimeOffset now)
    {
        user.PrivacyPolicyVersion = consent.PolicyVersion;
        user.PrivacyConsentAt = now;
        user.IsMinor = !consent.IsAdult;
        user.GuardianConsentAt = user.IsMinor ? now : null;
        if (user.IsMinor)
        {
            user.ProfileIsPublic = false;
        }
    }

    /// <summary>One sign-in path for e-mail and team logins, so lockout and timing rules cannot drift apart.</summary>
    private async Task<AuthResult> SignInAsync(User? user, string password, string? ipAddress, CancellationToken ct)
    {
        var now = clock.UtcNow;
        if (user is null)
        {
            passwordHasher.Verify(password, DummyHash.Value);
            throw new AuthenticationFailedException();
        }

        if (user.IsLockedOut(now))
        {
            throw new AccountLockedException(user.LockoutEndUtc!.Value);
        }

        if (!passwordHasher.Verify(password, user.PasswordHash) || !user.IsActive)
        {
            user.RegisterFailedLogin(now);
            await unitOfWork.SaveChangesAsync(ct);
            throw new AuthenticationFailedException();
        }

        user.RegisterSuccessfulLogin(now);
        var result = IssueTokens(user, ipAddress, now, out _);
        await unitOfWork.SaveChangesAsync(ct);
        return result;
    }

    private AuthResult IssueTokens(User user, string? ipAddress, DateTimeOffset now, out RefreshToken refreshToken)
    {
        var (accessToken, accessExpires) = accessTokenIssuer.Issue(user);
        var (raw, hash) = tokenFactory.Create();
        refreshToken = new RefreshToken
        {
            Id = Guid.CreateVersion7(),
            UserId = user.Id,
            TokenHash = hash,
            CreatedAt = now,
            ExpiresAt = now.Add(RefreshTokenLifetime),
            CreatedByIp = ipAddress,
        };
        refreshTokens.Add(refreshToken);
        var dto = ToDto(user);
        return new AuthResult(new AuthResponse(accessToken, accessExpires, dto), raw, refreshToken.ExpiresAt);
    }
}
