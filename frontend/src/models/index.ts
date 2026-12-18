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
  createdAt: number
}

export const TEAM_COLORS = ['orange', 'blue', 'red', 'green', 'purple', 'yellow', 'white', 'black'] as const
export type TeamColor = (typeof TEAM_COLORS)[number]

export interface Team {
  id: Id
  name: string
  color: TeamColor
  playerIds: Id[]
  /** Saved teams persist across nights; night teams are created by a shuffle. */
  saved: boolean
  createdAt: number
}

export const STAT_KINDS = [
  'made1',
  'made2',
  'made3',
  'miss2',
  'miss3',
  'reb',
  'ast',
  'stl',
  'blk',
  'tov',
  'foul',
] as const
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
  settings: Settings
  /** Player photos (small JPEG data URLs), kept apart so the hot game state stays small to save. */
  photos: Record<Id, string>
}
