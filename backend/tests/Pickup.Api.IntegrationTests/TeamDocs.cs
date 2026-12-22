using System.Text.Json;
using System.Text.Json.Nodes;

namespace Pickup.Api.IntegrationTests;

/// <summary>
/// The server checks every save against the app's full schema, so a test that cares about a few fields writes only
/// those and lets this fill in the rest with plain defaults. Values the test wrote are never changed, and
/// anything that is not a list of records is left as written (so malformed documents stay malformed).
/// </summary>
internal static class TeamDocs
{
    private static readonly JsonObject Settings = new()
    {
        ["defaultFormat"] = "5v5",
        ["defaultScoring"] = "classic",
        ["defaultGameMinutes"] = 10,
        ["defaultTargetScore"] = null,
        ["foulLimit"] = 5,
        ["shotClockSec"] = 24,
        ["sound"] = true,
        ["adminPinHash"] = null,
        ["introSeen"] = true,
    };

    private static readonly JsonObject Player = new()
    {
        ["name"] = "Player",
        ["nickname"] = "",
        ["jerseyNumber"] = null,
        ["position"] = "PG",
        ["skill"] = 5,
        ["heightCm"] = null,
        ["createdAt"] = 0,
    };

    private static readonly JsonObject Team = new() { ["name"] = "", ["color"] = "orange", ["playerIds"] = new JsonArray(), ["saved"] = true, ["createdAt"] = 0 };

    private static readonly JsonObject Night = new()
    {
        ["title"] = "",
        ["date"] = "2026-12-01",
        ["location"] = "",
        ["format"] = "5v5",
        ["scoring"] = "classic",
        ["gameMinutes"] = 10,
        ["targetScore"] = null,
        ["shuffleMode"] = "random",
        ["attendeeIds"] = new JsonArray(),
        ["teamIds"] = new JsonArray(),
        ["gameIds"] = new JsonArray(),
        ["status"] = "open",
        ["createdAt"] = 0,
    };

    private static readonly JsonObject Game = new()
    {
        ["nightId"] = null,
        ["format"] = "5v5",
        ["scoring"] = "classic",
        ["durationSec"] = 600,
        ["targetScore"] = null,
        ["elapsedSec"] = 0,
        ["secondsPlayed"] = new JsonObject(),
        ["onCourt"] = new JsonArray(),
        ["events"] = new JsonArray(),
        ["status"] = "ready",
        ["startedAt"] = null,
        ["endedAt"] = null,
        ["createdAt"] = 0,
    };

    private static readonly JsonObject Side = new() { ["name"] = "", ["color"] = "orange", ["playerIds"] = new JsonArray() };

    private static readonly JsonObject Event = new() { ["atSec"] = 0, ["createdAt"] = 0 };

    public static JsonElement Complete(string json)
    {
        var root = JsonNode.Parse(json)!;
        if (root is JsonObject doc)
        {
            Fill(doc, new JsonObject { ["version"] = 1, ["players"] = new JsonArray(), ["teams"] = new JsonArray(), ["nights"] = new JsonArray(), ["games"] = new JsonArray(), ["photos"] = new JsonObject() });
            if (doc["settings"] is null)
            {
                doc["settings"] = Settings.DeepClone();
            }

            FillEach(doc["players"], Player);
            FillEach(doc["teams"], Team);
            FillEach(doc["nights"], Night);
            FillEach(doc["games"], Game);
            if (doc["games"] is JsonArray games)
            {
                foreach (var game in games.OfType<JsonObject>())
                {
                    foreach (var side in new[] { "home", "away" })
                    {
                        if (game[side] is null)
                        {
                            game[side] = new JsonObject();
                        }

                        if (game[side] is JsonObject s)
                        {
                            Fill(s, Side);
                            if (s["teamId"] is null)
                            {
                                s["teamId"] = side;
                            }
                        }
                    }

                    if (game["events"] is JsonArray events)
                    {
                        var i = 0;
                        foreach (var e in events.OfType<JsonObject>())
                        {
                            Fill(e, Event);
                            if (e["id"] is null)
                            {
                                e["id"] = $"e{++i}";
                            }
                        }
                    }
                }
            }
        }

        return JsonElement.Parse(root.ToJsonString());
    }

    private static void FillEach(JsonNode? list, JsonObject defaults)
    {
        if (list is JsonArray items)
        {
            foreach (var item in items.OfType<JsonObject>())
            {
                Fill(item, defaults);
            }
        }
    }

    private static void Fill(JsonObject target, JsonObject defaults)
    {
        foreach (var (key, value) in defaults)
        {
            if (!target.ContainsKey(key))
            {
                target[key] = value?.DeepClone();
            }
        }
    }
}
