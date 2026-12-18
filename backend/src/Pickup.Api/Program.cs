using Pickup.Api.Infrastructure;
using Pickup.Data;
using Pickup.Services;

var builder = WebApplication.CreateBuilder(args);

// Render (and most PaaS hosts) give the port through $PORT.
if (Environment.GetEnvironmentVariable("PORT") is { Length: > 0 } port)
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

builder.Services
    .AddPickupServices()
    .AddPickupData(builder.Configuration.GetConnectionString("Default"))
    .AddPickupApi(builder.Configuration);

var app = builder.Build();
app.UsePickupPipeline();
await app.PrepareDatabaseAsync();
await app.RunAsync();

/// <summary>Exposed so WebApplicationFactory can boot the API in integration tests.</summary>
public partial class Program;
