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

internal sealed class WorkspaceService(IWorkspaceRepository workspaces, IOrgAccess access, IUnitOfWork unitOfWork, IClock clock) : IWorkspaceService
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
        await access.RequireAsync(organizationId, userId, WriteRole, ct);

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

    private static WorkspaceDto ToDto(TeamWorkspace workspace)
    {
        using var document = JsonDocument.Parse(workspace.Data);
        return new WorkspaceDto(workspace.Version, document.RootElement.Clone(), workspace.UpdatedAt);
    }
}
