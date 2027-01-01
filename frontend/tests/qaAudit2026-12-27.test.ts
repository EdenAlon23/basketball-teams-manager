import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeData, type MergeBase, type MergeRules } from '../src/domain/merge'
import { fingerprint, syncBaseOf } from '../src/domain/syncBase'
import type { AppData, Game } from '../src/models'
import { parseAppData } from '../src/services/backup'
import { buildDemoData } from '../src/services/demo'
import type { MyTeam, Workspace } from '../src/services/api'
import {
  createAndOpenTeam,
  joinWithLink,
  openJoinedTeam,
  photoFingerprint,
  pull,
  pushNow,
  resolveChoice,
  signIn,
  startSync,
  switchTeam,
  useAccount,
  useSyncBase,
} from '../src/store/useAccount'
import { exportAll, useData, usePhotos } from '../src/store/useData'
import { isBadLink, isTemporary, retryDelay } from '../src/utils/retry'
import { exportFileName } from '../src/utils/privacy'

// The QA audit of 2026-12-27; each test keeps one of its findings from coming back.

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const asBase = (d: AppData): MergeBase => ({
  data: syncBaseOf(d),
  photos: Object.fromEntries(Object.entries(d.photos).map(([id, url]) => [id, photoFingerprint(url)])),
  photoFingerprint,
})
const basket = (id: string): Game['events'][number] => ({ id, side: 'home', playerId: null, kind: 'made2', atSec: 1, createdAt: 1 })
const photo = (x: string) => `data:image/jpeg;base64,${x}`

describe('two phones of one team save different things', () => {
  const agreed = buildDemoData()
  const [g1, g2] = agreed.games
  const score = (d: AppData, id: string, eventId: string) => d.games.find((g) => g.id === id)!.events.push(basket(eventId))

  it('a phone that recorded game 2 does not undo what another phone recorded in game 1', () => {
    const remote = clone(agreed)
    score(remote, g1!.id, 'from-phone-1')
    const local = clone(agreed)
    score(local, g2!.id, 'from-phone-2')
    const merged = mergeData(local, remote, {}, asBase(agreed))
    expect(merged.games.find((g) => g.id === g1!.id)!.events.at(-1)?.id).toBe('from-phone-1')
    expect(merged.games.find((g) => g.id === g2!.id)!.events.at(-1)?.id).toBe('from-phone-2')
  })

  it('an old copy does not undo an edit of a player, the settings or a photo', () => {
    const start = { ...clone(agreed), photos: { [agreed.players[0]!.id]: photo('old') } }
    const remote = clone(start)
    remote.players[0]!.name = 'שם חדש'
    remote.settings.foulLimit = 6
    remote.photos = { [agreed.players[0]!.id]: photo('new') }
    const local = clone(start)
    score(local, g2!.id, 'mine')
    const merged = mergeData(local, remote, {}, asBase(start))
    expect(merged.players[0]!.name).toBe('שם חדש')
    expect(merged.settings.foulLimit).toBe(6)
    expect(merged.photos).toEqual(remote.photos)
  })

  it('what one phone deleted stays deleted, on either side', () => {
    const start = { ...clone(agreed), photos: { a: photo('a'), b: photo('b') } }
    const remote = clone(start)
    remote.games = remote.games.filter((g) => g.id !== g1!.id)
    remote.nights.forEach((n) => (n.gameIds = n.gameIds.filter((id) => id !== g1!.id)))
    delete remote.photos['a']
    const local = clone(start)
    const goner = local.players[0]!.id
    local.players = local.players.slice(1)
    local.teams.forEach((t) => (t.playerIds = t.playerIds.filter((id) => id !== goner)))
    delete local.photos['b']
    const merged = mergeData(local, remote, {}, asBase(start))
    expect(merged.games.some((g) => g.id === g1!.id)).toBe(false)
    expect(merged.nights.flatMap((n) => n.gameIds)).not.toContain(g1!.id)
    expect(merged.players.some((p) => p.id === goner)).toBe(false)
    expect(merged.teams.flatMap((t) => t.playerIds)).not.toContain(goner)
    expect(merged.photos).toEqual({})
  })

  it('a record edited on one phone survives being deleted on the other', () => {
    const remote = clone(agreed)
    remote.games = remote.games.filter((g) => g.id !== g1!.id)
    const local = clone(agreed)
    score(local, g1!.id, 'still-playing')
    expect(mergeData(local, remote, {}, asBase(agreed)).games.some((g) => g.id === g1!.id)).toBe(true)
  })

  it('a player this member may not delete comes back instead of blocking every save', () => {
    const local = clone(agreed)
    const id = local.players[0]!.id
    local.players = local.players.slice(1)
    const rules: MergeRules = { canRemovePlayer: (p) => p !== id }
    expect(mergeData(local, clone(agreed), rules, asBase(agreed)).players.some((p) => p.id === id)).toBe(true)
  })

  it('the fingerprint ignores the order of keys, which the database changes', () => {
    expect(fingerprint({ a: 1, b: { c: [1, 2], d: undefined } })).toBe(fingerprint({ b: { c: [1, 2] }, a: 1 }))
    expect(fingerprint({ a: [1, 2] })).not.toBe(fingerprint({ a: [2, 1] }))
  })
})

