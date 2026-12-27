using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Auth;
using Pickup.Services.Validation;

namespace Pickup.Services.Organizations;

public interface IOrganizationService
{
    Task<OrganizationDto> CreateAsync(Guid userId, CreateOrganizationRequest request, CancellationToken ct);

    Task<IReadOnlyList<MyOrganizationDto>> ListMineAsync(Guid userId, CancellationToken ct);

    Task<OrganizationDto> GetAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<OrganizationDto> UpdateAsync(Guid userId, Guid organizationId, UpdateOrganizationRequest request, CancellationToken ct);

    Task<IReadOnlyList<MemberDto>> ListMembersAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<MemberDto> ChangeRoleAsync(Guid userId, Guid organizationId, Guid memberUserId, OrgRole role, CancellationToken ct);

    Task RemoveMemberAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct);

    Task<InvitationCreatedDto> InviteAsync(Guid userId, Guid organizationId, CreateInvitationRequest request, CancellationToken ct);

    Task<IReadOnlyList<InvitationDto>> ListInvitationsAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<MyOrganizationDto> AcceptInvitationAsync(Guid userId, AcceptInvitationRequest request, CancellationToken ct);

    /// <summary>
    /// Adds a new profile to the invitation's team. The caller saves, so that the profile and its place in the team
    /// are created together or not at all.
    /// </summary>
    Task AddToTeamAsync(User user, string token, CancellationToken ct);

    Task<InvitationPreviewDto> PreviewInvitationAsync(string token, CancellationToken ct);

    Task<MyOrganizationDto> SetMyPlayerAsync(Guid userId, Guid organizationId, SetMyPlayerRequest request, CancellationToken ct);

    Task<IReadOnlyList<PlayerLinkDto>> ListPlayerLinksAsync(Guid userId, Guid organizationId, CancellationToken ct);

    Task<PlayerLinkDto> ApprovePlayerLinkAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct);

    Task RemovePlayerLinkAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct);
}

