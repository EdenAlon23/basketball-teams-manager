using Pickup.Core.Entities;

namespace Pickup.Core.Abstractions;

public interface IUserRepository
{
    Task<User?> GetByIdAsync(Guid id, CancellationToken ct);

    Task<User?> GetByEmailAsync(string normalizedEmail, CancellationToken ct);

    Task<bool> EmailExistsAsync(string normalizedEmail, CancellationToken ct);

    Task<User?> GetByUsernameAsync(string normalizedUsername, CancellationToken ct);

    Task<bool> UsernameExistsAsync(string normalizedUsername, CancellationToken ct);

    void Add(User user);
}

public interface IRefreshTokenRepository
{
    Task<RefreshToken?> GetByHashAsync(string tokenHash, CancellationToken ct);

    Task<RefreshToken?> GetByIdAsync(Guid id, CancellationToken ct);

    Task RevokeAllForUserAsync(Guid userId, DateTimeOffset now, CancellationToken ct);

    void Add(RefreshToken token);
}

public sealed record MembershipView(Guid OrganizationId, string OrganizationName, string Slug, Enums.OrgRole Role, string? PlayerRef, bool PlayerApproved);

public sealed record MemberPlayerView(Guid UserId, string FullName, string? PlayerRef, bool PlayerApproved);

public sealed record MemberView(Guid UserId, string FullName, string? Email, Enums.OrgRole Role, DateTimeOffset JoinedAt);

public interface IGameRecorderRepository
{
    Task<GameRecorder?> GetAsync(Guid organizationId, string gameId, CancellationToken ct);

    Task<IReadOnlyList<GameRecorder>> ListAsync(Guid organizationId, CancellationToken ct);

    void Add(GameRecorder recorder);

    void Remove(GameRecorder recorder);
}

public interface IRsvpRepository
{
    Task<NightRsvpLink?> GetLinkByHashAsync(string tokenHash, CancellationToken ct);

    /// <summary>The newest link of a session (revoked or not), or null.</summary>
    Task<NightRsvpLink?> GetLatestLinkAsync(Guid organizationId, string nightRef, CancellationToken ct);

    Task<IReadOnlyList<NightRsvpLink>> ListUsableLinksAsync(Guid organizationId, string nightRef, DateTimeOffset now, CancellationToken ct);

    Task<NightRsvp?> GetAsync(Guid organizationId, string nightRef, Guid userId, CancellationToken ct);

    Task<IReadOnlyList<NightRsvp>> ListAsync(Guid organizationId, string nightRef, CancellationToken ct);

    void Add(NightRsvpLink link);

    void Add(NightRsvp rsvp);
}

public interface IOrganizationRepository
{
    Task<Organization?> GetByIdAsync(Guid id, CancellationToken ct);

    Task<bool> SlugExistsAsync(string slug, CancellationToken ct);

    Task<Organization?> GetBySlugAsync(string slug, CancellationToken ct);

    Task<IReadOnlyList<MembershipView>> ListForUserAsync(Guid userId, CancellationToken ct);

    Task<Membership?> GetMembershipAsync(Guid organizationId, Guid userId, CancellationToken ct);

    Task<IReadOnlyList<MemberView>> ListMembersAsync(Guid organizationId, CancellationToken ct);

    Task<IReadOnlyList<MemberPlayerView>> ListMembersWithPlayerAsync(Guid organizationId, CancellationToken ct);

    Task<int> CountOwnersAsync(Guid organizationId, CancellationToken ct);

    Task<Invitation?> GetInvitationByHashAsync(string tokenHash, CancellationToken ct);

    Task<IReadOnlyList<Invitation>> ListPendingInvitationsAsync(Guid organizationId, DateTimeOffset now, CancellationToken ct);

    void Add(Organization organization);

    void Add(Membership membership);

    void Remove(Membership membership);

    Task<MemberRemoval?> GetRemovalAsync(Guid organizationId, Guid userId, CancellationToken ct);

    void Add(MemberRemoval removal);

    void Remove(MemberRemoval removal);

    void Add(Invitation invitation);
}

public interface IWorkspaceRepository
{
    Task<TeamWorkspace?> GetAsync(Guid organizationId, CancellationToken ct);

    /// <summary>The teams whose data still holds leagues (stage 5 moves them to the competition tables).</summary>
    Task<IReadOnlyList<Guid>> ListWithLeaguesAsync(CancellationToken ct);

    void Add(TeamWorkspace workspace);

    /// <summary>The team's earlier copies, newest first.</summary>
    Task<IReadOnlyList<TeamWorkspaceSnapshot>> ListSnapshotsAsync(Guid organizationId, CancellationToken ct);

    Task<TeamWorkspaceSnapshot?> GetSnapshotAsync(Guid organizationId, Guid snapshotId, CancellationToken ct);

    void AddSnapshot(TeamWorkspaceSnapshot snapshot);

    void RemoveSnapshot(TeamWorkspaceSnapshot snapshot);

    /// <summary>Every player photo of the team (tracked, so a save can change them).</summary>
    Task<IReadOnlyList<TeamPlayerPhoto>> ListPhotosAsync(Guid organizationId, CancellationToken ct);

    Task<TeamPlayerPhoto?> GetPhotoAsync(Guid organizationId, string playerRef, CancellationToken ct);

    void AddPhoto(TeamPlayerPhoto photo);

    void RemovePhoto(TeamPlayerPhoto photo);
}
