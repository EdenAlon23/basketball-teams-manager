using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

public sealed class ConnectionStringTests
{
    [Fact]
    public void APostgresUrlBecomesAnNpgsqlStringWithTls()
    {
        var result = ConnectionStrings.Normalize("postgresql://neondb_owner:p%40ss@ep-cool-1-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
        Assert.Contains("Host=ep-cool-1-pooler.eu-central-1.aws.neon.tech", result, StringComparison.Ordinal);
        Assert.Contains("Database=neondb", result, StringComparison.Ordinal);
        Assert.Contains("Username=neondb_owner", result, StringComparison.Ordinal);
        Assert.Contains("Password=p@ss", result, StringComparison.Ordinal);
        Assert.Contains("SSL Mode=Require", result, StringComparison.Ordinal);
    }

    [Fact]
    public void AnNpgsqlStringIsLeftAsIs()
    {
        const string value = "Host=localhost;Database=x;Username=u;Password=p";
        Assert.Equal(value, ConnectionStrings.Normalize(value));
    }
}
