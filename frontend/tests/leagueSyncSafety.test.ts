import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Game, League } from '../src/models'
import {
  baseOf,
  connectLeagueSync,
  createLeague,
  loadLeagueGame,
  MAX_GAME_READS_PER_REFRESH,
  refreshLeagues,
  resetLeagueSync,
  useLeagueSync,
} from '../src/store/leagueSync'
import { forgetDeletedAccount, useAccount } from '../src/store/useAccount'
import { useData } from '../src/store/useData'
import { game } from './helpers/games'

// Security review of stage 4 (2026-12-30): the device's league cache must stay small and must not survive the
// device leaving a team, and an answer for one team must never land on another team's screen.

const memory = new Map<string, string>()

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
    removeItem: (k: string) => void memory.delete(k),
  })
  vi.stubGlobal('window', { dispatchEvent: () => true, setTimeout, clearTimeout })
})

afterEach(() => {
  connectLeagueSync(() => null)
  resetLeagueSync()
  vi.unstubAllGlobals()
})

const live = (id: string): Game => ({ ...game(id, 't1', 't2', 4, 2), status: 'live', endedAt: null })

const league = (id: string, gameId: string | null): League => ({
  id,
  name: 'ליגה',
  kind: 'league',
  teamIds: ['t1', 't2'],
  format: '5v5',
  scoring: 'classic',
  gameMinutes: 10,
  targetScore: null,
  legs: 1,
  playoffSize: 0,
  groups: [],
  advance: 2,
  fixtures: [{ id: 'f1', stage: 'regular', round: 1, homeTeamId: 't1', awayTeamId: 't2', gameId }],
  createdAt: 1,
  periods: 1,
})

const dto = (id: string, gameId: string | null, status: 'scheduled' | 'live') => ({
  ...league(id, gameId),
  shotClockSec: null,
  fixtures: [
    { id: 'f1', stage: 'regular', round: 1, homeTeamId: 't1', awayTeamId: 't2', gameId, group: null, slot: 0, status, homeScore: null, awayScore: null },
  ],
})

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

describe('the league cache on the device', () => {
  it('keeps a short mark of each game, not a copy of it', () => {
    const big = { ...live('g'), notes: 'x'.repeat(50_000) } as Game
    expect(baseOf(big).state.length).toBeLessThan(32)
  })

  it("a full storage does not stop the server's leagues from reaching the screen", async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
      removeItem: () => undefined,
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([dto('L', null, 'scheduled')])),
    )
    useData.setState({ leagues: [], games: [] })
    connectLeagueSync(() => ({ teamId: 'T' }))
    await refreshLeagues()
    expect(useData.getState().leagues.map((l) => l.id)).toEqual(['L'])
  })
})

describe('leaving a team while its leagues load', () => {
  it("drops the answer instead of showing team T's games on team U", async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/leagues')) return json([dto('L', 'g', 'live')])
        await gate
        return json({ fixtureId: 'f1', gameId: 'g', game: live('g'), homeScore: 4, awayScore: 2, eventCount: 0 })
      }),
    )
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {}, finals: {} })
    let team = 'T'
    connectLeagueSync(() => ({ teamId: team }))
    const refresh = refreshLeagues()
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBe(2))
    // The device opens team U before team T's game arrives.
    team = 'U'
    resetLeagueSync()
    release()
    await refresh
    expect(useData.getState().leagues).toEqual([])
    expect(useData.getState().games).toEqual([])
  })
})

describe('a league made while the list loads', () => {
  it('is not wiped by the older list: the list is read again', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    let lists = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') return json(dto('NEW', null, 'scheduled'))
        lists++
        if (lists === 1) {
          await gate
          return json([dto('L', null, 'scheduled')])
        }
        return json([dto('L', null, 'scheduled'), dto('NEW', null, 'scheduled')])
      }),
    )
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {}, finals: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    const refresh = refreshLeagues()
    await vi.waitFor(() => expect(lists).toBe(1))
    const { id: _id, fixtures: _f, createdAt: _c, ...input } = league('NEW', null)
    await createLeague({ ...input, shotClockSec: 0, groupCount: 0, advance: 2, legs: 1, playoffSize: 0 } as never)
    release()
    await refresh
    await vi.waitFor(() => expect(lists).toBe(2))
    await vi.waitFor(() =>
      expect(
        useData
          .getState()
          .leagues.map((l) => l.id)
          .sort(),
      ).toEqual(['L', 'NEW']),
    )
  })
})

