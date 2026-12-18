import { describe, expect, it } from 'vitest'
import { createRng } from '../src/domain/rng'
import { shuffleTeams, skillSpread, suggestTeamCount, type ShufflePlayer } from '../src/domain/shuffle'
import { boxScore, mvp, standings, winnerSide } from '../src/domain/stats'
import { cosine, similarPlayers } from '../src/domain/similarity'
import { pointsFor, POSITION_GROUP } from '../src/domain/rules'
import type { Game, GameEvent, Position, StatKind } from '../src/models'

const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C']
const makePlayers = (n: number, seed = 1): ShufflePlayer[] => {
  const rng = createRng(seed)
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    skill: 1 + Math.floor(rng() * 10),
    position: positions[i % 5] as Position,
  }))
}

/** Brute force over every equal split: the true optimum the heuristic is measured against. */
function optimalTwoTeamSpread(skills: number[]): number {
  const n = skills.length
  const sum = skills.reduce((a, b) => a + b, 0)
  let best = Infinity
  for (let mask = 0; mask < 1 << n; mask++) {
    let count = 0
    let s = 0
    for (let i = 0; i < n; i++)
      if (mask & (1 << i)) {
        count++
        s += skills[i] ?? 0
      }
    if (count === Math.floor(n / 2)) best = Math.min(best, Math.abs(sum - 2 * s))
  }
  return best
}

describe('shuffleTeams', () => {
  it('uses every player exactly once (no bench when teamSize is null)', () => {
    for (const mode of ['random', 'balanced', 'positions'] as const) {
      for (let n = 2; n <= 20; n++) {
        const players = makePlayers(n, n)
        const r = shuffleTeams(players, { mode, teamCount: 2 + (n % 3), teamSize: null }, createRng(n))
        const ids = r.teams.flat()
        expect(new Set(ids).size).toBe(n)
        expect(ids.length).toBe(n)
        const sizes = r.teams.map((t) => t.length)
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1)
      }
    }
  })

  it('benches extra players when the team size is fixed', () => {
    const r = shuffleTeams(makePlayers(13), { mode: 'balanced', teamCount: 4, teamSize: 3 }, createRng(7))
    expect(r.teams.every((t) => t.length === 3)).toBe(true)
    expect(r.bench).toHaveLength(1)
  })

  it('balanced mode beats random and usually hits the brute-force optimum', () => {
    let balancedTotal = 0
    let randomTotal = 0
    let optimalHits = 0
    for (let seed = 1; seed <= 50; seed++) {
      const players = makePlayers(10, seed)
      const skill = (id: string): number => players.find((p) => p.id === id)?.skill ?? 0
      const b = shuffleTeams(players, { mode: 'balanced', teamCount: 2, teamSize: null }, createRng(seed))
      const r = shuffleTeams(players, { mode: 'random', teamCount: 2, teamSize: null }, createRng(seed))
      balancedTotal += skillSpread(b.teams, skill)
      randomTotal += skillSpread(r.teams, skill)
      const spread = skillSpread(b.teams, skill)
      const best = optimalTwoTeamSpread(players.map((p) => p.skill))
      expect(spread).toBeLessThanOrEqual(best + 2)
      if (spread === best) optimalHits++
    }
    expect(balancedTotal).toBeLessThan(randomTotal)
    expect(optimalHits).toBeGreaterThanOrEqual(40)
  })

  it('positions mode spreads each position group within one of each other', () => {
    const players = makePlayers(15, 3)
    const r = shuffleTeams(players, { mode: 'positions', teamCount: 3, teamSize: null }, createRng(3))
    for (const group of ['guard', 'forward', 'big'] as const) {
      const counts = r.teams.map((t) => t.filter((id) => POSITION_GROUP[players.find((p) => p.id === id)?.position ?? 'PG'] === group).length)
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
    }
  })

  it('suggests full teams and at least two', () => {
    expect(suggestTeamCount(10, 5)).toBe(2)
    expect(suggestTeamCount(14, 3)).toBe(4)
    expect(suggestTeamCount(3, 5)).toBe(2)
  })
})

let n = 0
const ev = (side: 'home' | 'away', playerId: string | null, kind: StatKind): GameEvent => ({
  id: `e${n++}`,
  side,
  playerId,
  kind,
  atSec: 0,
  createdAt: 0,
})
const game = (events: GameEvent[], over: Partial<Game> = {}): Game => ({
  id: 'g',
  nightId: 'n',
  format: '2v2',
  scoring: 'classic',
  home: { teamId: 'A', name: 'A', color: 'orange', playerIds: ['a1', 'a2'] },
  away: { teamId: 'B', name: 'B', color: 'blue', playerIds: ['b1', 'b2'] },
  durationSec: 600,
  targetScore: null,
  elapsedSec: 600,
  secondsPlayed: { a1: 600, a2: 600, b1: 600, b2: 600 },
  onCourt: [],
  events,
  status: 'final',
  startedAt: 0,
  endedAt: 0,
  createdAt: 0,
  ...over,
})

