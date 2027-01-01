namespace Pickup.Core.Dtos;

/// <summary>
/// What a person agrees to when an account is made: the privacy policy version they were shown, and their age group.
/// Under 18 needs a parent's or guardian's agreement (Israeli Capacity Law; GDPR art. 8).
/// </summary>
public sealed record PrivacyConsent(string PolicyVersion, bool IsAdult, bool GuardianConsent);

public sealed record RegisterRequest(string FullName, string Email, string Password, PrivacyConsent? Consent = null);

public sealed record LoginRequest(string Email, string Password);

public sealed record UserDto(
    Guid Id,
    string FullName,
    string? Email,
    string? Username,
    string? PrivacyPolicyVersion = null,
    bool IsMinor = false,
    bool ProfileIsPublic = false);

/// <summary>
/// Opens a new team. With TeamName it is the manager's own profile (DisplayName, username, password) that owns
/// the team; without it, the older shared team login whose username is the team name.
/// </summary>
public sealed record TeamRegisterRequest(string Username, string Password, string? TeamName = null, string? DisplayName = null, PrivacyConsent? Consent = null);

public sealed record TeamLoginRequest(string Username, string Password);

/// <summary>Creates a personal player profile from an invite link and joins that team with it.</summary>
public sealed record InviteRegisterRequest(string Token, string DisplayName, string Username, string Password, PrivacyConsent? Consent = null);

/// <summary>
/// A player's public profile: for each team the player linked, a redacted copy of that team's data that holds
/// only this player, the finished games they played and their own events (other players' ids are removed).
/// </summary>
public sealed record PublicProfileDto(string DisplayName, string Username, IReadOnlyList<ProfileTeamDto> Teams);

public sealed record ProfileTeamDto(string TeamName, string PlayerRef, System.Text.Json.JsonElement? Data);

/// <summary>Response body. The refresh token is never here: it travels only in an HttpOnly cookie.</summary>
public sealed record AuthResponse(string AccessToken, DateTimeOffset AccessTokenExpiresAt, UserDto User);

/// <summary>Internal result: the body plus the raw refresh token for the cookie.</summary>
public sealed record AuthResult(AuthResponse Response, string RefreshToken, DateTimeOffset RefreshTokenExpiresAt);

/// <summary>Shows or hides the caller's public player page.</summary>
public sealed record SetProfileVisibilityRequest(bool IsPublic);

/// <summary>
/// Deleting an account asks for the password again, so a phone left open can't do it. An account without a password
/// confirms with Google, Apple or an e-mail code first.
/// </summary>
public sealed record DeleteAccountRequest(string? Password = null);

/// <summary>Everything the server keeps about one person (Privacy Protection Law s.13; GDPR arts. 15 and 20).</summary>
public sealed record AccountExportDto(
    DateTimeOffset ExportedAt,
    AccountExportUserDto Account,
    IReadOnlyList<AccountExportTeamDto> Teams,
    IReadOnlyList<AccountExportRsvpDto> Rsvps,
    IReadOnlyList<AccountExportSessionDto> Sessions,
    IReadOnlyList<AccountExportLinkedAccountDto> LinkedAccounts);

public sealed record AccountExportUserDto(
    Guid Id,
    string FullName,
    string? Email,
    string? Username,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastLoginAt,
    string? PrivacyPolicyVersion,
    DateTimeOffset? PrivacyConsentAt,
    bool IsMinor,
    DateTimeOffset? GuardianConsentAt,
    bool ProfileIsPublic,
    DateTimeOffset? EmailVerifiedAt);

/// <summary>A linked Google or Apple account: the provider's id for the person and the address it gave.</summary>
public sealed record AccountExportLinkedAccountDto(string Provider, string Subject, string? Email, DateTimeOffset LinkedAt, DateTimeOffset? LastUsedAt);

/// <summary>One team: the membership, and if a player is linked, that player's card, photo and games.</summary>
public sealed record AccountExportTeamDto(
    string TeamName,
    string Role,
    DateTimeOffset JoinedAt,
    string? PlayerRef,
    bool PlayerApproved,
    System.Text.Json.JsonElement? PlayerData);

public sealed record AccountExportRsvpDto(string TeamName, string SessionRef, string DisplayName, string Status, DateTimeOffset RespondedAt);

/// <summary>A sign-in session (refresh token). The token itself is never stored, only when and from which address.</summary>
public sealed record AccountExportSessionDto(DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, DateTimeOffset? RevokedAt, string? IpAddress);
