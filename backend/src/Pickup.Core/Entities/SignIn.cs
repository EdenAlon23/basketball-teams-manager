namespace Pickup.Core.Entities;

/// <summary>How a person can prove who they are, besides a username and password.</summary>
public enum SignInProvider
{
    Email,
    Google,
    Apple,
}

public enum SignInPurpose
{
    /// <summary>Sign in, or open a new account.</summary>
    SignIn,

    /// <summary>Add this way of signing in to the account that is already signed in.</summary>
    Link,

    /// <summary>Prove again it is the same person, before a sensitive change to an account with no password.</summary>
    Confirm,
}

/// <summary>A Google or Apple account linked to a user. Matched by the provider's permanent id, never by e-mail.</summary>
public sealed class ExternalLogin
{
    public const int MaxSubjectLength = 255;

    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public SignInProvider Provider { get; set; }

    /// <summary>The provider's stable id for the person ("sub"). An e-mail can change hands, this can't.</summary>
    public string Subject { get; set; } = string.Empty;

    /// <summary>The address the provider gave, shown so the person can tell which account is linked.</summary>
    public string? Email { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
}

/// <summary>
/// One try at signing in with Google, Apple or an e-mail code, from the first tap until it is used. It belongs to the
/// browser that started it: that browser alone holds the secret, in an HttpOnly cookie, and only its hash is here.
/// </summary>
public sealed class SignInAttempt
{
    public const int MaxFailedCodes = 5;
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    /// <summary>After the identity is proven: time to fill in the sign-up form.</summary>
    public static readonly TimeSpan VerifiedLifetime = TimeSpan.FromMinutes(20);

    /// <summary>Spent and abandoned attempts are kept this long, to limit how many codes one address is sent.</summary>
    public static readonly TimeSpan Retention = TimeSpan.FromHours(24);

    public Guid Id { get; set; }
    public string SecretHash { get; set; } = string.Empty;
    public SignInProvider Provider { get; set; }
    public SignInPurpose Purpose { get; set; }

    /// <summary>The signed-in user, for <see cref="SignInPurpose.Link"/> and <see cref="SignInPurpose.Confirm"/>.</summary>
    public Guid? UserId { get; set; }

    /// <summary>The user's <see cref="User.CredentialsVersion"/> when this started. Worth nothing once that moved on.</summary>
    public int CredentialsVersion { get; set; }

    /// <summary>Hash of the browser's secret together with the code, so a copy of this table can't reveal the code.</summary>
    public string? CodeHash { get; set; }
    public int FailedCodes { get; set; }

    public string? Subject { get; set; }
    public string? Email { get; set; }

    /// <summary><see cref="Email"/> is this person's own, so they may be told it is already in use here.</summary>
    public bool EmailIsProven { get; set; }

    public string? DisplayName { get; set; }
    public DateTimeOffset? VerifiedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }

    public bool IsLive(DateTimeOffset now) => ExpiresAt > now;

    public void MarkVerified(DateTimeOffset now)
    {
        VerifiedAt = now;
        CodeHash = null;
        ExpiresAt = now.Add(VerifiedLifetime);
    }
}
