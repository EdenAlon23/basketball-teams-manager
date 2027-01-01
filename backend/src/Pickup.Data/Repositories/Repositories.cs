using Microsoft.EntityFrameworkCore;

using Pickup.Core.Abstractions;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Data.Persistence;

namespace Pickup.Data.Repositories;

internal sealed class UserRepository(PickupDbContext db) : IUserRepository
{
    public Task<User?> GetByIdAsync(Guid id, CancellationToken ct) => db.Users.Include(u => u.ExternalLogins).FirstOrDefaultAsync(u => u.Id == id, ct);

    public Task<User?> GetByEmailAsync(string normalizedEmail, CancellationToken ct) =>
        db.Users.FirstOrDefaultAsync(u => u.Email == normalizedEmail, ct);

    public Task<bool> EmailExistsAsync(string normalizedEmail, CancellationToken ct) =>
        db.Users.AnyAsync(u => u.Email == normalizedEmail, ct);

    public Task<User?> GetByUsernameAsync(string normalizedUsername, CancellationToken ct) =>
        db.Users.FirstOrDefaultAsync(u => u.Username == normalizedUsername, ct);

    public Task<bool> UsernameExistsAsync(string normalizedUsername, CancellationToken ct) =>
        db.Users.AnyAsync(u => u.Username == normalizedUsername, ct);

    public void Add(User user) => db.Users.Add(user);

    public Task<ExternalLogin?> GetExternalLoginAsync(SignInProvider provider, string subject, CancellationToken ct) =>
        db.ExternalLogins.Include(l => l.User).FirstOrDefaultAsync(l => l.Provider == provider && l.Subject == subject, ct);

    public async Task<IReadOnlyList<ExternalLogin>> ListExternalLoginsAsync(Guid userId, CancellationToken ct) =>
        await db.ExternalLogins.Where(l => l.UserId == userId).OrderBy(l => l.CreatedAt).ToListAsync(ct);

    public async Task<SignInProvider?> FindProviderByEmailAsync(string normalizedEmail, CancellationToken ct) =>
        await db.ExternalLogins.Where(l => l.Email == normalizedEmail).OrderBy(l => l.CreatedAt).Select(l => (SignInProvider?)l.Provider).FirstOrDefaultAsync(ct);

    public void Add(ExternalLogin login) => db.ExternalLogins.Add(login);

    public void Remove(ExternalLogin login) => db.ExternalLogins.Remove(login);

    // The version is a concurrency token: writing it, even unchanged, puts the loaded value in the UPDATE's WHERE.
    public void RequireUnchangedCredentials(User user) => db.Entry(user).Property(u => u.CredentialsVersion).IsModified = true;
}

internal sealed class SignInAttemptRepository(PickupDbContext db) : ISignInAttemptRepository
{
    public Task<SignInAttempt?> GetByHashAsync(string secretHash, CancellationToken ct) =>
        db.SignInAttempts.FirstOrDefaultAsync(a => a.SecretHash == secretHash, ct);

    public Task<int> CountForEmailAsync(string normalizedEmail, DateTimeOffset since, CancellationToken ct) =>
        db.SignInAttempts.CountAsync(a => a.Provider == SignInProvider.Email && a.Email == normalizedEmail && a.CreatedAt >= since, ct);

    public Task DeleteOlderThanAsync(DateTimeOffset createdBefore, CancellationToken ct) =>
        db.SignInAttempts.Where(a => a.CreatedAt < createdBefore).ExecuteDeleteAsync(ct);

    public Task ExpireAsync(string secretHash, DateTimeOffset now, CancellationToken ct) =>
        db.SignInAttempts.Where(a => a.SecretHash == secretHash && a.ExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.ExpiresAt, now), ct);

    public void Add(SignInAttempt attempt) => db.SignInAttempts.Add(attempt);

    public void Remove(SignInAttempt attempt) => db.SignInAttempts.Remove(attempt);
}

internal sealed class WorkspaceRepository(PickupDbContext db) : IWorkspaceRepository
{
    public Task<TeamWorkspace?> GetAsync(Guid organizationId, CancellationToken ct) =>
        db.TeamWorkspaces.FirstOrDefaultAsync(w => w.OrganizationId == organizationId, ct);

    public Task<long?> GetVersionAsync(Guid organizationId, CancellationToken ct) =>
        db.TeamWorkspaces.Where(w => w.OrganizationId == organizationId).Select(w => (long?)w.Version).FirstOrDefaultAsync(ct);

