using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Competitions;
using Pickup.Services.Organizations;
using Pickup.Services.Validation;

namespace Pickup.Services.League;

public interface ICompetitionService
{
    Task<CompetitionDto> CreateLeagueAsync(Guid userId, Guid organizationId, Guid seasonId, CreateLeagueRequest request, CancellationToken ct);

    Task<IReadOnlyList<CompetitionDto>> ListAsync(Guid userId, Guid organizationId, Guid seasonId, CancellationToken ct);

    Task<CompetitionDto> GetAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct);

    /// <summary>Generates the round-robin schedule from the season's teams. Once only.</summary>
    Task<IReadOnlyList<FixtureDto>> GenerateScheduleAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct);

    Task<IReadOnlyList<FixtureDto>> ListFixturesAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct);

    Task<FixtureDto> ScheduleFixtureAsync(Guid userId, Guid organizationId, Guid fixtureId, ScheduleFixtureRequest request, CancellationToken ct);

    Task<FixtureDto> RecordResultAsync(Guid userId, Guid organizationId, Guid fixtureId, RecordResultRequest request, CancellationToken ct);

    Task<FixtureDto> ForfeitAsync(Guid userId, Guid organizationId, Guid fixtureId, ForfeitRequest request, CancellationToken ct);

    Task<IReadOnlyList<StandingRowDto>> StandingsAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct);
}

