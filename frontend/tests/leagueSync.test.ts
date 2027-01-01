import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Game, League } from '../src/models'
import type { AppLeagueDto } from '../src/services/leagueApi'
import { toLeague } from '../src/services/leagueApi'
import {
  baseOf,
  connectLeagueSync,
  keepServerLeagues,
  isApplyingServer,
  mergeServer,
  needsServerCopy,
  planPush,
  pushGames,
  scheduleGamePush,
  removeLeague,
  sendLeagueGamesBeforeLeaving,
  savedParts,
  sameParts,
  stateKey,
  useLeagueSync,
  withoutLeagues,
  type GameBase,
} from '../src/store/leagueSync'
import { exportAll, useData } from '../src/store/useData'
import { game } from './helpers/games'

// Stage 4: a league kept on the server. The phone sends each league game as its state plus the events the server
// does not have yet, and the team's data is saved without leagues.

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal('window', { dispatchEvent: () => true, setTimeout, clearTimeout })
})

const live = (id: string): Game => ({ ...game(id, 't1', 't2', 4, 2), status: 'live', endedAt: null })

function league(gameId: string | null): League {
  return {
    id: 'L',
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
  }
}

describe('what a league game sends', () => {
  it('a new game starts the fixture, then sends its state and every event', () => {
    const g = live('g')
    expect(planPush(g, undefined).map((o) => o.kind)).toEqual(['start', 'state', 'add'])
  })

  it('nothing when the server already has it', () => {
    const g = live('g')
    expect(planPush(g, baseOf(g))).toEqual([])
  })

  it('only the new events, and undone events are taken off', () => {
    const g = live('g')
    const base = baseOf(g)
    const [first, ...rest] = g.events
    const next: Game = { ...g, events: [...rest, { ...first!, id: 'new' }] }
    const ops = planPush(next, base)
    expect(ops).toEqual([
      { kind: 'add', events: [{ ...first!, id: 'new' }] },
      { kind: 'remove', eventId: first!.id },
    ])
  })

  it('a clock second is one state save, with no events', () => {
    const g = live('g')
    expect(planPush({ ...g, elapsedSec: g.elapsedSec + 1 }, baseOf(g))).toEqual([{ kind: 'state' }])
  })

  it('finishing sends the last state, then the end of the game', () => {
    const g = live('g')
    const ops = planPush({ ...g, status: 'final', endedAt: 5 }, baseOf(g)).map((o) => o.kind)
    expect(ops).toEqual(['state', 'finish'])
  })

  it('a game opened again on the phone is opened on the server before it is changed', () => {
    const g = game('g', 't1', 't2', 4, 2)
    const reopened: Game = { ...g, status: 'live', endedAt: null }
    expect(planPush(reopened, baseOf(g)).map((o) => o.kind)).toEqual(['reopen', 'state'])
  })

  it('a finished game the server also has as finished sends nothing', () => {
    const g = game('g', 't1', 't2', 4, 2)
    expect(planPush(g, baseOf(g))).toEqual([])
  })

  it('a finished game reopened, corrected and finished again here is reopened, updated and finished again', () => {
    const g = game('g', 't1', 't2', 4, 2)
    const [first, ...rest] = g.events
    const corrected: Game = { ...g, endedAt: (g.endedAt ?? 0) + 60_000, events: [...rest, { ...first!, id: 'fixed' }] }
    expect(planPush(corrected, baseOf(g)).map((o) => o.kind)).toEqual(['reopen', 'state', 'add', 'remove', 'finish'])
  })

  it('the state key ignores events and key order', () => {
    const g = live('g')
    const shuffled = Object.fromEntries(Object.entries(g).reverse()) as unknown as Game
    expect(stateKey(shuffled)).toBe(stateKey({ ...g, events: [] }))
  })

  it('a long game is sent in parts', () => {
    const g = live('g')
    const events = Array.from({ length: 450 }, (_, i) => ({ ...g.events[0]!, id: `e${i}` }))
    const adds = planPush({ ...g, events }, undefined).filter((o) => o.kind === 'add')
    expect(adds.length).toBe(3)
  })
})

