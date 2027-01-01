using Pickup.Core.Enums;

namespace Pickup.Services.Competitions;

/// <summary>Where a fixture sits in the app's competitions: the league season, a tournament group, or the knockout.</summary>
public enum LeagueStage
{
    Regular,
    Group,
    Knockout,
}

/// <summary>What the rules need to know about a competition: its shape, not its storage.</summary>
/// <param name="TeamIds">Seeding order: index 0 is seed 1 (cups seed by it; it also breaks full ties).</param>
/// <param name="Groups">Tournament only: each group's teams, group A first.</param>
/// <param name="PlayoffSize">League only: 0 = table only, otherwise the top N go to a knockout.</param>
/// <param name="Advance">Tournament only: how many of each group go on.</param>
public sealed record LeagueSpec(
    CompetitionKind Kind,
    IReadOnlyList<Guid> TeamIds,
    IReadOnlyList<IReadOnlyList<Guid>> Groups,
    int Legs,
    int PlayoffSize,
    int Advance);

/// <summary>A fixture's final score, in the fixture's own home/away orientation.</summary>
public readonly record struct FixtureScore(int Home, int Away);

/// <param name="Started">A game was started for it (scheduled, live or final).</param>
/// <param name="Final">The result once the game is finished, else null.</param>
public sealed record LeagueFixtureState(
    Guid Id, LeagueStage Stage, int Round, int Slot, int? Group, Guid Home, Guid Away, bool Started, FixtureScore? Final);

/// <summary>A fixture to add: the rules decide it, storage gives it an id.</summary>
public sealed record LeagueFixtureDraft(LeagueStage Stage, int Round, int Slot, int? Group, Guid Home, Guid Away);

public sealed record BracketSide(Guid? TeamId, int? Seed, Guid? Projected);

public sealed record BracketMatch(int Round, int Slot, BracketSide Home, BracketSide Away, LeagueFixtureState? Fixture, Guid? Winner, bool Bye);

public enum CompetitionPhase
{
    Season,
    Groups,
    Knockout,
    Done,
}

/// <summary>
/// The competition rules of the app (frontend/src/domain/league.ts), on the server: schedule, tables, the knockout
/// tree and its sync, the champion. Kept rule for rule the same as the app, so a competition moved off a phone shows
/// the same table and bracket it showed there. Pure: no I/O, no clock.
/// </summary>
/// <remarks>
/// The table differs from <see cref="Standings"/> (the API's older FIBA-style order) on purpose: the app breaks a tie on
/// wins by head-to-head wins only, then overall point difference, points scored and seed.
/// </remarks>
public static class LeagueRules
{
    public const int MaxLeagueTeams = 16;
    public const int MaxCompetitionTeams = 32;
    public static readonly IReadOnlyList<int> PlayoffSizes = [0, 2, 4, 6, 8, 16];
    public static readonly IReadOnlyList<int> GroupCounts = [2, 3, 4];

    /// <summary>Why a competition can't be set up this way, or null when it can (the app's competitionError).</summary>
    public static string? ShapeError(CompetitionKind kind, int teamCount, int playoffSize, int groupCount, int advance)
    {
        if (teamCount < 2)
        {
            return "Pick at least two teams.";
        }

        if (kind == CompetitionKind.League)
        {
            if (teamCount > MaxLeagueTeams)
            {
                return $"A league has at most {MaxLeagueTeams} teams; more teams need a tournament with groups.";
            }

            if (!PlayoffSizes.Contains(playoffSize))
            {
                return "The playoff takes 0, 2, 4, 6, 8 or 16 teams.";
            }

            if (playoffSize > teamCount)
            {
                return $"A playoff of {playoffSize} needs at least {playoffSize} teams.";
            }

            return playoffSize == 2 && teamCount < 3 ? "Two teams need no separate final." : null;
        }

        if (teamCount > MaxCompetitionTeams)
        {
            return $"At most {MaxCompetitionTeams} teams.";
        }

        if (kind == CompetitionKind.Tournament)
        {
            if (!GroupCounts.Contains(groupCount))
            {
                return "A tournament has 2 to 4 groups.";
            }

            if (advance is not (1 or 2))
            {
                return "One or two teams of each group go on.";
            }

            if (teamCount < groupCount * 2)
            {
                return $"{groupCount} groups need at least {groupCount * 2} teams (two in each).";
            }

            if (advance == 2 && teamCount < groupCount * 3)
            {
                return $"With two going on from each group, {groupCount} groups need at least {groupCount * 3} teams.";
            }
        }

        return null;
    }

