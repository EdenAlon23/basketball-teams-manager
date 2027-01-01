using System.Text.Json.Serialization;
using System.Threading.RateLimiting;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Data.Persistence;

using Microsoft.AspNetCore.HttpOverrides;

namespace Pickup.Api.Infrastructure;

internal static class ApiServiceCollectionExtensions
{
    public const string CorsPolicyName = "Frontend";
    public const string AuthRateLimitPolicy = "auth";
    public const string LinkRateLimitPolicy = "link";

    public static IServiceCollection AddPickupApi(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddControllers()
            .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        // Problem Details bodies are written with the HTTP JSON options, so enums need the string converter there too.
        services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        services.AddPickupAuth(configuration);
        services.AddProblemDetails();
        services.AddExceptionHandler<GlobalExceptionHandler>();

        services.AddEndpointsApiExplorer();
        services.AddSwaggerGen(options =>
        {
            options.SwaggerDoc("v1", new() { Title = "Pickup API", Version = "v1" });
            var xml = Path.Combine(AppContext.BaseDirectory, "Pickup.Api.xml");
            if (File.Exists(xml))
            {
                options.IncludeXmlComments(xml);
            }

            // "Authorize" button in Swagger UI: paste the accessToken from /auth/login.
            options.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.OpenApiSecurityScheme
            {
                Type = Microsoft.OpenApi.SecuritySchemeType.Http,
                Scheme = "bearer",
                BearerFormat = "JWT",
            });
            options.AddSecurityRequirement(document => new Microsoft.OpenApi.OpenApiSecurityRequirement
            {
                [new Microsoft.OpenApi.OpenApiSecuritySchemeReference("Bearer", document)] = [],
            });
        });

        // Liveness = process is up. Readiness = database reachable.
        services.AddHealthChecks()
            .AddDbContextCheck<PickupDbContext>("database", tags: ["ready"]);

        // Strict CORS: an explicit allow-list from configuration, never AllowAnyOrigin.
        var allowedOrigins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        services.AddCors(options => options.AddPolicy(CorsPolicyName, policy => policy
            .WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE")
            .AllowCredentials()));

        // Everyone in a hall shares one address (its Wi-Fi, or the mobile network's NAT), so a signed-in member is
        // counted by who they are, and only anonymous callers by address. A strict policy covers password guessing.
        var globalPermitPerMinute = configuration.GetValue("RateLimiting:GlobalPermitPerMinute", 200);
        var userPermitPerMinute = configuration.GetValue("RateLimiting:UserPermitPerMinute", 300);
        var linkPermitPerMinute = configuration.GetValue("RateLimiting:LinkPermitPerMinute", 60);
        var authPermitPerMinute = configuration.GetValue("RateLimiting:AuthPermitPerMinute", 10);
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                context.User.TryGetUserId() is { } userId
                    ? PerMinute($"user:{userId}", userPermitPerMinute)
                    : PerMinute($"ip:{ClientAddress(context)}", globalPermitPerMinute));

            // Sign-in and sign-up: tight per-IP window to slow down credential stuffing.
            options.AddPolicy(AuthRateLimitPolicy, context => PerMinute(ClientAddress(context), authPermitPerMinute));

            // Opening a shared link, signing up through one, and staying signed in carry a secret of their own (a random
            // token), so there is no password to guess, and a whole team does them in the same minute.
            options.AddPolicy(LinkRateLimitPolicy, context => PerMinute(ClientAddress(context), linkPermitPerMinute));
        });

        // Render terminates TLS at its proxy; trust X-Forwarded-* so HTTPS redirection and client IPs are correct.
        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
        });

        services.AddHsts(options =>
        {
            options.MaxAge = TimeSpan.FromDays(365);
            options.IncludeSubDomains = true;
        });

        return services;
    }

    private static string ClientAddress(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static RateLimitPartition<string> PerMinute(string key, int permits) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions { PermitLimit = permits, Window = TimeSpan.FromMinutes(1) });
}
