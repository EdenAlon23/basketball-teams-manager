using System.Text.Json;
using System.Text.Json.Nodes;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;
using Pickup.Services.Auth;

namespace Pickup.Services.Profiles;

/// <summary>Public, shareable player profiles: the player's own stats in every team they linked.</summary>
public interface IProfileService
{
    Task<PublicProfileDto> GetPublicAsync(string username, CancellationToken ct);
}

internal sealed class ProfileService(IUserRepository users, IOrganizationRepository organizations, IWorkspaceRepository workspaces) : IProfileService
{
    public async Task<PublicProfileDto> GetPublicAsync(string username, CancellationToken ct)
    {
        var user = string.IsNullOrWhiteSpace(username) || username.Length > 64 ? null : await users.GetByUsernameAsync(AuthService.NormalizeUsername(username.Trim()), ct);
        // Only the person can make their page public (never a manager's approval alone), and never under 18.
        var visible = user is { ProfileIsPublic: true, IsMinor: false } && user.HasCurrentConsent;
        var linked = !visible ? [] : (await organizations.ListForUserAsync(user!.Id, ct)).Where(m => m.PlayerRef is not null && m.PlayerApproved).ToList();
        // A hidden page, or a login that never said "this is me" in any team, answers as if it did not exist.
        if (user is null || linked.Count == 0)
        {
            throw new NotFoundException("Profile", username);
        }

        var teams = new List<ProfileTeamDto>(linked.Count);
        foreach (var m in linked)
        {
            var workspace = await workspaces.GetAsync(m.OrganizationId, ct);
            var photo = workspace is null ? null : await workspaces.GetPhotoAsync(m.OrganizationId, m.PlayerRef!, ct);
            var data = workspace is null ? null : Redact(workspace.Data, m.PlayerRef!, photo?.DataUrl);
            teams.Add(new ProfileTeamDto(m.OrganizationName, m.PlayerRef!, data));
        }

        return new PublicProfileDto(user.FullName, user.Username ?? username, teams);
    }

    /// <summary>
    /// Keeps only what this player's profile needs: their player record and photo, and their finished games with
    /// rosters cut to them and other players' event ids removed. Team totals stay (scores, wins), names of others go.
    /// The team's own notes on the player (the 1-10 rating used to split teams, and the scouting traits others wrote)
    /// stay inside the team: they go only into the player's own data export (<paramref name="keepTeamNotes"/>), which
    /// also takes games that are not finished yet (<paramref name="finishedOnly"/> false).
    /// </summary>
    internal static JsonElement? Redact(string json, string playerRef, string? photoDataUrl = null, bool keepTeamNotes = false, bool finishedOnly = true)
    {
        if (JsonNode.Parse(json) is not JsonObject root)
        {
            return null;
        }

        var players = new JsonArray();
        foreach (var p in Items(root["players"]))
        {
            if (Str(p?["id"]) == playerRef && p!.DeepClone() is JsonObject card)
            {
                if (!keepTeamNotes)
                {
                    foreach (var note in TeamNotes)
                    {
                        card.Remove(note);
                    }
                }

                players.Add(card);
            }
        }

        // Photos live in their own table (the stored document has none); older documents may still carry them.
        var photos = new JsonObject();
        if (photoDataUrl is not null)
        {
            photos[playerRef] = photoDataUrl;
        }
        else if (root["photos"] is JsonObject allPhotos && allPhotos[playerRef] is JsonNode photo)
        {
            photos[playerRef] = photo.DeepClone();
        }

        var games = new JsonArray();
        foreach (var g in Items(root["games"]))
        {
            if (g is not JsonObject game || (finishedOnly && Str(game["status"]) != "final") || !(OnSide(game["home"], playerRef) || OnSide(game["away"], playerRef)))
            {
                continue;
            }

            var copy = (JsonObject)game.DeepClone();
            foreach (var side in new[] { "home", "away" })
            {
                if (copy[side] is JsonObject s)
                {
                    s["playerIds"] = OnSide(s, playerRef) ? new JsonArray(playerRef) : new JsonArray();
                    s.Remove("teamId");
                }
            }

            copy["onCourt"] = new JsonArray();
            var seconds = new JsonObject();
            if (game["secondsPlayed"] is JsonObject allSeconds && allSeconds[playerRef] is JsonNode mine)
            {
                seconds[playerRef] = mine.DeepClone();
            }

            copy["secondsPlayed"] = seconds;
            foreach (var e in Items(copy["events"]))
            {
                if (e is JsonObject ev && Str(ev["playerId"]) != playerRef)
                {
                    ev["playerId"] = null;
                }
            }

            games.Add(copy);
        }

        var result = new JsonObject { ["players"] = players, ["games"] = games, ["photos"] = photos };
        return JsonSerializer.SerializeToElement(result);
    }

    /// <summary>Fields of a player card that are the team's view of the player, not the player's own stats.</summary>
    private static readonly string[] TeamNotes = ["skill", "traits"];

    private static JsonArray Items(JsonNode? node) => node as JsonArray ?? [];

    private static string? Str(JsonNode? node) => node is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    private static bool OnSide(JsonNode? side, string playerRef) => Items(side?["playerIds"]).Any(id => Str(id) == playerRef);
}
