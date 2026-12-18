import { describe, expect, it } from 'vitest'
import {
  bracket,
  bracketSize,
  champion,
  competitionError,
  competitionPhase,
  initialFixtures,
  knockoutSeeds,
  nextKnockoutFixtures,
  normalizeLeague,
  roundName,
  seedLabel,
  seedOrder,
  splitGroups,
  summarizeCompetition,
  syncKnockout,
  type LegacyLeague,
} from '../src/domain/league'
import type { Game, League } from '../src/models'
import { game } from './helpers/games'

const base = {
  id: 'c',
  name: 'C',
  format: '5v5',
  scoring: 'classic',
  gameMinutes: 10,
  targetScore: null,
  legs: 1,
  playoffSize: 0,
  groups: [],
  advance: 2,
  fixtures: [],
  createdAt: 0,
} as const satisfies Omit<League, 'kind' | 'teamIds'>

let seq = 0
const makeId = () => `id${++seq}`

/** Plays every scheduled, unstarted game with the lower team id winning, then lets the bracket move on. */
function playAll(league: League, games: Game[]): { league: League; games: Game[] } {
  let l = league
  const out = [...games]
  for (;;) {
    const open = l.fixtures.filter((f) => f.gameId === null)
    if (!open.length) return { league: l, games: out }
    l = {
      ...l,
      fixtures: l.fixtures.map((f) => {
        if (f.gameId !== null) return f
        const gid = `g-${f.id}`
        const homeWins = f.homeTeamId < f.awayTeamId
        out.push(game(gid, f.homeTeamId, f.awayTeamId, homeWins ? 10 : 8, homeWins ? 8 : 10))
        return { ...f, gameId: gid }
      }),
    }
    l = syncKnockout(l, out, makeId)
  }
}

describe('bracket shape', () => {
  it('sizes to the next power of two', () => {
    expect([2, 3, 4, 5, 8, 9, 16].map(bracketSize)).toEqual([2, 4, 4, 8, 8, 16, 16])
  })

  it('orders seeds so 1 and 2 can only meet in the final', () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3])
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6])
    const sixteen = seedOrder(16)
    expect(new Set(sixteen).size).toBe(16)
    expect(sixteen.indexOf(1) < 8).not.toBe(sixteen.indexOf(2) < 8)
  })

  it('names rounds from the end', () => {
    expect([1, 2, 3, 4].map((r) => roundName(r, 4))).toEqual(['שמינית גמר', 'רבע גמר', 'חצי גמר', 'גמר'])
    expect(roundName(1, 5)).toBe('סיבוב 1')
  })
})

describe('cup (straight knockout)', () => {
  const cup: League = { ...base, kind: 'cup', teamIds: ['a', 'b', 'c', 'd', 'e', 'f'] }

  it('gives the top seeds byes when the field is not a power of two', () => {
    const tree = bracket(cup, [])!
    expect(tree.map((r) => r.length)).toEqual([4, 2, 1])
    const byes = tree[0]!.filter((m) => m.bye).map((m) => m.winner)
    expect(byes.sort()).toEqual(['a', 'b'])
    // First games: 4v5 and 3v6, both scheduled at once.
    const first = nextKnockoutFixtures(cup, [])
    expect(first.map((f) => [f.homeTeamId, f.awayTeamId]).sort()).toEqual([
      ['c', 'f'],
      ['d', 'e'],
    ])
  })

  it('moves winners on by itself and crowns the final winner', () => {
    const start = syncKnockout(cup, [], makeId)
    expect(competitionPhase(start, [])).toBe('knockout')
    const { league, games } = playAll(start, [])
    expect(league.fixtures).toHaveLength(5) // 6 teams = 5 games
    expect(champion(league, games)).toBe('a')
    expect(competitionPhase(league, games)).toBe('done')
  })

  it('drops an unstarted next game when an earlier result changes', () => {
    const start = syncKnockout(cup, [], makeId)
    const games: Game[] = []
    const played = start.fixtures.map((f) => {
      games.push(game(`g-${f.id}`, f.homeTeamId, f.awayTeamId, 10, 8))
      return { ...f, gameId: `g-${f.id}` }
    })
    const moved = syncKnockout({ ...start, fixtures: played }, games, makeId)
    const semis = moved.fixtures.filter((f) => f.round === 2)
    expect(semis).toHaveLength(2)
    // Reopen one first-round game: its semi is no longer decided.
    const reopened = games.map((g, i) => (i === 0 ? { ...g, status: 'live' as const } : g))
    const back = syncKnockout(moved, reopened, makeId)
    expect(back.fixtures.filter((f) => f.round === 2)).toHaveLength(1)
  })
})

