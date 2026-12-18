using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

using Pickup.Api.Infrastructure.Auth;
using Pickup.Core.Dtos;
using Pickup.Services.League;

namespace Pickup.Api.Controllers;

/// <summary>The organization's players and clubs (teams across seasons).</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{orgId:guid}")]
public sealed class PeopleController(IPeopleService people) : ControllerBase
{
    [HttpGet("players")]
    public Task<IReadOnlyList<PlayerDto>> Players(Guid orgId, CancellationToken ct) => people.ListPlayersAsync(User.GetUserId(), orgId, ct);

    /// <summary>Team manager and above.</summary>
    [HttpPost("players")]
    [ProducesResponseType<PlayerDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<PlayerDto>> CreatePlayer(Guid orgId, UpsertPlayerRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await people.CreatePlayerAsync(User.GetUserId(), orgId, request, ct));

    [HttpPut("players/{playerId:guid}")]
    public Task<PlayerDto> UpdatePlayer(Guid orgId, Guid playerId, UpsertPlayerRequest request, CancellationToken ct) =>
        people.UpdatePlayerAsync(User.GetUserId(), orgId, playerId, request, ct);

    [HttpGet("clubs")]
    public Task<IReadOnlyList<ClubDto>> Clubs(Guid orgId, CancellationToken ct) => people.ListClubsAsync(User.GetUserId(), orgId, ct);

    /// <summary>Admin and above. Names are unique inside the organization.</summary>
    [HttpPost("clubs")]
    [ProducesResponseType<ClubDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<ClubDto>> CreateClub(Guid orgId, UpsertClubRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await people.CreateClubAsync(User.GetUserId(), orgId, request, ct));

    [HttpPut("clubs/{clubId:guid}")]
    public Task<ClubDto> UpdateClub(Guid orgId, Guid clubId, UpsertClubRequest request, CancellationToken ct) =>
        people.UpdateClubAsync(User.GetUserId(), orgId, clubId, request, ct);
}

/// <summary>Seasons, the teams entered in them, and their rosters.</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{orgId:guid}/seasons")]
public sealed class SeasonsController(ISeasonService seasons, ICompetitionService competitions) : ControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<SeasonDto>> List(Guid orgId, CancellationToken ct) => seasons.ListAsync(User.GetUserId(), orgId, ct);

    [HttpPost]
    [ProducesResponseType<SeasonDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<SeasonDto>> Create(Guid orgId, CreateSeasonRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await seasons.CreateAsync(User.GetUserId(), orgId, request, ct));

    /// <summary>Draft → Active → Closed, one way. A closed season is read-only.</summary>
    [HttpPut("{seasonId:guid}/status")]
    public Task<SeasonDto> ChangeStatus(Guid orgId, Guid seasonId, ChangeSeasonStatusRequest request, CancellationToken ct) =>
        seasons.ChangeStatusAsync(User.GetUserId(), orgId, seasonId, request.Status, ct);

    [HttpGet("{seasonId:guid}/teams")]
    public Task<IReadOnlyList<SeasonTeamDto>> Teams(Guid orgId, Guid seasonId, CancellationToken ct) =>
        seasons.ListTeamsAsync(User.GetUserId(), orgId, seasonId, ct);

    [HttpPost("{seasonId:guid}/teams")]
    [ProducesResponseType<SeasonTeamDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<SeasonTeamDto>> AddTeam(Guid orgId, Guid seasonId, AddSeasonTeamRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await seasons.AddTeamAsync(User.GetUserId(), orgId, seasonId, request, ct));

    [HttpDelete("{seasonId:guid}/teams/{teamId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> RemoveTeam(Guid orgId, Guid seasonId, Guid teamId, CancellationToken ct)
    {
        await seasons.RemoveTeamAsync(User.GetUserId(), orgId, seasonId, teamId, ct);
        return NoContent();
    }

    /// <summary>Replaces the roster. Admins, or the team's own manager.</summary>
    [HttpPut("{seasonId:guid}/teams/{teamId:guid}/roster")]
    public Task<SeasonTeamDto> SetRoster(Guid orgId, Guid seasonId, Guid teamId, SetRosterRequest request, CancellationToken ct) =>
        seasons.SetRosterAsync(User.GetUserId(), orgId, seasonId, teamId, request, ct);

    [HttpGet("{seasonId:guid}/competitions")]
    public Task<IReadOnlyList<CompetitionDto>> Competitions(Guid orgId, Guid seasonId, CancellationToken ct) =>
        competitions.ListAsync(User.GetUserId(), orgId, seasonId, ct);

    /// <summary>Creates a league (round robin, 1 to 4 legs).</summary>
    [HttpPost("{seasonId:guid}/leagues")]
    [ProducesResponseType<CompetitionDto>(StatusCodes.Status201Created)]
    public async Task<ActionResult<CompetitionDto>> CreateLeague(Guid orgId, Guid seasonId, CreateLeagueRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await competitions.CreateLeagueAsync(User.GetUserId(), orgId, seasonId, request, ct));
}

/// <summary>Competitions, their fixtures, results and standings.</summary>
[ApiController]
[Authorize]
[Route("api/v1/organizations/{orgId:guid}")]
public sealed class CompetitionsController(ICompetitionService competitions) : ControllerBase
{
    [HttpGet("competitions/{competitionId:guid}")]
    public Task<CompetitionDto> Get(Guid orgId, Guid competitionId, CancellationToken ct) =>
        competitions.GetAsync(User.GetUserId(), orgId, competitionId, ct);

    /// <summary>Generates the round-robin schedule once, from the season's teams in the order they joined.</summary>
    [HttpPost("competitions/{competitionId:guid}/schedule")]
    public Task<IReadOnlyList<FixtureDto>> GenerateSchedule(Guid orgId, Guid competitionId, CancellationToken ct) =>
        competitions.GenerateScheduleAsync(User.GetUserId(), orgId, competitionId, ct);

    [HttpGet("competitions/{competitionId:guid}/fixtures")]
    public Task<IReadOnlyList<FixtureDto>> Fixtures(Guid orgId, Guid competitionId, CancellationToken ct) =>
        competitions.ListFixturesAsync(User.GetUserId(), orgId, competitionId, ct);

    /// <summary>Standings with FIBA-style tiebreakers (head-to-head among tied teams first).</summary>
    [HttpGet("competitions/{competitionId:guid}/standings")]
    public Task<IReadOnlyList<StandingRowDto>> Standings(Guid orgId, Guid competitionId, CancellationToken ct) =>
        competitions.StandingsAsync(User.GetUserId(), orgId, competitionId, ct);

    /// <summary>Date, time and venue. Admin.</summary>
    [HttpPut("fixtures/{fixtureId:guid}")]
    public Task<FixtureDto> Schedule(Guid orgId, Guid fixtureId, ScheduleFixtureRequest request, CancellationToken ct) =>
        competitions.ScheduleFixtureAsync(User.GetUserId(), orgId, fixtureId, request, ct);

    /// <summary>Final score. Scorekeepers submit once; admins can correct.</summary>
    [HttpPut("fixtures/{fixtureId:guid}/result")]
    public Task<FixtureDto> Result(Guid orgId, Guid fixtureId, RecordResultRequest request, CancellationToken ct) =>
        competitions.RecordResultAsync(User.GetUserId(), orgId, fixtureId, request, ct);

    /// <summary>Awards the game to one team with the competition's forfeit score. Admin.</summary>
    [HttpPost("fixtures/{fixtureId:guid}/forfeit")]
    public Task<FixtureDto> Forfeit(Guid orgId, Guid fixtureId, ForfeitRequest request, CancellationToken ct) =>
        competitions.ForfeitAsync(User.GetUserId(), orgId, fixtureId, request, ct);
}
