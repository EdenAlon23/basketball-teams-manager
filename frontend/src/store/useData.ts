import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type {
  AppData,
  Game,
  GameEvent,
  GameFormat,
  League,
  LeagueFixture,
  PlayoffSize,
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
} from '../models'
import { leagueStarted, nextPlayoffFixtures, roundRobin, type FixtureDraft } from '../domain/league'
import { newId } from '../utils/id'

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
const safeStorage: StateStorage = {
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
  targetScore: number | null
  legs: 1 | 2
  playoffSize: PlayoffSize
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
  startFixture: (leagueId: Id, fixtureId: Id) => Id | null
  addPlayoffFixtures: (leagueId: Id) => void
  removeLeague: (id: Id) => void
  tick: (gameId: Id, seconds: number) => void
  setElapsed: (gameId: Id, seconds: number) => void
  addEvent: (gameId: Id, side: Side, playerId: Id | null, kind: StatKind) => void
  undoEvent: (gameId: Id) => GameEvent | null
  toggleOnCourt: (gameId: Id, playerId: Id) => void
  finishGame: (gameId: Id) => void
  reopenGame: (gameId: Id) => void
  removeGame: (id: Id) => void
  updateSettings: (patch: Partial<Settings>) => void
  /** Accepts data from before leagues existed (no leagues array). */
  replaceAll: (data: Omit<Data, 'leagues'> & { leagues?: League[] | undefined }) => void
  resetAll: () => void
}

const initial: Data = { version: 1, players: [], teams: [], nights: [], games: [], leagues: [], settings: DEFAULT_SETTINGS }

const toFixtures = (drafts: FixtureDraft[]): LeagueFixture[] => drafts.map((d) => ({ ...d, id: newId(), gameId: null }))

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
          durationSec: Math.round((night?.gameMinutes ?? s.settings.defaultGameMinutes) * 60),
          targetScore: night ? night.targetScore : s.settings.defaultTargetScore,
          elapsedSec: 0,
          secondsPlayed: {},
          onCourt: [...home.playerIds, ...away.playerIds],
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
      createLeague: (input) => {
        const id = newId()
        const league: League = { ...input, id, fixtures: toFixtures(roundRobin(input.teamIds, input.legs)), createdAt: Date.now() }
        set((s) => ({ leagues: [...s.leagues, league] }))
        return id
      },
      // Teams can change until the first league game starts; the schedule is rebuilt for the new list.
      setLeagueTeams: (leagueId, teamIds) =>
        set((s) => ({
          leagues: s.leagues.map((l) => (l.id === leagueId && !leagueStarted(l) ? { ...l, teamIds, fixtures: toFixtures(roundRobin(teamIds, l.legs)) } : l)),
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
          durationSec: Math.round(league.gameMinutes * 60),
          targetScore: league.targetScore,
          elapsedSec: 0,
          secondsPlayed: {},
          onCourt: [...home.playerIds, ...away.playerIds],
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
      addPlayoffFixtures: (leagueId) =>
        set((s) => ({
          leagues: s.leagues.map((l) => (l.id === leagueId ? { ...l, fixtures: [...l.fixtures, ...toFixtures(nextPlayoffFixtures(l, s.games))] } : l)),
        })),
      // Removing a league keeps its games: they still count in players' stats.
      removeLeague: (id) => set((s) => ({ leagues: s.leagues.filter((l) => l.id !== id) })),
      tick: (gameId, seconds) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) => {
            if (g.status === 'final') return g
            const secondsPlayed = { ...g.secondsPlayed }
            for (const pid of g.onCourt) secondsPlayed[pid] = (secondsPlayed[pid] ?? 0) + seconds
            return {
              ...g,
              elapsedSec: g.elapsedSec + seconds,
              secondsPlayed,
              status: 'live',
              startedAt: g.startedAt ?? Date.now(),
            }
          }),
        })),
      setElapsed: (gameId, seconds) => set((s) => ({ games: mapGame(s.games, gameId, (g) => ({ ...g, elapsedSec: Math.max(0, seconds) })) })),
      addEvent: (gameId, side, playerId, kind) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) =>
            g.status === 'final'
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
      toggleOnCourt: (gameId, playerId) =>
        set((s) => ({
          games: mapGame(s.games, gameId, (g) => ({
            ...g,
            onCourt: g.onCourt.includes(playerId) ? g.onCourt.filter((x) => x !== playerId) : [...g.onCourt, playerId],
          })),
        })),
      finishGame: (gameId) => set((s) => ({ games: mapGame(s.games, gameId, (g) => ({ ...g, status: 'final', endedAt: Date.now() })) })),
      reopenGame: (gameId) => set((s) => ({ games: mapGame(s.games, gameId, (g) => ({ ...g, status: 'live', endedAt: null })) })),
      removeGame: (id) =>
        set((s) => ({
          games: s.games.filter((g) => g.id !== id),
          leagues: s.leagues.map((l) => ({ ...l, fixtures: l.fixtures.map((f) => (f.gameId === id ? { ...f, gameId: null } : f)) })),
          nights: s.nights.map((n) => ({ ...n, gameIds: n.gameIds.filter((x) => x !== id) })),
        })),

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      replaceAll: (data) => set({ ...data, leagues: data.leagues ?? [], settings: { ...DEFAULT_SETTINGS, ...data.settings } }),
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
      // Saves from before leagues existed have no leagues array.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Data>
        return { ...current, ...p, leagues: p.leagues ?? [] }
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
