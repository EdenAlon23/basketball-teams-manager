// Edge cases from the QA audit of 2026-12-19: each test keeps one of them from coming back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shotClockOff } from '../src/domain/clock'
import { champion, isKnockoutGame, syncKnockout } from '../src/domain/league'
import { mergeData } from '../src/domain/merge'
import type { AppData, League } from '../src/models'
import { buildDemoData } from '../src/services/demo'
import { mergeRulesOf, playerAccess, useAccount } from '../src/store/useAccount'
import { useData } from '../src/store/useData'
import { game } from './helpers/games'

type AccountState = ReturnType<typeof useAccount.getState>

/** A signed-in member of team "t" with the given role and (optionally) their own approved player. */
function member(role: 'Player' | 'Coach' | 'TeamManager', own: string | null, links: AccountState['links'] = []): AccountState {
  return {
    ...useAccount.getState(),
    status: 'signedIn',
    user: { id: 'me', fullName: 'אני', email: null, username: 'me' },
    activeTeamId: 't',
    teams: [{ id: 't', name: 'T', slug: 't', role, playerRef: own, playerApproved: own !== null }],
    links: own ? [...links, { userId: 'me', displayName: 'אני', playerRef: own, approved: true }] : links,
  }
}

describe('merging keeps what this device may not change as the server has it', () => {
  const base = buildDemoData()
  const [a, b] = base.players
  const owner = { userId: 'other', displayName: 'אבי', playerRef: a!.id, approved: true }

  it("takes the saved copy of someone else's player, so the next save is not refused", () => {
    const local: AppData = { ...base, players: [{ ...a!, name: 'ישן' }, b!], photos: { [a!.id]: 'data:old' } }
    const remote: AppData = { ...base, players: [{ ...a!, name: 'חדש' }, b!], photos: { [a!.id]: 'data:new' } }
    const merged = mergeData(local, remote, mergeRulesOf(member('Coach', null, [owner])))
    expect(merged.players.find((p) => p.id === a!.id)?.name).toBe('חדש')
    expect(merged.photos[a!.id]).toBe('data:new')
  })

  it('a member with their own approved player keeps every other player as saved', () => {
    const local: AppData = {
      ...base,
      players: [
        { ...a!, name: 'ישן' },
        { ...b!, name: 'שלי' },
      ],
    }
    const remote: AppData = { ...base, players: [{ ...a!, name: 'חדש' }, b!] }
    const merged = mergeData(local, remote, mergeRulesOf(member('Player', b!.id)))
    expect(merged.players.find((p) => p.id === a!.id)?.name).toBe('חדש')
    expect(merged.players.find((p) => p.id === b!.id)?.name).toBe('שלי')
  })

  it("the level is the coaches': an owner keeps the saved level, a coach keeps their own", () => {
    const local: AppData = { ...base, players: [{ ...a!, skill: 10 }] }
    const remote: AppData = { ...base, players: [{ ...a!, skill: 4 }] }
    expect(mergeData(local, remote, mergeRulesOf(member('Player', a!.id))).players[0]?.skill).toBe(4)
    expect(mergeData(local, remote, mergeRulesOf(member('Coach', null, [owner]))).players[0]?.skill).toBe(10)
  })
})

describe('photos this device may not change', () => {
  const base = buildDemoData()
  const [a] = base.players
  const owner = { userId: 'other', displayName: 'אבי', playerRef: a!.id, approved: true }

  it("an owner's removed photo stays removed, a new player's photo stays", () => {
    const local: AppData = { ...base, players: [...base.players, { ...a!, id: 'new' }], photos: { [a!.id]: 'data:stale', new: 'data:mine' } }
    const remote: AppData = { ...base, photos: {} }
    const merged = mergeData(local, remote, mergeRulesOf(member('Player', null, [owner])))
    expect(merged.photos[a!.id]).toBeUndefined()
    expect(merged.photos['new']).toBe('data:mine')
  })
})

describe('who may do what with a player', () => {
  it('only coaches set levels, and only managers remove players that are not yours to edit', () => {
    const owned = [{ userId: 'other', displayName: 'אבי', playerRef: 'p1', approved: true }]
    expect(playerAccess(member('Player', 'p2', owned), 'p2')).toMatchObject({ canEdit: true, canEditSkill: false })
    expect(playerAccess(member('Coach', 'p2', owned), 'p3')).toMatchObject({ canEdit: false, canEditSkill: true, canRemove: false })
    expect(playerAccess(member('TeamManager', 'p2', owned), 'p1')).toMatchObject({ canEdit: false, canRemove: true })
    expect(playerAccess(member('Coach', null, owned), 'p3')).toMatchObject({ canEdit: true, canRemove: true })
  })

  it('a team manager with an approved player of their own still edits the players nobody owns', () => {
    const owned = [{ userId: 'other', displayName: 'אבי', playerRef: 'p1', approved: true }]
    expect(playerAccess(member('TeamManager', 'p2', owned), 'p3')).toMatchObject({ canEdit: true, canEditSkill: true, canRemove: true })
    expect(playerAccess(member('TeamManager', 'p2', owned), 'p1')).toMatchObject({ canEdit: false })
    expect(playerAccess(member('Coach', 'p2', owned), 'p3')).toMatchObject({ canEdit: false })
  })
})

