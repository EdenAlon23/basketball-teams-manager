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

        // Baseline per-IP limit plus a strict policy on the auth endpoints.
        var globalPermitPerMinute = configuration.GetValue("RateLimiting:GlobalPermitPerMinute", 100);
        var authPermitPerMinute = configuration.GetValue("RateLimiting:AuthPermitPerMinute", 10);
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = globalPermitPerMinute, Window = TimeSpan.FromMinutes(1) }));

            // Login/register/refresh: tight per-IP window to slow down credential stuffing.
            options.AddPolicy(AuthRateLimitPolicy, context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = authPermitPerMinute, Window = TimeSpan.FromMinutes(1) }));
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
}
