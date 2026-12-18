using Pickup.Core.Enums;

namespace Pickup.Core.Dtos;

public sealed record PlayerDto(Guid Id, string FullName, string Nickname, Position Position, int? HeightCm, Guid? UserId);

public sealed record UpsertPlayerRequest(string FullName, string? Nickname, Position Position, int? HeightCm);

public sealed record ClubDto(Guid Id, string Name, string Color);

public sealed record UpsertClubRequest(string Name, string Color);

public sealed record SeasonDto(Guid Id, string Name, DateOnly StartsOn, DateOnly? EndsOn, SeasonStatus Status);

public sealed record CreateSeasonRequest(string Name, DateOnly StartsOn, DateOnly? EndsOn);

public sealed record ChangeSeasonStatusRequest(SeasonStatus Status);

public sealed record RosterPlayerDto(Guid PlayerId, string FullName, int? JerseyNumber);

public sealed record SeasonTeamDto(Guid Id, Guid ClubId, string Name, string Color, IReadOnlyList<RosterPlayerDto> Roster);

public sealed record AddSeasonTeamRequest(Guid ClubId);

public sealed record RosterItem(Guid PlayerId, int? JerseyNumber);

public sealed record SetRosterRequest(IReadOnlyList<RosterItem> Players);

public sealed record CreateLeagueRequest(string Name, GameFormat Format, ScoringSystem Scoring, int GameMinutes, int Legs, int? ForfeitScore);

public sealed record StageDto(Guid Id, int Order, string Name, StageKind Kind, int Legs, bool Generated);

public sealed record CompetitionDto(
    Guid Id, Guid SeasonId, string Name, CompetitionKind Kind, GameFormat Format, ScoringSystem Scoring, int GameMinutes, int ForfeitScore,
    IReadOnlyList<StageDto> Stages);

public sealed record FixtureDto(
    Guid Id, Guid StageId, int Round, Guid? HomeTeamId, string? HomeName, Guid? AwayTeamId, string? AwayName,
    DateTimeOffset? ScheduledAt, string Venue, FixtureStatus Status, int HomeScore, int AwayScore, Guid? WinnerTeamId);

public sealed record ScheduleFixtureRequest(DateTimeOffset? ScheduledAt, string? Venue);

public sealed record RecordResultRequest(int HomeScore, int AwayScore);

public sealed record ForfeitRequest(Guid WinnerTeamId);

public sealed record StandingRowDto(
    int Rank, Guid TeamId, string Name, string Color, int Played, int Wins, int Losses, int PointsFor, int PointsAgainst, int Difference);
