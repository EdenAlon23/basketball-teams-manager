using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.Workspaces;

namespace Pickup.Api.Controllers;

/// <summary>Who records which game: one recorder at a time, kept alive by a heartbeat (POST again).</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{organizationId:guid}/recorders")]
[ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
public sealed class GameRecordersController(IGameRecorderService recorders) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<GameRecorderDto>> List(Guid organizationId, CancellationToken ct) =>
        recorders.ListAsync(User.GetUserId(), organizationId, ct);

    /// <summary>Takes the game (or refreshes the caller's hold). 409 while someone else is recording it.</summary>
    [HttpPost("{gameId}")]
    [ProducesResponseType<GameRecorderDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public Task<GameRecorderDto> Claim(Guid organizationId, string gameId, ClaimRecorderRequest? request, CancellationToken ct) =>
        recorders.ClaimAsync(User.GetUserId(), organizationId, gameId, request ?? new ClaimRecorderRequest(), ct);

    [HttpDelete("{gameId}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Release(Guid organizationId, string gameId, CancellationToken ct)
    {
        await recorders.ReleaseAsync(User.GetUserId(), organizationId, gameId, ct);
        return NoContent();
    }
}