    /// <summary>Splits teams into groups like a snake draft by seed (1→A, 2→B, …, then back), for a fair mix.</summary>
    public static IReadOnlyList<IReadOnlyList<Guid>> SplitGroups(IReadOnlyList<Guid> teamIds, int groupCount)
    {
        var groups = Enumerable.Range(0, Math.Max(1, groupCount)).Select(_ => new List<Guid>()).ToList();
        for (var i = 0; i < teamIds.Count; i++)
        {
            var lap = i / groups.Count;
            var pos = i % groups.Count;
            groups[lap % 2 == 0 ? pos : groups.Count - 1 - pos].Add(teamIds[i]);
        }

        return groups;
    }

    /// <summary>The schedule a competition starts with: the league round robin, each group's, or nothing (cups).</summary>
    public static IReadOnlyList<LeagueFixtureDraft> InitialFixtures(LeagueSpec spec) => spec.Kind switch
    {
        CompetitionKind.League => [.. RoundRobin.Generate(spec.TeamIds, spec.Legs).Select(p => new LeagueFixtureDraft(LeagueStage.Regular, p.Round, 0, null, p.Home, p.Away))],
        CompetitionKind.Tournament => [.. spec.Groups.SelectMany((teams, g) =>
            RoundRobin.Generate(teams, spec.Legs).Select(p => new LeagueFixtureDraft(LeagueStage.Group, p.Round, 0, g, p.Home, p.Away)))],
        _ => [],
    };

    /// <summary>
    /// A round robin's table, every team listed played or not, from the given finished fixtures.
    /// Order: wins, head-to-head wins among the teams on the same wins, point difference, points scored, seed.
    /// </summary>
    public static IReadOnlyList<StandingRow> Table(IReadOnlyList<Guid> teamIds, IEnumerable<LeagueFixtureState> fixtures)
    {
        var rows = teamIds.Distinct().ToDictionary(t => t, t => new StandingRow(t, 0, 0, 0, 0, 0));
        var results = new List<(Guid Winner, Guid Loser)>();
        foreach (var f in fixtures)
        {
            if (f.Final is not { } score || !rows.TryGetValue(f.Home, out var home) || !rows.TryGetValue(f.Away, out var away))
            {
                continue;
            }

            rows[f.Home] = Add(home, score.Home, score.Away);
            rows[f.Away] = Add(away, score.Away, score.Home);
            if (score.Home != score.Away)
            {
                results.Add(score.Home > score.Away ? (f.Home, f.Away) : (f.Away, f.Home));
            }
        }

        var all = rows.Values.ToList();
        var seed = teamIds.Select((t, i) => (t, i)).GroupBy(x => x.t).ToDictionary(g => g.Key, g => g.First().i);
        int HeadToHead(StandingRow row)
        {
            var tied = all.Where(r => r.Wins == row.Wins).Select(r => r.TeamId).ToHashSet();
            return results.Count(r => r.Winner == row.TeamId && tied.Contains(r.Loser));
        }

        return [.. all
            .OrderByDescending(r => r.Wins)
            .ThenByDescending(HeadToHead)
            .ThenByDescending(r => r.Difference)
            .ThenByDescending(r => r.PointsFor)
            .ThenBy(r => seed[r.TeamId])];
    }

    public static IReadOnlyList<StandingRow> LeagueTable(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures) =>
        Table(spec.TeamIds, fixtures.Where(f => f.Stage == LeagueStage.Regular));

    public static IReadOnlyList<IReadOnlyList<StandingRow>> GroupTables(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures) =>
        [.. spec.Groups.Select((teams, g) => Table(teams, fixtures.Where(f => f.Stage == LeagueStage.Group && f.Group == g)))];

    /// <summary>After the first game starts, the team list is fixed.</summary>
    public static bool Started(IReadOnlyList<LeagueFixtureState> fixtures) => fixtures.Any(f => f.Started);

    /// <summary>After a knockout game starts, the playoff shape is fixed.</summary>
    public static bool KnockoutStarted(IReadOnlyList<LeagueFixtureState> fixtures) => fixtures.Any(f => f.Stage == LeagueStage.Knockout && f.Started);

