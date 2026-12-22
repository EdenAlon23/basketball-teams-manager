using Microsoft.EntityFrameworkCore;

using Pickup.Data.Persistence;
using Pickup.Services.Workspaces;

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

        // Stage 5: leagues still inside a team's data move to the competition tables, once (a team whose data holds
        // none is skipped). Each team's data is copied first, so a team manager can put it back.
        await using var leagueScope = app.Services.CreateAsyncScope();
        var problems = await leagueScope.ServiceProvider.GetRequiredService<IWorkspaceService>().MoveLeaguesOutOfTeamDataAsync(CancellationToken.None);
        foreach (var problem in problems)
        {
            LogLeagueNotMoved(logger, problem);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "A league stayed in its team data: {Problem}")]
    private static partial void LogLeagueNotMoved(ILogger logger, string problem);

    [LoggerMessage(Level = LogLevel.Information, Message = "Database migrations applied")]
    private static partial void LogMigrated(ILogger logger);
}