internal sealed class CompetitionService(
    ICompetitionRepository competitions,
    ISeasonRepository seasons,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IValidator<CreateLeagueRequest> leagueValidator,
    IValidator<RecordResultRequest> resultValidator,
    IValidator<ScheduleFixtureRequest> scheduleValidator,
    IClock clock) : ICompetitionService
{
    public async Task<CompetitionDto> CreateLeagueAsync(Guid userId, Guid organizationId, Guid seasonId, CreateLeagueRequest request, CancellationToken ct)
    {
        await leagueValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var season = await seasons.GetAsync(organizationId, seasonId, ct) ?? throw new NotFoundException(nameof(Season), seasonId);
        EnsureOpen(season);

        var competition = new Competition
        {
            Id = Guid.CreateVersion7(),
            SeasonId = season.Id,
            Season = season,
            Name = request.Name.Trim(),
            Kind = CompetitionKind.League,
            Format = request.Format,
            Scoring = request.Scoring,
            GameMinutes = request.GameMinutes,
            ForfeitScore = request.ForfeitScore ?? 20,
            CreatedAt = clock.UtcNow,
        };
        competition.Stages.Add(new Stage
        {
            Id = Guid.CreateVersion7(),
            CompetitionId = competition.Id,
            Order = 1,
            Name = "Regular season",
            Kind = StageKind.RoundRobin,
            Legs = request.Legs,
        });
        competitions.Add(competition);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(competition);
    }

    public async Task<IReadOnlyList<CompetitionDto>> ListAsync(Guid userId, Guid organizationId, Guid seasonId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        _ = await seasons.GetAsync(organizationId, seasonId, ct) ?? throw new NotFoundException(nameof(Season), seasonId);
        return [.. (await competitions.ListForSeasonAsync(seasonId, ct)).Select(ToDto)];
    }

    public async Task<CompetitionDto> GetAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        return ToDto(await RequireCompetitionAsync(organizationId, competitionId, ct));
    }

    public async Task<IReadOnlyList<FixtureDto>> GenerateScheduleAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var competition = await RequireCompetitionAsync(organizationId, competitionId, ct);
        EnsureOpen(competition.Season!);
        var stage = competition.Stages.OrderBy(s => s.Order).First();
        if (stage.Generated)
        {
            throw new InvalidStateException("The schedule is already generated.");
        }

        var teams = await seasons.ListTeamsAsync(competition.SeasonId, ct);
        if (teams.Count < 2)
        {
            throw new InvalidStateException("Add at least two teams to the season first.");
        }

        // Seed order = the order teams joined the season; the generator is deterministic for a given order.
        var fixtures = RoundRobin.Generate([.. teams.Select(t => t.Id)], stage.Legs)
            .Select(p => new Fixture
            {
                Id = Guid.CreateVersion7(),
                StageId = stage.Id,
                Round = p.Round,
                HomeTeamId = p.Home,
                AwayTeamId = p.Away,
                Status = FixtureStatus.Scheduled,
            })
            .ToList();
        competitions.AddRange(fixtures);
        stage.Generated = true;
        if (competition.Season!.Status == SeasonStatus.Draft)
        {
            competition.Season.Status = SeasonStatus.Active;
        }

        await unitOfWork.SaveChangesAsync(ct);
        var names = teams.ToDictionary(t => t.Id, t => t.Club?.Name ?? string.Empty);
        return [.. fixtures.Select(f => ToDto(f, names))];
    }

    public async Task<IReadOnlyList<FixtureDto>> ListFixturesAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var competition = await RequireCompetitionAsync(organizationId, competitionId, ct);
        var names = await TeamNamesAsync(competition.SeasonId, ct);
        return [.. (await competitions.ListFixturesAsync(competition.Id, ct)).Select(f => ToDto(f, names))];
    }

    public async Task<FixtureDto> ScheduleFixtureAsync(Guid userId, Guid organizationId, Guid fixtureId, ScheduleFixtureRequest request, CancellationToken ct)
    {
        await scheduleValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var fixture = await RequireFixtureAsync(organizationId, fixtureId, ct);
        fixture.ScheduledAt = request.ScheduledAt;
        fixture.Venue = request.Venue?.Trim() ?? string.Empty;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(fixture, await TeamNamesAsync(fixture.Stage!.Competition!.SeasonId, ct));
    }

    public async Task<FixtureDto> RecordResultAsync(Guid userId, Guid organizationId, Guid fixtureId, RecordResultRequest request, CancellationToken ct)
    {
        await resultValidator.EnsureValidAsync(request, ct);
        var me = await access.RequireAsync(organizationId, userId, OrgRole.Scorekeeper, ct);
        var fixture = await RequireFixtureAsync(organizationId, fixtureId, ct);
        EnsurePlayable(fixture);

        // Scorekeepers submit a result once; correcting a final score is an admin action (audit trail later).
        if (fixture.IsDecided && me.Role < OrgRole.Admin)
        {
            throw new ForbiddenException("Only an admin can change a final result.");
        }

        fixture.HomeScore = request.HomeScore;
        fixture.AwayScore = request.AwayScore;
        fixture.Status = FixtureStatus.Final;
        fixture.ScorekeeperUserId = userId;
        fixture.FinalizedAt = clock.UtcNow;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(fixture, await TeamNamesAsync(fixture.Stage!.Competition!.SeasonId, ct));
    }

    public async Task<FixtureDto> ForfeitAsync(Guid userId, Guid organizationId, Guid fixtureId, ForfeitRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var fixture = await RequireFixtureAsync(organizationId, fixtureId, ct);
        EnsurePlayable(fixture);
        if (request.WinnerTeamId != fixture.HomeTeamId && request.WinnerTeamId != fixture.AwayTeamId)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["winnerTeamId"] = ["The winner must be one of the two teams."] });
        }

        var score = fixture.Stage!.Competition!.ForfeitScore;
        var homeWins = request.WinnerTeamId == fixture.HomeTeamId;
        fixture.HomeScore = homeWins ? score : 0;
        fixture.AwayScore = homeWins ? 0 : score;
        fixture.Status = FixtureStatus.Forfeit;
        fixture.FinalizedAt = clock.UtcNow;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(fixture, await TeamNamesAsync(fixture.Stage.Competition.SeasonId, ct));
    }

    public async Task<IReadOnlyList<StandingRowDto>> StandingsAsync(Guid userId, Guid organizationId, Guid competitionId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var competition = await RequireCompetitionAsync(organizationId, competitionId, ct);
        var teams = await seasons.ListTeamsAsync(competition.SeasonId, ct);
        var games = (await competitions.ListFixturesAsync(competition.Id, ct))
            .Where(f => f.Status is FixtureStatus.Final or FixtureStatus.Forfeit && f.HomeTeamId is not null && f.AwayTeamId is not null)
            .Select(f => new GameResult(f.HomeTeamId!.Value, f.AwayTeamId!.Value, f.HomeScore, f.AwayScore))
            .ToList();
        var byId = teams.ToDictionary(t => t.Id);
        return [.. Standings.Compute([.. teams.Select(t => t.Id)], games).Select((r, i) =>
        {
            var team = byId[r.TeamId];
            return new StandingRowDto(i + 1, r.TeamId, team.Club?.Name ?? string.Empty, team.Club?.Color ?? "orange", r.Played, r.Wins, r.Losses, r.PointsFor, r.PointsAgainst, r.Difference);
        })];
    }

    private async Task<Competition> RequireCompetitionAsync(Guid organizationId, Guid competitionId, CancellationToken ct) =>
        await competitions.GetAsync(organizationId, competitionId, ct) ?? throw new NotFoundException(nameof(Competition), competitionId);

    private async Task<Fixture> RequireFixtureAsync(Guid organizationId, Guid fixtureId, CancellationToken ct) =>
        await competitions.GetFixtureAsync(organizationId, fixtureId, ct) ?? throw new NotFoundException(nameof(Fixture), fixtureId);

    private async Task<Dictionary<Guid, string>> TeamNamesAsync(Guid seasonId, CancellationToken ct) =>
        (await seasons.ListTeamsAsync(seasonId, ct)).ToDictionary(t => t.Id, t => t.Club?.Name ?? string.Empty);

    private static void EnsureOpen(Season season)
    {
        if (season.Status == SeasonStatus.Closed)
        {
            throw new InvalidStateException("The season is closed.");
        }
    }

    private static void EnsurePlayable(Fixture fixture)
    {
        EnsureOpen(fixture.Stage!.Competition!.Season!);
        if (fixture.HomeTeamId is null || fixture.AwayTeamId is null)
        {
            throw new InvalidStateException("Both teams must be known before a result is recorded.");
        }
    }

    private static CompetitionDto ToDto(Competition c) => new(
        c.Id, c.SeasonId, c.Name, c.Kind, c.Format, c.Scoring, c.GameMinutes, c.ForfeitScore,
        [.. c.Stages.OrderBy(s => s.Order).Select(s => new StageDto(s.Id, s.Order, s.Name, s.Kind, s.Legs, s.Generated))]);

    private static FixtureDto ToDto(Fixture f, IReadOnlyDictionary<Guid, string> names) => new(
        f.Id, f.StageId, f.Round,
        f.HomeTeamId, f.HomeTeamId is { } h ? names.GetValueOrDefault(h) : null,
        f.AwayTeamId, f.AwayTeamId is { } a ? names.GetValueOrDefault(a) : null,
        f.ScheduledAt, f.Venue, f.Status, f.HomeScore, f.AwayScore, f.WinnerTeamId);
}

