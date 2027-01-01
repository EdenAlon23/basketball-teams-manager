using Pickup.Core.Entities;

namespace Pickup.Core.Abstractions;

public interface IUserRepository
{
    /// <summary>With the linked Google/Apple accounts loaded.</summary>
    Task<User?> GetByIdAsync(Guid id, CancellationToken ct);

    Task<User?> GetByEmailAsync(string normalizedEmail, CancellationToken ct);

    Task<bool> EmailExistsAsync(string normalizedEmail, CancellationToken ct);

    Task<User?> GetByUsernameAsync(string normalizedUsername, CancellationToken ct);

    Task<bool> UsernameExistsAsync(string normalizedUsername, CancellationToken ct);

    void Add(User user);

    /// <summary>With the user loaded.</summary>
    Task<ExternalLogin?> GetExternalLoginAsync(SignInProvider provider, string subject, CancellationToken ct);

    Task<IReadOnlyList<ExternalLogin>> ListExternalLoginsAsync(Guid userId, CancellationToken ct);

    /// <summary>A provider whose linked account carries this address, or null.</summary>
    Task<SignInProvider?> FindProviderByEmailAsync(string normalizedEmail, CancellationToken ct);

    void Add(ExternalLogin login);

    void Remove(ExternalLogin login);

    /// <summary>Makes the next save fail (409) if the account's credentials were reset since this user was loaded.</summary>
    void RequireUnchangedCredentials(User user);
}

public interface ISignInAttemptRepository
{
    Task<SignInAttempt?> GetByHashAsync(string secretHash, CancellationToken ct);

    /// <summary>How many codes were sent to this address since then.</summary>
    Task<int> CountForEmailAsync(string normalizedEmail, DateTimeOffset since, CancellationToken ct);

    Task DeleteOlderThanAsync(DateTimeOffset createdBefore, CancellationToken ct);

    /// <summary>Ends an attempt but keeps its row, because a code that was sent still counts towards the limit.</summary>
    Task ExpireAsync(string secretHash, DateTimeOffset now, CancellationToken ct);

    void Add(SignInAttempt attempt);

    void Remove(SignInAttempt attempt);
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

public sealed record MemberView(Guid UserId, string FullName, Enums.OrgRole Role, DateTimeOffset JoinedAt);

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

/// <summary>An earlier copy without its content: up to 4 MB each, so lists and checks must never load it.</summary>
public sealed record WorkspaceSnapshotView(Guid Id, long Version, int SizeBytes, DateTimeOffset SavedAt, string SavedByName, DateTimeOffset TakenAt);

public interface IWorkspaceRepository
{
    Task<TeamWorkspace?> GetAsync(Guid organizationId, CancellationToken ct);

    /// <summary>The saved version alone, without loading the data; null when nothing was saved yet.</summary>
    Task<long?> GetVersionAsync(Guid organizationId, CancellationToken ct);

    void Add(TeamWorkspace workspace);

    /// <summary>The team's earlier copies, newest first, without their content.</summary>
    Task<IReadOnlyList<WorkspaceSnapshotView>> ListSnapshotsAsync(Guid organizationId, CancellationToken ct);

    Task<TeamWorkspaceSnapshot?> GetSnapshotAsync(Guid organizationId, Guid snapshotId, CancellationToken ct);

    void AddSnapshot(TeamWorkspaceSnapshot snapshot);

    void RemoveSnapshot(Guid snapshotId);

    /// <summary>Every player photo of the team (tracked, so a save can change them).</summary>
    Task<IReadOnlyList<TeamPlayerPhoto>> ListPhotosAsync(Guid organizationId, CancellationToken ct);

    Task<TeamPlayerPhoto?> GetPhotoAsync(Guid organizationId, string playerRef, CancellationToken ct);

    void AddPhoto(TeamPlayerPhoto photo);

    void RemovePhoto(TeamPlayerPhoto photo);

    /// <summary>How many photos the team has and their total length, counted by the database.</summary>
    Task<(int Count, long Length)> PhotoUsageAsync(Guid organizationId, CancellationToken ct);

    /// <summary>The player ids that have a photo.</summary>
    Task<IReadOnlyList<string>> ListPhotoRefsAsync(Guid organizationId, CancellationToken ct);

    Task DeletePhotosAsync(Guid organizationId, IReadOnlyCollection<string> playerRefs, CancellationToken ct);
}

public sealed record UserRsvpView(string TeamName, string NightRef, string DisplayName, Entities.RsvpStatus Status, DateTimeOffset RespondedAt);

public sealed record UserSessionView(DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, DateTimeOffset? RevokedAt, string? IpAddress);

public sealed record MembershipDetailView(Guid OrganizationId, string OrganizationName, Enums.OrgRole Role, string? PlayerRef, bool PlayerApproved, DateTimeOffset JoinedAt);

/// <summary>Reads and erases everything kept about one person, for the "export my data" and "delete my account" rights.</summary>
public interface IAccountRepository
{
    Task<IReadOnlyList<MembershipDetailView>> ListMembershipsAsync(Guid userId, CancellationToken ct);

    Task<IReadOnlyList<UserRsvpView>> ListRsvpsAsync(Guid userId, CancellationToken ct);

    Task<IReadOnlyList<UserSessionView>> ListSessionsAsync(Guid userId, CancellationToken ct);

    Task<int> CountMembersAsync(Guid organizationId, CancellationToken ct);

    /// <summary>
    /// In one transaction: removes the photos of the players this person was linked to, deletes the teams that only
    /// they belonged to, then the account itself. The database cascades the rest (memberships, answers, sessions,
    /// game locks) and clears "created by" on links they made.
    /// </summary>
    Task DeleteUserAsync(Guid userId, IReadOnlyCollection<(Guid OrganizationId, string PlayerRef)> photos, IReadOnlyCollection<Guid> soleMemberTeams, CancellationToken ct);
}