internal sealed class OrganizationService(
    IOrganizationRepository organizations,
    IUserRepository users,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    ISecretTokenFactory tokenFactory,
    IValidator<CreateOrganizationRequest> createValidator,
    IValidator<UpdateOrganizationRequest> updateValidator,
    IValidator<CreateInvitationRequest> inviteValidator,
    IClock clock) : IOrganizationService
{
    public static readonly TimeSpan InvitationLifetime = TimeSpan.FromDays(7);

    public async Task<OrganizationDto> CreateAsync(Guid userId, CreateOrganizationRequest request, CancellationToken ct)
    {
        await createValidator.EnsureValidAsync(request, ct);
        string slug;
        if (string.IsNullOrWhiteSpace(request.Slug))
        {
            slug = tokenFactory.CreateSlug();
        }
        else
        {
            slug = request.Slug.Trim().ToLowerInvariant();
            if (await organizations.SlugExistsAsync(slug, ct))
            {
                throw new ConflictException("This address is taken.");
            }
        }

        var org = AddWithOwner(organizations, userId, request.Name.Trim(), slug, clock.UtcNow);
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(org, OrgRole.Owner);
    }

    /// <summary>Whoever creates the organization owns it; there is no global super-user.</summary>
    internal static Organization AddWithOwner(IOrganizationRepository organizations, Guid userId, string name, string slug, DateTimeOffset now)
    {
        var org = new Organization { Id = Guid.CreateVersion7(), Name = name, Slug = slug, CreatedAt = now };
        organizations.Add(org);
        organizations.Add(new Membership { OrganizationId = org.Id, UserId = userId, Role = OrgRole.Owner, CreatedAt = now });
        return org;
    }

    public async Task<IReadOnlyList<MyOrganizationDto>> ListMineAsync(Guid userId, CancellationToken ct) =>
        [.. (await organizations.ListForUserAsync(userId, ct)).Select(m => new MyOrganizationDto(m.OrganizationId, m.OrganizationName, m.Slug, m.Role, m.PlayerRef, m.PlayerApproved))];

    public async Task<OrganizationDto> GetAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        var me = await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var org = await organizations.GetByIdAsync(organizationId, ct) ?? throw new NotFoundException(nameof(Organization), organizationId);
        return ToDto(org, me.Role);
    }

    public async Task<OrganizationDto> UpdateAsync(Guid userId, Guid organizationId, UpdateOrganizationRequest request, CancellationToken ct)
    {
        await updateValidator.EnsureValidAsync(request, ct);
        var me = await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var org = await organizations.GetByIdAsync(organizationId, ct) ?? throw new NotFoundException(nameof(Organization), organizationId);
        org.Name = request.Name.Trim();
        org.PublicPagesEnabled = request.PublicPagesEnabled;
        await unitOfWork.SaveChangesAsync(ct);
        return ToDto(org, me.Role);
    }

    public async Task<IReadOnlyList<MemberDto>> ListMembersAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        // E-mails are personal data: only admins see the member list.
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        return [.. (await organizations.ListMembersAsync(organizationId, ct)).Select(m => new MemberDto(m.UserId, m.FullName, m.Email, m.Role, m.JoinedAt))];
    }

    public async Task<MemberDto> ChangeRoleAsync(Guid userId, Guid organizationId, Guid memberUserId, OrgRole role, CancellationToken ct)
    {
        if (!Enum.IsDefined(role))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["role"] = ["Unknown role."] });
        }

        var me = await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        var target = await organizations.GetMembershipAsync(organizationId, memberUserId, ct)
            ?? throw new NotFoundException(nameof(Membership), memberUserId);

        EnsureCanManage(me, target.Role, role);
        if (target.Role == OrgRole.Owner && role != OrgRole.Owner)
        {
            await EnsureNotLastOwnerAsync(organizationId, ct);
        }

        target.Role = role;
        await unitOfWork.SaveChangesAsync(ct);
        var user = await users.GetByIdAsync(memberUserId, ct) ?? throw new NotFoundException(nameof(User), memberUserId);
        return new MemberDto(user.Id, user.FullName, user.Email, role, target.CreatedAt);
    }

    public async Task RemoveMemberAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct)
    {
        var leaving = userId == memberUserId;
        var me = await access.RequireAsync(organizationId, userId, leaving ? OrgRole.Player : OrgRole.Admin, ct);
        var target = leaving ? me : await organizations.GetMembershipAsync(organizationId, memberUserId, ct)
            ?? throw new NotFoundException(nameof(Membership), memberUserId);

        if (!leaving)
        {
            EnsureCanManage(me, target.Role, OrgRole.Player);
        }

        if (target.Role == OrgRole.Owner)
        {
            await EnsureNotLastOwnerAsync(organizationId, ct);
        }

        organizations.Remove(target);
        if (!leaving && await organizations.GetRemovalAsync(organizationId, memberUserId, ct) is null)
        {
            // Removed by a manager: a session link must not bring them straight back (an invitation still can).
            organizations.Add(new MemberRemoval { OrganizationId = organizationId, UserId = memberUserId, RemovedByUserId = userId, RemovedAt = clock.UtcNow });
        }

        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<InvitationCreatedDto> InviteAsync(Guid userId, Guid organizationId, CreateInvitationRequest request, CancellationToken ct)
    {
        await inviteValidator.EnsureValidAsync(request, ct);
        // Team managers and above invite people; nobody can hand out a role above their own.
        var me = await access.RequireAsync(organizationId, userId, OrgRole.TeamManager, ct);
        EnsureCanGrant(me, request.Role);

        var now = clock.UtcNow;
        var (raw, hash) = tokenFactory.Create();
        var invitation = new Invitation
        {
            Id = Guid.CreateVersion7(),
            OrganizationId = organizationId,
            Email = request.Email is null ? null : AuthService.NormalizeEmail(request.Email),
            Role = request.Role,
            TokenHash = hash,
            ExpiresAt = now.Add(InvitationLifetime),
            CreatedByUserId = userId,
            CreatedAt = now,
        };
        organizations.Add(invitation);
        await unitOfWork.SaveChangesAsync(ct);
        return new InvitationCreatedDto(invitation.Id, invitation.Email, invitation.Role, invitation.ExpiresAt, raw);
    }

    public async Task<IReadOnlyList<InvitationDto>> ListInvitationsAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, OrgRole.Admin, ct);
        return [.. (await organizations.ListPendingInvitationsAsync(organizationId, clock.UtcNow, ct)).Select(i => new InvitationDto(i.Id, i.Email, i.Role, i.ExpiresAt, i.UseCount))];
    }

    public Task<MyOrganizationDto> AcceptInvitationAsync(Guid userId, AcceptInvitationRequest request, CancellationToken ct) =>
        unitOfWork.RetryOnConflictAsync(async () =>
        {
            var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
            var joined = await StageJoinAsync(user, request.Token, ct);
            await unitOfWork.SaveChangesAsync(ct);
            return joined;
        }, ct);

    public Task AddToTeamAsync(User user, string token, CancellationToken ct) => StageJoinAsync(user, token, ct);

    private async Task<MyOrganizationDto> StageJoinAsync(User user, string token, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var userId = user.Id;
        var invitation = await GetUsableInvitationAsync(token, now, ct);

        // A personal invitation is bound to the invited e-mail, so a forwarded link cannot be used by someone else.
        // A team link is meant to be shared, so it is bounded by expiry and a use limit instead.
        if (!invitation.IsOpenLink && !string.Equals(user.Email, invitation.Email, StringComparison.Ordinal))
        {
            throw new ForbiddenException("This invitation was sent to a different e-mail address.");
        }

        var org = await organizations.GetByIdAsync(invitation.OrganizationId, ct) ?? throw new NotFoundException(nameof(Organization), invitation.OrganizationId);
        var existing = await organizations.GetMembershipAsync(org.Id, userId, ct);
        var used = existing is null;
        if (existing is null)
        {
            organizations.Add(new Membership { OrganizationId = org.Id, UserId = userId, Role = invitation.Role, CreatedAt = now });
        }
        else if (invitation.Role > existing.Role)
        {
            existing.Role = invitation.Role;
            used = true;
        }

        if (await organizations.GetRemovalAsync(org.Id, userId, ct) is { } removal)
        {
            // A manager's invitation is the way back after being removed.
            organizations.Remove(removal);
        }

        // The link stays in the team's chat and members tap it again; only someone it really let in counts.
        if (used || !invitation.IsOpenLink)
        {
            invitation.UseCount++;
        }

        if (!invitation.IsOpenLink || invitation.UseCount >= Invitation.MaxLinkUses)
        {
            invitation.AcceptedAt = now;
        }

        return new MyOrganizationDto(org.Id, org.Name, org.Slug, existing is null ? invitation.Role : existing.Role, existing?.PlayerRef, existing?.PlayerApproved ?? false);
    }

    public async Task<MyOrganizationDto> SetMyPlayerAsync(Guid userId, Guid organizationId, SetMyPlayerRequest request, CancellationToken ct)
    {
        var playerRef = string.IsNullOrWhiteSpace(request.PlayerRef) ? null : request.PlayerRef.Trim();
        // Player ids are generated by the app (UUID-like); anything else is refused rather than stored.
        if (playerRef is not null && (playerRef.Length > Membership.MaxPlayerRefLength || !playerRef.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["playerRef"] = ["Not a valid player id."] });
        }

        // Any member may say which player is them, but a player belongs to one profile only, and the claim gives
        // no rights until a team manager approves it (a manager's own claim needs no one else).
        var membership = await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        if (playerRef is not null && playerRef != membership.PlayerRef)
        {
            // Only an approved owner holds a player. A claim still waiting blocks nobody: otherwise anyone could
            // squat on someone else's player before they get to it, and the manager picks between the claims.
            var claims = (await organizations.ListMembersWithPlayerAsync(organizationId, ct)).Where(m => m.UserId != userId && m.PlayerRef == playerRef).ToList();
            if (claims.Any(m => m.PlayerApproved))
            {
                throw new ConflictException("This player is already linked to another profile.");
            }

            membership.PlayerApproved = membership.Role >= PlayerLinkApproverRole;
            if (membership.PlayerApproved)
            {
                await DropOtherClaimsAsync(organizationId, playerRef, userId, ct);
            }
        }
        else if (playerRef is null)
        {
            membership.PlayerApproved = false;
        }

        membership.PlayerRef = playerRef;
        await unitOfWork.SaveChangesAsync(ct);
        var org = await organizations.GetByIdAsync(organizationId, ct) ?? throw new NotFoundException(nameof(Organization), organizationId);
        return new MyOrganizationDto(org.Id, org.Name, org.Slug, membership.Role, membership.PlayerRef, membership.PlayerApproved);
    }

    /// <summary>Team managers and up confirm (or reject) that a member really is the player they picked.</summary>
    public const OrgRole PlayerLinkApproverRole = OrgRole.TeamManager;

    public async Task<IReadOnlyList<PlayerLinkDto>> ListPlayerLinksAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        // Members see who is which player, so the app knows whose profile each player is.
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        return [.. (await organizations.ListMembersWithPlayerAsync(organizationId, ct))
            .Where(m => m.PlayerRef is not null)
            .Select(m => new PlayerLinkDto(m.UserId, m.FullName, m.PlayerRef!, m.PlayerApproved))];
    }

    public async Task<PlayerLinkDto> ApprovePlayerLinkAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayerLinkApproverRole, ct);
        var member = await organizations.GetMembershipAsync(organizationId, memberUserId, ct);
        if (member?.PlayerRef is null)
        {
            throw new NotFoundException("PlayerLink", memberUserId);
        }

        if (!member.PlayerApproved)
        {
            var approvedElsewhere = (await organizations.ListMembersWithPlayerAsync(organizationId, ct))
                .Any(m => m.UserId != memberUserId && m.PlayerApproved && m.PlayerRef == member.PlayerRef);
            if (approvedElsewhere)
            {
                throw new ConflictException("This player already belongs to another profile.");
            }

            member.PlayerApproved = true;
            await DropOtherClaimsAsync(organizationId, member.PlayerRef, memberUserId, ct);
        }

        await unitOfWork.SaveChangesAsync(ct);
        var user = await users.GetByIdAsync(memberUserId, ct);
        return new PlayerLinkDto(memberUserId, user?.FullName ?? string.Empty, member.PlayerRef, true);
    }

    /// <summary>Rejects a pending claim or removes an approved one; the member can pick again.</summary>
    /// <summary>Once a player has its owner, the other claims on it are turned down.</summary>
    private async Task DropOtherClaimsAsync(Guid organizationId, string playerRef, Guid ownerUserId, CancellationToken ct)
    {
        foreach (var claim in (await organizations.ListMembersWithPlayerAsync(organizationId, ct)).Where(m => m.UserId != ownerUserId && m.PlayerRef == playerRef))
        {
            if (await organizations.GetMembershipAsync(organizationId, claim.UserId, ct) is { } other)
            {
                other.PlayerRef = null;
                other.PlayerApproved = false;
            }
        }
    }

    public async Task RemovePlayerLinkAsync(Guid userId, Guid organizationId, Guid memberUserId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, PlayerLinkApproverRole, ct);
        var member = await organizations.GetMembershipAsync(organizationId, memberUserId, ct) ?? throw new NotFoundException("PlayerLink", memberUserId);
        member.PlayerRef = null;
        member.PlayerApproved = false;
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<InvitationPreviewDto> PreviewInvitationAsync(string token, CancellationToken ct)
    {
        var invitation = await GetUsableInvitationAsync(token, clock.UtcNow, ct);
        var org = await organizations.GetByIdAsync(invitation.OrganizationId, ct) ?? throw new NotFoundException(nameof(Organization), invitation.OrganizationId);
        return new InvitationPreviewDto(org.Name, invitation.Role, invitation.ExpiresAt);
    }

    private async Task<Invitation> GetUsableInvitationAsync(string? token, DateTimeOffset now, CancellationToken ct)
    {
        var invitation = string.IsNullOrWhiteSpace(token) || token.Length > 128 ? null : await organizations.GetInvitationByHashAsync(tokenFactory.Hash(token), ct);
        return invitation is null || invitation.AcceptedAt is not null || invitation.ExpiresAt <= now
            ? throw new InvalidStateException("This invitation is invalid or has expired.")
            : invitation;
    }

    /// <summary>You may grant at most your own role, and only an owner can create another owner.</summary>
    private static void EnsureCanGrant(Membership me, OrgRole role)
    {
        if (role > me.Role)
        {
            throw new ForbiddenException("You cannot grant a role above your own.");
        }
    }

    /// <summary>Admins manage only members below them; owners manage everyone.</summary>
    private static void EnsureCanManage(Membership me, OrgRole targetRole, OrgRole newRole)
    {
        if (me.Role != OrgRole.Owner && targetRole >= me.Role)
        {
            throw new ForbiddenException("You cannot change a member with your role or above.");
        }

        EnsureCanGrant(me, newRole);
    }

    private async Task EnsureNotLastOwnerAsync(Guid organizationId, CancellationToken ct)
    {
        if (await organizations.CountOwnersAsync(organizationId, ct) <= 1)
        {
            throw new InvalidStateException("An organization must keep at least one owner.");
        }
    }

    private static OrganizationDto ToDto(Organization org, OrgRole role) => new(org.Id, org.Name, org.Slug, org.PublicPagesEnabled, role);
}

