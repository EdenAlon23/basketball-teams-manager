using Pickup.Services.Workspaces;

namespace Pickup.Api.Infrastructure;

/// <summary>
/// Stage 5 at startup: leagues still inside a team's data move to the competition tables. Each team moves in a scope
/// and transaction of its own, so a team whose data can't move only stays as it was: the others move, and the API
/// starts either way.
/// </summary>
public static class LeagueMove
{
    public static async Task<IReadOnlyList<string>> MoveAllAsync(IServiceScopeFactory scopes, CancellationToken ct)
    {
        IReadOnlyList<Guid> teams;
        await using (var scope = scopes.CreateAsyncScope())
        {
            teams = await scope.ServiceProvider.GetRequiredService<IWorkspaceService>().ListTeamsWithLeaguesAsync(ct);
        }

        var problems = new List<string>();
        foreach (var organizationId in teams)
        {
            await using var scope = scopes.CreateAsyncScope();
            try
            {
                problems.AddRange(await scope.ServiceProvider.GetRequiredService<IWorkspaceService>().MoveLeaguesOutOfTeamDataAsync(organizationId, ct));
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                problems.Add($"Team {organizationId}: its leagues could not move ({e.GetType().Name}); its data stays as it was.");
            }
        }

        return problems;
    }
}
