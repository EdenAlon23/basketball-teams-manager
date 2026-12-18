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

    [Theory]
    [InlineData("\"Host=ep-x-pooler.neon.tech;Database=neondb;Username=u;Password=p;SSL Mode=VerifyFull;Channel Binding=Require;\"")]
    [InlineData("'postgresql://u:p@ep-x-pooler.neon.tech/neondb?sslmode=require&channel_binding=require'")]
    [InlineData("var connString = \"Host=ep-x-pooler.neon.tech;Database=neondb;Username=u;Password=p;SSL Mode=VerifyFull;Channel Binding=Require;\";")]
    [InlineData("Host=ep-x-pooler.neon.tech;\r\n  Database=neondb;\n  Username=u;\n  Password=p;\n  SSL Mode=VerifyFull;\n  Channel Binding=Require;\n")]
    [InlineData("psql 'postgresql://u:p@ep-x-pooler.neon.tech/neondb?sslmode=require'\n")]
    public void PastedValuesWithQuotesOrPrefixesAreCleaned(string pasted)
    {
        var result = new Npgsql.NpgsqlConnectionStringBuilder(ConnectionStrings.Normalize(pasted));
        Assert.Equal("ep-x-pooler.neon.tech", result.Host);
        Assert.Equal("neondb", result.Database);
        Assert.Equal("p", result.Password);
    }

    [Fact]
    public void GarbageFailsWithoutEchoingTheValue()
    {
        var error = Assert.Throws<InvalidOperationException>(() => ConnectionStrings.Normalize("not a connection string with secret123"));
        Assert.DoesNotContain("secret123", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void AnNpgsqlStringIsLeftAsIs()
    {
        var result = new Npgsql.NpgsqlConnectionStringBuilder(ConnectionStrings.Normalize("Host=localhost;Database=x;Username=u;Password=p"));
        Assert.Equal("localhost", result.Host);
        Assert.Equal("p", result.Password);
    }

    [Fact]
    public void Describe_never_contains_the_password()
    {
        var shape = ConnectionStrings.Describe("Host=ep-x.neon.tech;Database=neondb;Username=u;Password=SuperSecret123");
        Assert.DoesNotContain("SuperSecret123", shape, StringComparison.Ordinal);
        Assert.Contains("Password", shape, StringComparison.Ordinal);
    }
}