// ---- the sync itself, against a small in-memory server ----

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const user = { id: 'u', fullName: 'עדן', email: null, username: 'eden' }
const teamOf = (id: string): MyTeam => ({ id, name: id, slug: id, role: 'Owner' })

class FakeServer {
  teams = new Map<string, Workspace>()
  mine: string[] = []
  down = false
  puts = 0
  /** Runs before a request is answered: the moment something happens "while it is on its way". */
  during: ((method: string, path: string) => void | Promise<void>) | null = null

  add(id: string, data: AppData | null, version = data ? 1 : 0): void {
    this.mine.push(id)
    this.teams.set(id, { version, data: data && clone(data), updatedAt: null } as unknown as Workspace)
  }

  data = (id: string): AppData => this.teams.get(id)!.data as AppData

  handle = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET'
    const [path = '', query = ''] = url.split('?')
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {}
    const hook = this.during
    this.during = null
    if (hook) await hook(method, path)
    if (this.down) return reply(503)
    if (path.endsWith('/organizations/mine')) return reply(200, this.mine.map(teamOf))
    if (path.endsWith('/player-links')) return reply(200, [])
    // The leagues the server keeps (none here): the app reads them after opening a team.
    if (path.endsWith('/leagues') && method === 'GET') return reply(200, [])
    if (path.endsWith('/organizations') && method === 'POST') {
      this.add('created', null)
      return reply(200, { id: 'created', name: 'created', slug: 'created', myRole: 'Owner' })
    }
    if (path.endsWith('/invitations/accept')) return reply(200, teamOf(this.mine.at(-1)!))
    const at = /organizations\/([^/]+)\/workspace$/.exec(path)
    if (!at) return reply(200)
    const ws = this.teams.get(at[1]!)!
    if (method === 'GET') return reply(200, query === `since=${ws.version}` ? { ...ws, data: null } : ws)
    this.puts++
    if (body['baseVersion'] !== ws.version) return reply(409)
    if (!parseAppData({ photos: {}, ...(body['data'] as object) }).ok) return reply(400)
    this.teams.set(at[1]!, { ...ws, version: ws.version + 1, data: { photos: {}, ...(body['data'] as object) } })
    return reply(200, { version: ws.version + 1, data: null, updatedAt: null })
  }
}

let server: FakeServer
const memory = new Map<string, string>()

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await vi.advanceTimersByTimeAsync(0)
}

const freshDevice = (data?: AppData): void => {
  useSyncBase.setState({ teamId: null, data: null })
  useAccount.setState({
    user: null, status: 'unknown', teams: [], activeTeamId: null, version: 0, dirty: false, sync: 'idle',
    lastSyncedAt: null, pendingChoice: null, undecided: false, links: [], photoBase: {},
  }) // prettier-ignore
  useData.getState().resetAll()
  usePhotos.getState().replacePhotos({})
  if (data) useData.getState().replaceAll(clone({ ...data, photos: undefined }) as unknown as AppData)
}

vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => memory.set(k, v),
  removeItem: (k: string) => memory.delete(k),
})

