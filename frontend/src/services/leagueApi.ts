// Leagues, tournaments and cups on the server, in the app's own shape (stage 4 of moving them out of the team's
// data). Everything the server answers is checked with the same schema as the team's data before it reaches the
// pages, because it is shared by the whole team.

import type { CompetitionKind, Game, GameEvent, GameFormat, League, PeriodCount, PlayoffSize, ScoringSystem } from '../models'
import { request, requestPublic, requestVoid } from './api'
import { teamDataSchema } from './backup'

export interface AppFixtureDto {
  id: string
  stage: 'regular' | 'group' | 'ko'
  round: number
  homeTeamId: string
  awayTeamId: string
  gameId: string | null
  group: number | null
  slot: number | null
  status: 'scheduled' | 'live' | 'final'
  homeScore: number | null
  awayScore: number | null
  /** When the result was last recorded (Unix ms); a newer server knows it. */
  finishedAt?: number | null
}

export interface AppLeagueDto {
  id: string
  name: string
  kind: CompetitionKind
  teamIds: string[]
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  targetScore: number | null
  legs: number
  playoffSize: number
  groups: string[][]
  advance: number
  fixtures: AppFixtureDto[]
  createdAt: number
  periods: number
  shotClockSec: number | null
  /** The table, groups and bracket as the server worked them out (the app works them out itself). */
  standings?: AppStandingsDto
}

export interface AppTableRowDto {
  teamId: string
  played: number
  wins: number
  losses: number
  pointsFor: number
  pointsAgainst: number
}

export interface AppStandingsDto {
  table: AppTableRowDto[] | null
  groupTables: AppTableRowDto[][] | null
  championId: string | null
  phase: string
}

/** A team's public page (#/o/slug): its competitions, and the names of the teams in them. */
export interface PublicOrganizationDto {
  name: string
  slug: string
  teamNames: Record<string, string>
  leagues: AppLeagueDto[]
}

export const getPublicOrganization = (slug: string) => requestPublic<PublicOrganizationDto>(`/public/organizations/${enc(slug)}`)

export interface AppLeagueGameDto {
  fixtureId: string
  gameId: string | null
  game: unknown
  homeScore: number
  awayScore: number
  eventCount: number
}

export interface CreateLeagueBody {
  id: string
  name: string
  kind: CompetitionKind
  teamIds: string[]
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  targetScore: number | null
  legs: 1 | 2
  playoffSize: PlayoffSize
  groupCount: number
  advance: 1 | 2
  periods: PeriodCount
  shotClockSec: number
}

export interface UpdateLeagueBody {
  name?: string
  playoffSize?: PlayoffSize
  advance?: 1 | 2
  gameMinutes?: number
  periods?: PeriodCount
  shotClockSec?: number
}

const leagueSchema = teamDataSchema.shape.leagues.unwrap().element
const gameSchema = teamDataSchema.shape.games.element

/** The server's competition as the app keeps it. Throws when it does not have the shape every phone can show. */
export function toLeague(dto: AppLeagueDto): League {
  return leagueSchema.parse({
    id: dto.id,
    name: dto.name,
    kind: dto.kind,
    teamIds: dto.teamIds,
    format: dto.format,
    scoring: dto.scoring,
    gameMinutes: dto.gameMinutes,
    targetScore: dto.targetScore,
    legs: dto.legs,
    playoffSize: dto.playoffSize,
    groups: dto.groups,
    advance: dto.advance,
    fixtures: dto.fixtures.map((f) => ({
      id: f.id,
      stage: f.stage,
      round: f.round,
      homeTeamId: f.homeTeamId,
      awayTeamId: f.awayTeamId,
      gameId: f.gameId,
      ...(f.group === null ? {} : { group: f.group }),
      ...(f.slot === null ? {} : { slot: f.slot }),
    })),
    createdAt: dto.createdAt,
    periods: dto.periods,
    ...(dto.shotClockSec === null ? {} : { shotClockSec: dto.shotClockSec }),
  })
}

/** The server's copy of a league game, or null before the recorder first sent it. */
export function toGame(dto: AppLeagueGameDto): Game | null {
  if (dto.game === null || dto.game === undefined) return null
  return gameSchema.parse(dto.game)
}

