import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { AppData, Game, GameEvent, GameStatus, Id, League } from '../models'
import { ApiError } from '../services/api'
import * as leagueApi from '../services/leagueApi'
import { newId } from '../utils/id'
import { LEAGUE_SYNC_KEY, setBracketsOnDevice, useData, type NewLeagueInput } from './useData'

// Where a team's leagues live. 'doc': inside the team's data, as before (device-only use, an older server, or a
// team whose data still holds leagues). 'server': in the server's tables. The server then schedules the games and
// works out tables and brackets, and each league game is sent as its state plus one row per event, so a resend
// never counts twice and a phone without signal sends what waited once it is back.
//
// The pages keep reading leagues and games from the device's store: in 'server' mode that store holds the
// server's competitions and a copy of each league game, and the team's data is saved without them.

export type LeagueMode = 'doc' | 'server'

/** What the server is known to hold for one league game, so only the difference is sent. */
export interface GameBase {
  started: boolean
  /** Event ids the server has. */
  events: Id[]
  /** A short mark of the game without its events, as last sent (see stateMark): not the game itself, so the
   * device's storage holds a few bytes per game. */
  state: string
  status: GameStatus
}

interface LeagueSyncState {
  /** The team the mode below belongs to; another team starts in 'doc' until the server answers. */
  teamId: string | null
  mode: LeagueMode
  bases: Record<Id, GameBase>
  /** For each finished league game on this phone, when the server's copy was finished (see AppFixtureDto.finishedAt). */
  finals?: Record<Id, number | null>
}

/**
 * The device's storage, where a full storage only means this phone sends a little more after a reload: a failed
 * write must not stop the server's leagues from reaching the screen.
 */
const forgivingStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name)
    } catch {
      return null
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value)
    } catch {
      try {
        localStorage.removeItem(name)
      } catch {
        /* nothing more to do: the marks stay in memory */
      }
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name)
    } catch {
      /* ignore */
    }
  },
}

export const useLeagueSync = create<LeagueSyncState>()(
  persist((): LeagueSyncState => ({ teamId: null, mode: 'doc', bases: {}, finals: {} }), {
    name: LEAGUE_SYNC_KEY,
    storage: createJSONStorage(() => forgivingStorage),
  }),
)

const sync = useLeagueSync

/** The active team's mode. */
export function leagueModeFor(teamId: string | null): LeagueMode {
  const s = sync.getState()
  return teamId !== null && s.teamId === teamId ? s.mode : 'doc'
}

// ---- pure parts (tested) ----

/** Every game that belongs to a league fixture. */
export function leagueGameIds(leagues: readonly League[]): Set<Id> {
  const ids = new Set<Id>()
  for (const l of leagues) for (const f of l.fixtures) if (f.gameId) ids.add(f.gameId)
  return ids
}

/** The game without its events, in a fixed key order, to tell whether it changed since it was sent. */
export function stateKey(game: Game): string {
  const { events: _events, ...rest } = game
  const ordered = Object.fromEntries(Object.entries(rest).sort(([a], [b]) => a.localeCompare(b)))
  return JSON.stringify(ordered)
}

