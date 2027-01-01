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
    /// Runs <paramref name="work"/> (read, decide, save) again from fresh data when another request changed the same
    /// rows first, so people who do the same thing at the same moment all get an answer instead of an error.
    /// Everything read or added so far is forgotten before each new try, so all of it must happen inside the work.
    /// </summary>
    Task<T> RetryOnConflictAsync<T>(Func<Task<T>> work, CancellationToken ct);

    /// <summary>
    /// Runs <paramref name="work"/> in one database transaction, so work that has to save in more than one step
    /// (for example to free a unique name before another row takes it) still commits or fails as a whole.
    /// </summary>
    Task InTransactionAsync(Func<Task> work, CancellationToken ct);
}