describe("when the server's copy of a league game is loaded again", () => {
  const final = game('g', 't1', 't2', 4, 2)
  it('a game in play, one the phone lacks, or one in another state', () => {
    expect(needsServerCopy({ status: 'live', finishedAt: null }, live('g'), undefined)).toBe(true)
    expect(needsServerCopy({ status: 'final', finishedAt: 5 }, undefined, undefined)).toBe(true)
    expect(needsServerCopy({ status: 'final', finishedAt: 5 }, live('g'), undefined)).toBe(true)
  })

  it('a finished game only when it was finished again since this phone loaded it', () => {
    expect(needsServerCopy({ status: 'final', finishedAt: 5 }, final, 5)).toBe(false)
    expect(needsServerCopy({ status: 'final', finishedAt: 9 }, final, 5)).toBe(true)
    // An older server sends no finish time: the game is loaded once, then left alone.
    expect(needsServerCopy({ status: 'final' }, final, undefined)).toBe(true)
    expect(needsServerCopy({ status: 'final' }, final, null)).toBe(false)
  })
})

describe('the team data while leagues are on the server', () => {
  it('is saved without leagues and without their games', () => {
    const data = { games: [live('g'), live('night')], leagues: [league('g')] }
    const saved = withoutLeagues(data, data.leagues)
    expect(saved.games.map((g) => g.id)).toEqual(['night'])
    expect('leagues' in saved).toBe(false)
  })

  it('a league game ticking does not change what is saved, a night game does', () => {
    const base = { players: [], teams: [], nights: [], settings: useData.getState().settings, leagues: [league('g')] }
    const g = live('g')
    const night = live('night')
    const before = savedParts({ ...base, games: [g, night] }, 'server')
    expect(sameParts(before, savedParts({ ...base, games: [{ ...g, elapsedSec: 9 }, night] }, 'server'))).toBe(true)
    expect(sameParts(before, savedParts({ ...base, games: [g, { ...night, elapsedSec: 9 }] }, 'server'))).toBe(false)
  })
})

describe('taking in the server copy', () => {
  it("keeps the phone's game while it still has something to send", () => {
    const mine = live('g')
    const server = { ...mine, events: [] }
    const r = mergeServer([mine], {}, [league('g')], new Map([['g', server]]), [league('g')])
    expect(r.games[0]).toBe(mine)
  })

  it("takes the server's game when the phone has sent everything", () => {
    const mine = live('g')
    const server = { ...mine, elapsedSec: 99 }
    const r = mergeServer([mine], { g: baseOf(mine) }, [league('g')], new Map([['g', server]]), [league('g')])
    expect(r.games[0]).toBe(server)
    expect(r.bases.g).toEqual(baseOf(server))
  })

  it('adds league games the phone did not have', () => {
    const server = live('g')
    const r = mergeServer([], {}, [league('g')], new Map([['g', server]]), [])
    expect(r.games).toEqual([server])
  })

  it('keeps a fixture this phone started that the server has not heard of yet', () => {
    const mine = live('g')
    const r = mergeServer([mine], {}, [league(null)], new Map(), [league('g')])
    expect(r.leagues[0]!.fixtures[0]!.gameId).toBe('g')
    expect(r.games).toEqual([mine])
  })

  it('a sent game whose league was deleted stays as an ordinary game, for the stats', () => {
    const mine = live('g')
    const r = mergeServer([mine], { g: baseOf(mine) }, [], new Map(), [league('g')])
    expect(r.games).toEqual([mine])
    expect(r.bases).toEqual({})
  })
})

describe('the server answer', () => {
  it('becomes the app league, checked by the same schema', () => {
    const dto: AppLeagueDto = {
      id: 'L',
      name: 'ליגה',
      kind: 'cup',
      teamIds: ['t1', 't2'],
      format: '3v3',
      scoring: 'street',
      gameMinutes: 10,
      targetScore: 21,
      legs: 1,
      playoffSize: 0,
      groups: [],
      advance: 2,
      fixtures: [
        {
          id: 'f',
          stage: 'ko',
          round: 1,
          homeTeamId: 't1',
          awayTeamId: 't2',
          gameId: null,
          group: null,
          slot: 0,
          status: 'scheduled',
          homeScore: null,
          awayScore: null,
        },
      ],
      createdAt: 5,
      periods: 2,
      shotClockSec: null,
    }
    const l = toLeague(dto)
    expect(l.fixtures[0]).toEqual({ id: 'f', stage: 'ko', round: 1, homeTeamId: 't1', awayTeamId: 't2', gameId: null, slot: 0 })
    expect(l.shotClockSec).toBeUndefined()
    expect(() => toLeague({ ...dto, format: '9v9' as never })).toThrow()
  })
})