describe('tournament (groups, then knockout)', () => {
  const teams = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

  it('snakes teams into balanced groups', () => {
    expect(splitGroups(teams, 2)).toEqual([
      ['a', 'd', 'e', 'h'],
      ['b', 'c', 'f', 'g'],
    ])
    expect(splitGroups(teams.slice(0, 7), 3).map((g) => g.length)).toEqual([3, 2, 2])
  })

  it('plays a round robin inside each group only', () => {
    const groups = splitGroups(teams, 2)
    const fixtures = initialFixtures({ kind: 'tournament', teamIds: teams, groups, legs: 1 })
    expect(fixtures).toHaveLength(12) // 6 per group of 4
    for (const f of fixtures) {
      expect(f.stage).toBe('group')
      const g = groups[f.group!]!
      expect(g).toContain(f.homeTeamId)
      expect(g).toContain(f.awayTeamId)
    }
  })

  it('crosses group winners with the other group runners-up, then finishes', () => {
    const groups = splitGroups(teams, 2)
    const t0: League = { ...base, kind: 'tournament', teamIds: teams, groups, advance: 2, fixtures: [] }
    const t: League = {
      ...t0,
      fixtures: initialFixtures(t0).map((d) => ({ ...d, id: makeId(), gameId: null })),
    }
    expect(competitionPhase(t, [])).toBe('groups')
    expect(seedLabel(t, 1)).toBe('א1')
    expect(seedLabel(t, 4)).toBe('ב2')
    expect(knockoutSeeds(t, [])).toBeNull()
    const { league, games } = playAll(t, [])
    // Group A: a, d, e, h -> a, d. Group B: b, c, f, g -> b, c. Seeds a, b, d, c.
    expect(knockoutSeeds(league, games)).toEqual(['a', 'b', 'd', 'c'])
    const semis = league.fixtures.filter((f) => f.stage === 'ko' && f.round === 1)
    expect(semis.map((f) => [f.homeTeamId, f.awayTeamId])).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ])
    expect(champion(league, games)).toBe('a')
  })
})

describe('setup rules', () => {
  const shape = { kind: 'league', teamCount: 6, playoffSize: 4, groupCount: 2, advance: 2 } as const
  it('accepts sensible setups and explains bad ones', () => {
    expect(competitionError(shape)).toBeNull()
    expect(competitionError({ ...shape, playoffSize: 8 })).toMatch(/8/)
    expect(competitionError({ ...shape, kind: 'tournament', teamCount: 5 })).toMatch(/לפחות 6/)
    expect(competitionError({ ...shape, kind: 'tournament', teamCount: 4, advance: 1 })).toBeNull()
    expect(competitionError({ ...shape, kind: 'cup', teamCount: 1 })).not.toBeNull()
    expect(competitionError({ ...shape, kind: 'cup', teamCount: 13 })).toBeNull()
  })
})

describe('leagues saved before tournaments', () => {
  it('turn semi/final stages into knockout rounds', () => {
    const old: LegacyLeague = {
      ...base,
      teamIds: ['a', 'b', 'c', 'd'],
      playoffSize: 4,
      fixtures: [
        { id: 's1', stage: 'semi', round: 1, homeTeamId: 'a', awayTeamId: 'd', gameId: null },
        { id: 's2', stage: 'semi', round: 1, homeTeamId: 'b', awayTeamId: 'c', gameId: null },
        { id: 'f', stage: 'final', round: 1, homeTeamId: 'a', awayTeamId: 'b', gameId: null },
      ],
    }
    delete (old as Partial<LegacyLeague>).groups
    const l = normalizeLeague(old)
    expect(l.kind).toBe('league')
    expect(l.groups).toEqual([])
    expect(l.fixtures.map((f) => [f.stage, f.round, f.slot])).toEqual([
      ['ko', 1, 0],
      ['ko', 1, 1],
      ['ko', 2, 0],
    ])
  })
})

describe('follow-all summary', () => {
  it('names the stage a competition is in', () => {
    const cup: League = { ...base, kind: 'cup', teamIds: ['a', 'b', 'c', 'd'] }
    const start = syncKnockout(cup, [], makeId)
    expect(summarizeCompetition(start, [])).toMatchObject({ phase: 'knockout', stageLabel: 'חצי גמר', played: 0, scheduled: 2, live: 0 })
    const { league, games } = playAll(start, [])
    expect(summarizeCompetition(league, games)).toMatchObject({ phase: 'done', stageLabel: 'הסתיימה', played: 3, championId: 'a' })
  })
})

describe('projected bracket', () => {
  const teams4 = ['a', 'b', 'c', 'd']

  it('shows the current table in the bracket mid-season without scheduling playoff games', () => {
    const l0: League = { ...base, kind: 'league', teamIds: teams4, playoffSize: 4, fixtures: [] }
    const l: League = { ...l0, fixtures: initialFixtures(l0).map((d) => ({ ...d, id: makeId(), gameId: null })) }
    // Before any result there is nothing to project.
    expect(bracket(l, [])![0]![0]!.home.projected).toBeNull()
    const first = l.fixtures[0]!
    const g = game('p1', first.homeTeamId, first.awayTeamId, 10, 4)
    const played: League = { ...l, fixtures: l.fixtures.map((f) => (f.id === first.id ? { ...f, gameId: 'p1' } : f)) }
    const tree = bracket(played, [g])!
    // Seed 1 (top of the table) is the winner, still only projected: no team is locked in and nothing is scheduled.
    expect(tree[0]![0]!.home.projected).toBe(first.homeTeamId)
    expect(tree[0]![0]!.home.teamId).toBeNull()
    expect(nextKnockoutFixtures(played, [g])).toEqual([])
  })

  it('locks the real seeds once the season ends', () => {
    const l0: League = { ...base, kind: 'league', teamIds: teams4, playoffSize: 4, fixtures: [] }
    const l: League = { ...l0, fixtures: initialFixtures(l0).map((d) => ({ ...d, id: makeId(), gameId: null })) }
    const games: Game[] = []
    const done: League = {
      ...l,
      fixtures: l.fixtures.map((f) => {
        const gid = `s-${f.id}`
        const homeWins = f.homeTeamId < f.awayTeamId
        games.push(game(gid, f.homeTeamId, f.awayTeamId, homeWins ? 10 : 8, homeWins ? 8 : 10))
        return { ...f, gameId: gid }
      }),
    }
    const side = bracket(done, games)![0]![0]!.home
    expect(side.teamId).toBe('a')
    expect(side.projected).toBeNull()
  })
})
