using Pickup.Core.Entities;

namespace Pickup.Core.Abstractions;

/// <summary>Abstracts "now" so time-based rules (lockout, invite expiry) are deterministic in tests.</summary>
public interface IClock
{
    DateTimeOffset UtcNow { get; }
}

public interface IPasswordHasher
{
    string Hash(string password);

    bool Verify(string password, string encodedHash);
}

/// <summary>Issues short-lived access tokens. Implemented in the API layer (JWT), so Services stay HTTP-agnostic.</summary>
public interface IAccessTokenIssuer
{
    (string Token, DateTimeOffset ExpiresAt) Issue(User user);
}

/// <summary>Creates opaque random tokens (refresh tokens, invite links) and their SHA-256 hashes for storage.</summary>
public interface ISecretTokenFactory
{
    (string RawToken, string TokenHash) Create();

    string Hash(string rawToken);

    /// <summary>A random URL handle such as "team-k3x9q2m7ab" for organizations created without one.</summary>
    string CreateSlug();
}

/// <summary>Commits the changes tracked by the repositories in one transaction.</summary>
public interface IUnitOfWork
{
    Task SaveChangesAsync(CancellationToken ct);

    /// <summary>
    /// Runs <paramref name="work"/> in one database transaction, so work that has to save in more than one step
    /// (for example to free a unique name before another row takes it) still commits or fails as a whole.
    /// </summary>
    Task InTransactionAsync(Func<Task> work, CancellationToken ct);
}

/// <summary>What Google or Apple vouched for.</summary>
/// <param name="EmailIsProven">The provider is the authority on this address, so the person may be told it is already in use here.</param>
public sealed record ExternalIdentity(string Subject, string? Email, bool EmailIsProven, string? DisplayName);

/// <summary>The one-time values that tie a provider's answer to the browser that asked.</summary>
public sealed record ExternalChallenge(string State, string Nonce, string CodeVerifier);

/// <summary>Sign-in at Google or Apple (OpenID Connect, authorization code flow). Implemented in the API layer.</summary>
public interface IExternalIdentityProvider
{
    SignInProvider Provider { get; }

    /// <summary>False until its keys are configured.</summary>
    bool IsConfigured { get; }

    Task<string> BuildSignInUrlAsync(ExternalChallenge challenge, CancellationToken ct);

    /// <summary>Trades the code for an ID token and checks it. Throws AuthenticationFailedException when anything is off.</summary>
    Task<ExternalIdentity> RedeemAsync(string code, ExternalChallenge challenge, CancellationToken ct);
}

/// <summary>Sends the sign-in codes. Implemented in the API layer.</summary>
public interface IEmailSender
{
    bool IsConfigured { get; }

    /// <summary>True when the mail service accepted the message.</summary>
    Task<bool> SendAsync(string to, string subject, string text, string html, CancellationToken ct);
}