describe('sending league games', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    connectLeagueSync(() => null)
  })

  it('starts, saves and sends events once; a second run sends nothing', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method ?? 'GET'} ${url.replace('/api/v1/organizations/T/leagues/L/fixtures/f1', '')}`)
        return new Response(JSON.stringify({ fixtureId: 'f1', gameId: 'g', game: null, homeScore: 0, awayScore: 0, eventCount: 0 }), { status: 200 })
      }),
    )
    const g = live('g')
    useData.setState({ leagues: [league('g')], games: [g] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    await pushGames()
    expect(calls).toEqual(['POST /start', 'PUT /game/state', 'POST /game/events'])
    expect(useLeagueSync.getState().bases.g satisfies GameBase | undefined).toEqual(baseOf(g))
    await pushGames()
    expect(calls.length).toBe(3)
  })

  it('offline: nothing is marked as sent, and the next run sends it all', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    useData.setState({ leagues: [league('g')], games: [live('g')] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    await pushGames()
    expect(useLeagueSync.getState().bases.g).toBeUndefined()
    // Leaving the team now would lose the game: it is not part of the team's data.
    expect(await sendLeagueGamesBeforeLeaving()).toBe(false)
  })

  it("deleting a league is this phone's change: its games move into the team's data, which then saves", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    )
    const g = live('g')
    useData.setState({ leagues: [league('g')], games: [g] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: { g: baseOf(g) } })
    connectLeagueSync(() => ({ teamId: 'T' }))
    const seen: boolean[] = []
    const stop = useData.subscribe(() => seen.push(isApplyingServer()))
    await removeLeague('L')
    stop()
    expect(useData.getState().leagues).toEqual([])
    expect(useData.getState().games.map((x) => x.id)).toEqual(['g'])
    expect(seen).toEqual([false])
  })

  it('a running clock does not hold a basket back: the push goes out while the game keeps changing', async () => {
    vi.useFakeTimers()
    try {
      let posts = 0
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          posts++
          return new Response(JSON.stringify({ fixtureId: 'f1', gameId: 'g', game: null, homeScore: 0, awayScore: 0, eventCount: 0 }), { status: 200 })
        }),
      )
      vi.stubGlobal('window', { dispatchEvent: () => true, setTimeout, clearTimeout })
      useData.setState({ leagues: [league('g')], games: [live('g')] })
      useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
      connectLeagueSync(() => ({ teamId: 'T' }))
      // The clock changes the game every second, and each change asks for a push.
      for (let s = 0; s < 5; s++) {
        scheduleGamePush()
        await vi.advanceTimersByTimeAsync(1000)
      }
      expect(posts).toBeGreaterThan(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaving is fine once every league game was sent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ fixtureId: 'f1', gameId: 'g', game: null, homeScore: 0, awayScore: 0, eventCount: 0 }), { status: 200 })),
    )
    useData.setState({ leagues: [league('g')], games: [live('g')] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    expect(await sendLeagueGamesBeforeLeaving()).toBe(true)
  })
})

describe('team data that arrives while leagues are on the server', () => {
  afterEach(() => connectLeagueSync(() => null))

  it("keeps the server's leagues and games, also after merging this phone's copy", () => {
    const g = live('g')
    useData.setState({ leagues: [league('g')], games: [g] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    const remote = { ...exportAll(), leagues: [league('g')], games: [live('night')] }
    const kept = keepServerLeagues(remote)
    expect(kept.games.map((x) => x.id)).toEqual(['night', 'g'])
    expect(useLeagueSync.getState().mode).toBe('server')
  })

  it('a league saved in the team data by an older app turns the team back to leagues in its data', () => {
    useData.setState({ leagues: [], games: [] })
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    const remote = { ...exportAll(), leagues: [league(null)] }
    expect(keepServerLeagues(remote).leagues).toEqual([league(null)])
    expect(useLeagueSync.getState().mode).toBe('doc')
  })
})

describe('knockout games after a reload', () => {
  afterEach(() => connectLeagueSync(() => null))

  const withPlayoff = (): League => ({ ...league('g'), playoffSize: 2 })
  const knockouts = (): number => useData.getState().leagues[0]!.fixtures.filter((f) => f.stage === 'ko').length

  it('the phone draws them for leagues kept in the team data', () => {
    useLeagueSync.setState({ teamId: 'T', mode: 'doc', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    useData.setState({ leagues: [withPlayoff()], games: [live('g')] })
    useData.getState().finishGame('g')
    expect(knockouts()).toBe(1)
  })

  it('leaves them to the server for a team whose leagues are on the server, with the mode only read back from storage', () => {
    // As after a reload: the saved mode says server, and nothing set it in this run.
    useLeagueSync.setState({ teamId: 'T', mode: 'server', bases: {} })
    connectLeagueSync(() => ({ teamId: 'T' }))
    useData.setState({ leagues: [withPlayoff()], games: [live('g')] })
    useData.getState().finishGame('g')
    expect(knockouts()).toBe(0)
  })
})