describe('two phones started the same league game', () => {
  it('the fixture keeps one game and the empty one is dropped', () => {
    const base = buildDemoData()
    const league = { id: 'l', fixtures: [{ id: 'f', stage: 'regular', round: 1, homeTeamId: 'x', awayTeamId: 'y', gameId: null }] } as unknown as League
    const played = { ...game('g-local', 'x', 'y', 4, 2), createdAt: 2 }
    const empty = { ...game('g-remote', 'x', 'y', 0, 0), status: 'ready' as const, elapsedSec: 0, createdAt: 1 }
    const local: AppData = { ...base, games: [...base.games, played], leagues: [{ ...league, fixtures: [{ ...league.fixtures[0]!, gameId: 'g-local' }] }] }
    const remote: AppData = { ...base, games: [...base.games, empty], leagues: [{ ...league, fixtures: [{ ...league.fixtures[0]!, gameId: 'g-remote' }] }] }
    for (const merged of [mergeData(local, remote), mergeData(remote, local)]) {
      expect(merged.leagues?.[0]?.fixtures[0]?.gameId).toBe('g-local')
      expect(merged.games.some((g) => g.id === 'g-remote')).toBe(false)
    }
  })
})

describe('a duplicate league game with time on its clock', () => {
  it('is kept, not dropped as empty', () => {
    const base = buildDemoData()
    const fixture = { id: 'f', stage: 'regular', round: 1, homeTeamId: 'x', awayTeamId: 'y', gameId: null }
    const league = (gameId: string) => ({ id: 'l', fixtures: [{ ...fixture, gameId }] }) as unknown as League
    const running = { ...game('g-a', 'x', 'y', 0, 0), status: 'live' as const, elapsedSec: 90, createdAt: 2 }
    const fresh = { ...game('g-b', 'x', 'y', 0, 0), status: 'ready' as const, elapsedSec: 0, createdAt: 1 }
    const merged = mergeData({ ...base, games: [running], leagues: [league('g-a')] }, { ...base, games: [fresh], leagues: [league('g-b')] })
    expect(merged.leagues?.[0]?.fixtures[0]?.gameId).toBe('g-a')
    expect(merged.games.some((g) => g.id === 'g-b')).toBe(false)
    const both = mergeData(
      { ...base, games: [running], leagues: [league('g-a')] },
      { ...base, games: [{ ...fresh, elapsedSec: 30 }], leagues: [league('g-b')] },
    )
    expect(both.games.map((g) => g.id).sort()).toEqual(['g-a', 'g-b'])
  })
})

describe('a knockout game needs a winner', () => {
  const cup = {
    id: 'c',
    name: 'C',
    kind: 'cup',
    groups: [],
    advance: 2,
    teamIds: ['a', 'b'],
    format: '5v5',
    scoring: 'classic',
    gameMinutes: 10,
    targetScore: null,
    legs: 1,
    playoffSize: 2,
    fixtures: [],
    createdAt: 0,
  } as unknown as League

  beforeEach(() => {
    // The store saves to the device; in node there is none, so give it an in-memory one.
    const memory = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => memory.set(k, v),
      removeItem: (k: string) => memory.delete(k),
    })
    useData.getState().resetAll()
  })

  it('refuses to finish a tied knockout game and finishes it once someone scores', () => {
    const scheduled = syncKnockout(cup, [], () => 'f1')
    const live = { ...game('g1', 'a', 'b', 10, 10), status: 'live' as const }
    useData.setState({ leagues: [{ ...scheduled, fixtures: [{ ...scheduled.fixtures[0]!, gameId: 'g1' }] }], games: [live] })
    expect(isKnockoutGame(useData.getState().leagues, 'g1')).toBe(true)
    expect(useData.getState().finishGame('g1')).toBe(false)
    expect(useData.getState().games[0]?.status).toBe('live')

    useData.getState().addEvent('g1', 'home', null, 'made2')
    expect(useData.getState().finishGame('g1')).toBe(true)
    const { leagues, games } = useData.getState()
    expect(champion(leagues[0]!, games)).toBe('a')
  })

  it('a tie still ends a regular game', () => {
    useData.setState({ games: [{ ...game('g2', 'a', 'b', 6, 6), status: 'live' }] })
    expect(useData.getState().finishGame('g2')).toBe(true)
  })
})

describe('shot clock near the end of a period', () => {
  it('is off once less time is left in the period than on the shot clock', () => {
    expect(shotClockOff(30, 24, true)).toBe(false)
    expect(shotClockOff(20, 24, true)).toBe(true)
    expect(shotClockOff(20, 24, false)).toBe(false)
  })
})
