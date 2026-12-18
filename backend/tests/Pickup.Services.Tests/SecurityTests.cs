using Pickup.Core.Entities;
using Pickup.Services.Security;

namespace Pickup.Services.Tests;

public sealed class SecurityTests
{
    [Fact]
    public void Argon2VerifiesOnlyTheRightPassword()
    {
        var hasher = new Argon2PasswordHasher();
        var hash = hasher.Hash("correct horse battery");
        Assert.StartsWith("argon2id$", hash, StringComparison.Ordinal);
        Assert.DoesNotContain("correct horse", hash, StringComparison.Ordinal);
        Assert.True(hasher.Verify("correct horse battery", hash));
        Assert.False(hasher.Verify("wrong", hash));
        Assert.False(hasher.Verify("x", "not-a-hash"));
        // Random salt: same password, different hash.
        Assert.NotEqual(hash, hasher.Hash("correct horse battery"));
    }

    [Fact]
    public void SecretTokensAreUniqueAndStoredOnlyAsHash()
    {
        var factory = new SecretTokenFactory();
        var (raw, hash) = factory.Create();
        Assert.Equal(factory.Hash(raw), hash);
        Assert.NotEqual(raw, hash);
        Assert.Equal(64, hash.Length);
        Assert.NotEqual(raw, factory.Create().RawToken);
    }

    [Fact]
    public void FiveFailedLoginsLockTheAccount()
    {
        var now = DateTimeOffset.UtcNow;
        var user = new User();
        for (var i = 0; i < User.MaxFailedLogins - 1; i++)
        {
            user.RegisterFailedLogin(now);
        }

        Assert.False(user.IsLockedOut(now));
        user.RegisterFailedLogin(now);
        Assert.True(user.IsLockedOut(now));
        Assert.False(user.IsLockedOut(now + User.LockoutDuration + TimeSpan.FromSeconds(1)));
    }
}
