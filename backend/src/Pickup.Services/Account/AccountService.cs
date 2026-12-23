using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Auth;
using Pickup.Services.Profiles;
using Pickup.Services.Validation;

namespace Pickup.Services.Account;

/// <summary>
/// The person's own privacy controls: accepting the policy, the public player page switch, a copy of all their data,
/// and deleting the account. Each acts only on the caller.
/// </summary>
public interface IAccountService
{
    /// <summary>Accepts the current privacy policy (an account made before it existed, or after it changed).</summary>
    Task<UserDto> AcceptPrivacyPolicyAsync(Guid userId, PrivacyConsent consent, CancellationToken ct);

    Task<UserDto> SetProfileVisibilityAsync(Guid userId, bool isPublic, CancellationToken ct);

    Task<AccountExportDto> ExportAsync(Guid userId, CancellationToken ct);

    /// <param name="attemptSecret">For an account without a password: the fresh confirmation made in this browser.</param>
    Task DeleteAsync(Guid userId, DeleteAccountRequest request, string? attemptSecret, CancellationToken ct);
}

internal sealed class AccountService(
    IUserRepository users,
    IAccountRepository accounts,
    IOrganizationRepository organizations,
    IWorkspaceRepository workspaces,
    IUnitOfWork unitOfWork,
    IReauthentication reauthentication,
    IValidator<PrivacyConsent> consentValidator,
    IClock clock) : IAccountService
{
    public async Task<UserDto> AcceptPrivacyPolicyAsync(Guid userId, PrivacyConsent consent, CancellationToken ct)
    {
        await consentValidator.EnsureValidAsync(consent, ct);
        var user = await RequireUserAsync(userId, ct);
        AuthService.ApplyConsent(user, consent, clock.UtcNow);
        await unitOfWork.SaveChangesAsync(ct);
        return AuthService.ToDto(user);
    }

    public async Task<UserDto> SetProfileVisibilityAsync(Guid userId, bool isPublic, CancellationToken ct)
    {
        var user = await RequireUserAsync(userId, ct);
        if (isPublic && user.IsMinor)
        {
            throw new InvalidStateException("A player under 18 can't have a public profile.");
        }

        if (isPublic && !user.HasCurrentConsent)
        {
            throw new InvalidStateException("Accept the privacy policy first.");
        }

        user.ProfileIsPublic = isPublic;
        await unitOfWork.SaveChangesAsync(ct);
        return AuthService.ToDto(user);
    }

    public async Task<AccountExportDto> ExportAsync(Guid userId, CancellationToken ct)
    {
        var user = await RequireUserAsync(userId, ct);
        var teams = new List<AccountExportTeamDto>();
        foreach (var m in await accounts.ListMembershipsAsync(userId, ct))
        {
            System.Text.Json.JsonElement? playerData = null;
            // Only a link a manager confirmed: an unconfirmed claim could name someone else's card.
            if (m.PlayerRef is not null && m.PlayerApproved && await workspaces.GetAsync(m.OrganizationId, ct) is { } workspace)
            {
                var photo = await workspaces.GetPhotoAsync(m.OrganizationId, m.PlayerRef, ct);
                // The same cut as the public page, but with everything the team keeps on this player's card and every
                // game they are in, finished or not.
                playerData = ProfileService.Redact(workspace.Data, m.PlayerRef, photo?.DataUrl, keepTeamNotes: true, finishedOnly: false);
            }

            teams.Add(new AccountExportTeamDto(m.OrganizationName, m.Role.ToString(), m.JoinedAt, m.PlayerRef, m.PlayerApproved, playerData));
        }

        var rsvps = (await accounts.ListRsvpsAsync(userId, ct))
            .Select(r => new AccountExportRsvpDto(r.TeamName, r.NightRef, r.DisplayName, r.Status.ToString(), r.RespondedAt))
            .ToList();
        var sessions = (await accounts.ListSessionsAsync(userId, ct))
            .Select(s => new AccountExportSessionDto(s.CreatedAt, s.ExpiresAt, s.RevokedAt, s.IpAddress))
            .ToList();
        var account = new AccountExportUserDto(
            user.Id, user.FullName, user.Email, user.Username, user.CreatedAt, user.LastLoginAt,
            user.PrivacyPolicyVersion, user.PrivacyConsentAt, user.IsMinor, user.GuardianConsentAt, user.ProfileIsPublic,
            user.EmailVerifiedAt);
        var linked = user.ExternalLogins
            .OrderBy(l => l.CreatedAt)
            .Select(l => new AccountExportLinkedAccountDto(l.Provider.ToString(), l.Subject, l.Email, l.CreatedAt, l.LastUsedAt))
            .ToList();
        return new AccountExportDto(clock.UtcNow, account, teams, rsvps, sessions, linked);
    }

    public async Task DeleteAsync(Guid userId, DeleteAccountRequest request, string? attemptSecret, CancellationToken ct)
    {
        var user = await RequireUserAsync(userId, ct);
        await reauthentication.EnsureAsync(user, request.Password, attemptSecret, ct);

        var memberships = await accounts.ListMembershipsAsync(userId, ct);
        var soleMemberTeams = new List<Guid>();
        var blocking = new List<string>();
        foreach (var m in memberships.Where(m => m.Role == OrgRole.Owner))
        {
            if (await organizations.CountOwnersAsync(m.OrganizationId, ct) > 1)
            {
                continue;
            }

            if (await accounts.CountMembersAsync(m.OrganizationId, ct) == 1)
            {
                soleMemberTeams.Add(m.OrganizationId);
            }
            else
            {
                blocking.Add(m.OrganizationName);
            }
        }

        // Deleting the only owner would leave a team nobody can manage: hand it over first.
        if (blocking.Count > 0)
        {
            throw new ConflictException($"Make another member an owner first: {string.Join(", ", blocking)}.");
        }

        var photos = memberships
            // Only the photo of a player confirmed as this person: an unconfirmed claim may be someone else.
            .Where(m => m.PlayerRef is not null && m.PlayerApproved && !soleMemberTeams.Contains(m.OrganizationId))
            .Select(m => (m.OrganizationId, m.PlayerRef!))
            .ToList();
        await accounts.DeleteUserAsync(userId, photos, soleMemberTeams, ct);
    }

    private async Task<User> RequireUserAsync(Guid userId, CancellationToken ct) =>
        await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
}