describe('a corrected final game read while this phone changes a league', () => {
  it('is not marked as loaded when the read is dropped, so the next refresh fetches it', async () => {
    const old = { ...game('g', 't1', 't2', 4, 2), status: 'final' as const }
    const fixed = { ...game('g', 't1', 't2', 6, 2), status: 'final' as const }
    const finalDto = (finishedAt: number) => ({
      ...dto('L', 'g', 'live'),
      fixtures: [{ ...dto('L', 'g', 'live').fixtures[0], status: 'final', finishedAt, homeScore: 4, awayScore: 2 }],
    })
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    let gameReads = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') return json(dto('NEW', null, 'scheduled'))
        if (url.endsWith('/leagues')) return json([finalDto(2), dto('NEW', null, 'scheduled')])
        gameReads++
        if (gameReads === 1) await gate
        return json({ fixtureId: 'f1', gameId: 'g', game: fixed, homeScore: 4, awayScore: 2, eventCount: 0 })
      }),
    )
    useData.setState({ leagues: [league('L', 'g')], games: [old] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: { g: baseOf(old) }, finals: { g: 1 } })
    connectLeagueSync(() => ({ teamId: 'T' }))
    const refresh = refreshLeagues()
    await vi.waitFor(() => expect(gameReads).toBe(1))
    const { id: _id, fixtures: _f, createdAt: _c, ...input } = league('NEW', null)
    await createLeague({ ...input, shotClockSec: 0, groupCount: 0, advance: 2, legs: 1, playoffSize: 0 } as never)
    release()
    await refresh
    await vi.waitFor(() => expect(gameReads).toBe(2))
    await vi.waitFor(() => expect(useData.getState().games.find((x) => x.id === 'g')?.events).toHaveLength(4))
    expect(useLeagueSync.getState().finals).toEqual({ g: 2 })
  })
})

describe('many games in play', () => {
  const manyLive = (count: number) => ({
    ...dto('L', null, 'live'),
    fixtures: Array.from({ length: count }, (_, i) => ({ ...dto('L', `g${i}`, 'live').fixtures[0], id: `f${i}`, gameId: `g${i}` })),
  })

  it('cost a bounded number of reads per refresh, however many a member started', async () => {
    let reads = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/leagues')) return json([manyLive(240)])
        reads++
        const id = url.match(/fixtures\/f(\d+)/)![1]
        return json({ fixtureId: `f${id}`, gameId: `g${id}`, game: live(`g${id}`), homeScore: 4, awayScore: 2, eventCount: 0 })
      }),
    )
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {}, finals: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    await refreshLeagues()
    expect(reads).toBe(MAX_GAME_READS_PER_REFRESH)
    await refreshLeagues()
    expect(reads).toBe(2 * MAX_GAME_READS_PER_REFRESH)
  })

  it('take turns with fixtures that never load, so those cannot hold every refresh', async () => {
    // Four early fixtures a member started without a recording, then one real game.
    const fixtures = Array.from({ length: 5 }, (_, i) => ({ ...dto('L', `g${i}`, 'live').fixtures[0], id: `f${i}`, gameId: `g${i}` }))
    const reads: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/leagues')) return json([{ ...dto('L', null, 'live'), fixtures }])
        const id = url.match(/fixtures\/f(\d+)/)![1]
        reads.push(id)
        const game = id === '4' ? live('g4') : null
        return json({ fixtureId: `f${id}`, gameId: `g${id}`, game, homeScore: 0, awayScore: 0, eventCount: 0 })
      }),
    )
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {}, finals: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      await refreshLeagues()
      vi.setSystemTime(Date.now() + 61_000)
      await refreshLeagues()
    } finally {
      vi.useRealTimers()
    }
    expect(reads).toContain('4')
    expect(useData.getState().games.some((g) => g.id === 'g4')).toBe(true)
  })

  it('stop being read once the API says too many requests', async () => {
    let reads = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/leagues')) return json([manyLive(10)])
        reads++
        return new Response(JSON.stringify({ title: 'Too many requests' }), { status: 429, headers: { 'Content-Type': 'application/json' } })
      }),
    )
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {}, finals: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    await refreshLeagues()
    expect(reads).toBe(1)
  })
})

describe('a deleted account', () => {
  it('leaves no league or league game of the team on the device', () => {
    const g = live('g')
    useAccount.setState({
      user: { id: 'u', fullName: 'א', email: null, username: 'a' },
      status: 'signedIn',
      activeTeamId: 'T',
      teams: [{ id: 'T', name: 'T', slug: 't', role: 'owner' }],
    })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: { g: baseOf(g) }, finals: {} })
    useData.setState({ leagues: [league('L', 'g')], games: [g] })
    forgetDeletedAccount()
    expect(useData.getState().leagues).toEqual([])
    expect(useData.getState().games).toEqual([])
    expect(useLeagueSync.getState()).toMatchObject({ teamId: null, mode: 'doc', bases: {} })
  })
})

describe('opening a league game the phone has not read yet', () => {
  it('reads that game at once instead of waiting for a later refresh', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return json({ fixtureId: 'f1', gameId: 'g', game: live('g'), homeScore: 4, awayScore: 2, eventCount: 0 })
      }),
    )
    // The list came, but this game was not among the few a refresh reads.
    useData.setState({ leagues: [league('L', 'g')], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    expect(await loadLeagueGame('g')).toBe(true)
    expect(urls).toEqual([expect.stringMatching(/\/leagues\/L\/fixtures\/f1\/game$/)])
    expect(useData.getState().games.map((g) => g.id)).toEqual(['g'])
  })

  it('says so when the read fails, and leaves the device as it was', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    useData.setState({ leagues: [league('L', 'g')], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    expect(await loadLeagueGame('g')).toBe(false)
    expect(useData.getState().games).toEqual([])
  })
})
