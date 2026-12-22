using Pickup.Core.Entities;

namespace Pickup.Core.Dtos;

public sealed record CreateRsvpLinkRequest(string Title, DateOnly Date, string? Location);

/// <summary>The session moved or was renamed: the same link (and code) now shows and expires by the new details.</summary>
public sealed record UpdateRsvpLinkRequest(string Title, DateOnly Date, string? Location);

public sealed record RsvpLinkCreatedDto(string Token, DateTimeOffset ExpiresAt);

public sealed record RsvpLinkDto(DateTimeOffset ExpiresAt, bool Active, int JoinCount);

public sealed record RsvpResponseDto(Guid UserId, string DisplayName, string? PlayerRef, RsvpStatus Status, DateTimeOffset RespondedAt);

/// <summary>What a member sees for a session: the link's state and every answer.</summary>
public sealed record RsvpBoardDto(RsvpLinkDto? Link, IReadOnlyList<RsvpResponseDto> Responses);

/// <summary>
/// What the link shows. Public: the session and how many are coming, never names. With a signed-in caller it
/// also says whether they are in the team and what they answered.
/// </summary>
public sealed record RsvpPreviewDto(
    string TeamName,
    string Title,
    DateOnly Date,
    string? Location,
    int Going,
    int Maybe,
    bool Member,
    Guid? OrganizationId,
    RsvpStatus? MyStatus);

public sealed record RespondRsvpRequest(RsvpStatus Status);

public sealed record RsvpRegisterRequest(string Token, string DisplayName, string Username, string Password, PrivacyConsent? Consent = null);
