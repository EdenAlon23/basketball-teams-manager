using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

using Pickup.Core.Abstractions;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;

namespace Pickup.Api.Infrastructure.Auth;

/// <summary>
/// The part Google and Apple share: OpenID Connect with the authorization code flow. The browser only ever carries a
/// one-time code; this server trades it for the ID token and checks the signature, issuer, audience, expiry and nonce.
/// </summary>
internal abstract partial class OidcIdentityProvider : IExternalIdentityProvider
{
    public const string HttpClientName = "oidc";

    private static readonly JsonWebTokenHandler TokenHandler = new() { MapInboundClaims = false };
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ConfigurationManager<OpenIdConnectConfiguration> _configuration;
    private readonly ILogger _logger;

    protected OidcIdentityProvider(string authority, IHttpClientFactory httpClientFactory, IHostEnvironment environment, ILogger logger)
    {
        _httpClientFactory = httpClientFactory;
        _logger = logger;
        // Caches the provider's endpoints and signing keys, and refreshes them when a key rotates.
        _configuration = new ConfigurationManager<OpenIdConnectConfiguration>(
            $"{authority.TrimEnd('/')}/.well-known/openid-configuration",
            new OpenIdConnectConfigurationRetriever(),
            new HttpDocumentRetriever(httpClientFactory.CreateClient(HttpClientName)) { RequireHttps = !environment.IsDevelopment() });
    }

    public abstract SignInProvider Provider { get; }

    public abstract bool IsConfigured { get; }

    protected abstract string ClientId { get; }

    protected abstract string RedirectUri { get; }

    protected abstract string CreateClientSecret();

    /// <summary>The provider's own query parameters for the sign-in page.</summary>
    protected abstract Dictionary<string, string?> SignInParameters(ExternalChallenge challenge);

    protected abstract ExternalIdentity ToIdentity(JsonWebToken token);

    public async Task<string> BuildSignInUrlAsync(ExternalChallenge challenge, CancellationToken ct)
    {
        var configuration = await GetConfigurationAsync(ct);
        var query = SignInParameters(challenge);
        query["client_id"] = ClientId;
        query["redirect_uri"] = RedirectUri;
        query["response_type"] = "code";
        query["state"] = challenge.State;
        query["nonce"] = challenge.Nonce;
        return QueryHelpers.AddQueryString(configuration.AuthorizationEndpoint, query);
    }

    public async Task<ExternalIdentity> RedeemAsync(string code, ExternalChallenge challenge, CancellationToken ct)
    {
        var configuration = await GetConfigurationAsync(ct);
        var idToken = await ExchangeAsync(configuration.TokenEndpoint, code, challenge, ct);
        var result = await ValidateAsync(idToken, configuration);
        if (!result.IsValid && result.Exception is SecurityTokenSignatureKeyNotFoundException)
        {
            // The provider rotated its keys since we last looked.
            _configuration.RequestRefresh();
            result = await ValidateAsync(idToken, await GetConfigurationAsync(ct));
        }

        if (!result.IsValid || result.SecurityToken is not JsonWebToken token || string.IsNullOrEmpty(token.Subject)
            || !token.TryGetPayloadValue<string>("nonce", out var nonce) || nonce != challenge.Nonce)
        {
            LogRejected(_logger, Provider, result.Exception?.GetType().Name ?? "nonce or subject");
            throw new AuthenticationFailedException("The sign-in could not be verified.");
        }

        return ToIdentity(token);
    }

    private Task<TokenValidationResult> ValidateAsync(string idToken, OpenIdConnectConfiguration configuration) =>
        TokenHandler.ValidateTokenAsync(idToken, new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuers = Issuers(configuration.Issuer),
            ValidateAudience = true,
            ValidAudience = ClientId,
            ValidateIssuerSigningKey = true,
            IssuerSigningKeys = configuration.SigningKeys,
            ValidAlgorithms = [SecurityAlgorithms.RsaSha256, SecurityAlgorithms.EcdsaSha256],
            ValidateLifetime = true,
            RequireExpirationTime = true,
            RequireSignedTokens = true,
            ClockSkew = TimeSpan.FromMinutes(1),
        });

    protected virtual IEnumerable<string> Issuers(string issuer) => [issuer];

    private async Task<string> ExchangeAsync(string endpoint, string code, ExternalChallenge challenge, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["code"] = code,
                ["client_id"] = ClientId,
                ["client_secret"] = CreateClientSecret(),
                ["redirect_uri"] = RedirectUri,
                ["code_verifier"] = challenge.CodeVerifier,
            }),
        };
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        try
        {
            using var response = await _httpClientFactory.CreateClient(HttpClientName).SendAsync(request, ct);
            using var body = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (response.IsSuccessStatusCode && body.RootElement.TryGetProperty("id_token", out var idToken) && idToken.GetString() is { Length: > 0 } token)
            {
                return token;
            }

            // Only the standard error name ("invalid_grant", "invalid_client"): enough to find a wrong key, no personal data.
            LogRejected(_logger, Provider, body.RootElement.TryGetProperty("error", out var error) ? error.ToString() : response.StatusCode.ToString());
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            LogRejected(_logger, Provider, e.GetType().Name);
        }

        throw new AuthenticationFailedException("The sign-in could not be verified.");
    }

    private async Task<OpenIdConnectConfiguration> GetConfigurationAsync(CancellationToken ct)
    {
        try
        {
            return await _configuration.GetConfigurationAsync(ct);
        }
        catch (InvalidOperationException e)
        {
            LogRejected(_logger, Provider, e.GetType().Name);
            throw new InvalidStateException($"{Provider} can't be reached right now.");
        }
    }

    protected static string? StringClaim(JsonWebToken token, string name) => token.TryGetClaim(name, out var claim) ? claim.Value : null;

    /// <summary>Apple has sent booleans as text ("true") as well as true; a claim's value reads the same for both.</summary>
    protected static bool BoolClaim(JsonWebToken token, string name) => string.Equals(StringClaim(token, name), "true", StringComparison.OrdinalIgnoreCase);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Provider} sign-in was rejected: {Reason}")]
    private static partial void LogRejected(ILogger logger, SignInProvider provider, string reason);
}

