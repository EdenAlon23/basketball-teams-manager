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

// ---- Competitions in the app's shape (frontend/src/models League / LeagueFixture). Ids are the app's ids (strings),
// and kind, format, scoring and stage use the app's own words, so the app can read and write them unchanged.

/// <param name="Id">The app's id for the new competition; the server makes one when it is left out.</param>
/// <param name="GroupCount">Tournament only: how many groups (2 to 4); teams are split into them by seed.</param>
public sealed record CreateAppLeagueRequest(
    string? Id,
    string Name,
    string Kind,
    IReadOnlyList<string> TeamIds,
    string Format,
    string Scoring,
    int GameMinutes,
    int? TargetScore,
    int Legs,
    int PlayoffSize,
    int GroupCount,
    int Advance,
    int Periods,
    int? ShotClockSec);

public sealed record SetAppLeagueTeamsRequest(IReadOnlyList<string> TeamIds);

/// <summary>Every field is optional: what is left out stays. Playoff size and advance change only until a knockout game starts.</summary>
public sealed record UpdateAppLeagueRequest(string? Name, int? PlayoffSize, int? Advance, int? GameMinutes, int? Periods, int? ShotClockSec);

public sealed record StartAppFixtureRequest(string GameId);

public sealed record AppFixtureResultRequest(int HomeScore, int AwayScore);

/// <param name="Status">"scheduled", "live" or "final".</param>
/// <param name="FinishedAt">When the result was last recorded (Unix ms), so a phone can tell a game that was
/// reopened and finished again elsewhere from the one it has.</param>
public sealed record AppFixtureDto(
    string Id, string Stage, int Round, string HomeTeamId, string AwayTeamId, string? GameId, int? Group, int? Slot,
    string Status, int? HomeScore, int? AwayScore, long? FinishedAt = null);

public sealed record AppTableRowDto(string TeamId, int Played, int Wins, int Losses, int PointsFor, int PointsAgainst);

public sealed record AppBracketSideDto(string? TeamId, int? Seed, string? Projected);

public sealed record AppBracketMatchDto(int Round, int Slot, AppBracketSideDto Home, AppBracketSideDto Away, string? FixtureId, string? Winner, bool Bye);

/// <summary>What the server works out from the results: one answer for every phone and the public pages.</summary>
/// <param name="Phase">"season", "groups", "knockout" or "done".</param>
public sealed record AppLeagueStandingsDto(
    IReadOnlyList<AppTableRowDto>? Table,
    IReadOnlyList<IReadOnlyList<AppTableRowDto>>? GroupTables,
    IReadOnlyList<IReadOnlyList<AppBracketMatchDto>>? Bracket,
    string? ChampionId,
    string Phase);

/// <param name="CreatedAt">Milliseconds since 1970, like the app's.</param>
public sealed record AppLeagueDto(
    string Id,
    string Name,
    string Kind,
    IReadOnlyList<string> TeamIds,
    string Format,
    string Scoring,
    int GameMinutes,
    int? TargetScore,
    int Legs,
    int PlayoffSize,
    IReadOnlyList<IReadOnlyList<string>> Groups,
    int Advance,
    IReadOnlyList<AppFixtureDto> Fixtures,
    long CreatedAt,
    int Periods,
    int? ShotClockSec,
    AppLeagueStandingsDto Standings);

/// <summary>
/// A team's public page: its competitions as everyone sees them, and the names of the teams in them. No player,
/// member or game data beyond the scores.
/// </summary>
/// <param name="TeamNames">Team id (as in the leagues) to its name.</param>
public sealed record PublicOrganizationDto(string Name, string Slug, IReadOnlyDictionary<string, string> TeamNames, IReadOnlyList<AppLeagueDto> Leagues);

/// <summary>One line of a competition's result history.</summary>
/// <param name="Kind">"finished", "corrected", "reopened" or "cleared".</param>
/// <param name="FixtureId">The fixture's app id (it may no longer exist, e.g. a rebuilt knockout game).</param>
/// <param name="Before">The score that counted before the change; null when none did.</param>
/// <param name="After">The score that counts after it; null when none does.</param>
/// <param name="ByName">Who made the change; null when the server did, or the account was deleted.</param>
/// <param name="At">Milliseconds since 1970.</param>
public sealed record AppResultChangeDto(
    string Id,
    string Kind,
    string FixtureId,
    string HomeTeamId,
    string AwayTeamId,
    AppScoreDto? Before,
    AppScoreDto? After,
    string? ByName,
    long At);

public sealed record AppScoreDto(int Home, int Away);

// ---- A league game on the server (stage 3): its events are rows, sent one by one or in a batch with their own ids,
// so a phone can resend after a lost answer or an offline stretch without anything counting twice.

/// <param name="Side">"home" or "away".</param>
/// <param name="PlayerId">The player's app id, or null for a team event.</param>
/// <param name="Kind">The app's stat words: made1, made2, made3, miss2, miss3, reb, ast, stl, blk, tov, foul.</param>
/// <param name="CreatedAt">Milliseconds since 1970, from the phone.</param>
public sealed record AppGameEventDto(string Id, string Side, string? PlayerId, string Kind, int AtSec, long CreatedAt);

public sealed record AddAppGameEventsRequest(IReadOnlyList<AppGameEventDto> Events);

/// <param name="State">The app's game without its events: sides, clock, minutes, on court, status.</param>
public sealed record SaveAppGameStateRequest(System.Text.Json.JsonElement State);

/// <summary>A league game as the server keeps it: the app's game (state plus events) and the score its events add up to.</summary>
/// <param name="Game">The app's Game, events included; null before the recorder first sent its state.</param>
public sealed record AppLeagueGameDto(string FixtureId, string? GameId, System.Text.Json.JsonElement? Game, int HomeScore, int AwayScore, int EventCount);
