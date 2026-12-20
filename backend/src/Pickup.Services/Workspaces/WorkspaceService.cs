using System.Text;
using System.Text.Json;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;

namespace Pickup.Services.Workspaces;

/// <summary>Reads and saves a team's data document (players, sessions, games, stats).</summary>
public interface IWorkspaceService
{
    Task<WorkspaceDto> GetAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<WorkspaceDto> SaveAsync(Guid userId, Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct);
}

internal sealed class WorkspaceService(IWorkspaceRepository workspaces, IOrganizationRepository organizations, IOrgAccess access, IUnitOfWork unitOfWork, IClock clock) : IWorkspaceService
{
    /// <summary>
    /// Every member can see and save the team's data: any player may record a game. Who records which game at a
    /// time is settled by the recorder lock (GameRecorderService); finer rules (leagues, members) live in the app.
    /// </summary>
    public const OrgRole ReadRole = OrgRole.Player;
    public const OrgRole WriteRole = OrgRole.Player;

    public async Task<WorkspaceDto> GetAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ReadRole, ct);
        var workspace = await workspaces.GetAsync(organizationId, ct);
        return workspace is null ? new WorkspaceDto(0, null, null) : ToDto(workspace);
    }

    public async Task<WorkspaceDto> SaveAsync(Guid userId, Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct)
    {
        var caller = await access.RequireAsync(organizationId, userId, WriteRole, ct);

        // The server does not know the app's inner shape, but it does insist on an object of bounded size:
        // that keeps one team from filling the database and keeps the column parseable as jsonb.
        if (request.Data.ValueKind != JsonValueKind.Object)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = ["Data must be a JSON object."] });
        }

        var json = request.Data.GetRawText();
        var size = Encoding.UTF8.GetByteCount(json);
        if (size > TeamWorkspace.MaxBytes)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = ["Data is too large."] });
        }

        EnsureCollectionsWellFormed(request.Data);

        var workspace = await workspaces.GetAsync(organizationId, ct);
        var currentVersion = workspace?.Version ?? 0;
        if (request.BaseVersion != currentVersion)
        {
            throw new ConflictException($"The team data changed on another device (version {currentVersion}). Load it first.");
        }

        if (workspace is not null)
        {
            await EnsureOwnPlayersUntouchedAsync(caller, workspace.Data, request.Data, ct);
        }

        if (workspace is null)
        {
            workspace = new TeamWorkspace { OrganizationId = organizationId };
            workspaces.Add(workspace);
        }

        // Version is also the EF concurrency token, so a save racing this one between the read and the write
        // fails with a concurrency error (409) instead of overwriting.
        workspace.Data = json;
        workspace.SizeBytes = size;
        workspace.Version = currentVersion + 1;
        workspace.UpdatedAt = clock.UtcNow;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(workspace);
    }

    /// <summary>A team manager may remove a member's player from the team, but not change it.</summary>
    public const OrgRole RemoveLinkedPlayerRole = OrgRole.TeamManager;

    /// <summary>
    /// A player's level ("skill") steers the balanced split, so coaches set it, for every player: an owner rating
    /// themselves would tilt the teams.
    /// </summary>
    public const OrgRole SetSkillRole = OrgRole.Coach;

    /// <summary>
    /// Someone whose own player is approved edits only that player, unless they manage the team: a team manager
    /// keeps editing the players nobody owns (Eden, 2026-12-20).
    /// </summary>
    public const OrgRole EditUnclaimedPlayersWithOwnRole = OrgRole.TeamManager;

    private const string SkillProperty = "skill";

    /// <summary>
    /// A player whose profile a manager approved belongs to that person: nobody else may change it or its photo,
    /// except its level, which is the coaches'. Below team manager, someone whose own player is approved edits only
    /// that player, and removing anyone else's player takes a team manager. The rest of the document stays free for every member.
    /// </summary>
    private async Task EnsureOwnPlayersUntouchedAsync(Membership caller, string oldJson, JsonElement next, CancellationToken ct)
    {
        var owned = (await organizations.ListMembersWithPlayerAsync(caller.OrganizationId, ct))
            .Where(m => m.PlayerApproved && m.PlayerRef is not null && m.UserId != caller.UserId)
            .ToDictionary(m => m.PlayerRef!, m => m.FullName, StringComparer.Ordinal);
        var ownOnly = caller.PlayerApproved && caller.PlayerRef is not null && caller.Role < EditUnclaimedPlayersWithOwnRole;
        var canSetSkill = caller.Role >= SetSkillRole;
        if (owned.Count == 0 && !ownOnly && canSetSkill)
        {
            return;
        }

        using var old = JsonDocument.Parse(oldJson);
        var before = PlayersById(old.RootElement);
        var after = PlayersById(next);
        foreach (var (playerRef, was) in before)
        {
            var ownerName = owned.GetValueOrDefault(playerRef);
            var guarded = ownerName is not null || (ownOnly && playerRef != caller.PlayerRef);
            if (!after.TryGetValue(playerRef, out var now))
            {
                if (guarded && caller.Role < RemoveLinkedPlayerRole)
                {
                    throw new ForbiddenException(ownerName is not null ? $"Only a team manager can remove {ownerName}'s player." : "Only a team manager can remove other players.");
                }

                continue;
            }

            var detailsChanged = !EqualIgnoring(was, now, SkillProperty)
                || !string.Equals(Photo(old.RootElement, playerRef), Photo(next, playerRef), StringComparison.Ordinal);
            if (guarded && detailsChanged)
            {
                throw new ForbiddenException(ownerName is not null ? $"Only {ownerName} can edit their own player." : "You can edit only your own player.");
            }

            if (!canSetSkill && !SameProperty(was, now, SkillProperty))
            {
                throw new ForbiddenException("Only a coach can change a player's level.");
            }
        }
    }

    /// <summary>The app's record lists; each record carries a string id.</summary>
    private static readonly string[] Collections = ["players", "teams", "nights", "games", "leagues"];

    private const int MaxIdLength = 64;

    /// <summary>
    /// The lists the app keeps must be lists of records with distinct ids. Every phone of the team loads this
    /// document, so a malformed one would stop all of them; and a player listed twice under one id would slip an
    /// edit to someone's own player past the owner check, which compares one copy (QA 2026-12-20).
    /// </summary>
    private static void EnsureCollectionsWellFormed(JsonElement data)
    {
        foreach (var name in Collections)
        {
            if (!data.TryGetProperty(name, out var list))
            {
                continue;
            }

            if (list.ValueKind != JsonValueKind.Array)
            {
                throw Invalid(name, $"{name} must be a list.");
            }

            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in list.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("id", out var id) || id.ValueKind != JsonValueKind.String
                    || id.GetString() is not { Length: > 0 and <= MaxIdLength } value)
                {
                    throw Invalid(name, $"Every item in {name} needs an id.");
                }

                if (!ids.Add(value))
                {
                    throw Invalid(name, $"{name} lists the id {value} twice.");
                }
            }
        }

        if (data.TryGetProperty("photos", out var photos) && photos.ValueKind != JsonValueKind.Object)
        {
            throw Invalid("photos", "photos must be an object.");
        }
    }

    private static RequestValidationException Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });

    private static bool SameProperty(JsonElement a, JsonElement b, string name)
    {
        var hasA = a.TryGetProperty(name, out var va);
        var hasB = b.TryGetProperty(name, out var vb);
        return hasA == hasB && (!hasA || JsonElement.DeepEquals(va, vb));
    }

    /// <summary>Deep equality of two player objects, leaving one property out.</summary>
    private static bool EqualIgnoring(JsonElement a, JsonElement b, string ignored)
    {
        var left = a.EnumerateObject().Where(p => p.Name != ignored).ToList();
        var right = b.EnumerateObject().Where(p => p.Name != ignored).ToList();
        if (left.Count != right.Count)
        {
            return false;
        }

        var byName = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var p in right)
        {
            byName[p.Name] = p.Value;
        }

        return left.All(p => byName.TryGetValue(p.Name, out var other) && JsonElement.DeepEquals(p.Value, other));
    }

    private static Dictionary<string, JsonElement> PlayersById(JsonElement root)
    {
        var map = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("players", out var players) && players.ValueKind == JsonValueKind.Array)
        {
            foreach (var p in players.EnumerateArray())
            {
                if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String)
                {
                    map[id.GetString()!] = p;
                }
            }
        }

        return map;
    }

    private static string? Photo(JsonElement root, string playerRef) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty("photos", out var photos) && photos.ValueKind == JsonValueKind.Object && photos.TryGetProperty(playerRef, out var photo)
            ? photo.GetRawText()
            : null;

    private static WorkspaceDto ToDto(TeamWorkspace workspace)
    {
        using var document = JsonDocument.Parse(workspace.Data);
        return new WorkspaceDto(workspace.Version, document.RootElement.Clone(), workspace.UpdatedAt);
    }
}
