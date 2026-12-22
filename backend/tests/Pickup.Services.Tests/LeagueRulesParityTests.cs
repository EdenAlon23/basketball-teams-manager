using System.Text.Json;
using System.Text.Json.Serialization;

using Pickup.Core.Enums;
using Pickup.Services.Competitions;

namespace Pickup.Services.Tests;

/// <summary>
/// Replays competitions the app played with its own rules (frontend/tests/leagueParity.test.ts writes the file) and
/// checks that the server shows the same tables, seeds, bracket, champion and phase at every step, and that its knockout
/// sync drops and adds the same games. A drift between the two rule sets fails here.
/// </summary>
public sealed class LeagueRulesParityTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    public static TheoryData<int> Scenarios() => [.. Enumerable.Range(0, Load().Count)];

    [Theory]
    [MemberData(nameof(Scenarios))]
    public void ServerRulesMatchTheAppAtEveryStep(int index)
    {
        var scenario = Load()[index];
        var spec = new LeagueSpec(Kind(scenario.Spec.Kind), scenario.Spec.TeamIds, [.. scenario.Spec.Groups.Select(g => (IReadOnlyList<Guid>)g)], scenario.Spec.Legs, scenario.Spec.PlayoffSize, scenario.Spec.Advance);
        foreach (var (step, n) in scenario.Steps.Select((s, i) => (s, i)))
        {
            var at = $"step {n}";
            IReadOnlyList<LeagueFixtureState> fixtures = [.. step.Fixtures.Select(f => new LeagueFixtureState(
                f.Id, Stage(f.Stage), f.Round, f.Slot, f.Group, f.Home, f.Away, f.Started, f.Final is { } s ? new FixtureScore(s.Home, s.Away) : null))];
            var expect = step.Expect;

            if (expect.Table is not null)
            {
                Assert.Equal(Rows(expect.Table), Rows(LeagueRules.LeagueTable(spec, fixtures)));
            }

            if (expect.GroupTables is not null)
            {
                Assert.Equal(expect.GroupTables.Select(Rows), LeagueRules.GroupTables(spec, fixtures).Select(Rows));
            }

            Assert.Equal(expect.Seeds, LeagueRules.KnockoutSeeds(spec, fixtures));
            Assert.Equal(expect.Projected, LeagueRules.ProjectedSeeds(spec, fixtures));
            var tree = LeagueRules.BuildBracket(spec, fixtures);
            Assert.Equal(
                expect.Bracket?.Select(r => r.Select(m => m.ToString()).ToList()).ToList(),
                tree?.Select(r => r.Select(m => new ExpectedMatch(m.Round, m.Slot, Side(m.Home), Side(m.Away), m.Fixture?.Id, m.Winner, m.Bye).ToString()).ToList()).ToList());

            var (stale, added) = LeagueRules.SyncKnockout(spec, fixtures);
            Assert.Equal(expect.Stale.Order(), stale.Order());
            Assert.Equal(expect.Added.Select(a => a.ToString()), added.Select(a => new ExpectedDraft(a.Round, a.Slot, a.Home, a.Away).ToString()));
            Assert.True(expect.Champion == LeagueRules.Champion(spec, fixtures), $"{at}: champion");
            Assert.Equal(expect.Phase, LeagueRules.Phase(spec, fixtures).ToString().ToLowerInvariant());
        }
    }

    private static IReadOnlyList<string> Rows(IEnumerable<ExpectedRow> rows) =>
        [.. rows.Select(r => $"{r.TeamId} {r.Played} {r.Wins} {r.Losses} {r.PointsFor} {r.PointsAgainst}")];

    private static IReadOnlyList<string> Rows(IEnumerable<StandingRow> rows) =>
        [.. rows.Select(r => $"{r.TeamId} {r.Played} {r.Wins} {r.Losses} {r.PointsFor} {r.PointsAgainst}")];

    private static ExpectedSide Side(BracketSide s) => new(s.TeamId, s.Seed, s.Projected);

    private static CompetitionKind Kind(string kind) => kind switch
    {
        "league" => CompetitionKind.League,
        "tournament" => CompetitionKind.Tournament,
        _ => CompetitionKind.Cup,
    };

    private static LeagueStage Stage(string stage) => stage switch
    {
        "regular" => LeagueStage.Regular,
        "group" => LeagueStage.Group,
        _ => LeagueStage.Knockout,
    };

    private static List<Scenario> Load() =>
        JsonSerializer.Deserialize<List<Scenario>>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "league-parity.json")), Json)!;

    private sealed record Scenario(ScenarioSpec Spec, List<Step> Steps);

    private sealed record ScenarioSpec(string Kind, List<Guid> TeamIds, List<List<Guid>> Groups, int Legs, int PlayoffSize, int Advance);

    private sealed record Step(List<StepFixture> Fixtures, Expected Expect);

    private sealed record StepFixture(Guid Id, string Stage, int Round, int Slot, int? Group, Guid Home, Guid Away, bool Started, Score? Final);

    private sealed record Score(int Home, int Away);

    private sealed record Expected(
        List<ExpectedRow>? Table,
        List<List<ExpectedRow>>? GroupTables,
        List<Guid>? Seeds,
        List<Guid>? Projected,
        List<List<ExpectedMatch>>? Bracket,
        List<Guid> Stale,
        List<ExpectedDraft> Added,
        Guid? Champion,
        string Phase);

    private sealed record ExpectedRow(Guid TeamId, int Played, int Wins, int Losses, int PointsFor, int PointsAgainst);

    private sealed record ExpectedSide(Guid? TeamId, int? Seed, Guid? Projected);

    private sealed record ExpectedMatch(int Round, int Slot, ExpectedSide Home, ExpectedSide Away, Guid? FixtureId, Guid? Winner, bool Bye);

    private sealed record ExpectedDraft(int Round, int Slot, Guid Home, Guid Away);
}
