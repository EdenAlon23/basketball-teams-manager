import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { MAX_ELAPSED_SEC, MAX_GAME_EVENTS } from '../models'
import type {
  AppData,
  Game,
  GameEvent,
  GameFormat,
  League,
  LeagueFixture,
  PlayoffSize,
  CompetitionKind,
  Id,
  Night,
  Player,
  ScoringSystem,
  Settings,
  ShuffleMode,
  Side,
  StatKind,
  Team,
  TeamColor,
  PeriodCount,
} from '../models'
import {
  initialFixtures,
  isKnockoutGame,
  laterGameStarted,
  knockoutStarted,
  normalizeLeague,
  type LegacyLeague,
  leagueStarted,
  splitGroups,
  syncKnockout,
  type FixtureDraft,
} from '../domain/league'
import { durationFor } from '../domain/clock'
import { isTied } from '../domain/stats'
import { newId } from '../utils/id'
import { playersPerSide, substitute as substituteOnCourt, type LineupDraft } from '../domain/lineup'

export const DEFAULT_SETTINGS: Settings = {
  defaultFormat: '5v5',
  defaultScoring: 'classic',
  defaultGameMinutes: 10,
  defaultTargetScore: 21,
  foulLimit: 5,
  shotClockSec: 24,
  sound: true,
  adminPinHash: null,
  introSeen: false,
}

/** Storage that never throws into React: a full disk or private mode just reports through an event. */
export const STORAGE_ERROR_EVENT = 'hoops:storage-error'
export const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      window.dispatchEvent(new Event(STORAGE_ERROR_EVENT))
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}

export interface NewNightInput {
  title: string
  date: string
  location: string
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  periods: PeriodCount
  shotClockSec: number
  targetScore: number | null
  shuffleMode: ShuffleMode
  attendeeIds: Id[]
}

export interface TeamDraft {
  name: string
  color: TeamColor
  playerIds: Id[]
}

type Data = Omit<AppData, 'photos' | 'leagues'> & { leagues: League[] }

export interface NewLeagueInput {
  name: string
  teamIds: Id[]
  format: GameFormat
  scoring: ScoringSystem
  gameMinutes: number
  periods: PeriodCount
  shotClockSec: number
  targetScore: number | null
  legs: 1 | 2
  playoffSize: PlayoffSize
  kind: CompetitionKind
  /** Tournament only. */
  groupCount: number
  advance: 1 | 2
}

interface Actions {
  upsertPlayer: (p: Omit<Player, 'id' | 'createdAt'> & { id?: Id }) => Id
  removePlayer: (id: Id) => void
  upsertTeam: (t: Omit<Team, 'id' | 'createdAt'> & { id?: Id }) => Id
  removeTeam: (id: Id) => void
  createNight: (input: NewNightInput) => Id
  updateNight: (id: Id, patch: Partial<Night>) => void
  setNightTeams: (nightId: Id, drafts: TeamDraft[]) => void
  removeNight: (id: Id) => void
  createGame: (input: { nightId: Id | null; homeTeamId: Id; awayTeamId: Id }) => Id | null
  createLeague: (input: NewLeagueInput) => Id
  setLeagueTeams: (leagueId: Id, teamIds: Id[]) => void
  /** Name any time; playoff size (league) or teams per group (tournament) until a knockout game starts. */
  updateLeagueSettings: (
    leagueId: Id,
    patch: { name?: string; playoffSize?: PlayoffSize; advance?: 1 | 2; gameMinutes?: number; periods?: PeriodCount; shotClockSec?: number },
  ) => void
  startFixture: (leagueId: Id, fixtureId: Id) => Id | null
  removeLeague: (id: Id) => void
  tick: (gameId: Id, seconds: number) => void
  setElapsed: (gameId: Id, seconds: number) => void
  addEvent: (gameId: Id, side: Side, playerId: Id | null, kind: StatKind) => void
  undoEvent: (gameId: Id) => GameEvent | null
  toggleOnCourt: (gameId: Id, playerId: Id) => void
  /** Confirms rosters and starters before tip-off (ignored once the game has events). */
  setLineup: (gameId: Id, draft: LineupDraft) => void
  /** Back to the lineup screen, while nothing was recorded yet. */
  editLineup: (gameId: Id) => void
  /** A substitution; returns false when it is not allowed. */
  substitute: (gameId: Id, inId: Id, outId: Id | null) => boolean
  /** Ends the game. Refused (returns false) for a tied knockout game: it is played on until someone scores. */
  finishGame: (gameId: Id) => boolean
  /** Back to live. Refused (returns false) when a later knockout game already depends on its result. */
  reopenGame: (gameId: Id) => boolean
  /** Deletes the game. Refused (returns false) when a later knockout game already depends on its result. */
  removeGame: (id: Id) => boolean
  updateSettings: (patch: Partial<Settings>) => void
  /** Accepts data from before leagues existed (no leagues array). */
  replaceAll: (data: Omit<Data, 'leagues'> & { leagues?: League[] | undefined }) => void
  resetAll: () => void
}

