using System.Globalization;
using System.Security.Cryptography;
using System.Text;

using Konscious.Security.Cryptography;

using Pickup.Core.Abstractions;

namespace Pickup.Services.Security;

/// <summary>
/// Argon2id: memory-hard, so GPU/ASIC brute force is expensive (OWASP's first choice for password storage).
/// Encoded as "argon2id$v=19$m=65536,t=3,p=1$salt$hash" so the cost can be raised later without breaking old hashes.
/// </summary>
internal sealed class Argon2PasswordHasher : IPasswordHasher
{
    private const int SaltSize = 16;
    private const int HashSize = 32;
    private const int MemoryKb = 64 * 1024;
    private const int Iterations = 3;
    private const int Parallelism = 1;

    public string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Compute(password, salt, MemoryKb, Iterations, Parallelism);
        return $"argon2id$v=19$m={MemoryKb},t={Iterations},p={Parallelism}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    public bool Verify(string password, string encodedHash)
    {
        var parts = encodedHash.Split('$');
        if (parts.Length != 5 || parts[0] != "argon2id")
        {
            return false;
        }

        var p = parts[2].Split(',').Select(x => x.Split('=')).ToDictionary(kv => kv[0], kv => int.Parse(kv[1], CultureInfo.InvariantCulture));
        var actual = Compute(password, Convert.FromBase64String(parts[3]), p["m"], p["t"], p["p"]);

        // Constant-time comparison: timing must not leak how many bytes matched.
        return CryptographicOperations.FixedTimeEquals(actual, Convert.FromBase64String(parts[4]));
    }

    private static byte[] Compute(string password, byte[] salt, int memoryKb, int iterations, int parallelism)
    {
        using var argon = new Argon2id(Encoding.UTF8.GetBytes(password))
        {
            Salt = salt,
            MemorySize = memoryKb,
            Iterations = iterations,
            DegreeOfParallelism = parallelism,
        };
        return argon.GetBytes(HashSize);
    }
}
