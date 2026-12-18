using System.ComponentModel.DataAnnotations;

namespace Pickup.Api.Infrastructure.Auth;

public sealed class JwtOptions
{
    public const string SectionName = "Jwt";

    [Required]
    public string Issuer { get; init; } = "pickup-api";

    [Required]
    public string Audience { get; init; } = "pickup-web";

    /// <summary>HMAC-SHA256 key, at least 32 bytes. Comes from an environment variable, never from the repo.</summary>
    [Required, MinLength(32)]
    public string SigningKey { get; init; } = string.Empty;

    [Range(1, 120)]
    public int AccessTokenMinutes { get; init; } = 15;
}
