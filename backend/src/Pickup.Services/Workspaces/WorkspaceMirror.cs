using System.Text.Json;

using Pickup.Core.Entities;
using Pickup.Core.Enums;

namespace Pickup.Services.Workspaces;

/// <summary>
/// Keeps the players and saved teams of a team's data document mirrored as rows (players, clubs), so leagues and
/// their games can refer to them in the database (stage 1 of moving leagues to tables). The document stays the
/// source for these records: every save updates the rows to match, by the app's id (AppRef). A record that leaves
/// the document is marked removed, never deleted, because league games may still refer to it.
/// </summary>
internal static class WorkspaceMirror
{
    private const int MaxClubName = 60;

    /// <summary>Updates <paramref name="players"/> and <paramref name="clubs"/> in place and returns the rows to add.</summary>
    public static (List<Player> NewPlayers, List<Club> NewClubs) Apply(
        Guid organizationId, JsonElement document, IReadOnlyList<Player> players, IReadOnlyList<Club> clubs, DateTimeOffset now)
    {
        var newPlayers = new List<Player>();
        var byRef = players.ToDictionary(p => p.AppRef!, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in Items(document, "players"))
        {
            var appRef = Text(item, "id");
            if (appRef is null || !seen.Add(appRef))
            {
                continue;
            }

            if (!byRef.TryGetValue(appRef, out var player))
            {
                player = new Player { Id = Guid.CreateVersion7(), OrganizationId = organizationId, AppRef = appRef, CreatedAt = now };
                newPlayers.Add(player);
            }

            player.FullName = Text(item, "name") ?? string.Empty;
            player.Nickname = Text(item, "nickname") ?? string.Empty;
            player.Position = Enum.TryParse<Position>(Text(item, "position"), out var position) ? position : Position.SF;
            player.HeightCm = item.TryGetProperty("heightCm", out var h) && h.ValueKind == JsonValueKind.Number ? (int)Math.Round(h.GetDouble()) : null;
            player.RemovedAt = null;
        }

        foreach (var gone in players.Where(p => !seen.Contains(p.AppRef!) && p.RemovedAt is null))
        {
            gone.RemovedAt = now;
        }

        var newClubs = new List<Club>();
        var clubsByRef = clubs.Where(c => c.AppRef is not null).ToDictionary(c => c.AppRef!, StringComparer.Ordinal);
        var savedRefs = new HashSet<string>(StringComparer.Ordinal);
        var saved = Items(document, "teams").Where(t => t.TryGetProperty("saved", out var s) && s.ValueKind == JsonValueKind.True).ToList();
        foreach (var item in saved)
        {
            var appRef = Text(item, "id");
            if (appRef is not null)
            {
                savedRefs.Add(appRef);
            }
        }

        // Teams that left first, so their names are free for the ones that stay.
        foreach (var gone in clubs.Where(c => c.AppRef is not null && !savedRefs.Contains(c.AppRef) && c.RemovedAt is null))
        {
            gone.RemovedAt = now;
        }

        // Every app club still in use is in this document now, so besides clubs made through the API (which the
        // document does not own) only the names given out in this pass are taken: two saved teams can swap names.
        var assigned = clubs.Where(c => c.AppRef is null && c.RemovedAt is null).Select(c => c.Name).ToHashSet(StringComparer.Ordinal);
        foreach (var item in saved)
        {
            var appRef = Text(item, "id");
            if (appRef is null)
            {
                continue;
            }

            if (!clubsByRef.TryGetValue(appRef, out var club))
            {
                club = new Club { Id = Guid.CreateVersion7(), OrganizationId = organizationId, AppRef = appRef, CreatedAt = now };
                newClubs.Add(club);
                clubsByRef[appRef] = club;
            }

            club.RemovedAt = null;
            club.Color = Text(item, "color") ?? "orange";
            club.Name = FreeName(Text(item, "name") is { Length: > 0 } n ? n : "קבוצה", assigned);
            assigned.Add(club.Name);
        }

        return (newPlayers, newClubs);
    }

    /// <summary>A name no app team will have (it holds the row id), held by a club for a moment while names move between clubs.</summary>
    public static string Placeholder(Club club) => $"#{club.Id:N}";

    /// <summary>Club names are unique among clubs in use: a second "הכתומים" becomes "הכתומים (2)".</summary>
    private static string FreeName(string wanted, HashSet<string> taken)
    {
        wanted = wanted.Trim();
        if (!taken.Contains(wanted))
        {
            return wanted.Length > MaxClubName ? wanted[..MaxClubName] : wanted;
        }

        for (var i = 2; ; i++)
        {
            var suffix = $" ({i})";
            var name = (wanted.Length + suffix.Length > MaxClubName ? wanted[..(MaxClubName - suffix.Length)] : wanted) + suffix;
            if (!taken.Contains(name))
            {
                return name;
            }
        }
    }

    private static IEnumerable<JsonElement> Items(JsonElement document, string list) =>
        document.TryGetProperty(list, out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Where(i => i.ValueKind == JsonValueKind.Object)
            : [];

    private static string? Text(JsonElement item, string name) =>
        item.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
