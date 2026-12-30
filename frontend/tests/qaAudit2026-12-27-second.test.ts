import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clockStep } from '../src/domain/clock'
import { mergeData, type MergeBase } from '../src/domain/merge'
import { syncBaseOf } from '../src/domain/syncBase'
import type { AppData, Game } from '../src/models'
import { restoreSession, type GameRecorder, type MyTeam, type PlayerLink, type Role, type Workspace } from '../src/services/api'
import { buildDemoData } from '../src/services/demo'
import { deletePlayer, photoFingerprint, pull, pushNow, signIn, startSync, useAccount, useSyncBase } from '../src/store/useAccount'
import { ACCOUNT_KEY, DATA_KEY } from '../src/store/deviceStorage'
import { useData, usePhotos } from '../src/store/useData'
import { friendlyError } from '../src/utils/accountValidation'

// The second QA pass of 2026-12-27; each test keeps one of its findings from coming back.

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const asBase = (d: AppData): MergeBase => ({ data: syncBaseOf(d), photos: {}, photoFingerprint })
const basket = (id: string): Game['events'][number] => ({ id, side: 'home', playerId: null, kind: 'made2', atSec: 1, createdAt: 1 })
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const user = { id: 'me', fullName: 'עדן', email: null, username: 'eden' }

describe('the shot clock stops the game clock', () => {
  const game = { periods: 4 as const, durationSec: 4 * 600 }

  it('also when the phone slept and minutes arrive at once', () => {
    expect(clockStep(game, 100, 24, 180)).toBe(24)
    expect(clockStep(game, 100, 24, 1)).toBe(1)
    expect(clockStep(game, 100, 0, 5)).toBe(0)
  })

  it('without one, or in the last seconds of a period when it is off, only the end of the period counts', () => {
    expect(clockStep(game, 100, null, 180)).toBe(180)
    expect(clockStep(game, 100, null, 900)).toBe(500)
    expect(clockStep(game, 590, 24, 180)).toBe(10)
  })
})

describe('competitions', () => {
  beforeEach(() => {
    server = new FakeServer()
    stubBrowser()
  })
  const setup = () => {
    useData.getState().resetAll()
    const teamIds = ['א', 'ב', 'ג', 'ד', 'ה'].map((name) => useData.getState().upsertTeam({ name, color: '#fff', playerIds: [] } as never))
    const id = useData.getState().createLeague({ name: 'ליגה', kind: 'league', teamIds: teamIds.slice(0, 4), legs: 1, playoffSize: 0, groupCount: 0, advance: 1, gameMinutes: 10 } as never)
    const snapshot = (): AppData => clone({ ...buildDemoData(), players: [], nights: [], games: useData.getState().games, teams: useData.getState().teams, leagues: useData.getState().leagues })
    return { teamIds, id, snapshot }
  }

  it('two managers who changed its teams at once end up with one season, not two in one', () => {
    const { teamIds, id, snapshot } = setup()
    const agreed = snapshot()
    useData.getState().setLeagueTeams(id, teamIds.slice(0, 3))
    const local = snapshot()
    useData.getState().setLeagueTeams(id, teamIds)
    const remote = snapshot()
    const merged = mergeData(local, remote, {}, asBase(agreed)).leagues![0]!
    expect(merged.teamIds).toEqual(teamIds.slice(0, 3))
    expect(merged.fixtures).toHaveLength(3)
    // A season that already started is never replaced by a schedule nobody played.
    const played = clone(remote)
    played.leagues![0]!.fixtures[0]!.gameId = 'g'
    expect(mergeData(local, played, {}, asBase(agreed)).leagues![0]!.fixtures).toEqual(played.leagues![0]!.fixtures)
  })

  it('a team that still has games in one cannot be deleted', () => {
    const { teamIds, id } = setup()
    expect(useData.getState().removeTeam(teamIds[0]!)).toBe(false)
    expect(useData.getState().teams).toHaveLength(5)
    expect(useData.getState().removeTeam(teamIds[4]!)).toBe(true)
    useData.getState().removeLeague(id)
    expect(useData.getState().removeTeam(teamIds[0]!)).toBe(true)
  })
})