const initial: Data = { version: 1, players: [], teams: [], nights: [], games: [], leagues: [], settings: DEFAULT_SETTINGS }

const toFixtures = (drafts: FixtureDraft[]): LeagueFixture[] => drafts.map((d) => ({ ...d, id: newId(), gameId: null }))

/** Until the lineup is confirmed each side starts with its first players: only as many as really play at once. */
const firstOnCourt = (home: Team, away: Team, format: GameFormat): Id[] => {
  const n = playersPerSide(format)
  return [...home.playerIds.slice(0, n), ...away.playerIds.slice(0, n)]
}

/**
 * Whether this phone works out the next knockout games itself. It does for leagues kept in the team's data; for
 * leagues kept on the server, the server schedules them (with its own ids), and the phone shows what it answers.
 */
/** Where the league sync store (leagueSync.ts) keeps its state; read here too, since this store loads first. */
export const LEAGUE_SYNC_KEY = 'pickup:league-sync'
const savedLeagueMode = (): unknown => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LEAGUE_SYNC_KEY) ?? 'null')
    return typeof saved === 'object' && saved !== null && 'state' in saved && typeof saved.state === 'object' && saved.state !== null && 'mode' in saved.state
      ? saved.state.mode
      : undefined
  } catch {
    return undefined
  }
}
// Until the account connects (and while this store loads its saved data), the saved league mode decides.
let bracketsOnDevice: () => boolean = () => savedLeagueMode() !== 'server'
/** Asked on every change, so it follows the open team's mode, also after a reload. */
export function setBracketsOnDevice(decide: () => boolean): void {
  bracketsOnDevice = decide
}

const syncLeagues = (leagues: League[], games: Game[]): League[] => (bracketsOnDevice() ? leagues.map((l) => syncKnockout(l, games, newId)) : leagues)

const mapGame = (games: Game[], id: Id, fn: (g: Game) => Game): Game[] => games.map((g) => (g.id === id ? fn(g) : g))

