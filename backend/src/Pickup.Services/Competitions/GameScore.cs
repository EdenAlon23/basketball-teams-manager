using Pickup.Core.Entities;
using Pickup.Core.Enums;

namespace Pickup.Services.Competitions;

/// <summary>A game's score from its events, counted like the app (frontend/src/domain/rules.ts pointsFor).</summary>
public static class GameScore
{
    /// <summary>Classic counts 1/2/3; street (3x3 / half court) counts a free throw or a two as 1 and a three as 2.</summary>
    public static int Points(StatKind kind, ScoringSystem scoring) => (scoring, kind) switch
    {
        (ScoringSystem.Street, StatKind.Made1 or StatKind.Made2) => 1,
        (ScoringSystem.Street, StatKind.Made3) => 2,
        (ScoringSystem.Classic, StatKind.Made1) => 1,
        (ScoringSystem.Classic, StatKind.Made2) => 2,
        (ScoringSystem.Classic, StatKind.Made3) => 3,
        _ => 0,
    };

    public static FixtureScore Of(IEnumerable<GameEvent> events, ScoringSystem scoring)
    {
        var home = 0;
        var away = 0;
        foreach (var e in events)
        {
            var points = Points(e.Kind, scoring);
            if (e.Side == Side.Home)
            {
                home += points;
            }
            else
            {
                away += points;
            }
        }

        return new FixtureScore(home, away);
    }
}
