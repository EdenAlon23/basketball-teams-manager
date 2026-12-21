using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Services.Workspaces;

namespace Pickup.Api.Controllers;

/// <summary>A team's saved data (players, sessions, games, stats). Thin: rules live in IWorkspaceService.</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{organizationId:guid}/workspace")]
public sealed class WorkspaceController(IWorkspaceService workspaces) : ControllerBase
{
    private const long MaxRequestBytes = TeamWorkspace.MaxBytes + (64 * 1024);

    /// <summary>The latest saved data and its version (0 when nothing was saved yet).</summary>
    [HttpGet]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    public Task<WorkspaceDto> Get(Guid organizationId, CancellationToken ct) => workspaces.GetAsync(User.GetUserId(), organizationId, ct);

    /// <summary>Saves the data. Refused with 409 when another device saved after BaseVersion.</summary>
    [HttpPut]
    [RequestSizeLimit(MaxRequestBytes)]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public Task<WorkspaceDto> Save(Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct) =>
        workspaces.SaveAsync(User.GetUserId(), organizationId, request, ct);

    /// <summary>Earlier copies of the data (team manager and up), newest first.</summary>
    [HttpGet("snapshots")]
    [ProducesResponseType<IReadOnlyList<WorkspaceSnapshotDto>>(StatusCodes.Status200OK)]
    public Task<IReadOnlyList<WorkspaceSnapshotDto>> ListSnapshots(Guid organizationId, CancellationToken ct) =>
        workspaces.ListSnapshotsAsync(User.GetUserId(), organizationId, ct);

    /// <summary>Puts an earlier copy back as a new version (team manager and up). 409 when BaseVersion is stale.</summary>
    [HttpPost("snapshots/{snapshotId:guid}/restore")]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public Task<WorkspaceDto> Restore(Guid organizationId, Guid snapshotId, RestoreWorkspaceRequest request, CancellationToken ct) =>
        workspaces.RestoreAsync(User.GetUserId(), organizationId, snapshotId, request, ct);
}
