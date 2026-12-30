using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;
using Pickup.Services.Validation;

namespace Pickup.Services.League;

/// <summary>The organization's player database and clubs (team brands that live across seasons).</summary>
public interface IPeopleService
{
    Task<IReadOnlyList<PlayerDto>> ListPlayersAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<PlayerDto> CreatePlayerAsync(Guid userId, Guid organizationId, UpsertPlayerRequest request, CancellationToken ct);

    Task<PlayerDto> UpdatePlayerAsync(Guid userId, Guid organizationId, Guid playerId, UpsertPlayerRequest request, CancellationToken ct);

    Task<IReadOnlyList<ClubDto>> ListClubsAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<ClubDto> CreateClubAsync(Guid userId, Guid organizationId, UpsertClubRequest request, CancellationToken ct);

    Task<ClubDto> UpdateClubAsync(Guid userId, Guid organizationId, Guid clubId, UpsertClubRequest request, CancellationToken ct);
}

internal sealed class PeopleService(
    IPeopleRepository people,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IValidator<UpsertPlayerRequest> playerValidator,
    IValidator<UpsertClubRequest> clubValidator,
    IClock clock) : IPeopleService
{
    public async Task<IReadOnlyList<PlayerDto>> ListPlayersAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        return [.. (await people.ListPlayersAsync(organizationId, ct)).Select(ToDto)];
    }

    public async Task<PlayerDto> CreatePlayerAsync(Guid userId, Guid organizationId, UpsertPlayerRequest request, CancellationToken ct)
    {
        await playerValidator.EnsureValidAsync(request, ct);
        // Team managers add players to build their rosters; plain members cannot write.
        await access.RequireAsync(organizationId, userId, OrgRole.TeamManager, ct);
        var player = new Player { Id = Guid.CreateVersion7(), OrganizationId = organizationId, CreatedAt = clock.UtcNow };
        Apply(player, request);
        people.Add(player);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(player);
    }

    public async Task<PlayerDto> UpdatePlayerAsync(Guid userId, Guid organizationId, Guid playerId, UpsertPlayerRequest request, CancellationToken ct)
    {
        await playerValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.TeamManager, ct);
        var player = await people.GetPlayerAsync(organizationId, playerId, ct) ?? throw new NotFoundException(nameof(Player), playerId);
        if (player.AppRef is not null)
        {
            throw new InvalidStateException("This player comes from the app's team data; change them there.");
        }

        Apply(player, request);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(player);
    }

    public async Task<IReadOnlyList<ClubDto>> ListClubsAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        return [.. (await people.ListClubsAsync(organizationId, ct)).Select(c => new ClubDto(c.Id, c.Name, c.Color))];
    }

    public async Task<ClubDto> CreateClubAsync(Guid userId, Guid organizationId, UpsertClubRequest request, CancellationToken ct)
    {
        await clubValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var name = request.Name.Trim();
        if (await people.ClubNameExistsAsync(organizationId, name, null, ct))
        {
            throw new ConflictException("A team with this name already exists.");
        }

        var club = new Club { Id = Guid.CreateVersion7(), OrganizationId = organizationId, Name = name, Color = request.Color, CreatedAt = clock.UtcNow };
        people.Add(club);
        await unitOfWork.SaveChangesAsync(ct);
        return new ClubDto(club.Id, club.Name, club.Color);
    }

    public async Task<ClubDto> UpdateClubAsync(Guid userId, Guid organizationId, Guid clubId, UpsertClubRequest request, CancellationToken ct)
    {
        await clubValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var club = await people.GetClubAsync(organizationId, clubId, ct) ?? throw new NotFoundException(nameof(Club), clubId);
        if (club.AppRef is not null)
        {
            throw new InvalidStateException("This team is one of the app's saved teams; change it there.");
        }

        var name = request.Name.Trim();
        if (await people.ClubNameExistsAsync(organizationId, name, clubId, ct))
        {
            throw new ConflictException("A team with this name already exists.");
        }

        club.Name = name;
        club.Color = request.Color;
        await unitOfWork.SaveChangesAsync(ct);
        return new ClubDto(club.Id, club.Name, club.Color);
    }

    private static void Apply(Player player, UpsertPlayerRequest request)
    {
        player.FullName = request.FullName.Trim();
        player.Nickname = request.Nickname?.Trim() ?? string.Empty;
        player.Position = request.Position;
        player.HeightCm = request.HeightCm;
    }

    private static PlayerDto ToDto(Player p) => new(p.Id, p.FullName, p.Nickname, p.Position, p.HeightCm, p.UserId);
}

internal sealed class UpsertPlayerRequestValidator : AbstractValidator<UpsertPlayerRequest>
{
    public UpsertPlayerRequestValidator()
    {
        RuleFor(r => r.FullName).NotEmpty().MaximumLength(80);
        RuleFor(r => r.Nickname).MaximumLength(30);
        RuleFor(r => r.Position).IsInEnum();
        RuleFor(r => r.HeightCm).InclusiveBetween(100, 250).When(r => r.HeightCm is not null);
    }
}

internal sealed class UpsertClubRequestValidator : AbstractValidator<UpsertClubRequest>
{
    /// <summary>The same palette as the web app's team colors; free text would be a styling and XSS risk.</summary>
    public static readonly string[] Colors = ["orange", "blue", "red", "green", "purple", "yellow", "white", "black"];

    public UpsertClubRequestValidator()
    {
        RuleFor(r => r.Name).NotEmpty().MaximumLength(60);
        RuleFor(r => r.Color).Must(c => Colors.Contains(c)).WithMessage("Unknown color.");
    }
}
