namespace Pickup.Core.Entities;

public sealed class User
{
    public const int MaxFailedLogins = 5;
    public static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    public Guid Id { get; set; }
    /// <summary>A personal sign-in address. A code sent to it signs in only once it is verified.</summary>
    public string? Email { get; set; }

    /// <summary>When the person proved the address is theirs (with a code we sent to it).</summary>
    public DateTimeOffset? EmailVerifiedAt { get; set; }

    /// <summary>Shared team accounts sign in with a username instead (normalized: NFKC, lower case).</summary>
    public string? Username { get; set; }
    public string FullName { get; set; } = string.Empty;
    /// <summary>Empty for an account that signs in only with Google, Apple or a code to its e-mail.</summary>
    public string PasswordHash { get; set; } = string.Empty;

    /// <summary>
    /// Goes up when everything that opened this account so far must stop working (a new password, or its real owner
    /// taking it back). Sessions and half-finished links carry the number they were made under and die with it, so one
    /// saved at the same moment can't slip past the clean-up.
    /// </summary>
    public int CredentialsVersion { get; set; }

    public bool IsActive { get; set; } = true;
    public int FailedLoginCount { get; set; }
    public DateTimeOffset? LockoutEndUtc { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? LastLoginAt { get; set; }

    /// <summary>The privacy policy version this person accepted (<see cref="PrivacyPolicy.CurrentVersion"/>), or null.</summary>
    public string? PrivacyPolicyVersion { get; set; }

    public DateTimeOffset? PrivacyConsentAt { get; set; }

    /// <summary>Said they are under 18. A minor's profile can never be public.</summary>
    public bool IsMinor { get; set; }

    /// <summary>When a minor confirmed that a parent or guardian agreed. Null for adults.</summary>
    public DateTimeOffset? GuardianConsentAt { get; set; }

    /// <summary>The person chose to show their player page (#/p/username) to anyone with the link. Off by default.</summary>
    public bool ProfileIsPublic { get; set; }

    public bool HasCurrentConsent => PrivacyPolicyVersion == PrivacyPolicy.CurrentVersion;

    public ICollection<Membership> Memberships { get; set; } = [];

    /// <summary>The Google and Apple accounts linked to this one.</summary>
    public ICollection<ExternalLogin> ExternalLogins { get; set; } = [];

    public bool HasPassword => PasswordHash.Length > 0;

    public bool IsLockedOut(DateTimeOffset now) => LockoutEndUtc is { } end && end > now;

    /// <summary>Five wrong passwords in a row lock the account for 15 minutes (slows credential stuffing).</summary>
    public void RegisterFailedLogin(DateTimeOffset now)
    {
        FailedLoginCount++;
        if (FailedLoginCount >= MaxFailedLogins)
        {
            LockoutEndUtc = now.Add(LockoutDuration);
            FailedLoginCount = 0;
        }
    }

    public void RegisterSuccessfulLogin(DateTimeOffset now)
    {
        FailedLoginCount = 0;
        LockoutEndUtc = null;
        LastLoginAt = now;
    }
}

public sealed class RefreshToken
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    /// <summary>SHA-256 of the raw token. The raw value only ever exists in the user's HttpOnly cookie.</summary>
    public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public Guid? ReplacedByTokenId { get; set; }

    /// <summary><see cref="User.CredentialsVersion"/> when it was issued. An older one no longer works.</summary>
    public int CredentialsVersion { get; set; }
    public string? CreatedByIp { get; set; }

    public bool IsActive(DateTimeOffset now) => RevokedAt is null && ExpiresAt > now;
}

/// <summary>The privacy policy the app shows. A new version makes everyone accept again on their next visit.</summary>
public static class PrivacyPolicy
{
    public const string CurrentVersion = "2026-12-23";

    public const int MaxVersionLength = 20;
}
