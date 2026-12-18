namespace Pickup.Core.Dtos;

public sealed record RegisterRequest(string FullName, string Email, string Password);

public sealed record LoginRequest(string Email, string Password);

public sealed record UserDto(Guid Id, string FullName, string? Email, string? Username);

/// <summary>A shared login for a whole team: one username and password that every member of the team uses.</summary>
public sealed record TeamRegisterRequest(string Username, string Password);

public sealed record TeamLoginRequest(string Username, string Password);

/// <summary>Response body. The refresh token is never here: it travels only in an HttpOnly cookie.</summary>
public sealed record AuthResponse(string AccessToken, DateTimeOffset AccessTokenExpiresAt, UserDto User);

/// <summary>Internal result: the body plus the raw refresh token for the cookie.</summary>
public sealed record AuthResult(AuthResponse Response, string RefreshToken, DateTimeOffset RefreshTokenExpiresAt);
