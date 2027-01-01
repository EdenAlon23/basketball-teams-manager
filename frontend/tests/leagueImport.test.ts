import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { champion, competitionPhase, groupTables, initialFixtures, leagueTable, splitGroups, syncKnockout } from '../src/domain/league'
import type { AppData, CompetitionKind, Game, League, PlayoffSize } from '../src/models'
import { DEFAULT_SETTINGS } from '../src/store/useData'
import { parseAppData } from '../src/services/backup'
import { game } from './helpers/games'

// Stage 5: the server moves the leagues that are still inside a team's data into its tables. This writes team data
// the way the app saves it (leagues part-played, a live game, a league from before tournaments, a team deleted after
// the league began) together with what the app shows for each league; the server's import test loads that data and
// must show the same. Regenerate after changing src/domain/league.ts: UPDATE_SCHEMA=1 npm test
const FIXTURE_FILE = fileURLToPath(new URL('../../backend/tests/Pickup.Api.IntegrationTests/Fixtures/league-import.json', import.meta.url))

function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const uuid = (n: number) => `00000000-0000-4000-9000-${n.toString(16).padStart(12, '0')}`

interface Shape {
  kind: CompetitionKind
  teams: number
  playoffSize: PlayoffSize
  groupCount: number
  advance: 1 | 2
  legs: 1 | 2
  /** How many rounds of play before the data is saved. */
  rounds: number
}

const SHAPES: Shape[] = [
  { kind: 'league', teams: 5, playoffSize: 4, groupCount: 0, advance: 2, legs: 1, rounds: 3 },
  { kind: 'league', teams: 4, playoffSize: 2, groupCount: 0, advance: 2, legs: 2, rounds: 30 },
  { kind: 'tournament', teams: 6, playoffSize: 0, groupCount: 2, advance: 2, legs: 1, rounds: 3 },
  { kind: 'cup', teams: 5, playoffSize: 0, groupCount: 0, advance: 2, legs: 1, rounds: 1 },
]

