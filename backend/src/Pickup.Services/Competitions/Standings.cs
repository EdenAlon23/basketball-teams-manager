namespace Pickup.Services.Competitions;

public readonly record struct GameResult(Guid Home, Guid Away, int HomeScore, int AwayScore);

public sealed record StandingRow(Guid TeamId, int Played, int Wins, int Losses, int PointsFor, int PointsAgainst)
{
    public int Difference => PointsFor - PointsAgainst;
}

/// <summary>
/// League / group table with FIBA-style tiebreakers:
/// 1) wins; 2) among the tied teams only: head-to-head wins, then head-to-head point difference, then
/// head-to-head points scored; 3) overall point difference; 4) overall points scored; 5) the given seed order.
/// Head-to-head is applied per tied cluster, since comparing two teams pairwise is not transitive with 3+.
/// </summary>
public static class Standings
{
    public static IReadOnlyList<StandingRow> Compute(IReadOnlyList<Guid> teams, IReadOnlyList<GameResult> games)
    {
        var rows = teams.ToDictionary(t => t, t => new StandingRow(t, 0, 0, 0, 0, 0));
        foreach (var g in games)
        {
            if (!rows.ContainsKey(g.Home) || !rows.ContainsKey(g.Away))
            {
                continue;
            }

            rows[g.Home] = Add(rows[g.Home], g.HomeScore, g.AwayScore);
            rows[g.Away] = Add(rows[g.Away], g.AwayScore, g.HomeScore);
        }

        var seed = teams.Select((t, i) => (t, i)).ToDictionary(x => x.t, x => x.i);
        var ordered = new List<StandingRow>();
        foreach (var cluster in rows.Values.GroupBy(r => r.Wins).OrderByDescending(g => g.Key))
        {
            var tied = cluster.ToList();
            if (tied.Count == 1)
            {
                ordered.Add(tied[0]);
                continue;
            }

            var ids = tied.Select(r => r.TeamId).ToHashSet();
            var h2h = Tally([.. tied.Select(r => r.TeamId)], [.. games.Where(g => ids.Contains(g.Home) && ids.Contains(g.Away))]);
            ordered.AddRange(tied
                .OrderByDescending(r => h2h[r.TeamId].Wins)
                .ThenByDescending(r => h2h[r.TeamId].Difference)
                .ThenByDescending(r => h2h[r.TeamId].PointsFor)
                .ThenByDescending(r => r.Difference)
                .ThenByDescending(r => r.PointsFor)
                .ThenBy(r => seed[r.TeamId]));
        }

        return ordered;
    }

    private static Dictionary<Guid, StandingRow> Tally(IReadOnlyList<Guid> teams, IReadOnlyList<GameResult> games)
    {
        var rows = teams.ToDictionary(t => t, t => new StandingRow(t, 0, 0, 0, 0, 0));
        foreach (var g in games)
        {
            rows[g.Home] = Add(rows[g.Home], g.HomeScore, g.AwayScore);
            rows[g.Away] = Add(rows[g.Away], g.AwayScore, g.HomeScore);
        }

        return rows;
    }

    private static StandingRow Add(StandingRow r, int scored, int conceded) => r with
    {
        Played = r.Played + 1,
        Wins = r.Wins + (scored > conceded ? 1 : 0),
        Losses = r.Losses + (scored < conceded ? 1 : 0),
        PointsFor = r.PointsFor + scored,
        PointsAgainst = r.PointsAgainst + conceded,
    };
}