describe('the words of an error say what really happened', () => {
  it('for a taken name, an account, the last owner, a full link and someone who was removed', () => {
    expect(friendlyError(409, 'This username is already taken.')).toContain('תפוס')
    expect(friendlyError(409, 'Someone else changed this at the same time. Reload and try again.')).not.toContain('חשבון')
    expect(friendlyError(422, 'This link is full. Ask the organizer for a new one.')).toContain('מלא')
    expect(friendlyError(422, 'This link is invalid or has expired.')).toContain('לא תקף')
    expect(friendlyError(422, 'The organization needs at least one owner.')).toContain('מנהל ראשי')
    expect(friendlyError(403, 'A team manager removed you from this team. Ask them for an invitation to come back.')).toContain('הסיר')
  })
})

// ---- the sync itself, against a small in-memory server ----

class FakeServer {
  workspace: Workspace = { version: 1, data: clone(buildDemoData()), updatedAt: null } as unknown as Workspace
  role: Role = 'Owner'
  member = true
  sessionOver = false
  down = false
  /** Whose refresh cookie the browser holds, and whether the access token ran out. */
  cookieOf: typeof user | null = null
  tokenOver = false
  links: PlayerLink[] = []
  recorders: GameRecorder[] = []
  /** Refuses a save the way the API does for what this member may not change. */
  refuses: ((data: AppData) => boolean) | null = null
  puts = 0

  data = (): AppData => this.workspace.data as AppData
  mine = (): MyTeam[] => (this.member ? [{ id: 't', name: 't', slug: 't', role: this.role }] : [])
  save(data: AppData): void {
    this.workspace = { ...this.workspace, version: this.workspace.version + 1, data: clone(data) }
  }

  handle = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET'
    const [path = '', query = ''] = url.split('?')
    if (this.down) return reply(503)
    if (path.endsWith('/health')) return reply(200)
    if (this.sessionOver) return reply(401)
    if (path.endsWith('/auth/refresh')) {
      this.tokenOver = false
      return this.cookieOf ? reply(200, { accessToken: 'new', user: this.cookieOf }) : reply(401)
    }
    if (this.tokenOver) return reply(401)
    if (path.endsWith('/organizations/mine')) return reply(200, this.mine())
    if (!this.member) return reply(404)
    if (path.endsWith('/recorders')) return reply(200, this.recorders)
    const link = /player-links\/([^/]+)$/.exec(path)
    if (link && method === 'DELETE') {
      this.links = this.links.filter((l) => l.userId !== link[1])
      return new Response(null, { status: 204 })
    }
    if (path.endsWith('/player-links')) return reply(200, this.links)
    if (!path.endsWith('/workspace')) return reply(200)
    if (method === 'GET') return reply(200, query === `since=${this.workspace.version}` ? { ...this.workspace, data: null } : this.workspace)
    this.puts++
    const body = JSON.parse(init.body as string) as { baseVersion: number; data: AppData }
    if (body.baseVersion !== this.workspace.version) return reply(409)
    if (this.refuses?.(body.data)) return reply(403)
    this.save({ ...body.data, photos: {} })
    return reply(200, { version: this.workspace.version, data: null, updatedAt: null })
  }
}

let server: FakeServer
const memory = new Map<string, string>()
const listeners = new Map<string, (e: unknown) => void>()
const reload = vi.fn()

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await vi.advanceTimersByTimeAsync(0)
}

const stubBrowser = (): void => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
    removeItem: (k: string) => memory.delete(k),
  })
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    dispatchEvent: () => true,
    setInterval: () => 0,
    setTimeout,
    clearTimeout,
    location: { reload },
  })
  vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' })
  vi.stubGlobal('fetch', vi.fn(server.handle))
}

