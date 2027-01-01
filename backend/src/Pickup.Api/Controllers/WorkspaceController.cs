using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure;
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

    /// <summary>
    /// The latest saved data and its version (0 when nothing was saved yet). With <c>since</c>, the version the caller
    /// has, the data is left out when it is still the latest.
    /// </summary>
    [HttpGet]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    public Task<WorkspaceDto> Get(Guid organizationId, [FromQuery] long? since, CancellationToken ct) =>
        workspaces.GetAsync(User.GetUserId(), organizationId, since, ct);

    /// <summary>Saves the data and answers with the new version only. Refused with 409 when another device saved after BaseVersion.</summary>
    [HttpPut]
    [RequiresAppVersion]
    [RequestSizeLimit(MaxRequestBytes)]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status426UpgradeRequired)]
    public Task<WorkspaceDto> Save(Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct) =>
        workspaces.SaveAsync(User.GetUserId(), organizationId, request, ct);

    /// <summary>Earlier copies of the data (team manager and up), newest first.</summary>
    [HttpGet("snapshots")]
    [ProducesResponseType<IReadOnlyList<WorkspaceSnapshotDto>>(StatusCodes.Status200OK)]
    public Task<IReadOnlyList<WorkspaceSnapshotDto>> ListSnapshots(Guid organizationId, CancellationToken ct) =>
        workspaces.ListSnapshotsAsync(User.GetUserId(), organizationId, ct);

    /// <summary>Puts an earlier copy back as a new version (team manager and up). 409 when BaseVersion is stale.</summary>
    [HttpPost("snapshots/{snapshotId:guid}/restore")]
    [RequiresAppVersion]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public Task<WorkspaceDto> Restore(Guid organizationId, Guid snapshotId, RestoreWorkspaceRequest request, CancellationToken ct) =>
        workspaces.RestoreAsync(User.GetUserId(), organizationId, snapshotId, request, ct);
}

/// <summary>
/// Player photos, saved one at a time instead of inside the team's data (which the app saves every few seconds).
/// They come back with the team's data on every load.
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{organizationId:guid}/photos/{playerRef}")]
public sealed class PlayerPhotosController(IWorkspaceService workspaces) : ControllerBase
{
    private const long MaxRequestBytes = TeamPlayerPhoto.MaxLength + (16 * 1024);

    [HttpPut]
    [RequiresAppVersion]
    [RequestSizeLimit(MaxRequestBytes)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Set(Guid organizationId, string playerRef, SetPlayerPhotoRequest request, CancellationToken ct)
    {
        await workspaces.SetPhotoAsync(User.GetUserId(), organizationId, playerRef, request.DataUrl, ct);
        return NoContent();
    }

    [HttpDelete]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Remove(Guid organizationId, string playerRef, CancellationToken ct)
    {
        await workspaces.SetPhotoAsync(User.GetUserId(), organizationId, playerRef, null, ct);
        return NoContent();
    }
}
