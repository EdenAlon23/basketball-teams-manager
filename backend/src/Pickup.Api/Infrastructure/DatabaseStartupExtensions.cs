using Microsoft.EntityFrameworkCore;

using Pickup.Data.Persistence;

namespace Pickup.Api.Infrastructure;

internal static partial class DatabaseStartupExtensions
{
    /// <summary>The free host has no release step, so migrations can run at startup (Database:MigrateOnStartup).</summary>
    public static async Task PrepareDatabaseAsync(this WebApplication app)
    {
        if (!app.Configuration.GetValue("Database:MigrateOnStartup", false))
        {
            return;
        }

        await using var scope = app.Services.CreateAsyncScope();
        var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("DatabaseStartup");
        await scope.ServiceProvider.GetRequiredService<PickupDbContext>().Database.MigrateAsync();
        LogMigrated(logger);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Database migrations applied")]
    private static partial void LogMigrated(ILogger logger);
}