const freshDevice = (): void => {
  useSyncBase.setState({ teamId: null, data: null })
  useAccount.setState({
    user: null, status: 'unknown', teams: [], activeTeamId: null, version: 0, dirty: false, sync: 'idle',
    lastSyncedAt: null, pendingChoice: null, undecided: false, links: [], photoBase: {},
  }) // prettier-ignore
  useData.getState().resetAll()
  usePhotos.getState().replacePhotos({})
}

describe('sync with the server', () => {
  const rename = (name: string, at = 0) => useData.getState().upsertPlayer({ ...useData.getState().players[at]!, name })
  const live = (events: Game['events'] = [], elapsedSec = 5): Game => ({ ...clone(buildDemoData().games[0]!), id: 'live', status: 'live', endedAt: null, events, elapsedSec })

  /** Signs in the way the app does at start, from the refresh cookie. */
  const startAs = async (who: typeof user) => {
    expect((await restoreSession())?.id).toBe(who.id)
    await signIn(who)
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    server = new FakeServer()
    stubBrowser()
    freshDevice()
    server.sessionOver = true
    await startSync() // Subscribes to local changes, once for the whole file.
    server.sessionOver = false
    freshDevice()
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('what was recorded after the session ended by itself is saved after signing in again', async () => {
    server.save({ ...server.data(), games: [...server.data().games, live()] })
    await signIn(user)
    useAccount.setState({ user: null, status: 'anonymous' }) // the refresh token ran out
    useData.getState().addEvent('live', 'home', null, 'made2')
    // Meanwhile another phone saved something else.
    const other = clone(server.data())
    other.players[1]!.name = 'מטלפון אחר'
    server.save(other)

    await signIn(user)
    await vi.advanceTimersByTimeAsync(5000)
    expect(useData.getState().games.find((g) => g.id === 'live')!.events).toHaveLength(1)
    expect(server.data().games.find((g) => g.id === 'live')!.events).toHaveLength(1)
    expect(server.data().players[1]!.name).toBe('מטלפון אחר')
  })

  it('a phone whose recording was taken over does not put its old score back', async () => {
    server.save({ ...server.data(), games: [...server.data().games, live()] })
    await signIn(user)
    useData.getState().tick('live', 3) // its clock ran on for a moment
    const taken = clone(server.data())
    taken.games.find((g) => g.id === 'live')!.events.push(basket('new-recorder'))
    server.save(taken)
    server.recorders = [{ gameId: 'live', userId: 'other', displayName: 'דנה', heartbeatAt: '', active: true } as GameRecorder]
    rename('עריכה שלי')

    await pushNow()
    await settle()
    expect(server.data().games.find((g) => g.id === 'live')!.events.map((e) => e.id)).toEqual(['new-recorder'])
    expect(server.data().players[0]!.name).toBe('עריכה שלי')
  })

  it('a phone that recorded more of the game without a connection keeps it, also when someone else holds it now', async () => {
    server.save({ ...server.data(), games: [...server.data().games, live()] })
    await signIn(user)
    useData.getState().addEvent('live', 'home', null, 'made2')
    useData.getState().addEvent('live', 'home', null, 'made2')
    const taken = clone(server.data())
    taken.games.find((g) => g.id === 'live')!.elapsedSec = 9
    server.save(taken)
    server.recorders = [{ gameId: 'live', userId: 'other', displayName: 'דנה', heartbeatAt: '', active: true } as GameRecorder]
    await pushNow()
    await settle()
    expect(server.data().games.find((g) => g.id === 'live')!.events).toHaveLength(2)
  })

  it('a role that a manager lowered meanwhile does not block every save', async () => {
    await signIn(user)
    const before = server.data().players[0]!.name
    server.role = 'Player'
    server.refuses = (d) => d.players[0]!.name !== before
    rename('אסור לי כבר')
    useData.getState().createNight({ title: 'מפגש', date: '2026-12-28', location: '', attendeeIds: [] } as never)
    await pushNow()
    await settle()
    expect(useAccount.getState().teams[0]!.role).toBe('Player')
    expect(useAccount.getState().dirty).toBe(false)
    expect(server.data().players[0]!.name).toBe(before)
    expect(server.data().nights.some((n) => n.title === 'מפגש')).toBe(true)
  })

  it.each([
    ['saves', async () => void (rename('x'), await pushNow())],
    ['only looks for news', () => pull()],
  ])('someone removed from the team while the app is open lets go of it when the app %s', async (_, act) => {
    await signIn(user)
    server.member = false
    await act()
    await settle()
    expect(useAccount.getState()).toMatchObject({ activeTeamId: null, dirty: false, teams: [] })
    expect(useData.getState().players).toEqual([])
  })

  it("deleting a member's own player also unlinks the member, who could edit nobody otherwise", async () => {
    const id = server.data().players[0]!.id
    server.links = [{ userId: 'coach', displayName: 'מאמן', playerRef: id, approved: true }]
    await signIn(user)
    await settle()
    await deletePlayer(id)
    expect(server.links).toEqual([])
    expect(useAccount.getState().links).toEqual([])
    expect(useData.getState().players.some((p) => p.id === id)).toBe(false)
  })

  it('a session renewed as the same person goes on; as someone who signed in on another tab it never saves under their name', async () => {
    server.cookieOf = user
    await startAs(user)
    server.tokenOver = true
    rename('אותו אדם')
    await pushNow()
    expect(server.data().players[0]!.name).toBe('אותו אדם')

    server.cookieOf = { ...user, id: 'someone-else' }
    server.tokenOver = true
    rename('לא בשם של אחר')
    await pushNow()
    await pushNow()
    expect(server.data().players[0]!.name).toBe('אותו אדם')
    expect(useAccount.getState()).toMatchObject({ user: null, status: 'anonymous', dirty: true })
  })

  // ---- two tabs of one browser. The last of them stops this module from writing, so it stays last. ----

  it('without a team, a change made in another tab is taken in', async () => {
    useData.getState().upsertPlayer({ ...buildDemoData().players[0]!, id: undefined, name: 'מהלשונית הזאת' } as never)
    const stored = JSON.parse(memory.get(DATA_KEY)!) as { state: { players: { id: string; name: string }[] } }
    stored.state.players.push({ ...stored.state.players[0]!, id: 'p-other', name: 'מהלשונית השנייה' })
    memory.set(DATA_KEY, JSON.stringify(stored))
    listeners.get('storage')!({ key: DATA_KEY, newValue: memory.get(DATA_KEY) })
    await settle()
    useData.getState().createNight({ title: 'מפגש', date: '2026-12-28', location: '', attendeeIds: [] } as never)
    expect(memory.get(DATA_KEY)).toContain('מהלשונית השנייה')
    expect(memory.get(DATA_KEY)).toContain('מפגש')
  })

  it("another tab that opened another team: this one saves its own team, and never writes over the other one's data", async () => {
    await signIn(user)
    rename('נשמר לפני המעבר')
    // The other tab writes; the browser has not told this tab yet when it is touched again.
    const theirs = JSON.stringify({ state: { activeTeamId: 'B' } })
    memory.set(ACCOUNT_KEY, theirs)
    memory.set(DATA_KEY, 'the data of team B')
    server.down = true
    rename('עוד נגיעה')
    expect(memory.get(DATA_KEY)).toBe('the data of team B')
    listeners.get('storage')!({ key: ACCOUNT_KEY, newValue: theirs })
    await vi.advanceTimersByTimeAsync(20_000)
    // Without a connection the edit exists only in this tab: reloading now would lose it.
    expect(reload).not.toHaveBeenCalled()
    server.down = false
    await vi.advanceTimersByTimeAsync(20_000)
    expect(server.data().players[0]!.name).toBe('עוד נגיעה')
    expect(reload).toHaveBeenCalledOnce()
    expect(memory.get(ACCOUNT_KEY)).toBe(theirs)
    expect(memory.get(DATA_KEY)).toBe('the data of team B')
  })
})
