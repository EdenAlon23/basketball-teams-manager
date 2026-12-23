using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;

namespace Pickup.Services.Auth;

/// <summary>Opens a session (access token + refresh token) the same way for every sign-in method. The caller saves.</summary>
internal interface ISessionIssuer
{
    AuthResult Issue(User user, string? ipAddress, DateTimeOffset now, out RefreshToken refreshToken);
}

internal sealed class SessionIssuer(IRefreshTokenRepository refreshTokens, IAccessTokenIssuer accessTokenIssuer, ISecretTokenFactory tokenFactory) : ISessionIssuer
{
    public static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(14);

    public AuthResult Issue(User user, string? ipAddress, DateTimeOffset now, out RefreshToken refreshToken)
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
            CredentialsVersion = user.CredentialsVersion,
        };
        refreshTokens.Add(refreshToken);
        var dto = AuthService.ToDto(user);
        return new AuthResult(new AuthResponse(accessToken, accessExpires, dto), raw, refreshToken.ExpiresAt);
    }
}