    public void Add(TeamWorkspace workspace) => db.TeamWorkspaces.Add(workspace);

    public async Task<IReadOnlyList<WorkspaceSnapshotView>> ListSnapshotsAsync(Guid organizationId, CancellationToken ct) =>
        await db.TeamWorkspaceSnapshots
            .Where(s => s.OrganizationId == organizationId)
            .OrderByDescending(s => s.TakenAt)
            .Select(s => new WorkspaceSnapshotView(s.Id, s.Version, s.SizeBytes, s.SavedAt, s.SavedByName, s.TakenAt))
            .ToListAsync(ct);

    public Task<TeamWorkspaceSnapshot?> GetSnapshotAsync(Guid organizationId, Guid snapshotId, CancellationToken ct) =>
        db.TeamWorkspaceSnapshots.FirstOrDefaultAsync(s => s.OrganizationId == organizationId && s.Id == snapshotId, ct);

    public void AddSnapshot(TeamWorkspaceSnapshot snapshot) => db.TeamWorkspaceSnapshots.Add(snapshot);

    // A stand-in with the key alone is enough for the DELETE, and it stays part of the same SaveChanges transaction.
    public void RemoveSnapshot(Guid snapshotId) =>
        db.TeamWorkspaceSnapshots.Remove(
            db.TeamWorkspaceSnapshots.Local.FirstOrDefault(s => s.Id == snapshotId) ?? new TeamWorkspaceSnapshot { Id = snapshotId });

    public async Task<IReadOnlyList<TeamPlayerPhoto>> ListPhotosAsync(Guid organizationId, CancellationToken ct) =>
        await db.TeamPlayerPhotos.Where(p => p.OrganizationId == organizationId).ToListAsync(ct);

    public Task<TeamPlayerPhoto?> GetPhotoAsync(Guid organizationId, string playerRef, CancellationToken ct) =>
        db.TeamPlayerPhotos.FirstOrDefaultAsync(p => p.OrganizationId == organizationId && p.PlayerRef == playerRef, ct);

    public void AddPhoto(TeamPlayerPhoto photo) => db.TeamPlayerPhotos.Add(photo);

    public void RemovePhoto(TeamPlayerPhoto photo) => db.TeamPlayerPhotos.Remove(photo);

    public async Task<(int Count, long Length)> PhotoUsageAsync(Guid organizationId, CancellationToken ct)
    {
        var usage = await db.TeamPlayerPhotos.Where(p => p.OrganizationId == organizationId)
            .GroupBy(_ => 1)
            .Select(g => new { Count = g.Count(), Length = g.Sum(p => (long)p.DataUrl.Length) })
            .FirstOrDefaultAsync(ct);
        return usage is null ? (0, 0) : (usage.Count, usage.Length);
    }

    public async Task<IReadOnlyList<string>> ListPhotoRefsAsync(Guid organizationId, CancellationToken ct) =>
        await db.TeamPlayerPhotos.Where(p => p.OrganizationId == organizationId).Select(p => p.PlayerRef).ToListAsync(ct);

    public Task DeletePhotosAsync(Guid organizationId, IReadOnlyCollection<string> playerRefs, CancellationToken ct) =>
        db.TeamPlayerPhotos.Where(p => p.OrganizationId == organizationId && playerRefs.Contains(p.PlayerRef)).ExecuteDeleteAsync(ct);
}

internal sealed class GameRecorderRepository(PickupDbContext db) : IGameRecorderRepository
{
    public Task<GameRecorder?> GetAsync(Guid organizationId, string gameId, CancellationToken ct) =>
        db.GameRecorders.FirstOrDefaultAsync(r => r.OrganizationId == organizationId && r.GameId == gameId, ct);

    public async Task<IReadOnlyList<GameRecorder>> ListAsync(Guid organizationId, CancellationToken ct) =>
        await db.GameRecorders.AsNoTracking().Where(r => r.OrganizationId == organizationId).ToListAsync(ct);

    public void Add(GameRecorder recorder) => db.GameRecorders.Add(recorder);

    public void Remove(GameRecorder recorder) => db.GameRecorders.Remove(recorder);
}

internal sealed class RefreshTokenRepository(PickupDbContext db) : IRefreshTokenRepository
{
    public Task<RefreshToken?> GetByHashAsync(string tokenHash, CancellationToken ct) =>
        db.RefreshTokens.Include(t => t.User).FirstOrDefaultAsync(t => t.TokenHash == tokenHash, ct);

