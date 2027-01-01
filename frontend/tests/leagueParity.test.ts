import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  bracket,
  champion,
  competitionPhase,
  groupTables,
  initialFixtures,
  knockoutSeeds,
  leagueTable,
  projectedSeeds,
  splitGroups,
  syncKnockout,
} from '../src/domain/league'
import type { CompetitionKind, Game, League, LeagueFixture, PlayoffSize } from '../src/models'
import { game } from './helpers/games'

// The server runs the same competition rules (backend/src/Pickup.Services/Competitions/LeagueRules.cs). This test
// plays random competitions with the app's rules and writes what the app shows at every step; the server's tests
// replay the same steps and must agree. Regenerate after changing src/domain/league.ts: UPDATE_SCHEMA=1 npm test
const FIXTURE_FILE = fileURLToPath(new URL('../../backend/tests/Pickup.Services.Tests/Fixtures/league-parity.json', import.meta.url))

/** A small seeded random generator (mulberry32), so the file only changes when the rules do. */
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

interface Shape {
  kind: CompetitionKind
  teams: number
  playoffSize: PlayoffSize
  groupCount: number
  advance: 1 | 2
  legs: 1 | 2
}

const SHAPES: Shape[] = [
  { kind: 'league', teams: 4, playoffSize: 0, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'league', teams: 5, playoffSize: 4, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'league', teams: 6, playoffSize: 6, groupCount: 0, advance: 2, legs: 2 },
  { kind: 'league', teams: 7, playoffSize: 2, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'league', teams: 9, playoffSize: 8, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'tournament', teams: 6, playoffSize: 0, groupCount: 2, advance: 2, legs: 1 },
  { kind: 'tournament', teams: 9, playoffSize: 0, groupCount: 3, advance: 2, legs: 1 },
  { kind: 'tournament', teams: 8, playoffSize: 0, groupCount: 4, advance: 1, legs: 2 },
  { kind: 'cup', teams: 5, playoffSize: 0, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'cup', teams: 8, playoffSize: 0, groupCount: 0, advance: 2, legs: 1 },
  { kind: 'cup', teams: 11, playoffSize: 0, groupCount: 0, advance: 2, legs: 1 },
]

const side = (s: { teamId: string | null; seed: number | null; projected?: string | null }) => ({
  teamId: s.teamId,
  seed: s.seed,
  projected: s.projected ?? null,
})

function state(league: League, games: Game[]) {
  const byId = new Map(games.map((g) => [g.id, g]))
  return league.fixtures.map((f: LeagueFixture) => {
    const g = f.gameId ? byId.get(f.gameId) : undefined
    const final = g && g.status === 'final' ? scoreOf(g, f) : null
    return {
      id: f.id,
      stage: f.stage,
      round: f.round,
      slot: f.slot ?? 0,
      group: f.group ?? null,
      home: f.homeTeamId,
      away: f.awayTeamId,
      started: f.gameId !== null,
      final,
    }
  })
}

function scoreOf(g: Game, f: LeagueFixture) {
  const pts = (s: 'home' | 'away') => g.events.filter((e) => e.side === s).length * 2
  return g.home.teamId === f.homeTeamId ? { home: pts('home'), away: pts('away') } : { home: pts('away'), away: pts('home') }
}

function snapshot(league: League, games: Game[]) {
  const makeId = () => 'new'
  const synced = syncKnockout(league, games, makeId)
  const kept = new Set(synced.fixtures.map((f) => f.id))
  const tree = bracket(league, games)
  return {
    fixtures: state(league, games),
    expect: {
      table: league.kind === 'league' ? leagueTable(league, games) : null,
      groupTables: league.kind === 'tournament' ? groupTables(league, games) : null,
      seeds: knockoutSeeds(league, games),
      projected: projectedSeeds(league, games),
      bracket:
        tree?.map((round) =>
          round.map((m) => ({ round: m.round, slot: m.slot, home: side(m.home), away: side(m.away), fixtureId: m.fixture?.id ?? null, winner: m.winner, bye: m.bye })),
        ) ?? null,
      stale: league.fixtures.filter((f) => !kept.has(f.id)).map((f) => f.id),
      added: synced.fixtures.filter((f) => f.id === 'new').map((f) => ({ round: f.round, slot: f.slot ?? 0, home: f.homeTeamId, away: f.awayTeamId })),
      champion: champion(league, games),
      phase: competitionPhase(league, games),
    },
  }
}

function scenarios() {
  const rnd = random(20261222)
  let next = 1
  const out = []
  for (const [index, shape] of SHAPES.entries()) {
    const teamIds = Array.from({ length: shape.teams }, () => uuid(next++))
    const groups = shape.kind === 'tournament' ? splitGroups(teamIds, shape.groupCount) : []
    const spec = { kind: shape.kind, teamIds, groups, legs: shape.legs, playoffSize: shape.playoffSize, advance: shape.advance }
    let league: League = {
      id: `c${index}`,
      name: 'C',
      format: '5v5',
      scoring: 'classic',
      gameMinutes: 10,
      targetScore: null,
      createdAt: 0,
      ...spec,
      fixtures: [],
    }
    league = { ...league, fixtures: initialFixtures(league).map((d) => ({ ...d, id: uuid(next++), gameId: null })) }
    let games: Game[] = []
    league = syncKnockout(league, games, () => uuid(next++))
    const steps = [snapshot(league, games)]
    for (let guard = 0; guard < 200; guard++) {
      const open = league.fixtures.filter((f) => f.gameId === null)
      if (!open.length) break
      // Play a random handful; season and group games may tie (they count as played, no winner), knockout ones not.
      for (const f of open) {
        if (rnd() < 0.45) continue
        const gid = uuid(next++)
        const a = 2 * Math.floor(rnd() * 8)
        let b = 2 * Math.floor(rnd() * 8)
        if (f.stage === 'ko' && a === b) b += 2
        games = [...games, game(gid, f.homeTeamId, f.awayTeamId, a, b)]
        league = { ...league, fixtures: league.fixtures.map((x) => (x.id === f.id ? { ...x, gameId: gid } : x)) }
      }
      // Before the bracket moves on, a snapshot shows what sync has to do.
      steps.push(snapshot(league, games))
      league = syncKnockout(league, games, () => uuid(next++))
    }
    steps.push(snapshot(league, games))
    out.push({ spec, steps })
  }
  return out
}

describe('competition rules shared with the server', () => {
  it('the server replays the same competitions as the app', () => {
    const generated = `${JSON.stringify(scenarios())}\n`
    if (process.env.UPDATE_SCHEMA === '1') writeFileSync(FIXTURE_FILE, generated)
    expect(readFileSync(FIXTURE_FILE, 'utf8')).toBe(generated)
  })
})