internal sealed class CreateLeagueRequestValidator : AbstractValidator<CreateLeagueRequest>
{
    public CreateLeagueRequestValidator()
    {
        RuleFor(r => r.Name).NotEmpty().MaximumLength(80);
        RuleFor(r => r.Format).IsInEnum();
        RuleFor(r => r.Scoring).IsInEnum();
        RuleFor(r => r.GameMinutes).InclusiveBetween(0, 60);
        RuleFor(r => r.Legs).InclusiveBetween(1, 4);
        RuleFor(r => r.ForfeitScore).InclusiveBetween(1, 100).When(r => r.ForfeitScore is not null);
    }
}

internal sealed class RecordResultRequestValidator : AbstractValidator<RecordResultRequest>
{
    public RecordResultRequestValidator()
    {
        RuleFor(r => r.HomeScore).InclusiveBetween(0, 300);
        RuleFor(r => r.AwayScore).InclusiveBetween(0, 300);
        // Basketball has no draws: a tied game goes to overtime before it is final.
        RuleFor(r => r.AwayScore).NotEqual(r => r.HomeScore).WithMessage("A game cannot end in a tie.");
    }
}

internal sealed class ScheduleFixtureRequestValidator : AbstractValidator<ScheduleFixtureRequest>
{
    public ScheduleFixtureRequestValidator() => RuleFor(r => r.Venue).MaximumLength(80);
}
