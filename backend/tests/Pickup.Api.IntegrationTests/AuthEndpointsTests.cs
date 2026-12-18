using System.Net;
using System.Net.Http.Json;

using Pickup.Core.Dtos;

namespace Pickup.Api.IntegrationTests;

public sealed class AuthEndpointsTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private static readonly System.Text.Json.JsonSerializerOptions Json = PickupApiFactory.Json;

    [Fact]
    public async Task RegisterSetsAHardenedRefreshCookieAndNeverReturnsItInTheBody()
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterRequest("Dana", $"d-{Guid.NewGuid():N}@example.com", "a-strong-password-1"), Json);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/api/v1/auth", cookie, StringComparison.OrdinalIgnoreCase);
        var body = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("refresh", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("password", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task WeakPasswordAndDuplicateEmailAreRejected()
    {
        var client = factory.CreateClient();
        var weak = await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterRequest("Dana", "weak@example.com", "short"), Json);
        Assert.Equal(HttpStatusCode.BadRequest, weak.StatusCode);

        var email = $"dup-{Guid.NewGuid():N}@example.com";
        (await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterRequest("A", email, "a-strong-password-1"), Json)).EnsureSuccessStatusCode();
        var again = await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterRequest("B", email.ToUpperInvariant(), "a-strong-password-1"), Json);
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
    }

    [Fact]
    public async Task WrongPasswordAndUnknownEmailLookTheSame()
    {
        var (_, auth) = await factory.SignUpAsync();
        var client = factory.CreateClient();
        var wrong = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest(auth.User.Email!, "not-the-password"), Json);
        var unknown = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("nobody@example.com", "not-the-password"), Json);
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Equal(
            (await wrong.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Title,
            (await unknown.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Title);
    }

    [Fact]
    public async Task ProtectedEndpointsNeedAToken()
    {
        var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/organizations/mine")).StatusCode);
    }

    [Fact]
    public async Task HealthIsPublicAndResponsesCarrySecurityHeaders()
    {
        var response = await factory.CreateClient().GetAsync("/api/v1/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", response.Headers.GetValues("X-Frame-Options").Single());
    }
}
