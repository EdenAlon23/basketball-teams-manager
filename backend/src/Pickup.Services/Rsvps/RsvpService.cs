using FluentValidation;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;
using Pickup.Services.Validation;

namespace Pickup.Services.Rsvps;

/// <summary>"Are you coming?" links for upcoming sessions, and the answers.</summary>
public interface IRsvpService
{
    /// <summary>A new link for the session; any earlier link of the same session stops working.</summary>
    Task<RsvpLinkCreatedDto> CreateLinkAsync(Guid userId, Guid organizationId, string nightRef, CreateRsvpLinkRequest request, CancellationToken ct);

    Task RevokeLinkAsync(Guid userId, Guid organizationId, string nightRef, CancellationToken ct);

    /// <summary>Moves the session's live link to new details; 404 when the session has no live link.</summary>
    Task<RsvpLinkDto> UpdateLinkAsync(Guid userId, Guid organizationId, string nightRef, UpdateRsvpLinkRequest request, CancellationToken ct);

    Task<RsvpBoardDto> GetBoardAsync(Guid userId, Guid organizationId, string nightRef, CancellationToken ct);

    Task<RsvpPreviewDto> PreviewAsync(string token, Guid? userId, CancellationToken ct);

    /// <summary>Joins the team as a player if needed (bounded per link), then records the answer.</summary>
    Task<RsvpPreviewDto> RespondAsync(Guid userId, string token, RespondRsvpRequest request, CancellationToken ct);

    /// <summary>
    /// Adds a new profile to the link's team without answering yet. The caller saves, so that the profile and its
    /// place in the team are created together or not at all.
    /// </summary>
    Task AddToTeamAsync(Guid userId, string token, CancellationToken ct);

    /// <summary>Throws unless the link works; used before creating an account for it.</summary>
    Task EnsureUsableAsync(string token, CancellationToken ct);
}

