import { describe, expect, it } from 'vitest'
import { champion, leagueTable, nextPlayoffFixtures, regularDone, roundRobin } from '../src/domain/league'
import type { Game, League, LeagueFixture } from '../src/models'

const teams = ['a', 'b', 'c', 'd', 'e']

function pairKey(h: string, a: string) {
  return [h, a].sort().join('-')
}

describe('round robin', () => {
  it.each([2, 3, 4, 5, 6, 7, 8])('every pair meets once per leg with %i teams, home/away within one', (n) => {
    const ids = Array.from({ length: n }, (_, i) => `t${i}`)
    const one = roundRobin(ids, 1)
    expect(one).toHaveLength((n * (n - 1)) / 2)
    expect(new Set(one.map((f) => pairKey(f.homeTeamId, f.awayTeamId))).size).toBe(one.length)
    for (const t of ids) {
      const home = one.filter((f) => f.homeTeamId === t).length
      const away = one.filter((f) => f.awayTeamId === t).length
      expect(Math.abs(home - away)).toBeLessThanOrEqual(1)
    }
    // Nobody plays twice in one round.
    const rounds = new Map<number, string[]>()
    for (const f of one) rounds.set(f.round, [...(rounds.get(f.round) ?? []), f.homeTeamId, f.awayTeamId])
    for (const list of rounds.values()) expect(new Set(list).size).toBe(list.length)
  })

  it('a second leg swaps home and away', () => {
    const two = roundRobin(teams, 2)
    expect(two).toHaveLength(20)
    for (const t of teams) expect(two.filter((f) => f.homeTeamId === t).length).toBe(4)
  })
})

// A finished game with the given score: one basket event per two points keeps it simple.
function game(id: string, home: string, away: string, homePts: number, awayPts: number): Game {
  const events = [
    ...Array.from({ length: homePts / 2 }, (_, i) => ({
      id: `${id}h${i}`,
      side: 'home' as const,
      playerId: null,
      kind: 'made2' as const,
      atSec: 0,
      createdAt: 0,
    })),
    ...Array.from({ length: awayPts / 2 }, (_, i) => ({
      id: `${id}a${i}`,
      side: 'away' as const,
      playerId: null,
      kind: 'made2' as const,
      atSec: 0,
      createdAt: 0,
    })),
  ]
  const side = (teamId: string) => ({ teamId, name: teamId, color: 'orange' as const, playerIds: [] })
  return {
    id,
    nightId: null,
    format: '5v5',
    scoring: 'classic',
    home: side(home),
    away: side(away),
    durationSec: 600,
    targetScore: null,
    elapsedSec: 600,
    secondsPlayed: {},
    onCourt: [],
    events,
    status: 'final',
    startedAt: 0,
    endedAt: 0,
    createdAt: 0,
  }
}

function leagueWith(teamIds: string[], playoffSize: 0 | 2 | 4): { league: League; games: Game[] } {
  const fixtures: LeagueFixture[] = roundRobin(teamIds, 1).map((f, i) => ({ ...f, id: `f${i}`, gameId: `g${i}` }))
  // Lower letter always wins by 2 points: a > b > c > d.
  const games = fixtures.map((f, i) => {
    const homeWins = f.homeTeamId < f.awayTeamId
    return game(`g${i}`, f.homeTeamId, f.awayTeamId, homeWins ? 10 : 8, homeWins ? 8 : 10)
  })
  const league: League = {
    id: 'l',
    name: 'L',
    teamIds,
    format: '5v5',
    scoring: 'classic',
    gameMinutes: 10,
    targetScore: null,
    legs: 1,
    playoffSize,
    fixtures,
    createdAt: 0,
  }
  return { league, games }
}

describe('league table and playoff', () => {
  it('ranks by wins and lists every team', () => {
    const { league, games } = leagueWith(['d', 'c', 'b', 'a'], 4)
    const table = leagueTable(league, games)
    expect(table.map((r) => r.teamId)).toEqual(['a', 'b', 'c', 'd'])
    expect(table[0]).toMatchObject({ played: 3, wins: 3, losses: 0, pointsFor: 30, pointsAgainst: 24 })
    expect(regularDone(league, games)).toBe(true)
  })

  it('breaks a tie on wins by the game between the tied teams', () => {
    const fixtures: LeagueFixture[] = [
      { id: 'f1', stage: 'regular', round: 1, homeTeamId: 'x', awayTeamId: 'y', gameId: 'g1' },
      { id: 'f2', stage: 'regular', round: 2, homeTeamId: 'y', awayTeamId: 'z', gameId: 'g2' },
      { id: 'f3', stage: 'regular', round: 3, homeTeamId: 'z', awayTeamId: 'w', gameId: 'g3' },
    ]
    // x and z both have one win; z has the bigger point difference but x... did not play z, so h2h is 0-0.
    // y beat z head to head with the same one win, so y ranks above z.
    const games = [game('g1', 'x', 'y', 10, 30), game('g2', 'y', 'z', 4, 2), game('g3', 'z', 'w', 40, 2)]
    const league: League = {
      id: 'l',
      name: 'L',
      teamIds: ['x', 'y', 'z', 'w'],
      format: '5v5',
      scoring: 'classic',
      gameMinutes: 10,
      targetScore: null,
      legs: 1,
      playoffSize: 0,
      fixtures,
      createdAt: 0,
    }
    const order = leagueTable(league, games).map((r) => r.teamId)
    expect(order.indexOf('y')).toBeLessThan(order.indexOf('z'))
  })

  it('seeds semis 1v4 and 2v3, then the final from the semi winners', () => {
    const { league, games } = leagueWith(['a', 'b', 'c', 'd', 'e'], 4)
    const semis = nextPlayoffFixtures(league, games)
    expect(semis.map((f) => [f.homeTeamId, f.awayTeamId])).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ])
    const withSemis: League = { ...league, fixtures: [...league.fixtures, ...semis.map((f, i) => ({ ...f, id: `s${i}`, gameId: `sg${i}` }))] }
    const semiGames = [game('sg0', 'a', 'd', 6, 10), game('sg1', 'b', 'c', 10, 2)]
    const final = nextPlayoffFixtures(withSemis, [...games, ...semiGames])
    expect(final).toEqual([{ stage: 'final', round: 1, homeTeamId: 'd', awayTeamId: 'b' }])
    const done: League = { ...withSemis, fixtures: [...withSemis.fixtures, { ...final[0]!, id: 'fin', gameId: 'fg' }] }
    expect(champion(done, [...games, ...semiGames, game('fg', 'd', 'b', 12, 4)])).toBe('d')
  })

  it('with no playoff the table leader is champion once every game is played', () => {
    const { league, games } = leagueWith(['c', 'a', 'b'], 0)
    expect(nextPlayoffFixtures(league, games)).toEqual([])
    expect(champion(league, games)).toBe('a')
    expect(champion(league, games.slice(1))).toBeNull()
  })
})
