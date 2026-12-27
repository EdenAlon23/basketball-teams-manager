using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;

namespace Pickup.Services.Workspaces;

/// <summary>One recorder per game: who may score it right now. Everyone else watches.</summary>
public interface IGameRecorderService
{
    Task<IReadOnlyList<GameRecorderDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct);

    /// <summary>Takes a free or stale game, or refreshes the caller's own hold (the heartbeat).</summary>
    Task<GameRecorderDto> ClaimAsync(Guid userId, Guid organizationId, string gameId, ClaimRecorderRequest request, CancellationToken ct);

    Task ReleaseAsync(Guid userId, Guid organizationId, string gameId, CancellationToken ct);
}

internal sealed class GameRecorderService(
    IGameRecorderRepository recorders,
    IUserRepository users,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IClock clock) : IGameRecorderService
{
    /// <summary>Coaches and above can take over a game someone else is recording (a phone died, wrong person).</summary>
    public const OrgRole TakeOverRole = OrgRole.Coach;

    public async Task<IReadOnlyList<GameRecorderDto>> ListAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var now = clock.UtcNow;
        return [.. (await recorders.ListAsync(organizationId, ct)).Select(r => ToDto(r, now))];
    }

    public Task<GameRecorderDto> ClaimAsync(Guid userId, Guid organizationId, string gameId, ClaimRecorderRequest request, CancellationToken ct)
    {
        EnsureGameId(gameId);
        return unitOfWork.RetryOnConflictAsync(() => ClaimOnceAsync(userId, organizationId, gameId, request, ct), ct);
    }

    private async Task<GameRecorderDto> ClaimOnceAsync(Guid userId, Guid organizationId, string gameId, ClaimRecorderRequest request, CancellationToken ct)
    {
        var me = await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var now = clock.UtcNow;
        var current = await recorders.GetAsync(organizationId, gameId, ct);
        if (current is not null && current.UserId != userId && current.IsActive(now))
        {
            if (!request.Force)
            {
                throw new ConflictException($"{current.DisplayName} is recording this game.");
            }

            if (me.Role < TakeOverRole)
            {
                throw new ForbiddenException("Only a coach or above can take over a game someone else is recording.");
            }
        }

        var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
        if (current is null)
        {
            current = new GameRecorder { OrganizationId = organizationId, GameId = gameId };
            recorders.Add(current);
        }

        if (current.UserId != userId)
        {
            current.UserId = userId;
            current.AcquiredAt = now;
        }

        current.DisplayName = user.FullName;
        current.HeartbeatAt = now;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(current, now);
    }

    public Task ReleaseAsync(Guid userId, Guid organizationId, string gameId, CancellationToken ct)
    {
        EnsureGameId(gameId);
        return unitOfWork.RetryOnConflictAsync(() => ReleaseOnceAsync(userId, organizationId, gameId, ct), ct);
    }

    private async Task<bool> ReleaseOnceAsync(Guid userId, Guid organizationId, string gameId, CancellationToken ct)
    {
        var me = await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var current = await recorders.GetAsync(organizationId, gameId, ct);
        if (current is null)
        {
            return false;
        }

        if (current.UserId != userId && me.Role < TakeOverRole && current.IsActive(clock.UtcNow))
        {
            throw new ForbiddenException("Only the recorder or a coach can free this game.");
        }

        recorders.Remove(current);
        await unitOfWork.SaveChangesAsync(ct);
        return true;
    }

    private static void EnsureGameId(string gameId)
    {
        if (string.IsNullOrWhiteSpace(gameId) || gameId.Length > GameRecorder.MaxGameIdLength || !gameId.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["gameId"] = ["Not a valid game id."] });
        }
    }

    private static GameRecorderDto ToDto(GameRecorder r, DateTimeOffset now) => new(r.GameId, r.UserId, r.DisplayName, r.HeartbeatAt, r.IsActive(now));
}
