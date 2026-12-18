namespace Pickup.Core.Dtos;

public sealed record RegisterRequest(string FullName, string Email, string Password);

public sealed record LoginRequest(string Email, string Password);

public sealed record UserDto(Guid Id, string FullName, string? Email, string? Username);

/// <summary>
/// Opens a new team. With TeamName it is the manager's own profile (DisplayName, username, password) that owns
/// the team; without it, the older shared team login whose username is the team name.
/// </summary>
public sealed record TeamRegisterRequest(string Username, string Password, string? TeamName = null, string? DisplayName = null);

public sealed record TeamLoginRequest(string Username, string Password);

/// <summary>Creates a personal player profile from an invite link and joins that team with it.</summary>
public sealed record InviteRegisterRequest(string Token, string DisplayName, string Username, string Password);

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