    public Task<RefreshToken?> GetByIdAsync(Guid id, CancellationToken ct) => db.RefreshTokens.FirstOrDefaultAsync(t => t.Id == id, ct);

    public Task RevokeAllForUserAsync(Guid userId, DateTimeOffset now, CancellationToken ct) =>
        db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);

    public void Add(RefreshToken token) => db.RefreshTokens.Add(token);
}

internal sealed class OrganizationRepository(PickupDbContext db) : IOrganizationRepository
{
    public Task<Organization?> GetByIdAsync(Guid id, CancellationToken ct) => db.Organizations.FirstOrDefaultAsync(o => o.Id == id, ct);

    public Task<bool> SlugExistsAsync(string slug, CancellationToken ct) => db.Organizations.AnyAsync(o => o.Slug == slug, ct);

    public async Task<IReadOnlyList<MembershipView>> ListForUserAsync(Guid userId, CancellationToken ct) =>
        await db.Memberships.AsNoTracking()
            .Where(m => m.UserId == userId)
            .OrderBy(m => m.Organization!.Name)
            .Select(m => new MembershipView(m.OrganizationId, m.Organization!.Name, m.Organization.Slug, m.Role, m.PlayerRef, m.PlayerApproved))
            .ToListAsync(ct);

    public Task<Membership?> GetMembershipAsync(Guid organizationId, Guid userId, CancellationToken ct) =>
        db.Memberships.FirstOrDefaultAsync(m => m.OrganizationId == organizationId && m.UserId == userId, ct);

    public async Task<IReadOnlyList<MemberPlayerView>> ListMembersWithPlayerAsync(Guid organizationId, CancellationToken ct) =>
        await db.Memberships.AsNoTracking().Where(m => m.OrganizationId == organizationId).Select(m => new MemberPlayerView(m.UserId, m.User!.FullName, m.PlayerRef, m.PlayerApproved)).ToListAsync(ct);

    public async Task<IReadOnlyList<MemberView>> ListMembersAsync(Guid organizationId, CancellationToken ct) =>
        await db.Memberships.AsNoTracking()
            .Where(m => m.OrganizationId == organizationId)
            .OrderBy(m => m.User!.FullName)
            .Select(m => new MemberView(m.UserId, m.User!.FullName, m.Role, m.CreatedAt))
            .ToListAsync(ct);

    public Task<int> CountOwnersAsync(Guid organizationId, CancellationToken ct) =>
        db.Memberships.CountAsync(m => m.OrganizationId == organizationId && m.Role == OrgRole.Owner, ct);

    public Task<Invitation?> GetInvitationByHashAsync(string tokenHash, CancellationToken ct) =>
        db.Invitations.FirstOrDefaultAsync(i => i.TokenHash == tokenHash, ct);

    public async Task<IReadOnlyList<Invitation>> ListPendingInvitationsAsync(Guid organizationId, DateTimeOffset now, CancellationToken ct) =>
        await db.Invitations.AsNoTracking()
            .Where(i => i.OrganizationId == organizationId && i.AcceptedAt == null && i.ExpiresAt > now)
            .OrderByDescending(i => i.CreatedAt)
            .ToListAsync(ct);

    public void Add(Organization organization) => db.Organizations.Add(organization);

    public void Add(Membership membership) => db.Memberships.Add(membership);

    public void Remove(Membership membership) => db.Memberships.Remove(membership);

    public Task<MemberRemoval?> GetRemovalAsync(Guid organizationId, Guid userId, CancellationToken ct) =>
        db.MemberRemovals.FirstOrDefaultAsync(r => r.OrganizationId == organizationId && r.UserId == userId, ct);

    public void Add(MemberRemoval removal) => db.MemberRemovals.Add(removal);

    public void Remove(MemberRemoval removal) => db.MemberRemovals.Remove(removal);

    public void Add(Invitation invitation) => db.Invitations.Add(invitation);
}

internal sealed class RsvpRepository(PickupDbContext db) : IRsvpRepository
{
    public Task<NightRsvpLink?> GetLinkByHashAsync(string tokenHash, CancellationToken ct) =>
        db.NightRsvpLinks.FirstOrDefaultAsync(l => l.TokenHash == tokenHash, ct);

