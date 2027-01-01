using Pickup.Core.Entities;

namespace Pickup.Core.Dtos;

/// <summary>Which ways to sign in this server is set up for. The app hides the others.</summary>
public sealed record SignInProvidersDto(bool Google, bool Apple, bool Email);

/// <summary>
/// Starts a sign-in with Google or Apple. Link and Confirm need a signed-in caller; Link also needs the account's
/// password (or a fresh Confirm when it has none), so a phone left open can't be used to add a way in.
/// </summary>
public sealed record StartExternalSignInRequest(SignInPurpose Purpose = SignInPurpose.SignIn, string? Password = null);

public sealed record StartExternalSignInResponse(string Url);

/// <summary>Sends a 6-digit code. For Confirm the address is the account's own, so Email is not needed.</summary>
public sealed record StartEmailSignInRequest(string? Email, SignInPurpose Purpose = SignInPurpose.SignIn, string? Password = null);

public sealed record VerifyEmailCodeRequest(string Code);

public enum SignInStatus
{
    /// <summary>The account was found: Auth holds the session.</summary>
    SignedIn,

    /// <summary>Proven, but no account here yet: open a new one or link an existing one.</summary>
    NeedsAccount,

    Linked,
    Confirmed,
}

/// <param name="LikelyProvider">Another way in that already uses the same address, so the app can point to it.</param>
public sealed record SignInOutcomeDto(
    SignInStatus Status,
    SignInProvider Provider,
    AuthResponse? Auth = null,
    string? DisplayName = null,
    string? Email = null,
    SignInProvider? LikelyProvider = null);

/// <summary>Internal result: the body, plus the session for the refresh cookie when signed in.</summary>
public sealed record SignInOutcome(SignInOutcomeDto Body, AuthResult? Session = null);

/// <summary>
/// Opens an account for a proven identity, with no password. Exactly one of: a new team, a team invite, or a
/// session link. Consent and age are asked like in every other sign-up.
/// </summary>
public sealed record IdentityRegisterRequest(
    string DisplayName,
    string? TeamName = null,
    string? InviteToken = null,
    string? RsvpToken = null,
    PrivacyConsent? Consent = null);

public sealed record LinkedAccountDto(SignInProvider Provider, string? Email, DateTimeOffset LinkedAt);

public sealed record SignInMethodsDto(string? Username, bool HasPassword, string? Email, bool EmailVerified, IReadOnlyList<LinkedAccountDto> Linked);

/// <summary>Sets a first password (with a username when the account has none) or replaces the current one.</summary>
public sealed record SetPasswordRequest(string NewPassword, string? Username = null, string? CurrentPassword = null);

public sealed record RemoveSignInMethodRequest(string? Password = null);