internal sealed class RsvpService(
    IRsvpRepository rsvps,
    IOrganizationRepository organizations,
    IUserRepository users,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    ISecretTokenFactory tokenFactory,
    IValidator<CreateRsvpLinkRequest> createValidator,
    IValidator<UpdateRsvpLinkRequest> updateValidator,
    IClock clock) : IRsvpService
{
    /// <summary>The link also brings new people into the team, so it takes the same role as an invitation.</summary>
    public const OrgRole CreateRole = OrgRole.TeamManager;

    /// <summary>People who join through a session link are players; a manager can promote them later.</summary>
    public const OrgRole JoinRole = OrgRole.Player;

    public async Task<RsvpLinkCreatedDto> CreateLinkAsync(Guid userId, Guid organizationId, string nightRef, CreateRsvpLinkRequest request, CancellationToken ct)
    {
        EnsureNightRef(nightRef);
        await createValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, CreateRole, ct);
        var now = clock.UtcNow;
        EnsureDateOpen(request.Date, now);

        foreach (var old in await rsvps.ListUsableLinksAsync(organizationId, nightRef, now, ct))
        {
            old.RevokedAt = now;
        }

        var (raw, hash) = tokenFactory.Create();
        var link = new NightRsvpLink
        {
            Id = Guid.CreateVersion7(),
            OrganizationId = organizationId,
            NightRef = nightRef,
            Title = request.Title.Trim(),
            Date = request.Date,
            Location = string.IsNullOrWhiteSpace(request.Location) ? null : request.Location.Trim(),
            TokenHash = hash,
            ExpiresAt = ExpiryFor(request.Date),
            CreatedByUserId = userId,
            CreatedAt = now,
        };
        rsvps.Add(link);
        await unitOfWork.SaveChangesAsync(ct);
        return new RsvpLinkCreatedDto(raw, link.ExpiresAt);
    }

    public async Task RevokeLinkAsync(Guid userId, Guid organizationId, string nightRef, CancellationToken ct)
    {
        EnsureNightRef(nightRef);
        await access.RequireAsync(organizationId, userId, CreateRole, ct);
        var now = clock.UtcNow;
        foreach (var link in await rsvps.ListUsableLinksAsync(organizationId, nightRef, now, ct))
        {
            link.RevokedAt = now;
        }

        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<RsvpLinkDto> UpdateLinkAsync(Guid userId, Guid organizationId, string nightRef, UpdateRsvpLinkRequest request, CancellationToken ct)
    {
        EnsureNightRef(nightRef);
        await updateValidator.EnsureValidAsync(request, ct);
        await access.RequireAsync(organizationId, userId, CreateRole, ct);
        var now = clock.UtcNow;
        EnsureDateOpen(request.Date, now);
        var links = await rsvps.ListUsableLinksAsync(organizationId, nightRef, now, ct);
        if (links.Count == 0)
        {
            throw new NotFoundException(nameof(NightRsvpLink), nightRef);
        }

        foreach (var link in links)
        {
            link.Title = request.Title.Trim();
            link.Date = request.Date;
            link.Location = string.IsNullOrWhiteSpace(request.Location) ? null : request.Location.Trim();
            link.ExpiresAt = ExpiryFor(request.Date);
        }

        await unitOfWork.SaveChangesAsync(ct);
        var latest = links.OrderByDescending(l => l.CreatedAt).First();
        return new RsvpLinkDto(latest.ExpiresAt, latest.IsUsable(now), latest.JoinCount);
    }

    /// <summary>How far ahead a session can be planned; also keeps the expiry date arithmetic in range.</summary>
    public const int MaxDaysAhead = 366;

    /// <summary>Open until the end of the day after the session, so a late-night game or a time zone never cuts it short.</summary>
    private static DateTimeOffset ExpiryFor(DateOnly date) => new(date.AddDays(2).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);

    private static void EnsureDateOpen(DateOnly date, DateTimeOffset now)
    {
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        if (date < today.AddDays(-1))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["date"] = ["This session is already over."] });
        }

        if (date > today.AddDays(MaxDaysAhead))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["date"] = ["A session can be planned up to a year ahead."] });
        }
    }

    public async Task<RsvpBoardDto> GetBoardAsync(Guid userId, Guid organizationId, string nightRef, CancellationToken ct)
    {
        EnsureNightRef(nightRef);
        await access.RequireAsync(organizationId, userId, OrgRole.Player, ct);
        var now = clock.UtcNow;
        var link = await rsvps.GetLatestLinkAsync(organizationId, nightRef, ct);
        var players = (await organizations.ListMembersWithPlayerAsync(organizationId, ct)).ToDictionary(m => m.UserId, m => m.PlayerApproved ? m.PlayerRef : null);
        var answers = await rsvps.ListAsync(organizationId, nightRef, ct);
        return new RsvpBoardDto(
            link is null ? null : new RsvpLinkDto(link.ExpiresAt, link.IsUsable(now), link.JoinCount),
            [.. answers.Select(a => new RsvpResponseDto(a.UserId, a.DisplayName, players.GetValueOrDefault(a.UserId), a.Status, a.RespondedAt))]);
    }

    public async Task<RsvpPreviewDto> PreviewAsync(string token, Guid? userId, CancellationToken ct)
    {
        var link = await GetUsableLinkAsync(token, clock.UtcNow, ct);
        return await PreviewOfAsync(link, userId, ct);
    }

    public async Task EnsureUsableAsync(string token, CancellationToken ct)
    {
        var link = await GetUsableLinkAsync(token, clock.UtcNow, ct);
        if (link.JoinCount >= NightRsvpLink.MaxJoins)
        {
            throw new InvalidStateException("This link is full. Ask the organizer for a new one.");
        }
    }

    public async Task AddToTeamAsync(Guid userId, string token, CancellationToken ct)
    {
        var link = await GetUsableLinkAsync(token, clock.UtcNow, ct);
        await EnsureMemberAsync(link, userId, ct);
    }

    public async Task<RsvpPreviewDto> RespondAsync(Guid userId, string token, RespondRsvpRequest request, CancellationToken ct)
    {
        if (!Enum.IsDefined(request.Status))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["status"] = ["Unknown answer."] });
        }

        return await unitOfWork.RetryOnConflictAsync(() => RespondOnceAsync(userId, token, request, ct), ct);
    }

    private async Task<RsvpPreviewDto> RespondOnceAsync(Guid userId, string token, RespondRsvpRequest request, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var link = await GetUsableLinkAsync(token, now, ct);
        await EnsureMemberAsync(link, userId, ct);
        var user = await users.GetByIdAsync(userId, ct) ?? throw new NotFoundException(nameof(User), userId);
        var answer = await rsvps.GetAsync(link.OrganizationId, link.NightRef, userId, ct);
        if (answer is null)
        {
            answer = new NightRsvp { OrganizationId = link.OrganizationId, NightRef = link.NightRef, UserId = userId };
            rsvps.Add(answer);
        }

        answer.DisplayName = user.FullName;
        answer.Status = request.Status;
        answer.RespondedAt = now;
        await unitOfWork.SaveChangesAsync(ct);
        return await PreviewOfAsync(link, userId, ct);
    }

    private async Task EnsureMemberAsync(NightRsvpLink link, Guid userId, CancellationToken ct)
    {
        if (await organizations.GetMembershipAsync(link.OrganizationId, userId, ct) is not null)
        {
            return;
        }

        if (link.JoinCount >= NightRsvpLink.MaxJoins)
        {
            throw new InvalidStateException("This link is full. Ask the organizer for a new one.");
        }

        if (await organizations.GetRemovalAsync(link.OrganizationId, userId, ct) is not null)
        {
            throw new ForbiddenException("A team manager removed you from this team. Ask them for an invitation to come back.");
        }

        organizations.Add(new Membership { OrganizationId = link.OrganizationId, UserId = userId, Role = JoinRole, CreatedAt = clock.UtcNow });
        link.JoinCount++;
    }

    private async Task<RsvpPreviewDto> PreviewOfAsync(NightRsvpLink link, Guid? userId, CancellationToken ct)
    {
        var org = await organizations.GetByIdAsync(link.OrganizationId, ct) ?? throw new NotFoundException(nameof(Organization), link.OrganizationId);
        var answers = await rsvps.ListAsync(link.OrganizationId, link.NightRef, ct);
        var member = userId is { } id && await organizations.GetMembershipAsync(link.OrganizationId, id, ct) is not null;
        var mine = userId is { } uid ? answers.FirstOrDefault(a => a.UserId == uid) : null;
        return new RsvpPreviewDto(
            org.Name,
            link.Title,
            link.Date,
            link.Location,
            answers.Count(a => a.Status == RsvpStatus.Going),
            answers.Count(a => a.Status == RsvpStatus.Maybe),
            member,
            member ? link.OrganizationId : null,
            mine?.Status);
    }

    private async Task<NightRsvpLink> GetUsableLinkAsync(string? token, DateTimeOffset now, CancellationToken ct)
    {
        var link = string.IsNullOrWhiteSpace(token) || token.Length > 128 ? null : await rsvps.GetLinkByHashAsync(tokenFactory.Hash(token), ct);
        return link is null || !link.IsUsable(now) ? throw new InvalidStateException("This link is invalid or has expired.") : link;
    }

    private static void EnsureNightRef(string nightRef)
    {
        if (string.IsNullOrWhiteSpace(nightRef) || nightRef.Length > GameRecorder.MaxGameIdLength || !nightRef.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["nightRef"] = ["Not a valid session id."] });
        }
    }
}