/** A 53-bit mark of a string (cyrb53), to tell whether a game changed without keeping a copy of it. */
export function fingerprint(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}.${text.length.toString(36)}`
}

/** The mark of the game without its events that a base keeps. */
export const stateMark = (game: Game): string => fingerprint(stateKey(game))

export function baseOf(game: Game): GameBase {
  return { started: true, events: game.events.map((e) => e.id), state: stateMark(game), status: game.status }
}

export type GameOp =
  | { kind: 'start' }
  | { kind: 'reopen' }
  | { kind: 'state' }
  | { kind: 'add'; events: GameEvent[] }
  | { kind: 'remove'; eventId: Id }
  | { kind: 'finish' }

/** Most events in one request (the server takes up to 500). */
export const EVENTS_PER_REQUEST = 200

/**
 * What to send so the server holds this phone's game: start the fixture, open it again if the phone did, the state,
 * new events, undone events, and the end of the game, in that order. Nothing when the two already match.
 */
export function planPush(game: Game, base: GameBase | undefined): GameOp[] {
  const ops: GameOp[] = []
  if (!base?.started) ops.push({ kind: 'start' })
  const serverFinal = base?.status === 'final'
  // A game the server has as final needs nothing more, unless this phone reopened, corrected and finished it again
  // (offline, say): then it is reopened, brought up to date and finished again.
  if (serverFinal && game.status === 'final' && sameAsBase(game, base)) return ops
  if (serverFinal) ops.push({ kind: 'reopen' })
  if (stateMark(game) !== base?.state) ops.push({ kind: 'state' })
  const known = new Set(base?.events ?? [])
  const added = game.events.filter((e) => !known.has(e.id))
  for (let i = 0; i < added.length; i += EVENTS_PER_REQUEST) ops.push({ kind: 'add', events: added.slice(i, i + EVENTS_PER_REQUEST) })
  const local = new Set(game.events.map((e) => e.id))
  for (const id of base?.events ?? []) if (!local.has(id)) ops.push({ kind: 'remove', eventId: id })
  if (game.status === 'final') ops.push({ kind: 'finish' })
  return ops
}

function sameAsBase(game: Game, base: GameBase): boolean {
  if (stateMark(game) !== base.state || game.events.length !== base.events.length) return false
  const known = new Set(base.events)
  return game.events.every((e) => known.has(e.id))
}

export const hasPending = (game: Game, base: GameBase | undefined): boolean => planPush(game, base).length > 0

/**
 * Whether the server's copy of a league game should be loaded again: it is in play, this phone lacks it or has it
 * in another state, or it was finished again since this phone loaded it (reopened and corrected on another phone).
 * Older servers send no finish time; then a finished game is loaded once.
 */
export function needsServerCopy(
  fixture: Pick<leagueApi.AppFixtureDto, 'status' | 'finishedAt'>,
  local: Game | undefined,
  knownFinish: number | null | undefined,
): boolean {
  if (!local || fixture.status === 'live' || local.status !== fixture.status) return true
  return fixture.status === 'final' && knownFinish !== (fixture.finishedAt ?? null)
}

/** The team's data as saved while its leagues are on the server: without them and without their games. */
export function withoutLeagues<T extends Pick<AppData, 'games'> & { leagues?: League[] | undefined }>(data: T, leagues: readonly League[]): T {
  const ids = leagueGameIds(leagues)
  const { leagues: _leagues, ...rest } = data
  return { ...rest, games: data.games.filter((g) => !ids.has(g.id)) } as T
}

/**
 * The parts of the device's data that are saved in the team's data. A league game's clock ticking every second
 * does not change them, so it does not make the team's data save again.
 */
export function savedParts(s: Pick<AppData, 'players' | 'teams' | 'nights' | 'games' | 'settings'> & { leagues: League[] }, mode: LeagueMode): unknown[] {
  if (mode === 'doc') return [s.players, s.teams, s.nights, s.games, s.leagues, s.settings]
  const ids = leagueGameIds(s.leagues)
  return [s.players, s.teams, s.nights, s.settings, ...s.games.filter((g) => !ids.has(g.id))]
}

export const sameParts = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Puts the server's competitions and games into the device's data. A game this phone still has to send is kept
 * as it is on the phone: it is newer than the server's copy.
 */
export function mergeServer(
  games: readonly Game[],
  bases: Record<Id, GameBase>,
  serverLeagues: readonly League[],
  serverGames: ReadonlyMap<Id, Game>,
  oldLeagues: readonly League[],
): { leagues: League[]; games: Game[]; bases: Record<Id, GameBase> } {
  // A fixture this phone started that the server has not heard of yet keeps this phone's game.
  const startedHere = new Map<Id, Id>()
  for (const l of oldLeagues)
    for (const f of l.fixtures) if (f.gameId && !bases[f.gameId]?.started && games.some((g) => g.id === f.gameId)) startedHere.set(f.id, f.gameId)
  const leagues = serverLeagues.map((l) => ({
    ...l,
    fixtures: l.fixtures.map((f) => (f.gameId === null && startedHere.has(f.id) ? { ...f, gameId: startedHere.get(f.id) ?? null } : f)),
  }))
  const nextBases = { ...bases }
  const wanted = leagueGameIds(leagues)
  const out: Game[] = []
  const seen = new Set<Id>()
  for (const g of games) {
    seen.add(g.id)
    const fromServer = serverGames.get(g.id)
    if (fromServer && !hasPending(g, bases[g.id])) {
      out.push(fromServer)
      nextBases[g.id] = baseOf(fromServer)
    } else out.push(g)
  }
  for (const [id, g] of serverGames) {
    if (seen.has(id) || !wanted.has(id)) continue
    out.push(g)
    nextBases[id] = baseOf(g)
  }
  // A game whose fixture is gone from the server (the league was deleted, or the game was taken off it on another
  // phone) stays on this phone as an ordinary game, so its players' stats keep it, unless it was never sent.
  const before = leagueGameIds(oldLeagues)
  const kept = out.filter((g) => wanted.has(g.id) || !before.has(g.id) || bases[g.id]?.started === true)
  for (const id of Object.keys(nextBases)) if (!wanted.has(id)) delete nextBases[id]
  return { leagues, games: kept, bases: nextBases }
}

// ---- the active team ----

interface Session {
  teamId: string
}

let session: () => Session | null = () => null
let applyingServer = false
/**
 * Goes up whenever the device drops its leagues (sign-out, a deleted account, a team that is gone); together with
 * the open team it tells whether an answer still belongs on screen. An answer to a request
 * made before that belongs to a team the device no longer shows, so it is dropped instead of put on screen (and
 * then saved into the next team's data).
 */
let generation = 0

/**
 * Goes up each time this phone puts a league change of its own on screen (a league made, changed or deleted, a
 * game taken off). A refresh whose list was read before that would put the old list back and drop the change.
 */
let localChanges = 0

const isCurrent = (teamId: string, gen: number): boolean => gen === generation && session()?.teamId === teamId

/** Set once by the account store: which team is open and signed in (null without an account). */
export function connectLeagueSync(getSession: () => Session | null): void {
  session = getSession
  // The phone works out knockout games itself only for leagues kept in the team's data. Read from the saved mode
  // each time, so after a reload a team whose leagues are on the server never makes fixtures the server doesn't know.
  setBracketsOnDevice(() => currentMode() === 'doc')
}

/** True while the server's leagues are being put on the device (that is not a change of this phone's). */
export const isApplyingServer = (): boolean => applyingServer

function setMode(teamId: string, mode: LeagueMode): void {
  if (sync.getState().teamId !== teamId) sync.setState({ teamId, mode, bases: {}, finals: {} })
  else sync.setState({ mode })
}

/** Signing out or a deleted account: the next team starts in 'doc' until its server answers. */
export function resetLeagueSync(): void {
  generation++
  clearTimeout(pushTimer)
  pushTimer = undefined
  triedAt.clear()
  sync.setState({ teamId: null, mode: 'doc', bases: {}, finals: {} })
}

/** The mode of the team the device has open right now. */
export function currentMode(): LeagueMode {
  return leagueModeFor(session()?.teamId ?? null)
}

/** Called when the device's data is replaced from the server or a choice: leagues stay as the mode says. */
export function keepServerLeagues(data: AppData): AppData {
  const s = session()
  if (!s || leagueModeFor(s.teamId) !== 'server') return data
  const local = useData.getState()
  const known = new Set(local.leagues.map((l) => l.id))
  if ((data.leagues ?? []).some((l) => !known.has(l.id))) {
    // Someone saved leagues inside the team's data (an older app): show them, and keep them there until the server
    // moves them over, rather than lose them on the next save.
    setMode(s.teamId, 'doc')
    return data
  }
  const ids = leagueGameIds(local.leagues)
  return { ...data, leagues: local.leagues, games: [...data.games.filter((g) => !ids.has(g.id)), ...local.games.filter((g) => ids.has(g.id))] }
}

/**
 * Puts the server's leagues on the device. byThisPhone: the change is this phone's own (it deleted a league), so
 * the team's data saves as usual: the deleted league's games now belong in it.
 */
function applyServer(leagues: League[], serverGames: ReadonlyMap<Id, Game>, byThisPhone = false): void {
  const state = useData.getState()
  const merged = mergeServer(state.games, sync.getState().bases, leagues, serverGames, state.leagues)
  applyingServer = !byThisPhone
  try {
    sync.setState({ bases: merged.bases })
    useData.setState({ leagues: merged.leagues, games: merged.games })
  } finally {
    applyingServer = false
  }
}

function applyOne(dto: leagueApi.AppLeagueDto, teamId: string, gen: number): void {
  if (!isCurrent(teamId, gen)) return
  localChanges++
  const league = leagueApi.toLeague(dto)
  const leagues = useData.getState().leagues
  applyServer(leagues.some((l) => l.id === league.id) ? leagues.map((l) => (l.id === league.id ? league : l)) : [...leagues, league], new Map())
}

// One refresh at a time: a call while one runs asks it for one more pass instead of starting a second in parallel.
let refreshing: Promise<void> | null = null
let refreshAgain = false

/**
 * Works out where the open team's leagues live and brings the device up to date. The server becomes the place for
 * them once the team's data holds no league the server does not know (a new team, or one whose leagues it moved).
 */
export function refreshLeagues(): Promise<void> {
  if (refreshing) {
    refreshAgain = true
    return refreshing
  }
  refreshing = (async () => {
    do {
      refreshAgain = false
      await refreshOnce()
    } while (refreshAgain)
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

async function refreshOnce(): Promise<void> {
  const s = session()
  if (!s) return
  const { teamId } = s
  const gen = generation
  const changes = localChanges
  let dtos: leagueApi.AppLeagueDto[]
  try {
    await pushGames()
    dtos = await leagueApi.listLeagues(teamId)
  } catch (e) {
    if (e instanceof ApiError && leagueApi.isMissingApi(e.status) && isCurrent(teamId, gen)) setMode(teamId, 'doc')
    return
  }
  if (!isCurrent(teamId, gen)) return
  const leagues = dtos.map(leagueApi.toLeague)
  if (leagueModeFor(teamId) === 'doc') {
    const known = new Set(leagues.map((l) => l.id))
    if (!useData.getState().leagues.every((l) => known.has(l.id))) return
    setMode(teamId, 'server')
  }
  const { games, finals } = await loadGames(teamId, dtos)
  // The device may have left the team while the games loaded.
  if (!isCurrent(teamId, gen)) return
  // This phone changed a league since the list was read: the list is older than the screen, so read it again.
  // The games it loaded are dropped too, so they are not marked as loaded or as tried: the next read fetches them.
  if (localChanges !== changes) {
    for (const id of games.keys()) triedAt.delete(id)
    refreshAgain = true
    return
  }
  if (Object.keys(finals).length > 0) sync.setState((st) => ({ finals: { ...st.finals, ...finals } }))
  applyServer(leagues, games)
}

/**
 * How many games one refresh reads at most, however many fixtures are in play: the refresh runs every 30 seconds
 * on every member's phone, and the API allows each address a bounded number of requests a minute.
 */
export const MAX_GAME_READS_PER_REFRESH = 4
/** A game this phone tried to read less than this long ago waits for a later refresh. */
export const READ_GAP_MS = 60_000
/** When this phone last tried to read each game (it resets with the page, which is fine: it only spaces reads). */
const triedAt = new Map<Id, number>()

/**
 * The server's copy of the league games this phone should refresh, at most MAX_GAME_READS_PER_REFRESH of them:
 * the longest untried first (a game never tried comes first, one it lacks or has in another state before one in
 * play), and none tried in the last READ_GAP_MS. Every attempt counts, also one that finds no recording or
 * fails, so a few fixtures that never load cannot take every refresh's reads from the rest. A "too many
 * requests" answer ends the reading until the next refresh. finals: the finish time of each final game read, for
 * the caller to record once it puts the games on the device (recording it earlier would make a dropped read look
 * loaded).
 */
async function loadGames(teamId: string, dtos: leagueApi.AppLeagueDto[]): Promise<{ games: Map<Id, Game>; finals: Record<Id, number | null> }> {
  const { games } = useData.getState()
  const { bases, finals = {} } = sync.getState()
  const now = Date.now()
  const due: { league: leagueApi.AppLeagueDto; f: leagueApi.AppFixtureDto; at: number; changed: boolean }[] = []
  for (const league of dtos) {
    for (const f of league.fixtures) {
      if (!f.gameId || f.status === 'scheduled') continue
      const local = games.find((g) => g.id === f.gameId)
      if (local && hasPending(local, bases[local.id])) continue
      if (!needsServerCopy(f, local, finals[f.gameId])) continue
      const at = triedAt.get(f.gameId) ?? 0
      if (now - at < READ_GAP_MS) continue
      due.push({ league, f, at, changed: !(local && f.status === 'live' && local.status === 'live') })
    }
  }
  due.sort((a, b) => a.at - b.at || Number(b.changed) - Number(a.changed))
  const out = new Map<Id, Game>()
  const loaded: Record<Id, number | null> = {}
  for (const { league, f } of due.slice(0, MAX_GAME_READS_PER_REFRESH)) {
    const gameId = f.gameId as Id
    triedAt.set(gameId, now)
    try {
      const game = leagueApi.toGame(await leagueApi.getGame(teamId, league.id, f.id))
      if (game) out.set(game.id, game)
      if (f.status === 'final') loaded[gameId] = f.finishedAt ?? null
    } catch (e) {
      // Over the API's limit: stop here, so this phone does not spend more of it; the next refresh goes on.
      if (e instanceof ApiError && e.status === 429) break
      /* this one stays as it is; the next refresh tries again */
    }
  }
  return { games: out, finals: loaded }
}

/**
 * Reads one league game now, for a screen that opens it: a refresh reads only a few games at a time, so on a phone
 * that just joined, the game asked for may not have come yet. Resolves to whether the game is on the device.
 */
export async function loadLeagueGame(gameId: Id): Promise<boolean> {
  if (useData.getState().games.some((g) => g.id === gameId)) return true
  const s = session()
  if (!s || leagueModeFor(s.teamId) !== 'server') return false
  const league = useData.getState().leagues.find((l) => l.fixtures.some((f) => f.gameId === gameId))
  const fixture = league?.fixtures.find((f) => f.gameId === gameId)
  if (!league || !fixture) return false
  const { teamId } = s
  const gen = generation
  triedAt.set(gameId, Date.now())
  let game: Game | null
  try {
    game = leagueApi.toGame(await leagueApi.getGame(teamId, league.id, fixture.id))
  } catch {
    return false
  }
  if (!game || !isCurrent(teamId, gen)) return false
  if (useData.getState().games.some((g) => g.id === gameId)) return true
  applyServer(useData.getState().leagues, new Map([[game.id, game]]))
  return useData.getState().games.some((g) => g.id === gameId)
}

/** This phone finished a game itself: the server's finish time is the one it has. */
function rememberFinish(dto: leagueApi.AppLeagueDto, fixtureId: Id): void {
  const f = dto.fixtures.find((x) => x.id === fixtureId)
  if (f?.gameId && f.status === 'final') {
    const gameId = f.gameId
    sync.setState((st) => ({ finals: { ...st.finals, [gameId]: f.finishedAt ?? null } }))
  }
}

// ---- sending league games ----

let pushing: Promise<boolean> | null = null
let pushTimer: number | undefined
const PUSH_DELAY_MS = 1200

/**
 * Sends the league games a moment after a change. A timer already waiting is kept, not restarted: the running clock
 * changes the game every second, and restarting would hold a basket back until the clock stops.
 */
export function scheduleGamePush(): void {
  if (currentMode() !== 'server' || pushTimer !== undefined) return
  pushTimer = window.setTimeout(() => {
    pushTimer = undefined
    void pushGames()
  }, PUSH_DELAY_MS)
}

/**
 * Sends what each league game on this phone has that the server does not. Safe to call again at any time.
 * Resolves to false when the phone was offline, so something of this phone's may still be waiting.
 */
export function pushGames(): Promise<boolean> {
  pushing ??= doPushGames().finally(() => {
    pushing = null
  })
  return pushing
}

async function doPushGames(): Promise<boolean> {
  const s = session()
  if (!s || leagueModeFor(s.teamId) !== 'server') return true
  const gen = generation
  const { leagues, games } = useData.getState()
  for (const league of leagues) {
    for (const fixture of league.fixtures) {
      const game = fixture.gameId ? games.find((g) => g.id === fixture.gameId) : undefined
      if (!game) continue
      if (!isCurrent(s.teamId, gen)) return true
      const ok = await pushGame(s.teamId, gen, league.id, fixture.id, game.id)
      if (!ok) return false
    }
  }
  return true
}

/**
 * Before this phone leaves the team (sign-out, another team): league games live only on this phone until they
 * are sent, and are not part of the team's data, so send them first. False when the phone is offline and a league
 * game still has something to send; leaving now would lose it.
 */
export async function sendLeagueGamesBeforeLeaving(): Promise<boolean> {
  if (await pushGames()) return true
  const { games } = useData.getState()
  const { bases } = sync.getState()
  const ids = leagueGameIds(useData.getState().leagues)
  return !games.some((g) => ids.has(g.id) && hasPending(g, bases[g.id]))
}

function setBase(gameId: Id, patch: Partial<GameBase>): void {
  sync.setState((st) => {
    const prev = st.bases[gameId] ?? { started: false, events: [], state: '', status: 'ready' as GameStatus }
    return { bases: { ...st.bases, [gameId]: { ...prev, ...patch } } }
  })
}

/** Returns false when the phone is offline (stop and try everything again later). */
async function pushGame(teamId: string, gen: number, leagueId: Id, fixtureId: Id, gameId: Id): Promise<boolean> {
  const current = () => useData.getState().games.find((g) => g.id === gameId)
  const game = current()
  if (!game) return true
  for (const op of planPush(game, sync.getState().bases[gameId])) {
    // A step answered after the device left the team must not mark the next team's games as sent.
    if (!isCurrent(teamId, gen)) return true
    try {
      switch (op.kind) {
        case 'start':
          await leagueApi.startFixture(teamId, leagueId, fixtureId, gameId)
          if (!isCurrent(teamId, gen)) return true
          setBase(gameId, { started: true })
          break
        case 'reopen':
          await leagueApi.reopenFixture(teamId, leagueId, fixtureId)
          if (!isCurrent(teamId, gen)) return true
          setBase(gameId, { status: 'live' })
          break
        case 'state':
          await leagueApi.saveGameState(teamId, leagueId, fixtureId, game)
          if (!isCurrent(teamId, gen)) return true
          // The fixture turns final only with 'finish' below.
          setBase(gameId, game.status === 'final' ? { state: stateMark(game) } : { state: stateMark(game), status: game.status })
          break
        case 'add': {
          await leagueApi.addGameEvents(teamId, leagueId, fixtureId, op.events)
          if (!isCurrent(teamId, gen)) return true
          const known = sync.getState().bases[gameId]?.events ?? []
          setBase(gameId, { events: [...known, ...op.events.map((e) => e.id).filter((id) => !known.includes(id))] })
          break
        }
        case 'remove':
          await leagueApi.removeGameEvent(teamId, leagueId, fixtureId, op.eventId)
          if (!isCurrent(teamId, gen)) return true
          setBase(gameId, { events: (sync.getState().bases[gameId]?.events ?? []).filter((id) => id !== op.eventId) })
          break
        case 'finish': {
          const dto = await leagueApi.finishGame(teamId, leagueId, fixtureId)
          if (!isCurrent(teamId, gen)) return true
          setBase(gameId, { status: 'final' })
          rememberFinish(dto, fixtureId)
          applyOne(dto, teamId, gen)
          break
        }
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) return false
      if (op.kind === 'start' && e instanceof ApiError && (e.status === 409 || e.status === 422) && isCurrent(teamId, gen)) dropUnstartedGame(gameId)
      // Anything else (someone else records this game, it was deleted, the server refused a step): leave this game
      // for now. The next refresh shows the server's copy once nothing of this phone's is waiting for it.
      return true
    }
  }
  return true
}

/** Another phone started this fixture first: this phone's empty copy goes, and the refresh shows theirs. */
function dropUnstartedGame(gameId: Id): void {
  const game = useData.getState().games.find((g) => g.id === gameId)
  if (!game || game.events.length > 0) return
  applyingServer = true
  try {
    useData.setState((st) => ({
      games: st.games.filter((g) => g.id !== gameId),
      leagues: st.leagues.map((l) => ({ ...l, fixtures: l.fixtures.map((f) => (f.gameId === gameId ? { ...f, gameId: null } : f)) })),
    }))
  } finally {
    applyingServer = false
  }
  void refreshLeagues()
}

// ---- actions for the pages (league managers; they need a connection in 'server' mode) ----

function activeServerTeam(): string | null {
  const s = session()
  return s && leagueModeFor(s.teamId) === 'server' ? s.teamId : null
}

/** Sends one change of a league manager's and puts the answer on screen if the device still shows that team. */
async function change(teamId: string, request: Promise<leagueApi.AppLeagueDto>): Promise<leagueApi.AppLeagueDto> {
  const gen = generation
  const dto = await online(request)
  applyOne(dto, teamId, gen)
  return dto
}

export const NEEDS_CONNECTION = 'ליגות נשמרות בשרת: צריך חיבור לאינטרנט כדי לשנות אותן.'

function online<T>(p: Promise<T>): Promise<T> {
  return p.catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 0) throw new ApiError(0, NEEDS_CONNECTION)
    throw e
  })
}

export async function createLeague(input: NewLeagueInput): Promise<Id> {
  const teamId = activeServerTeam()
  if (!teamId) return useData.getState().createLeague(input)
  return (await change(teamId, leagueApi.createLeague(teamId, { ...input, id: newId() }))).id
}

export async function setLeagueTeams(leagueId: Id, teamIds: Id[]): Promise<void> {
  const teamId = activeServerTeam()
  if (!teamId) return useData.getState().setLeagueTeams(leagueId, teamIds)
  await change(teamId, leagueApi.setLeagueTeams(teamId, leagueId, teamIds))
}

export async function updateLeagueSettings(leagueId: Id, patch: leagueApi.UpdateLeagueBody): Promise<void> {
  const teamId = activeServerTeam()
  if (!teamId) return useData.getState().updateLeagueSettings(leagueId, patch)
  await change(teamId, leagueApi.updateLeague(teamId, leagueId, patch))
}

/** Removing a league keeps its games: they still count in players' stats (they move into the team's data). */
export async function removeLeague(leagueId: Id): Promise<void> {
  const teamId = activeServerTeam()
  if (!teamId) return useData.getState().removeLeague(leagueId)
  const gen = generation
  await pushGames()
  await online(leagueApi.deleteLeague(teamId, leagueId))
  if (!isCurrent(teamId, gen)) return
  localChanges++
  applyServer(
    useData.getState().leagues.filter((l) => l.id !== leagueId),
    new Map(),
    true,
  )
}

/** Starts a fixture on this phone at once (offline too); the server hears of it with the game's first save. */
export function startFixture(leagueId: Id, fixtureId: Id): Id | null {
  const id = useData.getState().startFixture(leagueId, fixtureId)
  scheduleGamePush()
  return id
}

/**
 * Deletes a league game. On the server first in 'server' mode: a later game may already depend on it, and then
 * the game stays. Returns false when it is refused.
 */
export async function removeGame(gameId: Id): Promise<boolean> {
  const teamId = activeServerTeam()
  const data = useData.getState()
  const league = data.leagues.find((l) => l.fixtures.some((f) => f.gameId === gameId))
  const fixture = league?.fixtures.find((f) => f.gameId === gameId)
  if (!teamId || !league || !fixture || !sync.getState().bases[gameId]?.started) return data.removeGame(gameId)
  try {
    const gen = generation
    const dto = await online(leagueApi.unlinkGame(teamId, league.id, fixture.id))
    if (!isCurrent(teamId, gen)) return true
    applyingServer = true
    try {
      useData.setState((st) => ({ games: st.games.filter((g) => g.id !== gameId) }))
    } finally {
      applyingServer = false
    }
    applyOne(dto, teamId, gen)
    return true
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) return false
    throw e
  }
}
