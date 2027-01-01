// Domain types. Kept free of UI and storage concerns so they can later map 1:1 to backend DTOs
// (when cloud sync is added) without touching components.

export type Id = string

export const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const
export type Position = (typeof POSITIONS)[number]

/** Coarse role used by the "by position" shuffle: guards, wings/forwards, bigs. */
export type PositionGroup = 'guard' | 'forward' | 'big'

export const GAME_FORMATS = ['1v1', '2v2', '3v3', '4v4', '5v5'] as const
export type GameFormat = (typeof GAME_FORMATS)[number]

/** How baskets are counted: classic 2/3, or street 1/2 (common in 3x3 and half-court pickup). */
export type ScoringSystem = 'classic' | 'street'

export interface Player {
  id: Id
  name: string
  nickname: string
  jerseyNumber: number | null
  position: Position
  /** 1..10 self/admin rating, used only for balanced shuffles. */
  skill: number
  heightCm: number | null
  /** One line about the player, e.g. "גומר כל מתפרצת". Optional: older saves have none. */
  bio?: string
  /** Scouting traits shown as chips, e.g. "אל תתנו לו לזרוק". */
  traits?: string[]
  /** Shooting hand. */
  hand?: Hand
  /** What the player is strong at, from a fixed list so it can be filtered and compared. */
  strengths?: Strength[]
  createdAt: number
}

export const HANDS = ['right', 'left', 'both'] as const
export type Hand = (typeof HANDS)[number]

export const STRENGTHS = [
  'three',
  'drive',
  'midrange',
  'catchShoot',
  'finishing',
  'post',
  'freeThrows',
  'handles',
  'passing',
  'pickAndRoll',
  'courtVision',
  'transition',
  'defense',
  'perimeterD',
  'steals',
  'blocks',
  'rebound',
  'offRebound',
  'athleticism',
  'speed',
  'stamina',
  'leadership',
  'clutch',
] as const
export type Strength = (typeof STRENGTHS)[number]
export const MAX_STRENGTHS = 10

export const MAX_TRAITS = 10
export const MAX_TRAIT_LENGTH = 28
export const MAX_BIO_LENGTH = 120

export const TEAM_COLORS = ['orange', 'blue', 'red', 'green', 'purple', 'yellow', 'white', 'black'] as const
export type TeamColor = (typeof TEAM_COLORS)[number]

/** The most players one team can hold (the saved data refuses more). */
export const MAX_TEAM_PLAYERS = 30

/** A game's limits in the saved data: ten hours on the clock, and far more events than any game has. */
export const MAX_ELAPSED_SEC = 36_000
export const MAX_GAME_EVENTS = 2000

export interface Team {
  id: Id
  name: string
  color: TeamColor
  playerIds: Id[]
  /** Saved teams persist across nights; night teams are created by a shuffle. */
  saved: boolean
  createdAt: number
}

export const STAT_KINDS = ['made1', 'made2', 'made3', 'miss2', 'miss3', 'reb', 'ast', 'stl', 'blk', 'tov', 'foul'] as const
export type StatKind = (typeof STAT_KINDS)[number]

export type Side = 'home' | 'away'

export interface GameEvent {
  id: Id
  side: Side
  /** null = team event (e.g. a basket nobody was credited for). */
  playerId: Id | null
  kind: StatKind
  /** Game-clock second (elapsed) at which it happened. */
  atSec: number
  createdAt: number
}

export interface GameSide {
  teamId: Id
  name: string
  color: TeamColor
  playerIds: Id[]
}

export type GameStatus = 'ready' | 'live' | 'final'

/** A game in one piece, two halves or four quarters. */
export const PERIOD_COUNTS = [1, 2, 4] as const
export type PeriodCount = (typeof PERIOD_COUNTS)[number]

