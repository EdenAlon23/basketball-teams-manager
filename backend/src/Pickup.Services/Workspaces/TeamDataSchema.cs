using System.Text.Json;

using Json.Schema;

namespace Pickup.Services.Workspaces;

/// <summary>
/// The full shape of a team's data, as JSON Schema generated from the app's own Zod schema
/// (frontend/src/services/backup.ts; a frontend test fails if this copy drifts). Every phone of the team loads the
/// document through that Zod schema, so a save the server stores must pass the same rules, field by field:
/// otherwise one member's bad save would stop the team's phones from loading at all (QA 2026-12-20, item 5).
/// </summary>
internal static class TeamDataSchema
{
    private const string ResourceName = "Pickup.Services.Workspaces.TeamData.schema.json";

    /// <summary>How many problems a refusal lists; the first one is what the app shows.</summary>
    private const int MaxReportedErrors = 5;

    private static readonly Lazy<JsonSchema> Schema = new(Load);

    /// <summary>One game of the team's data (the schema's games item): a league game's state is checked against it.</summary>
    private static readonly Lazy<JsonSchema> GameSchema = new(LoadGame);

    private static readonly EvaluationOptions Options = new() { OutputFormat = OutputFormat.Hierarchical };

    /// <summary>Returns the problems found, as "location: message" (empty when the document is valid).</summary>
    public static IReadOnlyList<string> Check(JsonElement data) => Check(Schema.Value, data);

    /// <summary>The same for one game, as the app keeps it in its games list.</summary>
    public static IReadOnlyList<string> CheckGame(JsonElement game) => Check(GameSchema.Value, game);

    private static List<string> Check(JsonSchema schema, JsonElement data)
    {
        var result = schema.Evaluate(data, Options);
        if (result.IsValid)
        {
            return [];
        }

        var problems = new List<string>();
        Collect(result, problems);
        return problems.Count > 0 ? problems : ["/: The team data does not match the app's format."];
    }

    /// <summary>
    /// Walks only the failing branches, so a passing "anyOf" (null or a number, say) adds nothing, and reports the
    /// deepest failures: "/players/0/skill" says more than "players has a failing item".
    /// </summary>
    private static void Collect(EvaluationResults node, List<string> problems)
    {
        if (node.IsValid || problems.Count >= MaxReportedErrors)
        {
            return;
        }

        var failingChildren = (node.Details ?? []).Where(d => !d.IsValid).ToList();
        if (failingChildren.Count > 0)
        {
            foreach (var child in failingChildren)
            {
                Collect(child, problems);
            }

            return;
        }

        var at = node.InstanceLocation.ToString();
        foreach (var message in node.Errors?.Values ?? Enumerable.Empty<string>())
        {
            if (problems.Count < MaxReportedErrors)
            {
                problems.Add($"{(at.Length == 0 ? "/" : at)}: {message}");
            }
        }
    }

    private static JsonSchema Load() => JsonSchema.FromText(ReadResource());

    private static JsonSchema LoadGame()
    {
        // The generated schema inlines every part (no $defs), so the games item stands on its own.
        using var doc = JsonDocument.Parse(ReadResource());
        var item = doc.RootElement.GetProperty("properties").GetProperty("games").GetProperty("items");
        return JsonSchema.FromText(item.GetRawText());
    }

    private static string ReadResource()
    {
        using var stream = typeof(TeamDataSchema).Assembly.GetManifestResourceStream(ResourceName)
            ?? throw new InvalidOperationException($"Embedded resource {ResourceName} is missing.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