internal sealed class CreateRsvpLinkRequestValidator : AbstractValidator<CreateRsvpLinkRequest>
{
    public CreateRsvpLinkRequestValidator()
    {
        RuleFor(r => r.Title).NotEmpty().Must(t => t.Trim().Length <= NightRsvpLink.MaxTitleLength);
        RuleFor(r => r.Location!).MaximumLength(NightRsvpLink.MaxLocationLength).When(r => r.Location is not null);
    }
}

internal sealed class UpdateRsvpLinkRequestValidator : AbstractValidator<UpdateRsvpLinkRequest>
{
    public UpdateRsvpLinkRequestValidator()
    {
        RuleFor(r => r.Title).NotEmpty().Must(t => t.Trim().Length <= NightRsvpLink.MaxTitleLength);
        RuleFor(r => r.Location!).MaximumLength(NightRsvpLink.MaxLocationLength).When(r => r.Location is not null);
    }
}

internal sealed class RsvpRegisterRequestValidator : AbstractValidator<RsvpRegisterRequest>
{
    public RsvpRegisterRequestValidator()
    {
        // Same profile rules as an invite link.
        RuleFor(r => new InviteRegisterRequest(r.Token, r.DisplayName, r.Username, r.Password, r.Consent)).SetValidator(new Auth.InviteRegisterRequestValidator()).OverridePropertyName("profile");
    }
}
