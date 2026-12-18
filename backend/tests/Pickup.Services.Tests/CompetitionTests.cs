using Pickup.Services.Competitions;

namespace Pickup.Services.Tests;

public sealed class RoundRobinTests
{
    private static Guid[] Teams(int n) => [.. Enumerable.Range(0, n).Select(_ => Guid.NewGuid())];

    [Theory]
    [InlineData(2, 1)]
    [InlineData(3, 1)]
    [InlineData(4, 1)]
    [InlineData(5, 1)]
    [InlineData(8, 1)]
    [InlineData(11, 1)]
    [InlineData(6, 2)]
    [InlineData(7, 2)]
    public void EveryPairMeetsOncePerLegAndNoTeamPlaysTwiceInARound(int n, int legs)
    {
        var teams = Teams(n);
        var games = RoundRobin.Generate(teams, legs);

        Assert.Equal(legs * n * (n - 1) / 2, games.Count);
        var expectedRounds = (n % 2 == 0 ? n - 1 : n) * legs;
        Assert.Equal(expectedRounds, games.Max(g => g.Round));

        foreach (var round in games.GroupBy(g => g.Round))
        {
            var playing = round.SelectMany(g => new[] { g.Home, g.Away }).ToList();
            Assert.Equal(playing.Count, playing.Distinct().Count());
        }

        for (var i = 0; i < n; i++)
        {
            for (var j = i + 1; j < n; j++)
            {
                var (a, b) = (teams[i], teams[j]);
                Assert.Equal(legs, games.Count(g => (g.Home == a && g.Away == b) || (g.Home == b && g.Away == a)));
            }
        }
    }

    [Theory]
    [InlineData(4)]
    [InlineData(6)]
    [InlineData(8)]
    [InlineData(5)]
    [InlineData(9)]
    public void HomeAndAwayAreBalanced(int n)
    {
        var teams = Teams(n);
        var single = RoundRobin.Generate(teams);
        foreach (var t in teams)
        {
            var home = single.Count(g => g.Home == t);
            var away = single.Count(g => g.Away == t);
            Assert.InRange(home - away, -1, 1);
        }

        // A double round robin gives every team exactly n-1 home games.
        var both = RoundRobin.Generate(teams, legs: 2);
        Assert.All(teams, t => Assert.Equal(n - 1, both.Count(g => g.Home == t)));
    }

    [Fact]
    public void FewerThanTwoTeamsHaveNoGames() => Assert.Empty(RoundRobin.Generate(Teams(1)));
}

public sealed class BracketTests
{
    [Fact]
    public void SeedOrderKeepsTopSeedsApart()
    {
        Assert.Equal([1, 8, 4, 5, 2, 7, 3, 6], Bracket.SeedOrder(8));
        Assert.Equal([1, 4, 2, 3], Bracket.SeedOrder(4));
    }

    [Theory]
    [InlineData(2, 2)]
    [InlineData(5, 8)]
    [InlineData(8, 8)]
    [InlineData(9, 16)]
    public void SizeIsTheNextPowerOfTwo(int teams, int size) => Assert.Equal(size, Bracket.SizeFor(teams));

    [Fact]
    public void ByesGoToTheBestSeeds()
    {
        var seeded = Enumerable.Range(0, 6).Select(_ => Guid.NewGuid()).ToArray();
        var ties = Bracket.FirstRound(seeded);

        Assert.Equal(4, ties.Count);
        var byes = ties.Where(t => t.Home is null || t.Away is null).Select(t => t.Home ?? t.Away).ToList();
        Assert.Equal([seeded[0], seeded[1]], byes.OrderBy(id => Array.IndexOf(seeded, id!.Value)).ToList());
        // Every team appears exactly once.
        var all = ties.SelectMany(t => new[] { t.Home, t.Away }).Where(x => x is not null).ToList();
        Assert.Equal(6, all.Distinct().Count());
    }

    [Theory]
    [InlineData(4)]
    [InlineData(8)]
    [InlineData(16)]
    public void SeedsOneAndTwoCanOnlyMeetInTheFinal(int size)
    {
        var order = Bracket.SeedOrder(size).ToList();
        var half = size / 2;
        Assert.True(order.IndexOf(1) < half);
        Assert.True(order.IndexOf(2) >= half);
    }

    [Fact]
    public void GroupQualifiersAvoidTheirGroupMateInRoundOne()
    {
        Guid[] a = [Guid.NewGuid(), Guid.NewGuid()];
        Guid[] b = [Guid.NewGuid(), Guid.NewGuid()];
        var ties = Bracket.FirstRound(Bracket.SeedFromGroups([a, b], advancePerGroup: 2));

        // A1 meets B2 and B1 meets A2.
        Assert.Contains(ties, t => t.Home == a[0] && t.Away == b[1]);
        Assert.Contains(ties, t => t.Home == b[0] && t.Away == a[1]);
    }

    [Fact]
    public void WinnersMoveToTheMatchingSlotOfTheNextRound()
    {
        Assert.Equal((0, true), Bracket.NextSlot(0));
        Assert.Equal((0, false), Bracket.NextSlot(1));
        Assert.Equal((3, false), Bracket.NextSlot(7));
        Assert.Equal(4, Bracket.WinsNeeded(7));
        Assert.Equal(1, Bracket.WinsNeeded(1));
    }
}

public sealed class StandingsTests
{
    private static readonly Guid A = Guid.NewGuid(), B = Guid.NewGuid(), C = Guid.NewGuid(), D = Guid.NewGuid();

    [Fact]
    public void MoreWinsRankHigher()
    {
        var table = Standings.Compute([A, B, C], [new(A, B, 50, 40), new(A, C, 50, 40), new(B, C, 50, 40)]);
        Assert.Equal([A, B, C], table.Select(r => r.TeamId));
        Assert.Equal(2, table[0].Wins);
        Assert.Equal(20, table[0].Difference);
    }

    [Fact]
    public void TwoWayTieIsBrokenByHeadToHeadBeforePointDifference()
    {
        // B has the better overall difference, but A beat B.
        GameResult[] games = [new(A, B, 41, 40), new(A, C, 30, 60), new(B, C, 90, 40), new(D, A, 10, 50), new(D, B, 10, 50), new(D, C, 60, 50)];
        var table = Standings.Compute([A, B, C, D], games);
        // A and B are 2-1, C and D are 1-2; D beat C.
        Assert.Equal([A, B, D, C], table.Select(r => r.TeamId));
    }

    [Fact]
    public void ThreeWayTieUsesTheMiniTableOfTheTiedTeams()
    {
        // A, B, C are each 1-1; mini-table difference: A +5, C 0, B -5.
        GameResult[] games = [new(A, B, 60, 50), new(B, C, 60, 55), new(C, A, 55, 50)];
        var table = Standings.Compute([A, B, C], games);
        Assert.Equal([A, C, B], table.Select(r => r.TeamId));
    }

    [Fact]
    public void FullTieFallsBackToSeedOrder()
    {
        var table = Standings.Compute([C, A], [new(A, C, 40, 40)]);
        Assert.Equal([C, A], table.Select(r => r.TeamId));
    }
}