    public Task<NightRsvpLink?> GetLatestLinkAsync(Guid organizationId, string nightRef, CancellationToken ct) =>
        db.NightRsvpLinks.Where(l => l.OrganizationId == organizationId && l.NightRef == nightRef).OrderByDescending(l => l.CreatedAt).FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<NightRsvpLink>> ListUsableLinksAsync(Guid organizationId, string nightRef, DateTimeOffset now, CancellationToken ct) =>
        await db.NightRsvpLinks.Where(l => l.OrganizationId == organizationId && l.NightRef == nightRef && l.RevokedAt == null && l.ExpiresAt > now).ToListAsync(ct);

    public Task<NightRsvp?> GetAsync(Guid organizationId, string nightRef, Guid userId, CancellationToken ct) =>
        db.NightRsvps.FirstOrDefaultAsync(r => r.OrganizationId == organizationId && r.NightRef == nightRef && r.UserId == userId, ct);

    public async Task<IReadOnlyList<NightRsvp>> ListAsync(Guid organizationId, string nightRef, CancellationToken ct) =>
        await db.NightRsvps.AsNoTracking().Where(r => r.OrganizationId == organizationId && r.NightRef == nightRef).OrderBy(r => r.RespondedAt).ToListAsync(ct);

    public void Add(NightRsvpLink link) => db.NightRsvpLinks.Add(link);

    public void Add(NightRsvp rsvp) => db.NightRsvps.Add(rsvp);
}

internal sealed class AccountRepository(PickupDbContext db) : IAccountRepository
{
    public async Task<IReadOnlyList<MembershipDetailView>> ListMembershipsAsync(Guid userId, CancellationToken ct) =>
        await db.Memberships.AsNoTracking()
            .Where(m => m.UserId == userId)
            .OrderBy(m => m.Organization!.Name)
            .Select(m => new MembershipDetailView(m.OrganizationId, m.Organization!.Name, m.Role, m.PlayerRef, m.PlayerApproved, m.CreatedAt))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<UserRsvpView>> ListRsvpsAsync(Guid userId, CancellationToken ct) =>
        await (from r in db.NightRsvps.AsNoTracking()
               join o in db.Organizations.AsNoTracking() on r.OrganizationId equals o.Id
               where r.UserId == userId
               orderby r.RespondedAt descending
               select new UserRsvpView(o.Name, r.NightRef, r.DisplayName, r.Status, r.RespondedAt))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<UserSessionView>> ListSessionsAsync(Guid userId, CancellationToken ct) =>
        await db.RefreshTokens.AsNoTracking()
            .Where(t => t.UserId == userId)
            .OrderByDescending(t => t.CreatedAt)
            .Select(t => new UserSessionView(t.CreatedAt, t.ExpiresAt, t.RevokedAt, t.CreatedByIp))
            .ToListAsync(ct);

    public Task<int> CountMembersAsync(Guid organizationId, CancellationToken ct) =>
        db.Memberships.CountAsync(m => m.OrganizationId == organizationId, ct);

    public Task DeleteUserAsync(Guid userId, IReadOnlyCollection<(Guid OrganizationId, string PlayerRef)> photos, IReadOnlyCollection<Guid> soleMemberTeams, CancellationToken ct) =>
        // The retrying strategy (Neon drops idle connections) runs the whole transaction again if it is cut off.
        db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            foreach (var (organizationId, playerRef) in photos)
            {
                await db.TeamPlayerPhotos.Where(p => p.OrganizationId == organizationId && p.PlayerRef == playerRef).ExecuteDeleteAsync(ct);
            }

            if (soleMemberTeams.Count > 0)
            {
                await db.Organizations.Where(o => soleMemberTeams.Contains(o.Id)).ExecuteDeleteAsync(ct);
            }

            // "Saved by" keeps a name next to the team's data and its copies: it goes with the person. Matched by user id
            // only: names are not unique, so a match by name would let a namesake erase someone else's.
            await db.TeamWorkspaces.Where(w => w.UpdatedByUserId == userId)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.UpdatedByName, string.Empty).SetProperty(w => w.UpdatedByUserId, (Guid?)null), ct);
            await db.TeamWorkspaceSnapshots.Where(s => s.SavedByUserId == userId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.SavedByName, string.Empty), ct);

            // Codes already sent still count towards their address's limit, or deleting throwaway accounts would reset
            // it. Those rows stay, without the user, until the daily clean-up; a Google or Apple identity goes now.
            await db.SignInAttempts.Where(a => a.UserId == userId && a.Provider != SignInProvider.Email).ExecuteDeleteAsync(ct);
            await db.Users.Where(u => u.Id == userId).ExecuteDeleteAsync(ct);
            await tx.CommitAsync(ct);
        });
}
