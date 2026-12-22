using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Npgsql;

using Pickup.Core.Dtos;
using Pickup.Data.Persistence;

namespace Pickup.Api.IntegrationTests;

/// <summary>
/// Boots the real API against a real PostgreSQL database (a fresh, uniquely named one per factory),
/// because unique indexes and constraints cannot be tested with an in-memory provider.
/// The server comes from PICKUP_TEST_DB (CI: a postgres service container).
/// </summary>
public sealed class PickupApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string AllowedOrigin = "https://pickup.test";

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly string _connectionString = new NpgsqlConnectionStringBuilder(
        Environment.GetEnvironmentVariable("PICKUP_TEST_DB") ?? "Host=localhost;Port=5432;Username=pickup;Password=pickup_dev")
    { Database = $"pickup_test_{Guid.NewGuid():N}" }.ConnectionString;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:Default", _connectionString);
        builder.UseSetting("Jwt:SigningKey", "integration-test-signing-key-0123456789abcdef");
        builder.UseSetting("Database:MigrateOnStartup", "true");
        builder.UseSetting("Cors:AllowedOrigins:0", AllowedOrigin);
        builder.UseSetting("RateLimiting:AuthPermitPerMinute", "1000");
        builder.UseSetting("RateLimiting:GlobalPermitPerMinute", "100000");
    }

    /// <summary>Every test client is the current app: it says which version it is (see RequiresAppVersionAttribute).</summary>
    protected override void ConfigureClient(HttpClient client)
    {
        base.ConfigureClient(client);
        client.DefaultRequestHeaders.Add(Infrastructure.RequiresAppVersionAttribute.Header, Infrastructure.RequiresAppVersionAttribute.Minimum.ToString(System.Globalization.CultureInfo.InvariantCulture));
    }

    /// <summary>Registers a fresh user and returns a client that sends its access token.</summary>
    public async Task<(HttpClient Client, AuthResponse Auth)> SignUpAsync(string? email = null)
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        email ??= $"user-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterRequest("Test User", email, "a-strong-password-1", Consent: TestConsent.Adult), Json);
        response.EnsureSuccessStatusCode();
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (client, auth);
    }

    public Task InitializeAsync() => Task.CompletedTask;

    async Task IAsyncLifetime.DisposeAsync()
    {
        await using (var scope = Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<PickupDbContext>().Database.EnsureDeletedAsync();
        }

        await base.DisposeAsync();
    }
}