export interface Game {
  id: Id
  nightId: Id | null
  format: GameFormat
  scoring: ScoringSystem
  home: GameSide
  away: GameSide
  /** Planned length; 0 = no clock (play to target score). */
  durationSec: number
  targetScore: number | null
  elapsedSec: number
  /** Seconds on court per player, accumulated while the clock runs. */
  secondsPlayed: Record<Id, number>
  /** Players currently on the court (others are on the bench). */
  onCourt: Id[]
  /** True once the rosters and starting lineups were confirmed before tip-off. Older games have none. */
  lineupSet?: boolean
  /** Halves (2) or quarters (4); durationSec is the whole game. Older games have none (one piece). */
  periods?: PeriodCount
  /** Shot clock length for this game, 0 = off. Older games have none (the device setting applies). */
  shotClockSec?: number
  events: GameEvent[]
  status: GameStatus
  startedAt: number | null
  endedAt: number | null
  createdAt: number
}

export type ShuffleMode = 'random' | 'balanced' | 'positions'

export interface Night {
  id: Id
  title: string
  /** Local date, YYYY-MM-DD. */
  date: string
  location: string
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  targetScore: number | null
  shuffleMode: ShuffleMode
  attendeeIds: Id[]
  teamIds: Id[]
  gameIds: Id[]
  status: 'open' | 'closed'
  createdAt: number
  /** Halves or quarters for the session's games; gameMinutes is then the length of each one. */
  periods?: PeriodCount
  /** Shot clock for the session's games, 0 = off (absent: the device setting). */
  shotClockSec?: number
  /** The session's "are you coming" link code, kept so any member can share it again. The server keeps only its hash. */
  rsvpToken?: string
}

/** regular = league round robin, group = a tournament's group stage, ko = a knockout (playoff) round. */
export type FixtureStage = 'regular' | 'group' | 'ko'

/** One scheduled competition game. It becomes a real Game (with the live scoreboard) when someone starts it. */
export interface LeagueFixture {
  id: Id
  stage: FixtureStage
  /** Round number within the stage, from 1. In a knockout, round 1 is the first round of the bracket. */
  round: number
  homeTeamId: Id
  awayTeamId: Id
  gameId: Id | null
  /** Group index (0 = group A) for group-stage games. */
  group?: number
  /** Position of a knockout game within its round, from 0 (top of the bracket). */
  slot?: number
}

/**
 * league: everyone plays everyone, a table, then an optional playoff of the top teams.
 * tournament: groups play a round robin, the top teams of each group go on to a knockout bracket.
 * cup: a straight knockout bracket of all the teams; top seeds get byes when the count is not a power of two.
 */
export const COMPETITION_KINDS = ['league', 'tournament', 'cup'] as const
export type CompetitionKind = (typeof COMPETITION_KINDS)[number]

export const PLAYOFF_SIZES = [0, 2, 4, 6, 8, 16] as const
export type PlayoffSize = (typeof PLAYOFF_SIZES)[number]

/** A league, tournament or cup between saved teams. */
export interface League {
  id: Id
  name: string
  kind: CompetitionKind
  /** Seeding order: the first team is seed 1 (used by cups and to break full ties). */
  teamIds: Id[]
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  targetScore: number | null
  /** Round-robin legs for the league table or the groups. */
  legs: 1 | 2
  /** League only: 0 = table only, otherwise the top N go to a knockout (byes when N is not a power of two). */
  playoffSize: PlayoffSize
  /** Tournament only: the teams of each group (group A first). */
  groups: Id[][]
  /** Tournament only: how many teams of each group go on to the knockout. */
  advance: 1 | 2
  fixtures: LeagueFixture[]
  createdAt: number
  /** Halves or quarters for every game; gameMinutes is then the length of each one. */
  periods?: PeriodCount
  /** Shot clock for every game, 0 = off (absent: the device setting). */
  shotClockSec?: number
}

export interface Settings {
  defaultFormat: GameFormat
  defaultScoring: ScoringSystem
  defaultGameMinutes: number
  defaultTargetScore: number | null
  foulLimit: number
  shotClockSec: number
  sound: boolean
  /** SHA-256 hex of the admin PIN, or null if none is set. */
  adminPinHash: string | null
  introSeen: boolean
}

export interface AppData {
  version: 1
  players: Player[]
  teams: Team[]
  nights: Night[]
  games: Game[]
  /** Optional so data saved before leagues existed still loads. */
  leagues?: League[]
  settings: Settings
  /** Player photos (small JPEG data URLs), kept apart so the hot game state stays small to save. */
  photos: Record<Id, string>
}
