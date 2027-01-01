using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.League;

namespace Pickup.Api.Controllers;

/// <summary>
/// The team's leagues, tournaments and cups in the app's shape. Every answer that changes a competition is the whole
/// competition again, with its table and bracket as the server worked them out.
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{orgId:guid}/leagues")]
public sealed class AppLeaguesController(IAppLeagueService leagues) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<AppLeagueDto>> List(Guid orgId, CancellationToken ct) => leagues.ListAsync(User.GetUserId(), orgId, ct);

    [HttpGet("{leagueId}")]
    public Task<AppLeagueDto> Get(Guid orgId, string leagueId, CancellationToken ct) => leagues.GetAsync(User.GetUserId(), orgId, leagueId, ct);

    [HttpPost]
    public async Task<ActionResult<AppLeagueDto>> Create(Guid orgId, CreateAppLeagueRequest request, CancellationToken ct)
    {
        var created = await leagues.CreateAsync(User.GetUserId(), orgId, request, ct);
        return CreatedAtAction(nameof(Get), new { orgId, leagueId = created.Id }, created);
    }

    [HttpPut("{leagueId}/teams")]
    public Task<AppLeagueDto> SetTeams(Guid orgId, string leagueId, SetAppLeagueTeamsRequest request, CancellationToken ct) =>
        leagues.SetTeamsAsync(User.GetUserId(), orgId, leagueId, request, ct);

    [HttpPatch("{leagueId}")]
    public Task<AppLeagueDto> Update(Guid orgId, string leagueId, UpdateAppLeagueRequest request, CancellationToken ct) =>
        leagues.UpdateAsync(User.GetUserId(), orgId, leagueId, request, ct);

    [HttpDelete("{leagueId}")]
    public async Task<IActionResult> Delete(Guid orgId, string leagueId, CancellationToken ct)
    {
        await leagues.DeleteAsync(User.GetUserId(), orgId, leagueId, ct);
        return NoContent();
    }

    [HttpPost("{leagueId}/fixtures/{fixtureId}/start")]
    public Task<AppLeagueDto> Start(Guid orgId, string leagueId, string fixtureId, StartAppFixtureRequest request, CancellationToken ct) =>
        leagues.StartFixtureAsync(User.GetUserId(), orgId, leagueId, fixtureId, request, ct);

    [HttpPut("{leagueId}/fixtures/{fixtureId}/result")]
    public Task<AppLeagueDto> Result(Guid orgId, string leagueId, string fixtureId, AppFixtureResultRequest request, CancellationToken ct) =>
        leagues.RecordResultAsync(User.GetUserId(), orgId, leagueId, fixtureId, request, ct);

    [HttpDelete("{leagueId}/fixtures/{fixtureId}/result")]
    public Task<AppLeagueDto> Reopen(Guid orgId, string leagueId, string fixtureId, CancellationToken ct) =>
        leagues.ReopenAsync(User.GetUserId(), orgId, leagueId, fixtureId, ct);

    [HttpDelete("{leagueId}/fixtures/{fixtureId}/game")]
    public Task<AppLeagueDto> Unlink(Guid orgId, string leagueId, string fixtureId, CancellationToken ct) =>
        leagues.UnlinkGameAsync(User.GetUserId(), orgId, leagueId, fixtureId, ct);
}
