using System.Text;
using System.Text.Json;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Exceptions;

namespace Pickup.Services.Workspaces;

/// <summary>Reads and saves a team account's data document.</summary>
public interface IWorkspaceService
{
    Task<WorkspaceDto> GetAsync(Guid userId, CancellationToken ct);

    Task<WorkspaceDto> SaveAsync(Guid userId, SaveWorkspaceRequest request, CancellationToken ct);
}

internal sealed class WorkspaceService(IWorkspaceRepository workspaces, IUnitOfWork unitOfWork, IClock clock) : IWorkspaceService
{
    public async Task<WorkspaceDto> GetAsync(Guid userId, CancellationToken ct)
    {
        var workspace = await workspaces.GetAsync(userId, ct);
        return workspace is null ? new WorkspaceDto(0, null, null) : ToDto(workspace);
    }

    public async Task<WorkspaceDto> SaveAsync(Guid userId, SaveWorkspaceRequest request, CancellationToken ct)
    {
        // The server does not know the app's inner shape, but it does insist on an object of bounded size:
        // that keeps one account from filling the database and keeps the column parseable as jsonb.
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

        var now = clock.UtcNow;
        var workspace = await workspaces.GetAsync(userId, ct);
        var currentVersion = workspace?.Version ?? 0;
        if (request.BaseVersion != currentVersion)
        {
            throw new ConflictException($"The team data changed on another device (version {currentVersion}). Load it first.");
        }

        if (workspace is null)
        {
            workspace = new TeamWorkspace { UserId = userId };
            workspaces.Add(workspace);
        }

        // Version is also the EF concurrency token, so a save racing this one between the read and the write
        // fails with a concurrency error (409) instead of overwriting.
        workspace.Data = json;
        workspace.SizeBytes = size;
        workspace.Version = currentVersion + 1;
        workspace.UpdatedAt = now;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(workspace);
    }

    private static WorkspaceDto ToDto(TeamWorkspace workspace)
    {
        using var document = JsonDocument.Parse(workspace.Data);
        return new WorkspaceDto(workspace.Version, document.RootElement.Clone(), workspace.UpdatedAt);
    }
}
