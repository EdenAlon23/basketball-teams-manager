using System.Security.Cryptography;
using System.Text;

using Pickup.Core.Abstractions;

namespace Pickup.Services.Security;

internal sealed class SecretTokenFactory : ISecretTokenFactory
{
    public (string RawToken, string TokenHash) Create()
    {
        // 256 bits of entropy, URL-safe so it fits in a cookie or a link without encoding.
        var raw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return (raw, Hash(raw));
    }

    public string CreateSlug()
    {
        const string alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
        // 36^10 ≈ 3.6e15 handles: a clash is practically impossible, and the unique index would still catch it.
        return "team-" + RandomNumberGenerator.GetString(alphabet, 10);
    }

    // A fast hash is fine here (unlike passwords): the input already has 256 bits of entropy.
    public string Hash(string rawToken) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken)));
}