internal sealed class GoogleIdentityProvider(IOptions<ExternalSignInOptions> options, IHttpClientFactory http, IHostEnvironment environment, ILogger<GoogleIdentityProvider> logger)
    : OidcIdentityProvider(options.Value.Google.Authority, http, environment, logger)
{
    public const string CallbackPath = "/api/v1/auth/identity/google/callback";

    private readonly ExternalSignInOptions _options = options.Value;

    public override SignInProvider Provider => SignInProvider.Google;

    public override bool IsConfigured => _options is { PublicBaseUrl.Length: > 0, Google: { ClientId.Length: > 0, ClientSecret.Length: > 0 } };

    protected override string ClientId => _options.Google.ClientId;

    protected override string RedirectUri => _options.PublicBaseUrl.TrimEnd('/') + CallbackPath;

    protected override string CreateClientSecret() => _options.Google.ClientSecret;

    protected override Dictionary<string, string?> SignInParameters(ExternalChallenge challenge) => new()
    {
        ["scope"] = "openid email profile",
        ["code_challenge"] = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(challenge.CodeVerifier))),
        ["code_challenge_method"] = "S256",
        // A shared phone: let the person pick which Google account, every time.
        ["prompt"] = "select_account",
    };

    // Google's docs allow the issuer with and without the scheme.
    protected override IEnumerable<string> Issuers(string issuer) => [issuer, issuer.Replace("https://", string.Empty, StringComparison.Ordinal)];

    protected override ExternalIdentity ToIdentity(JsonWebToken token)
    {
        var email = BoolClaim(token, "email_verified") ? StringClaim(token, "email") : null;
        // Google runs the mailbox only for Gmail and Workspace ("hd"). For any other address, being verified once at
        // Google doesn't prove who reads it today.
        var proven = email is not null && (email.EndsWith("@gmail.com", StringComparison.OrdinalIgnoreCase) || !string.IsNullOrEmpty(StringClaim(token, "hd")));
        return new ExternalIdentity(token.Subject, email, proven, StringClaim(token, "name"));
    }
}

internal sealed class AppleIdentityProvider(IOptions<ExternalSignInOptions> options, IHttpClientFactory http, IHostEnvironment environment, IClock clock, ILogger<AppleIdentityProvider> logger)
    : OidcIdentityProvider(options.Value.Apple.Authority, http, environment, logger)
{
    public const string CallbackPath = "/api/v1/auth/identity/apple/callback";

    private readonly ExternalSignInOptions _options = options.Value;

    public override SignInProvider Provider => SignInProvider.Apple;

    public override bool IsConfigured =>
        _options is { PublicBaseUrl.Length: > 0, Apple: { ClientId.Length: > 0, TeamId.Length: > 0, KeyId.Length: > 0, PrivateKey.Length: > 0 } };

    protected override string ClientId => _options.Apple.ClientId;

    protected override string RedirectUri => _options.PublicBaseUrl.TrimEnd('/') + CallbackPath;

    /// <summary>Apple's client secret is a short-lived token signed with the .p8 key, so there is nothing to renew by hand.</summary>
    protected override string CreateClientSecret()
    {
        using var key = ECDsa.Create();
        key.ImportFromPem(_options.Apple.PrivateKey.Replace("\\n", "\n", StringComparison.Ordinal));
        var now = clock.UtcNow.UtcDateTime;
        var signingKey = new ECDsaSecurityKey(key) { KeyId = _options.Apple.KeyId, CryptoProviderFactory = new CryptoProviderFactory { CacheSignatureProviders = false } };
        return new JsonWebTokenHandler { SetDefaultTimesOnTokenCreation = false }.CreateToken(new SecurityTokenDescriptor
        {
            Issuer = _options.Apple.TeamId,
            Audience = "https://appleid.apple.com",
            IssuedAt = now,
            Expires = now.AddMinutes(5),
            Claims = new Dictionary<string, object> { ["sub"] = ClientId },
            SigningCredentials = new SigningCredentials(signingKey, SecurityAlgorithms.EcdsaSha256),
        });
    }

    protected override Dictionary<string, string?> SignInParameters(ExternalChallenge challenge) => new()
    {
        ["scope"] = "name email",
        // Apple requires a POST back when a name or e-mail is asked for.
        ["response_mode"] = "form_post",
    };

    protected override ExternalIdentity ToIdentity(JsonWebToken token)
    {
        var email = BoolClaim(token, "email_verified") ? StringClaim(token, "email") : null;
        // A "hide my e-mail" address is made for this site alone, so it can't match an account that exists here.
        var relay = BoolClaim(token, "is_private_email") || email?.EndsWith("@privaterelay.appleid.com", StringComparison.OrdinalIgnoreCase) == true;
        return new ExternalIdentity(token.Subject, email, EmailIsProven: email is not null && !relay, DisplayName: null);
    }
}
