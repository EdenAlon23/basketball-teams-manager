namespace Pickup.Services.Competitions;

public readonly record struct Pairing(int Round, Guid Home, Guid Away);

/// <summary>
/// Round-robin schedule by the circle (Berger) method.
/// Fix one team, rotate the others one place per round: n teams (n even, a bye is added when odd) give n-1 rounds
/// in which every team plays exactly once, so no team ever waits two rounds in a row. O(n²) pairings, optimal.
/// Home/away: see the comment in the loop; home and away counts end within one of each other.
/// A second leg repeats the schedule with home and away swapped.
/// </summary>
public static class RoundRobin
{
    public static IReadOnlyList<Pairing> Generate(IReadOnlyList<Guid> teams, int legs = 1)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(legs, 1);
        if (teams.Count < 2)
        {
            return [];
        }

        var slots = new List<Guid?>(teams.Select(t => (Guid?)t));
        if (slots.Count % 2 == 1)
        {
            slots.Add(null); // bye
        }

        var n = slots.Count;
        var rounds = n - 1;
        var result = new List<Pairing>(legs * rounds * n / 2);
        var rotating = slots.Skip(1).ToList();

        for (var r = 0; r < rounds; r++)
        {
            var current = new List<Guid?>(n) { slots[0] };
            current.AddRange(rotating);
            for (var i = 0; i < n / 2; i++)
            {
                var a = current[i];
                var b = current[n - 1 - i];
                if (a is null || b is null)
                {
                    continue;
                }

                // Only the fixed team's game alternates; elsewhere the top row is at home. Because the others rotate
                // through both rows, every team ends with home and away counts within one of each other (tested).
                var swap = i == 0 && r % 2 == 1;
                result.Add(swap ? new Pairing(r + 1, b.Value, a.Value) : new Pairing(r + 1, a.Value, b.Value));
            }

            // rotate clockwise: last moves to the front
            var last = rotating[^1];
            rotating.RemoveAt(rotating.Count - 1);
            rotating.Insert(0, last);
        }

        // Further legs repeat the first one; odd legs swap home and away so a double round robin is balanced.
        var firstLeg = result.ToArray();
        for (var leg = 1; leg < legs; leg++)
        {
            foreach (var p in firstLeg)
            {
                var round = p.Round + (leg * rounds);
                result.Add(leg % 2 == 1 ? new Pairing(round, p.Away, p.Home) : new Pairing(round, p.Home, p.Away));
            }
        }

        return result;
    }
}
