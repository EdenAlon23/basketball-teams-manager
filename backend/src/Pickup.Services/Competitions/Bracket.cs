namespace Pickup.Services.Competitions;

/// <summary>A first-round tie: seeds are 1-based; a null team means a bye.</summary>
public readonly record struct BracketTie(int Slot, Guid? Home, Guid? Away);

/// <summary>
/// Single-elimination bracket construction.
/// Size is the next power of two ≥ teams; missing seeds are byes, which therefore go to the best seeds.
/// Positions follow the standard seeding order (1 v N, then 1 and 2 only meet in the final, 1-4 in the semis...).
/// </summary>
public static class Bracket
{
    public static int SizeFor(int teams)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(teams, 2);
        var size = 1;
        while (size < teams)
        {
            size <<= 1;
        }

        return size;
    }

    public static int Rounds(int size) => (int)Math.Log2(size);

    /// <summary>
    /// Seed order top-to-bottom for a bracket of <paramref name="size"/>, built recursively:
    /// each seed s in the smaller bracket is followed by its opponent (size + 1 - s). Example 8: 1,8,4,5,2,7,3,6.
    /// </summary>
    public static IReadOnlyList<int> SeedOrder(int size)
    {
        var order = new List<int> { 1 };
        for (var n = 2; n <= size; n <<= 1)
        {
            var next = new List<int>(n);
            foreach (var s in order)
            {
                next.Add(s);
                next.Add(n + 1 - s);
            }

            order = next;
        }

        return order;
    }

    /// <summary>First-round ties for teams already ordered by seed (index 0 = seed 1).</summary>
    public static IReadOnlyList<BracketTie> FirstRound(IReadOnlyList<Guid> seeded)
    {
        var size = SizeFor(seeded.Count);
        var order = SeedOrder(size);
        var ties = new List<BracketTie>(size / 2);
        for (var i = 0; i < size; i += 2)
        {
            Guid? At(int seed) => seed <= seeded.Count ? seeded[seed - 1] : null;
            ties.Add(new BracketTie(i / 2, At(order[i]), At(order[i + 1])));
        }

        return ties;
    }

    /// <summary>
    /// Seeds group qualifiers so that teams from the same group meet as late as possible:
    /// all group winners first (A1, B1, ...), then runners-up in the same group order, and so on.
    /// With standard pairing (s v N+1-s) the winner of group i meets a runner-up from another group
    /// whenever the number of groups is even.
    /// </summary>
    public static IReadOnlyList<Guid> SeedFromGroups(IReadOnlyList<IReadOnlyList<Guid>> rankedGroups, int advancePerGroup)
    {
        var seeded = new List<Guid>();
        for (var place = 0; place < advancePerGroup; place++)
        {
            foreach (var group in rankedGroups)
            {
                if (place < group.Count)
                {
                    seeded.Add(group[place]);
                }
            }
        }

        return seeded;
    }

    /// <summary>The next-round slot a tie's winner moves to, and whether it plays as home there.</summary>
    public static (int Slot, bool AsHome) NextSlot(int slot) => (slot / 2, slot % 2 == 0);

    /// <summary>Wins needed to take a best-of-N series.</summary>
    public static int WinsNeeded(int bestOf) => (bestOf / 2) + 1;
}