    /// <summary>
    /// A result a later game depends on can't change: a season or group game once any knockout game started, a knockout
    /// game once the game it feeds (next round, slot / 2) started.
    /// </summary>
    public static bool LaterGameStarted(IReadOnlyList<LeagueFixtureState> fixtures, LeagueFixtureState fixture)
    {
        if (fixture.Stage != LeagueStage.Knockout)
        {
            return KnockoutStarted(fixtures);
        }

        var nextSlot = fixture.Slot / 2;
        return fixtures.Any(n => n.Stage == LeagueStage.Knockout && n.Round == fixture.Round + 1 && n.Slot == nextSlot && n.Started);
    }

    /// <summary>Whether the league season or the group stage is over (always for a cup, which has neither).</summary>
    public static bool QualifyingDone(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        if (spec.Kind == CompetitionKind.Cup)
        {
            return true;
        }

        var stage = spec.Kind == CompetitionKind.League ? LeagueStage.Regular : LeagueStage.Group;
        var qualifying = fixtures.Where(f => f.Stage == stage).ToList();
        return qualifying.Count > 0 && qualifying.All(f => f.Final is not null);
    }

    /// <summary>How many teams enter the knockout (0 = none).</summary>
    public static int KnockoutSize(LeagueSpec spec) => spec.Kind switch
    {
        CompetitionKind.Cup => spec.TeamIds.Count >= 2 ? spec.TeamIds.Count : 0,
        CompetitionKind.Tournament => spec.Groups.Count(g => g.Count >= spec.Advance) * spec.Advance,
        _ => Math.Min(spec.PlayoffSize, spec.TeamIds.Count),
    };

    /// <summary>The smallest power of two that holds n teams (at least 2).</summary>
    public static int BracketSize(int teams)
    {
        var size = 2;
        while (size < teams)
        {
            size *= 2;
        }

        return size;
    }

    /// <summary>The knockout's teams in seed order once known (group winners first, then runners-up), else null.</summary>
    public static IReadOnlyList<Guid>? KnockoutSeeds(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        var size = KnockoutSize(spec);
        if (size < 2 || !QualifyingDone(spec, fixtures))
        {
            return null;
        }

        return spec.Kind switch
        {
            CompetitionKind.Cup => spec.TeamIds,
            CompetitionKind.League => [.. LeagueTable(spec, fixtures).Take(size).Select(r => r.TeamId)],
            _ => ByPlace(GroupTables(spec, fixtures), spec.Advance),
        };
    }

    /// <summary>Who would take each knockout place if qualifying ended now; null before any qualifying game is final. Display only.</summary>
    public static IReadOnlyList<Guid>? ProjectedSeeds(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        var size = KnockoutSize(spec);
        if (size < 2 || spec.Kind == CompetitionKind.Cup)
        {
            return null;
        }

        if (spec.Kind == CompetitionKind.League)
        {
            var table = LeagueTable(spec, fixtures);
            return table.Any(r => r.Played > 0) ? [.. table.Take(size).Select(r => r.TeamId)] : null;
        }

        var tables = GroupTables(spec, fixtures);
        return tables.Any(t => t.Any(r => r.Played > 0)) ? ByPlace(tables, spec.Advance) : null;
    }

    /// <summary>The whole knockout tree, round by round; null when the competition has no knockout.</summary>
    public static IReadOnlyList<IReadOnlyList<BracketMatch>>? BuildBracket(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        var size = KnockoutSize(spec);
        if (size < 2)
        {
            return null;
        }

        var seeds = KnockoutSeeds(spec, fixtures);
        var projected = seeds is null ? ProjectedSeeds(spec, fixtures) : null;
        var order = Bracket.SeedOrder(BracketSize(size));
        var knockout = fixtures.Where(f => f.Stage == LeagueStage.Knockout).ToList();

        // Two phones could schedule the same game before they synced; a started one wins, then the first.
        LeagueFixtureState? FixtureAt(int round, int slot)
        {
            var here = knockout.Where(f => f.Round == round && f.Slot == slot).ToList();
            return here.FirstOrDefault(f => f.Started) ?? here.FirstOrDefault();
        }

        bool IsEmpty(BracketSide side) => side.Seed is { } s && s > size;
        Guid? At(IReadOnlyList<Guid>? list, int seed) => list is not null && seed <= list.Count ? list[seed - 1] : null;

        var feed = order.Select(seed => new BracketSide(seed <= size ? At(seeds, seed) : null, seed, seed <= size ? At(projected, seed) : null)).ToList();
        var rounds = new List<IReadOnlyList<BracketMatch>>();
        for (var round = 1; feed.Count >= 2; round++)
        {
            var matches = new List<BracketMatch>(feed.Count / 2);
            for (var slot = 0; slot < feed.Count / 2; slot++)
            {
                var home = feed[slot * 2];
                var away = feed[(slot * 2) + 1];
                var bye = IsEmpty(home) || IsEmpty(away);
                var fixture = bye ? null : FixtureAt(round, slot);
                var winner = bye ? (IsEmpty(home) ? away.TeamId : home.TeamId) : fixture is null ? null : Winner(fixture);
                matches.Add(new BracketMatch(round, slot, home, away, fixture, winner, bye));
            }

            rounds.Add(matches);

            // A bye sends its (projected) team on, so the next round shows it too.
            feed = [.. matches.Select(m => new BracketSide(
                m.Winner,
                null,
                m.Bye && m.Winner is null ? (IsEmpty(m.Home) ? m.Away.Projected : m.Home.Projected) : null))];
        }

        return rounds;
    }

