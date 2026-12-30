using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;
using Pickup.Services.Validation;

namespace Pickup.Services.League;

public interface ISeasonService
{
    Task<IReadOnlyList<SeasonDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<SeasonDto> CreateAsync(Guid userId, Guid organizationId, CreateSeasonRequest request, CancellationToken ct);

    Task<SeasonDto> ChangeStatusAsync(Guid userId, Guid organizationId, Guid seasonId, SeasonStatus status, CancellationToken ct);

    Task<IReadOnlyList<SeasonTeamDto>> ListTeamsAsync(Guid userId, Guid organizationId, Guid seasonId, CancellationToken ct);

    Task<SeasonTeamDto> AddTeamAsync(Guid userId, Guid organizationId, Guid seasonId, AddSeasonTeamRequest request, CancellationToken ct);

    Task RemoveTeamAsync(Guid userId, Guid organizationId, Guid seasonId, Guid seasonTeamId, CancellationToken ct);

    Task<SeasonTeamDto> SetRosterAsync(Guid userId, Guid organizationId, Guid seasonId, Guid seasonTeamId, SetRosterRequest request, CancellationToken ct);
}

internal sealed class SeasonService(
    ISeasonRepository seasons,
    IPeopleRepository people,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IValidator<CreateSeasonRequest> createValidator,
    IValidator<SetRosterRequest> rosterValidator,
    IClock clock) : ISeasonService
{
    public async Task<IReadOnlyList<SeasonDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        return [.. (await seasons.ListAsync(organizationId, ct)).Select(ToDto)];
    }

    public async Task<SeasonDto> CreateAsync(Guid userId, Guid organizationId, CreateSeasonRequest request, CancellationToken ct)
    {
        await createValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var season = new Season
        {
            Id = Guid.CreateVersion7(),
            OrganizationId = organizationId,
            Name = request.Name.Trim(),
            StartsOn = request.StartsOn,
            EndsOn = request.EndsOn,
            Status = SeasonStatus.Draft,
            CreatedAt = clock.UtcNow,
        };
        seasons.Add(season);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(season);
    }

    public async Task<SeasonDto> ChangeStatusAsync(Guid userId, Guid organizationId, Guid seasonId, SeasonStatus status, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var season = await seasons.GetAsync(organizationId, seasonId, ct) ?? throw new NotFoundException(nameof(Season), seasonId);

        // One-way lifecycle: Draft → Active → Closed. A closed season is history and stays locked.
        if (status <= season.Status || !Enum.IsDefined(status))
        {
            throw new InvalidStateException($"A season cannot move from {season.Status} to {status}.");
        }

        season.Status = status;
        if (status == SeasonStatus.Closed)
        {
            season.ClosedAt = clock.UtcNow;
        }

        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(season);
    }

    public async Task<IReadOnlyList<SeasonTeamDto>> ListTeamsAsync(Guid userId, Guid organizationId, Guid seasonId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        _ = await seasons.GetAsync(organizationId, seasonId, ct) ?? throw new NotFoundException(nameof(Season), seasonId);
        return [.. (await seasons.ListTeamsAsync(seasonId, ct)).Select(ToDto)];
    }

    public async Task<SeasonTeamDto> AddTeamAsync(Guid userId, Guid organizationId, Guid seasonId, AddSeasonTeamRequest request, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var season = await RequireOpenSeasonAsync(organizationId, seasonId, ct);
        if (await seasons.HasGeneratedScheduleAsync(season.Id, ct))
        {
            throw new InvalidStateException("The schedule is already generated; teams can no longer be added.");
        }

        var club = await people.GetClubAsync(organizationId, request.ClubId, ct) ?? throw new NotFoundException(nameof(Club), request.ClubId);
        if (club.AppRef is not null)
        {
            // Any member may rename the app's saved teams, so they must not become part of a season the admins run.
            throw new InvalidStateException("The app's saved teams play in the app's leagues, not in seasons.");
        }

        if ((await seasons.ListTeamsAsync(seasonId, ct)).Any(t => t.ClubId == club.Id))
        {
            throw new ConflictException("This team is already in the season.");
        }

        var team = new SeasonTeam { Id = Guid.CreateVersion7(), SeasonId = seasonId, ClubId = club.Id, Club = club };
        seasons.Add(team);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(team);
    }

    public async Task RemoveTeamAsync(Guid userId, Guid organizationId, Guid seasonId, Guid seasonTeamId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var season = await RequireOpenSeasonAsync(organizationId, seasonId, ct);
        if (await seasons.HasGeneratedScheduleAsync(season.Id, ct))
        {
            throw new InvalidStateException("The schedule is already generated; teams can no longer be removed.");
        }

        var team = await seasons.GetTeamAsync(seasonId, seasonTeamId, ct) ?? throw new NotFoundException(nameof(SeasonTeam), seasonTeamId);
        seasons.Remove(team);
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<SeasonTeamDto> SetRosterAsync(Guid userId, Guid organizationId, Guid seasonId, Guid seasonTeamId, SetRosterRequest request, CancellationToken ct)
    {
        await rosterValidator.EnsureValidAsync(request, ct);
        var me = await access.RequireAsync(organizationId, userId, OrgRole.TeamManager, ct);
        _ = await RequireOpenSeasonAsync(organizationId, seasonId, ct);
        var team = await seasons.GetTeamAsync(seasonId, seasonTeamId, ct) ?? throw new NotFoundException(nameof(SeasonTeam), seasonTeamId);

        // Team managers manage only the clubs they are assigned to; admins manage all.
        if (me.Role < OrgRole.Admin && !await people.IsClubManagerAsync(team.ClubId, userId, ct))
        {
            throw new ForbiddenException("You manage a different team.");
        }

        var ids = request.Players.Select(p => p.PlayerId).ToList();
        if (await people.CountPlayersAsync(organizationId, ids, ct) != ids.Count)
        {
            throw new NotFoundException(nameof(Player), "one or more players");
        }

        var taken = await seasons.PlayersOnOtherTeamsAsync(seasonId, seasonTeamId, ids, ct);
        if (taken.Count > 0)
        {
            throw new ConflictException("A player can be on only one team per season.");
        }

        // Diff instead of delete-and-insert: the composite key (team, player) cannot be tracked twice in one unit of work.
        var wanted = request.Players.ToDictionary(p => p.PlayerId);
        var leaving = team.Roster.Where(r => !wanted.ContainsKey(r.PlayerId)).ToList();
        // Only the repository is told; EF fixes up team.Roster itself (adding it here too would duplicate entries).
        seasons.RemoveRoster(leaving);

        foreach (var item in request.Players)
        {
            if (team.Roster.FirstOrDefault(r => r.PlayerId == item.PlayerId) is { } existing)
            {
                existing.JerseyNumber = item.JerseyNumber;
            }
            else
            {
                seasons.Add(new RosterEntry { SeasonTeamId = team.Id, PlayerId = item.PlayerId, JerseyNumber = item.JerseyNumber });
            }
        }

        await unitOfWork.SaveChangesAsync(ct);
        var fresh = await seasons.GetTeamAsync(seasonId, seasonTeamId, ct) ?? team;
        return ToDto(fresh);
    }

    private async Task<Season> RequireOpenSeasonAsync(Guid organizationId, Guid seasonId, CancellationToken ct)
    {
        var season = await seasons.GetAsync(organizationId, seasonId, ct) ?? throw new NotFoundException(nameof(Season), seasonId);
        return season.Status == SeasonStatus.Closed ? throw new InvalidStateException("The season is closed.") : season;
    }

    internal static SeasonDto ToDto(Season s) => new(s.Id, s.Name, s.StartsOn, s.EndsOn, s.Status);

    private static SeasonTeamDto ToDto(SeasonTeam t) => new(
        t.Id,
        t.ClubId,
        t.Club?.Name ?? string.Empty,
        t.Club?.Color ?? "orange",
        [.. t.Roster.OrderBy(r => r.JerseyNumber ?? int.MaxValue).Select(r => new RosterPlayerDto(r.PlayerId, r.Player?.FullName ?? string.Empty, r.JerseyNumber))]);
}

internal sealed class CreateSeasonRequestValidator : AbstractValidator<CreateSeasonRequest>
{
    public CreateSeasonRequestValidator()
    {
        RuleFor(r => r.Name).NotEmpty().MaximumLength(60);
        RuleFor(r => r.EndsOn).GreaterThanOrEqualTo(r => r.StartsOn).When(r => r.EndsOn is not null);
    }
}

internal sealed class SetRosterRequestValidator : AbstractValidator<SetRosterRequest>
{
    public SetRosterRequestValidator()
    {
        RuleFor(r => r.Players).NotNull().Must(p => p.Count <= 20).WithMessage("At most 20 players per team.");
        RuleFor(r => r.Players).Must(p => p.Select(x => x.PlayerId).Distinct().Count() == p.Count).WithMessage("A player appears twice.");
        RuleFor(r => r.Players)
            .Must(p => p.Where(x => x.JerseyNumber is not null).GroupBy(x => x.JerseyNumber).All(g => g.Count() == 1))
            .WithMessage("Two players have the same jersey number.");
        RuleForEach(r => r.Players).ChildRules(item => item.RuleFor(x => x.JerseyNumber).InclusiveBetween(0, 99).When(x => x.JerseyNumber is not null));
    }
}