internal sealed partial class CreateOrganizationRequestValidator : AbstractValidator<CreateOrganizationRequest>
{
    public CreateOrganizationRequestValidator()
    {
        RuleFor(r => r.Name).NotEmpty().MaximumLength(80);
        RuleFor(r => r.Slug!)
            .Length(3, 40)
            .When(r => !string.IsNullOrWhiteSpace(r.Slug))
            .Matches(SlugPattern()).WithMessage("Use lowercase letters, digits and dashes.")
            .When(r => !string.IsNullOrWhiteSpace(r.Slug));
    }

    [System.Text.RegularExpressions.GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial System.Text.RegularExpressions.Regex SlugPattern();
}

internal sealed class UpdateOrganizationRequestValidator : AbstractValidator<UpdateOrganizationRequest>
{
    public UpdateOrganizationRequestValidator() => RuleFor(r => r.Name).NotEmpty().MaximumLength(80);
}

internal sealed class CreateInvitationRequestValidator : AbstractValidator<CreateInvitationRequest>
{
    public CreateInvitationRequestValidator()
    {
        RuleFor(r => r.Email!).EmailAddress().MaximumLength(254).When(r => r.Email is not null);
        RuleFor(r => r.Role).IsInEnum();
        // A link can be forwarded anywhere, so it never hands out ownership.
        RuleFor(r => r.Role).Must(role => role != OrgRole.Owner).When(r => r.Email is null).WithMessage("A team link cannot grant ownership.");
    }
}