    /// <summary>
    /// Keeps the knockout's games in step with the results: unstarted knockout fixtures whose teams no longer match
    /// (a result was reopened or changed) go, and every game that can be played now comes in.
    /// </summary>
    public static (IReadOnlySet<Guid> Stale, IReadOnlyList<LeagueFixtureDraft> Added) SyncKnockout(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        var tree = BuildBracket(spec, fixtures);
        var stale = fixtures
            .Where(f => f.Stage == LeagueStage.Knockout && !f.Started)
            .Where(f =>
            {
                var match = tree is not null && f.Round - 1 < tree.Count && f.Slot < tree[f.Round - 1].Count ? tree[f.Round - 1][f.Slot] : null;
                return match is null || match.Bye || match.Fixture?.Id != f.Id || match.Home.TeamId != f.Home || match.Away.TeamId != f.Away;
            })
            .Select(f => f.Id)
            .ToHashSet();
        var kept = stale.Count == 0 ? fixtures : [.. fixtures.Where(f => !stale.Contains(f.Id))];
        var keptTree = stale.Count == 0 ? tree : BuildBracket(spec, kept);
        IReadOnlyList<LeagueFixtureDraft> added = keptTree is null
            ? []
            : [.. keptTree.SelectMany(r => r)
                .Where(m => !m.Bye && m.Fixture is null && m.Home.TeamId is not null && m.Away.TeamId is not null)
                .Select(m => new LeagueFixtureDraft(LeagueStage.Knockout, m.Round, m.Slot, null, m.Home.TeamId!.Value, m.Away.TeamId!.Value))];
        return (stale, added);
    }

    /// <summary>The bracket's final winner, or the leader of a finished league without a playoff.</summary>
    public static Guid? Champion(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        var tree = BuildBracket(spec, fixtures);
        if (tree is not null)
        {
            return tree[^1][0].Winner;
        }

        return spec.Kind == CompetitionKind.League && QualifyingDone(spec, fixtures) ? LeagueTable(spec, fixtures)[0].TeamId : null;
    }

    public static CompetitionPhase Phase(LeagueSpec spec, IReadOnlyList<LeagueFixtureState> fixtures)
    {
        if (Champion(spec, fixtures) is not null)
        {
            return CompetitionPhase.Done;
        }

        if (!QualifyingDone(spec, fixtures))
        {
            return spec.Kind == CompetitionKind.Tournament ? CompetitionPhase.Groups : CompetitionPhase.Season;
        }

        return KnockoutSize(spec) >= 2 ? CompetitionPhase.Knockout : CompetitionPhase.Done;
    }

    /// <summary>The winning team of a finished fixture; null while unplayed, live or tied.</summary>
    public static Guid? Winner(LeagueFixtureState f) =>
        f.Final is { } s && s.Home != s.Away ? (s.Home > s.Away ? f.Home : f.Away) : null;

    private static List<Guid> ByPlace(IReadOnlyList<IReadOnlyList<StandingRow>> tables, int advance)
    {
        var seeds = new List<Guid>();
        for (var place = 0; place < advance; place++)
        {
            foreach (var table in tables)
            {
                if (place < table.Count)
                {
                    seeds.Add(table[place].TeamId);
                }
            }
        }

        return seeds;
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