describe('sync with the server', () => {
  const demo = buildDemoData()
  const rename = (name: string) => useData.getState().upsertPlayer({ ...useData.getState().players[0]!, name })

  beforeEach(async () => {
    vi.useFakeTimers()
    server = new FakeServer()
    vi.stubGlobal('fetch', vi.fn(server.handle))
    vi.stubGlobal('window', { addEventListener: () => undefined, dispatchEvent: () => true, setInterval: () => 0, setTimeout, clearTimeout })
    vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' })
    freshDevice()
    server.down = true
    await startSync() // Subscribes to local changes, once for the whole file.
    server.down = false
    freshDevice()
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('a change made while a save is on its way is saved too', async () => {
    server.add('t', demo)
    await signIn(user)
    rename('ראשון')
    server.during = () => void rename('שני')
    await pushNow()
    expect(useAccount.getState().dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(server.data('t').players[0]!.name).toBe('שני')
    expect(useAccount.getState().dirty).toBe(false)
  })

  it('a change made while newer data is loading is merged, not overwritten', async () => {
    server.add('t', demo)
    await signIn(user)
    const newer = clone(demo)
    newer.players[1]!.name = 'מטלפון אחר'
    server.teams.set('t', { ...server.teams.get('t')!, version: 2, data: newer })
    server.during = async () => {
      server.during = () => void rename('נרשם עכשיו')
    }
    await pull()
    await settle()
    expect(useData.getState().players[0]!.name).toBe('נרשם עכשיו')
    expect(
      server
        .data('t')
        .players.slice(0, 2)
        .map((p) => p.name),
    ).toEqual(['נרשם עכשיו', 'מטלפון אחר'])
  })

  it("two phones: the second phone's save keeps the first phone's game", async () => {
    server.add('t', demo)
    await signIn(user)
    const other = clone(demo)
    other.games[0]!.events.push(basket('phone-1'))
    server.teams.set('t', { ...server.teams.get('t')!, version: 2, data: other })
    rename('עריכה בטלפון 2')
    await pushNow()
    expect(server.data('t').games[0]!.events.at(-1)?.id).toBe('phone-1')
    expect(server.data('t').players[0]!.name).toBe('עריכה בטלפון 2')
  })

  it('the score reaches the other phones while the clock is running, and the clock alone does not flood the server', async () => {
    const live = clone(demo)
    live.games.push({ ...clone(live.games[0]!), id: 'live', status: 'live', events: [], elapsedSec: 5, endedAt: null })
    server.add('t', live)
    await signIn(user)
    const second = async () => {
      useData.getState().tick('live', 1)
      await vi.advanceTimersByTimeAsync(1000)
    }
    for (let i = 0; i < 10; i++) await second()
    expect(server.puts).toBe(0)
    useData.getState().addEvent('live', 'home', null, 'made2')
    for (let i = 0; i < 3; i++) await second()
    expect(server.data('t').games.find((g) => g.id === 'live')!.events).toHaveLength(1)
    // The clock stops: its last seconds are saved shortly after.
    await vi.advanceTimersByTimeAsync(2000)
    expect(server.data('t').games.find((g) => g.id === 'live')!.elapsedSec).toBe(18)
  })

  it('the device data waits for the answer to "merge or replace", also after closing the app', async () => {
    freshDevice(demo)
    const saved = clone(demo)
    saved.players = [{ ...saved.players[0]!, id: 'theirs', name: 'של הקבוצה' }]
    server.add('t', saved)
    await signIn(user)
    expect(useAccount.getState().pendingChoice).not.toBeNull()
    await pull()
    expect(useData.getState().players).toHaveLength(demo.players.length)

    // The app was closed before answering: only what is kept on the device is left.
    useAccount.setState({ pendingChoice: null, teams: [], user: null })
    await signIn(user)
    expect(useAccount.getState().pendingChoice).not.toBeNull()
    await resolveChoice('merge')
    expect(server.data('t').players).toHaveLength(demo.players.length + 1)
    expect(useAccount.getState()).toMatchObject({ undecided: false, dirty: false })
  })

  it('a team whose data did not arrive is not opened, so two teams never mix', async () => {
    server.add('a', demo)
    server.add('b', { ...clone(demo), players: [] })
    await signIn(user)
    server.down = true
    await expect(switchTeam('b')).rejects.toThrow()
    expect(useAccount.getState().activeTeamId).toBe('a')
    expect(useAccount.getState().sync).toBe('offline')
  })

  it('creating a first team keeps the players already on the device', async () => {
    freshDevice(demo)
    await signIn(user)
    await createAndOpenTeam('חדשה')
    expect(useData.getState().players).toHaveLength(demo.players.length)
    expect(server.data('created').players).toHaveLength(demo.players.length)
  })

  it.each([
    ['a team link', () => joinWithLink('x')],
    ['a session link', () => openJoinedTeam('theirs')],
    ['signing in', () => signIn(user)],
  ])("joining someone's empty team by %s uploads nothing before the person agrees", async (_, join) => {
    freshDevice(demo)
    usePhotos.getState().replacePhotos({ [demo.players[0]!.id]: photo('mine') })
    await signIn(user)
    server.add('theirs', null)
    const sent = vi.fn(server.handle)
    vi.stubGlobal('fetch', sent)
    const uploads = () => sent.mock.calls.filter(([, init]) => init?.method === 'PUT')
    await join()
    rename('נרשם בזמן השאלה')
    await vi.advanceTimersByTimeAsync(10_000)
    await pull()
    expect(uploads()).toHaveLength(0)
    expect(useAccount.getState()).toMatchObject({ undecided: true, pendingChoice: { teamId: 'theirs', data: null } })
    expect(useData.getState().players).toHaveLength(demo.players.length)

    await resolveChoice('replace')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(uploads()).toHaveLength(0)
    expect(useData.getState().players).toHaveLength(0)
    expect(usePhotos.getState().photos).toEqual({})
  })

  it("after the person agrees, someone's empty team gets this device's data", async () => {
    freshDevice(demo)
    await signIn(user)
    server.add('theirs', null)
    await joinWithLink('x')
    await resolveChoice('merge')
    expect(server.data('theirs').players).toHaveLength(demo.players.length)
    expect(useAccount.getState()).toMatchObject({ undecided: false, dirty: false })
  })

  it('registering with a team of your own keeps the players without a question', async () => {
    freshDevice(demo)
    server.add('mine', null)
    await signIn(user, { newTeam: true })
    expect(useAccount.getState().pendingChoice).toBeNull()
    expect(server.data('mine').players).toHaveLength(demo.players.length)
  })

  it('opening another team never drops changes that could not be saved', async () => {
    server.add('a', demo)
    await signIn(user)
    rename('לא נשמר עדיין')
    const refused = async (url: string, init: RequestInit = {}) => (init.method === 'PUT' ? reply(503) : server.handle(url, init))
    vi.stubGlobal('fetch', vi.fn(refused))
    server.add('b', { ...clone(demo), players: [] })
    await expect(joinWithLink('x')).rejects.toThrow()
    expect(await openJoinedTeam('b')).toBe(false)
    // The session ended and the person signed in again through a link to the other team.
    await signIn(user, { preferTeamId: 'b' })
    expect(useAccount.getState()).toMatchObject({ activeTeamId: 'a', dirty: true })
    expect(useData.getState().players[0]!.name).toBe('לא נשמר עדיין')
  })
})

describe('data the app creates is always data the server accepts', () => {
  beforeEach(() => {
    useData.getState().resetAll()
    usePhotos.getState().replacePhotos({})
  })
  const valid = () => parseAppData(clone(exportAll()))

  it('a game between two big teams', () => {
    const { upsertTeam, createGame } = useData.getState()
    const roster = (t: string) => Array.from({ length: 16 }, (_, i) => `${t}${i}`)
    const home = upsertTeam({ name: 'א', color: 'red', playerIds: roster('a'), saved: true })
    const away = upsertTeam({ name: 'ב', color: 'blue', playerIds: roster('b'), saved: true })
    const id = createGame({ nightId: null, homeTeamId: home, awayTeamId: away })
    expect(valid()).toMatchObject({ ok: true })
    // 5v5: ten on the court, the rest on the bench.
    expect(useData.getState().games.find((g) => g.id === id)!.onCourt).toHaveLength(10)
  })

  it('a clock forgotten overnight', () => {
    const { upsertTeam, createGame, tick, setElapsed } = useData.getState()
    const home = upsertTeam({ name: 'א', color: 'red', playerIds: ['a'], saved: true })
    const away = upsertTeam({ name: 'ב', color: 'blue', playerIds: ['b'], saved: true })
    const id = createGame({ nightId: null, homeTeamId: home, awayTeamId: away })!
    tick(id, 50_000)
    tick(id, 1)
    expect(valid()).toMatchObject({ ok: true })
    setElapsed(id, 99_999)
    expect(valid()).toMatchObject({ ok: true })
  })
})

describe('a link opened while the server sleeps', () => {
  it('keeps trying for about two minutes and tells a sleeping server from a bad link', () => {
    expect([0, 429, 502, 503, 504].every(isTemporary)).toBe(true)
    expect(isTemporary(422)).toBe(false)
    expect(isBadLink(422)).toBe(true)
    expect([0, 404, 500, 503].some(isBadLink)).toBe(false)
    let total = 0
    let n = 0
    for (let d = retryDelay(n); d !== null; d = retryDelay(++n)) total += d
    expect(total).toBeGreaterThan(90_000)
    expect(total).toBeLessThan(180_000)
  })
})

it('the exported file carries the local date', () => {
  expect(exportFileName('eden', new Date(2026, 11, 27, 0, 30))).toBe('pickup-my-data-eden-2026-12-27.json')
})
