using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

using Microsoft.AspNetCore.WebUtilities;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

using Pickup.Core.Abstractions;

namespace Pickup.Api.IntegrationTests;

/// <summary>
/// Stands in for Google's and Apple's servers behind the API's HTTP client, so the tests run the real provider code:
/// discovery, the code exchange, and the signature, issuer, audience, expiry and nonce checks.
/// </summary>
public sealed class FakeIdentityServer : HttpMessageHandler
{
    private readonly RsaSecurityKey _key = new(RSA.Create(2048)) { KeyId = "test-key" };
    private readonly Dictionary<string, Dictionary<string, object>> _codes = [];

    /// <summary>The last token request, to check what the API sends.</summary>
    public Dictionary<string, string> LastExchange { get; private set; } = [];

    /// <summary>Signs with a key the provider never published.</summary>
    public bool ForgeSignature { get; set; }

    /// <summary>The person agreed at the provider: a code that is worth these claims.</summary>
    public string Approve(string signInUrl, string subject, Dictionary<string, object>? claims = null)
    {
        var query = QueryHelpers.ParseQuery(new Uri(signInUrl).Query);
        var all = new Dictionary<string, object>
        {
            ["sub"] = subject,
            ["iss"] = signInUrl.Contains("google", StringComparison.Ordinal) ? "https://accounts.google.com" : "https://appleid.apple.com",
            ["aud"] = query["client_id"].ToString(),
            ["nonce"] = query["nonce"].ToString(),
        };
        foreach (var (name, value) in claims ?? [])
        {
            all[name] = value;
        }

        var code = Guid.NewGuid().ToString("N");
        lock (_codes)
        {
            _codes[code] = all;
        }

        return code;
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var uri = request.RequestUri!;
        var root = $"{uri.Scheme}://{uri.Host}";
        switch (uri.AbsolutePath)
        {
            case "/.well-known/openid-configuration":
                return Json(new { issuer = root, authorization_endpoint = $"{root}/authorize", token_endpoint = $"{root}/token", jwks_uri = $"{root}/keys" });
            case "/keys":
                var p = _key.Rsa.ExportParameters(false);
                return Json(new { keys = new[] { new { kty = "RSA", use = "sig", alg = "RS256", kid = _key.KeyId, n = WebEncoders.Base64UrlEncode(p.Modulus!), e = WebEncoders.Base64UrlEncode(p.Exponent!) } } });
            case "/token":
                LastExchange = QueryHelpers.ParseQuery(await request.Content!.ReadAsStringAsync(cancellationToken)).ToDictionary(v => v.Key, v => v.Value.ToString());
                lock (_codes)
                {
                    return _codes.Remove(LastExchange["code"], out var claims)
                        ? Json(new { id_token = Sign(claims) })
                        : Json(new { error = "invalid_grant" }, HttpStatusCode.BadRequest);
                }

            default:
                return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
    }

    private string Sign(Dictionary<string, object> claims)
    {
        using var other = RSA.Create(2048);
        var key = ForgeSignature ? new RsaSecurityKey(other) { KeyId = _key.KeyId, CryptoProviderFactory = new CryptoProviderFactory { CacheSignatureProviders = false } } : _key;
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var all = new Dictionary<string, object>(claims);
        all.TryAdd("iat", now);
        all.TryAdd("exp", now + 300);
        return new JsonWebTokenHandler { SetDefaultTimesOnTokenCreation = false }
            .CreateToken(JsonSerializer.Serialize(all), new SigningCredentials(key, SecurityAlgorithms.RsaSha256));
    }

    private static HttpResponseMessage Json(object body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = JsonContent.Create(body) };
}

/// <summary>Keeps the mails instead of sending them.</summary>
public sealed class FakeMailbox : IEmailSender
{
    private readonly Dictionary<string, string> _lastSubject = [];

    public bool IsConfigured => true;

    public bool Fails { get; set; }

    public Task<bool> SendAsync(string to, string subject, string text, string html, CancellationToken ct)
    {
        lock (_lastSubject)
        {
            _lastSubject[to] = subject;
        }

        return Task.FromResult(!Fails);
    }

    public bool Got(string to) => _lastSubject.ContainsKey(to);

    public string CodeFor(string to) => _lastSubject[to][..6];
}
