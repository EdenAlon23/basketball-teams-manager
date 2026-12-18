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
    /// A player whose profile a manager approved belongs to that person: nobody else may change it or its photo.
    /// The rest of the document stays free for every member (games, sessions, leagues).
    /// </summary>
    private async Task EnsureOwnPlayersUntouchedAsync(Membership caller, string oldJson, JsonElement next, CancellationToken ct)
    {
        var owned = (await organizations.ListMembersWithPlayerAsync(caller.OrganizationId, ct))
            .Where(m => m.PlayerApproved && m.PlayerRef is not null && m.UserId != caller.UserId)
            .ToDictionary(m => m.PlayerRef!, m => m.FullName, StringComparer.Ordinal);
        // Someone whose own player is approved edits that player only: never anyone else's, claimed or not.
        var ownOnly = caller.PlayerApproved && caller.PlayerRef is not null;
        if (owned.Count == 0 && !ownOnly)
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
            if (!guarded)
            {
                continue;
            }

            if (!after.TryGetValue(playerRef, out var now))
            {
                if (ownerName is not null && caller.Role < RemoveLinkedPlayerRole)
                {
                    throw new ForbiddenException($"Only a team manager can remove {ownerName}'s player.");
                }

                continue;
            }

            if (!JsonElement.DeepEquals(was, now) || !string.Equals(Photo(old.RootElement, playerRef), Photo(next, playerRef), StringComparison.Ordinal))
            {
                throw new ForbiddenException(ownerName is not null ? $"Only {ownerName} can edit their own player." : "You can edit only your own player.");
            }
        }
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