describe('scoring and box score', () => {
  it('counts points by scoring system', () => {
    expect(pointsFor('made3', 'classic')).toBe(3)
    expect(pointsFor('made3', 'street')).toBe(2)
    expect(pointsFor('made2', 'street')).toBe(1)
    expect(pointsFor('reb', 'classic')).toBe(0)
  })

  it('builds score, team fouls and lines from events', () => {
    const g = game([ev('home', 'a1', 'made3'), ev('home', 'a1', 'miss2'), ev('away', 'b1', 'made2'), ev('away', 'b2', 'foul')])
    const box = boxScore(g)
    expect(box.score).toEqual({ home: 3, away: 2 })
    expect(box.teamFouls.away).toBe(1)
    expect(box.players.get('a1')).toMatchObject({ pts: 3, fgm: 1, fga: 2, tpm: 1, tpa: 1 })
    expect(winnerSide(g)).toBe('home')
  })

  it('ranks standings by wins then point differential', () => {
    const g1 = game([ev('home', 'a1', 'made2')])
    const g2 = game([ev('away', 'b1', 'made3'), ev('away', 'b1', 'made3')])
    const g3 = game([ev('home', 'a2', 'made2')], {
      away: { teamId: 'C', name: 'C', color: 'red', playerIds: ['c1'] },
      secondsPlayed: {},
    })
    const s = standings([g1, g2, g3])
    expect(s[0]?.teamId).toBe('A')
    expect(s[0]?.wins).toBe(2)
  })

  it('MVP prefers the productive winner', () => {
    const g = game([ev('home', 'a1', 'made2'), ev('home', 'a1', 'ast'), ev('home', 'a1', 'reb'), ev('away', 'b1', 'made2'), ev('home', 'a2', 'made1')])
    expect(mvp([g])?.playerId).toBe('a1')
  })

  it('ignores games that are not final', () => {
    expect(mvp([game([ev('home', 'a1', 'made2')], { status: 'live' })])).toBeNull()
  })
})

describe('similarity', () => {
  it('cosine of identical vectors is 1 and opposite is -1', () => {
    expect(cosine([1, 2, 3], [1, 2, 3])).toBeCloseTo(1)
    expect(cosine([1, -1], [-1, 1])).toBeCloseTo(-1)
  })

  it('pairs players with the same per-minute profile even when minutes differ', () => {
    const line = (pts: number, ast: number, reb: number, seconds: number) => ({
      pts,
      fgm: 0,
      fga: pts,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      reb,
      ast,
      stl: 0,
      blk: 0,
      tov: 0,
      fouls: 0,
      seconds,
    })
    const totals = [
      { playerId: 'scorer', games: 1, wins: 0, losses: 0, line: line(20, 1, 2, 1200) },
      { playerId: 'scorer-bench', games: 1, wins: 0, losses: 0, line: line(10, 0.5, 1, 600) },
      { playerId: 'passer', games: 1, wins: 0, losses: 0, line: line(2, 10, 2, 1200) },
      { playerId: 'big', games: 1, wins: 0, losses: 0, line: line(4, 1, 12, 1200) },
    ]
    const res = similarPlayers(totals, 'scorer')
    expect(res[0]?.playerId).toBe('scorer-bench')
    expect(res[0]?.score).toBeGreaterThan(90)
  })

  it('leaves out players with too few minutes', () => {
    const tiny = { pts: 1, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fouls: 0, seconds: 30 }
    expect(similarPlayers([{ playerId: 'x', games: 1, wins: 0, losses: 0, line: tiny }], 'x')).toEqual([])
  })
})

describe('winner stays rotation', () => {
  it('keeps the winner and brings in the team that waited longest', async () => {
    const { suggestNextMatchup } = await import('../src/domain/rotation')
    const g1 = game([ev('home', 'a1', 'made2')], {
      home: { teamId: 'A', name: 'A', color: 'orange', playerIds: ['a1'] },
      away: { teamId: 'B', name: 'B', color: 'blue', playerIds: ['b1'] },
    })
    expect(suggestNextMatchup(['A', 'B', 'C'], [])).toEqual(['A', 'B'])
    expect(suggestNextMatchup(['A', 'B', 'C'], [g1])).toEqual(['A', 'C'])
    const g2 = game([ev('away', 'c1', 'made2')], {
      home: { teamId: 'A', name: 'A', color: 'orange', playerIds: ['a1'] },
      away: { teamId: 'C', name: 'C', color: 'red', playerIds: ['c1'] },
    })
    expect(suggestNextMatchup(['A', 'B', 'C'], [g1, g2])).toEqual(['C', 'B'])
  })
})