function build() {
  const rnd = random(20261222)
  let next = 1
  const players = Array.from({ length: 4 }, () => ({
    id: uuid(next++),
    name: 'שחקן',
    nickname: '',
    jerseyNumber: null,
    position: 'PG' as const,
    skill: 5,
    heightCm: null,
    createdAt: 0,
  }))
  const teamIds = Array.from({ length: 6 }, () => uuid(next++))
  // The last team was deleted after the leagues began: leagues still show it.
  const deleted = teamIds[5]!
  const teams = teamIds
    .filter((id) => id !== deleted)
    .map((id, i) => ({ id, name: `קבוצה ${i + 1}`, color: 'orange' as const, playerIds: i === 0 ? [players[0]!.id] : [], saved: true, createdAt: 0 }))
  let games: Game[] = []
  const leagues: League[] = []
  for (const [index, shape] of SHAPES.entries()) {
    const ids = shape.teams === 6 ? teamIds : teamIds.slice(0, shape.teams)
    let league: League = {
      id: uuid(next++),
      name: `תחרות ${index + 1}`,
      kind: shape.kind,
      teamIds: ids,
      groups: shape.kind === 'tournament' ? splitGroups(ids, shape.groupCount) : [],
      legs: shape.legs,
      playoffSize: shape.playoffSize,
      advance: shape.advance,
      format: '5v5',
      scoring: 'classic',
      gameMinutes: index === 3 ? 0 : 10,
      targetScore: index === 3 ? 21 : null,
      createdAt: index,
      periods: index === 2 ? 4 : 1,
      shotClockSec: 24,
      fixtures: [],
    }
    league = { ...league, fixtures: initialFixtures(league).map((d) => ({ ...d, id: uuid(next++), gameId: null })) }
    league = syncKnockout(league, games, () => uuid(next++))
    for (let r = 0; r < shape.rounds; r++) {
      for (const f of league.fixtures.filter((x) => x.gameId === null)) {
        if (rnd() < 0.4) continue
        const gid = uuid(next++)
        const a = 2 * Math.floor(rnd() * 8)
        let b = 2 * Math.floor(rnd() * 8)
        if (f.stage === 'ko' && a === b) b += 2
        const played = game(gid, f.homeTeamId, f.awayTeamId, a, b)
        // Event ids as the app makes them, and one with a player, so the server links it to the player's row.
        const events = played.events.map((e, i) => ({ ...e, id: uuid(next++), playerId: i === 0 && f.homeTeamId === teamIds[0] ? players[0]!.id : null, atSec: i * 7 }))
        games = [...games, { ...played, events }]
        league = { ...league, fixtures: league.fixtures.map((x) => (x.id === f.id ? { ...x, gameId: gid } : x)) }
      }
      league = syncKnockout(league, games, () => uuid(next++))
    }
    leagues.push(league)
  }

  // One game still in play: it moves over as live, with its events, and is not counted in the table.
  const open = leagues[0]!.fixtures.find((f) => f.gameId === null)!
  const liveId = uuid(next++)
  const live: Game = { ...game(liveId, open.homeTeamId, open.awayTeamId, 4, 2), status: 'live', endedAt: null, elapsedSec: 130 }
  games = [...games, { ...live, events: live.events.map((e) => ({ ...e, id: uuid(next++) })) }]
  leagues[0] = { ...leagues[0]!, fixtures: leagues[0]!.fixtures.map((f) => (f.id === open.id ? { ...f, gameId: liveId } : f)) }

  // A pickup game of a session: it stays in the team's data.
  const nightGame = { ...game(uuid(next++), teamIds[0]!, teamIds[1]!, 6, 4), nightId: uuid(next++) }
  const night = {
    id: nightGame.nightId,
    title: 'מפגש',
    date: '2026-12-01',
    location: '',
    format: '5v5' as const,
    scoring: 'classic' as const,
    gameMinutes: 10,
    targetScore: null,
    shuffleMode: 'random' as const,
    attendeeIds: [],
    teamIds: [],
    gameIds: [nightGame.id],
    status: 'closed' as const,
    createdAt: 0,
  }

  // A league saved before tournaments existed: no kind, and the playoff as 'semi' and 'final' stages.
  const legacyTeams = teamIds.slice(0, 4)
  const legacyId = uuid(next++)
  const legacyGames: Game[] = []
  const regular = initialFixtures({ kind: 'league', teamIds: legacyTeams, groups: [], legs: 1 }).map((d) => {
    const gid = uuid(next++)
    legacyGames.push(game(gid, d.homeTeamId, d.awayTeamId, 2 * Math.floor(rnd() * 8), 2 * Math.floor(rnd() * 8)))
    return { ...d, id: uuid(next++), gameId: gid }
  })
  const asLeague: League = {
    id: legacyId,
    name: 'ליגה ישנה',
    kind: 'league',
    teamIds: legacyTeams,
    groups: [],
    advance: 2,
    format: '5v5',
    scoring: 'classic',
    gameMinutes: 12,
    targetScore: null,
    legs: 1,
    playoffSize: 4,
    fixtures: regular,
    createdAt: 9,
  }
  const [s1, s2, s3, s4] = leagueTable(asLeague, legacyGames).map((r) => r.teamId)
  const semiA = uuid(next++)
  const semiB = uuid(next++)
  legacyGames.push(game(semiA, s1!, s4!, 10, 4), game(semiB, s2!, s3!, 2, 8))
  const legacy = {
    id: legacyId,
    name: 'ליגה ישנה',
    teamIds: legacyTeams,
    format: '5v5',
    scoring: 'classic',
    gameMinutes: 12,
    targetScore: null,
    legs: 1,
    playoffSize: 4,
    fixtures: [
      ...regular,
      { id: uuid(next++), stage: 'semi', round: 1, homeTeamId: s1!, awayTeamId: s4!, gameId: semiA },
      { id: uuid(next++), stage: 'semi', round: 1, homeTeamId: s2!, awayTeamId: s3!, gameId: semiB },
      { id: uuid(next++), stage: 'final', round: 1, homeTeamId: s1!, awayTeamId: s3!, gameId: null },
    ],
    createdAt: 9,
  }

  const doc = {
    version: 1 as const,
    players,
    teams,
    nights: [night],
    games: [...games, ...legacyGames, nightGame],
    leagues: [...leagues, legacy],
    settings: { ...DEFAULT_SETTINGS, introSeen: true },
  }
  return { doc, keptGameIds: [nightGame.id], liveGameId: liveId }
}

function expected(data: AppData) {
  const games = data.games
  return (data.leagues ?? []).map((league) => ({
    id: league.id,
    fixtures: [...league.fixtures]
      .map((f) => ({ id: f.id, stage: f.stage, round: f.round, slot: f.slot ?? null, group: f.group ?? null, home: f.homeTeamId, away: f.awayTeamId, gameId: f.gameId }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    table: league.kind === 'league' ? leagueTable(league, games) : null,
    groupTables: league.kind === 'tournament' ? groupTables(league, games) : null,
    champion: champion(league, games),
    phase: competitionPhase(league, games),
    events: Object.fromEntries(league.fixtures.filter((f) => f.gameId).map((f) => [f.id, games.find((g) => g.id === f.gameId)?.events.length ?? 0])),
  }))
}

function generate() {
  const { doc, keptGameIds, liveGameId } = build()
  const parsed = parseAppData({ ...doc, photos: {} })
  if (!parsed.ok) throw new Error(parsed.error)
  return { doc, keptGameIds, liveGameId, leagues: expected(parsed.data) }
}

describe('leagues still inside team data move to the server', () => {
  it('the server shows them the way the app did', () => {
    const generated = `${JSON.stringify(generate())}\n`
    if (process.env.UPDATE_SCHEMA === '1') writeFileSync(FIXTURE_FILE, generated)
    expect(readFileSync(FIXTURE_FILE, 'utf8')).toBe(generated)
  })
})
