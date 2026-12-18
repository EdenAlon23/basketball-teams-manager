using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Services.Workspaces;

namespace Pickup.Api.Controllers;

/// <summary>The signed-in account's saved data (players, sessions, games, stats). Thin: rules live in IWorkspaceService.</summary>
[ApiController]
[Authorize]
[Route("api/v1/workspace")]
public sealed class WorkspaceController(IWorkspaceService workspaces) : ControllerBase
{
    private const long MaxRequestBytes = TeamWorkspace.MaxBytes + (64 * 1024);

    /// <summary>The latest saved data and its version (0 when nothing was saved yet).</summary>
    [HttpGet]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    public Task<WorkspaceDto> Get(CancellationToken ct) => workspaces.GetAsync(User.GetUserId(), ct);

    /// <summary>Saves the data. Refused with 409 when another device saved after BaseVersion.</summary>
    [HttpPut]
    [RequestSizeLimit(MaxRequestBytes)]
    [ProducesResponseType<WorkspaceDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public Task<WorkspaceDto> Save(SaveWorkspaceRequest request, CancellationToken ct) => workspaces.SaveAsync(User.GetUserId(), request, ct);
}