export const useData = create<Data & Actions>()(
  persist(
    (set, get) => ({
      ...initial,

      upsertPlayer: (p) => {
        const id = p.id ?? newId()
        set((s) => {
          const exists = s.players.some((x) => x.id === id)
          const player: Player = { createdAt: Date.now(), ...s.players.find((x) => x.id === id), ...p, id }
          return { players: exists ? s.players.map((x) => (x.id === id ? player : x)) : [...s.players, player] }
        })
        return id
      },
      // Past games keep their ids so history and the box scores stay intact; the UI shows "former player".
      removePlayer: (id) =>
        set((s) => ({
          players: s.players.filter((p) => p.id !== id),
          teams: s.teams.map((t) => ({ ...t, playerIds: t.playerIds.filter((x) => x !== id) })),
          nights: s.nights.map((n) => ({ ...n, attendeeIds: n.attendeeIds.filter((x) => x !== id) })),
        })),

      upsertTeam: (t) => {
        const id = t.id ?? newId()
        set((s) => {
          const exists = s.teams.some((x) => x.id === id)
          const team: Team = { createdAt: Date.now(), ...s.teams.find((x) => x.id === id), ...t, id }
          return { teams: exists ? s.teams.map((x) => (x.id === id ? team : x)) : [...s.teams, team] }
        })
        return id
      },
      removeTeam: (id) =>
        set((s) => ({
          teams: s.teams.filter((t) => t.id !== id),
          nights: s.nights.map((n) => ({ ...n, teamIds: n.teamIds.filter((x) => x !== id) })),
        })),

      createNight: (input) => {
        const id = newId()
        const night: Night = { ...input, id, teamIds: [], gameIds: [], status: 'open', createdAt: Date.now() }
        set((s) => ({ nights: [night, ...s.nights] }))
        return id
      },
      updateNight: (id, patch) => set((s) => ({ nights: s.nights.map((n) => (n.id === id ? { ...n, ...patch } : n)) })),
      setNightTeams: (nightId, drafts) =>
        set((s) => {
          const night = s.nights.find((n) => n.id === nightId)
          if (!night) return {}
          // Night teams that have no games yet are replaced; teams that already played stay for the record.
          const played = new Set(s.games.filter((g) => g.nightId === nightId).flatMap((g) => [g.home.teamId, g.away.teamId]))
          const isKept = (tid: Id): boolean => played.has(tid) || s.teams.some((t) => t.id === tid && t.saved)
          const dropped = new Set(night.teamIds.filter((tid) => !isKept(tid)))
          const created: Team[] = drafts.map((d) => ({ ...d, id: newId(), saved: false, createdAt: Date.now() }))
          return {
            teams: [...s.teams.filter((t) => !dropped.has(t.id)), ...created],
            nights: s.nights.map((n) => (n.id === nightId ? { ...n, teamIds: [...n.teamIds.filter(isKept), ...created.map((t) => t.id)] } : n)),
          }
        }),
      removeNight: (id) =>
        set((s) => {
          const night = s.nights.find((n) => n.id === id)
          const nightTeams = new Set((night?.teamIds ?? []).filter((tid) => !s.teams.find((t) => t.id === tid)?.saved))
          return {
            nights: s.nights.filter((n) => n.id !== id),
            games: s.games.filter((g) => g.nightId !== id),
            teams: s.teams.filter((t) => !nightTeams.has(t.id)),
          }
        }),

      createGame: ({ nightId, homeTeamId, awayTeamId }) => {
        const s = get()
        const home = s.teams.find((t) => t.id === homeTeamId)
        const away = s.teams.find((t) => t.id === awayTeamId)
        if (!home || !away || home.id === away.id) return null
        const night = nightId ? s.nights.find((n) => n.id === nightId) : undefined
        const format = night?.format ?? s.settings.defaultFormat
        const id = newId()
        const game: Game = {
          id,
          nightId,
          format,
          scoring: night?.scoring ?? s.settings.defaultScoring,
          home: { teamId: home.id, name: home.name, color: home.color, playerIds: [...home.playerIds] },
          away: { teamId: away.id, name: away.name, color: away.color, playerIds: [...away.playerIds] },
          // With halves or quarters the minutes are per period; the game keeps its own copy of the rules.
          durationSec: durationFor(night?.periods ?? 1, night?.gameMinutes ?? s.settings.defaultGameMinutes),
          periods: night?.periods ?? 1,
          shotClockSec: night?.shotClockSec ?? s.settings.shotClockSec,
          targetScore: night ? night.targetScore : s.settings.defaultTargetScore,
          elapsedSec: 0,
          secondsPlayed: {},
          onCourt: firstOnCourt(home, away, format),
          events: [],
          status: 'ready',
          startedAt: null,
          endedAt: null,
          createdAt: Date.now(),
        }
        set((st) => ({
          games: [...st.games, game],
          nights: nightId ? st.nights.map((n) => (n.id === nightId ? { ...n, gameIds: [...n.gameIds, id] } : n)) : st.nights,
        }))
        return id
      },
      createLeague: ({ groupCount, ...input }) => {
        const id = newId()
        const groups = input.kind === 'tournament' ? splitGroups(input.teamIds, groupCount) : []
        const base: League = { ...input, groups, id, fixtures: [], createdAt: Date.now() }
        const league = syncKnockout({ ...base, fixtures: toFixtures(initialFixtures(base)) }, get().games, newId)
        set((s) => ({ leagues: [...s.leagues, league] }))
        return id
      },
      // Teams can change until the first league game starts; the schedule is rebuilt for the new list.
      setLeagueTeams: (leagueId, teamIds) =>
        set((s) => ({
          leagues: s.leagues.map((l) => {
            if (l.id !== leagueId || leagueStarted(l)) return l
            const groups = l.kind === 'tournament' ? splitGroups(teamIds, l.groups.length) : []
            const next: League = { ...l, teamIds, groups, fixtures: [] }
            return syncKnockout({ ...next, fixtures: toFixtures(initialFixtures(next)) }, s.games, newId)
          }),
        })),
      updateLeagueSettings: (leagueId, { name, playoffSize, advance, gameMinutes, periods, shotClockSec }) =>
        set((s) => ({
          leagues: s.leagues.map((l) => {
            if (l.id !== leagueId) return l
            // Clock rules only shape games started from now on; each game keeps a copy of its own.
            const named: League = {
              ...l,
              name: name || l.name,
              gameMinutes: gameMinutes ?? l.gameMinutes,
              periods: periods ?? l.periods,
              shotClockSec: shotClockSec ?? l.shotClockSec,
            }
            const reshape = (playoffSize !== undefined && playoffSize !== l.playoffSize) || (advance !== undefined && advance !== l.advance)
            if (!reshape || knockoutStarted(l)) return named
            const next: League = {
              ...named,
              playoffSize: playoffSize ?? l.playoffSize,
              advance: advance ?? l.advance,
              fixtures: l.fixtures.filter((f) => f.stage !== 'ko'),
            }
            return syncKnockout(next, s.games, newId)
          }),
        })),
      startFixture: (leagueId, fixtureId) => {
        const s = get()
        const league = s.leagues.find((l) => l.id === leagueId)
        const fixture = league?.fixtures.find((f) => f.id === fixtureId)
        if (!league || !fixture) return null
        if (fixture.gameId) return fixture.gameId
        const home = s.teams.find((t) => t.id === fixture.homeTeamId)
        const away = s.teams.find((t) => t.id === fixture.awayTeamId)
        if (!home || !away) return null
        const id = newId()
        const game: Game = {
          id,
          nightId: null,
          format: league.format,
          scoring: league.scoring,
          home: { teamId: home.id, name: home.name, color: home.color, playerIds: [...home.playerIds] },
          away: { teamId: away.id, name: away.name, color: away.color, playerIds: [...away.playerIds] },
          durationSec: durationFor(league.periods ?? 1, league.gameMinutes),
          periods: league.periods ?? 1,
          shotClockSec: league.shotClockSec ?? s.settings.shotClockSec,
          targetScore: league.targetScore,
          elapsedSec: 0,
          secondsPlayed: {},
          onCourt: firstOnCourt(home, away, league.format),
          events: [],
          status: 'ready',
          startedAt: null,
          endedAt: null,
          createdAt: Date.now(),
        }
        set((st) => ({
          games: [...st.games, game],
          leagues: st.leagues.map((l) => (l.id === leagueId ? { ...l, fixtures: l.fixtures.map((f) => (f.id === fixtureId ? { ...f, gameId: id } : f)) } : l)),
        }))
        return id
      },
      // Removing a league keeps its games: they still count in players' stats.
      removeLeague: (id) => set((s) => ({ leagues: s.leagues.filter((l) => l.id !== id) })),
      tick: (gameId, seconds) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) => {
            // A game with no time limit left running overnight must not grow past what can be saved.
            if (g.status === 'final' || g.elapsedSec >= MAX_ELAPSED_SEC) return g
            const secondsPlayed = { ...g.secondsPlayed }
            for (const pid of g.onCourt) secondsPlayed[pid] = (secondsPlayed[pid] ?? 0) + seconds
            return {
              ...g,
              elapsedSec: Math.min(MAX_ELAPSED_SEC, g.elapsedSec + seconds),
              secondsPlayed,
              status: 'live',
              startedAt: g.startedAt ?? Date.now(),
            }
          }),
        })),
      setElapsed: (gameId, seconds) =>
        set((s) => ({ games: mapGame(s.games, gameId, (g) => ({ ...g, elapsedSec: Math.min(MAX_ELAPSED_SEC, Math.max(0, seconds)) })) })),
      addEvent: (gameId, side, playerId, kind) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) =>
            g.status === 'final' || g.events.length >= MAX_GAME_EVENTS
              ? g
              : {
                  ...g,
                  status: 'live',
                  startedAt: g.startedAt ?? Date.now(),
                  events: [...g.events, { id: newId(), side, playerId, kind, atSec: Math.round(g.elapsedSec), createdAt: Date.now() }],
                },
          ),
        })),
      undoEvent: (gameId) => {
        const g = get().games.find((x) => x.id === gameId)
        const last = g?.events.at(-1) ?? null
        if (!g || !last || g.status === 'final') return null
        set((s) => ({ games: mapGame(s.games, gameId, (x) => ({ ...x, events: x.events.slice(0, -1) })) }))
        return last
      },
      setLineup: (gameId, draft) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) =>
            g.events.length || g.elapsedSec
              ? g
              : {
                  ...g,
                  home: { ...g.home, playerIds: [...draft.home] },
                  away: { ...g.away, playerIds: [...draft.away] },
                  onCourt: [...draft.starters],
                  lineupSet: true,
                },
          ),
        })),
      editLineup: (gameId) =>
        set((s) => ({ games: mapGame(s.games, gameId, (g) => (g.events.length || g.elapsedSec || g.status === 'final' ? g : { ...g, lineupSet: false })) })),
      substitute: (gameId, inId, outId) => {
        const g = get().games.find((x) => x.id === gameId)
        const onCourt = g && g.status !== 'final' ? substituteOnCourt(g, inId, outId) : null
        if (!onCourt) return false
        set((s) => ({ games: mapGame(s.games, gameId, (x) => ({ ...x, onCourt })) }))
        return true
      },
      toggleOnCourt: (gameId, playerId) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) => ({
            ...g,
            onCourt: g.onCourt.includes(playerId) ? g.onCourt.filter((x) => x !== playerId) : [...g.onCourt, playerId],
          })),
        })),
      // A result moves the brackets: the next knockout games appear on their own.
      finishGame: (gameId) => {
        const s = get()
        const game = s.games.find((g) => g.id === gameId)
        if (!game) return false
        if (isTied(game) && isKnockoutGame(s.leagues, gameId)) return false
        set((st) => {
          const games = mapGame(st.games, gameId, (g) => ({ ...g, status: 'final', endedAt: Date.now() }))
          return { games, leagues: syncLeagues(st.leagues, games) }
        })
        return true
      },
      reopenGame: (gameId) => {
        if (laterGameStarted(get().leagues, gameId)) return false
        set((s) => {
          const games = mapGame(s.games, gameId, (g) => ({ ...g, status: 'live', endedAt: null }))
          return { games, leagues: syncLeagues(s.leagues, games) }
        })
        return true
      },
      removeGame: (id) => {
        if (laterGameStarted(get().leagues, id)) return false
        set((s) => {
          const games = s.games.filter((g) => g.id !== id)
          const leagues = s.leagues.map((l) => ({ ...l, fixtures: l.fixtures.map((f) => (f.gameId === id ? { ...f, gameId: null } : f)) }))
          return { games, leagues: syncLeagues(leagues, games), nights: s.nights.map((n) => ({ ...n, gameIds: n.gameIds.filter((x) => x !== id) })) }
        })
        return true
      },

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      // Data from the server or a backup: bring brackets up to date with its results.
      replaceAll: (data) => set({ ...data, leagues: syncLeagues(data.leagues ?? [], data.games), settings: { ...DEFAULT_SETTINGS, ...data.settings } }),
      resetAll: () => set({ ...initial, settings: { ...DEFAULT_SETTINGS, introSeen: true } }),
    }),
    {
      name: 'hoops-night:data',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s): Data => ({
        version: 1,
        players: s.players,
        teams: s.teams,
        nights: s.nights,
        games: s.games,
        leagues: s.leagues,
        settings: s.settings,
      }),
      // Saves from before leagues existed have no leagues array; saves from before tournaments have legacy leagues.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Omit<Data, 'leagues'>> & { leagues?: LegacyLeague[] }
        const games = p.games ?? current.games
        return { ...current, ...p, leagues: syncLeagues((p.leagues ?? []).map(normalizeLeague), games) }
      },
    },
  ),
)

interface PhotoState {
  photos: Record<Id, string>
  setPhoto: (playerId: Id, dataUrl: string | null) => void
  replacePhotos: (photos: Record<Id, string>) => void
}

export const usePhotos = create<PhotoState>()(
  persist(
    (set) => ({
      photos: {},
      setPhoto: (playerId, dataUrl) =>
        set((s) => {
          const photos = { ...s.photos }
          if (dataUrl) photos[playerId] = dataUrl
          else delete photos[playerId]
          return { photos }
        }),
      replacePhotos: (photos) => set({ photos }),
    }),
    { name: 'hoops-night:photos', storage: createJSONStorage(() => safeStorage) },
  ),
)

export function exportAll(): AppData {
  const s = useData.getState()
  return {
    version: 1,
    players: s.players,
    teams: s.teams,
    nights: s.nights,
    games: s.games,
    leagues: s.leagues,
    settings: s.settings,
    photos: usePhotos.getState().photos,
  }
}