const enc = encodeURIComponent
const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })
const leaguesPath = (teamId: string) => `/organizations/${enc(teamId)}/leagues`
const leaguePath = (teamId: string, leagueId: string) => `${leaguesPath(teamId)}/${enc(leagueId)}`
const fixturePath = (teamId: string, leagueId: string, fixtureId: string) => `${leaguePath(teamId, leagueId)}/fixtures/${enc(fixtureId)}`
const gamePath = (teamId: string, leagueId: string, fixtureId: string) => `${fixturePath(teamId, leagueId, fixtureId)}/game`

export const listLeagues = (teamId: string) => request<AppLeagueDto[]>(leaguesPath(teamId))

export const createLeague = (teamId: string, body: CreateLeagueBody) => request<AppLeagueDto>(leaguesPath(teamId), { method: 'POST', ...json(body) })

export const setLeagueTeams = (teamId: string, leagueId: string, teamIds: string[]) =>
  request<AppLeagueDto>(`${leaguePath(teamId, leagueId)}/teams`, { method: 'PUT', ...json({ teamIds }) })

export const updateLeague = (teamId: string, leagueId: string, body: UpdateLeagueBody) =>
  request<AppLeagueDto>(leaguePath(teamId, leagueId), { method: 'PATCH', ...json(body) })

export const deleteLeague = (teamId: string, leagueId: string) => requestVoid(leaguePath(teamId, leagueId), { method: 'DELETE' })

export const startFixture = (teamId: string, leagueId: string, fixtureId: string, gameId: string) =>
  request<AppLeagueDto>(`${fixturePath(teamId, leagueId, fixtureId)}/start`, { method: 'POST', ...json({ gameId }) })

export const reopenFixture = (teamId: string, leagueId: string, fixtureId: string) =>
  request<AppLeagueDto>(`${fixturePath(teamId, leagueId, fixtureId)}/result`, { method: 'DELETE' })

export const unlinkGame = (teamId: string, leagueId: string, fixtureId: string) =>
  request<AppLeagueDto>(gamePath(teamId, leagueId, fixtureId), { method: 'DELETE' })

export const getGame = (teamId: string, leagueId: string, fixtureId: string) => request<AppLeagueGameDto>(gamePath(teamId, leagueId, fixtureId))

export const saveGameState = (teamId: string, leagueId: string, fixtureId: string, state: Omit<Game, 'events'>) =>
  request<AppLeagueGameDto>(`${gamePath(teamId, leagueId, fixtureId)}/state`, { method: 'PUT', ...json({ state: { ...state, events: [] } }) })

export const addGameEvents = (teamId: string, leagueId: string, fixtureId: string, events: GameEvent[]) =>
  request<AppLeagueGameDto>(`${gamePath(teamId, leagueId, fixtureId)}/events`, { method: 'POST', ...json({ events }) })

export const removeGameEvent = (teamId: string, leagueId: string, fixtureId: string, eventId: string) =>
  request<AppLeagueGameDto>(`${gamePath(teamId, leagueId, fixtureId)}/events/${enc(eventId)}`, { method: 'DELETE' })

export const finishGame = (teamId: string, leagueId: string, fixtureId: string) =>
  request<AppLeagueDto>(`${gamePath(teamId, leagueId, fixtureId)}/finish`, { method: 'POST' })

/** True when the error says this server has no leagues API yet (an older one): leagues then stay in the team's data. */
export type ResultChangeKind = 'finished' | 'corrected' | 'reopened' | 'cleared'

export interface ScoreDto {
  home: number
  away: number
}

/** One line of a competition's result history (league managers and up). */
export interface ResultChangeDto {
  id: string
  kind: ResultChangeKind
  fixtureId: string
  homeTeamId: string
  awayTeamId: string
  before: ScoreDto | null
  after: ScoreDto | null
  /** Null when the server made the change, or the account was deleted. */
  byName: string | null
  /** Milliseconds since 1970. */
  at: number
}

export const leagueHistory = (teamId: string, leagueId: string) => request<ResultChangeDto[]>(`${leaguePath(teamId, leagueId)}/history`)

export const isMissingApi = (status: number): boolean => status === 404 || status === 405
