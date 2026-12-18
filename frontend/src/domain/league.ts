import type { Game, Id, League, LeagueFixture } from '../models'
import { boxScore, winnerSide } from './stats'

export interface FixtureDraft {
  stage: LeagueFixture['stage']
  round: number
  homeTeamId: Id
  awayTeamId: Id
}

/**
 * Round robin by the circle method: one team stays fixed and the rest rotate, so every pair meets exactly once
 * per leg in n-1 rounds (n rounded up to even; the dummy slot is a bye). Only the fixed team's game alternates
 * home and away, which keeps every team's home count within one of its away count. A second leg repeats the
 * schedule with home and away swapped.
 */
export function roundRobin(teamIds: readonly Id[], legs: 1 | 2): FixtureDraft[] {
  const teams: (Id | null)[] = [...teamIds]
  if (teams.length < 2) return []
  if (teams.length % 2 === 1) teams.push(null)
  const n = teams.length
  const rounds = n - 1
  const out: FixtureDraft[] = []
  const rotating = teams.slice(1)
  for (let r = 0; r < rounds; r++) {
    // Rotate clockwise (the last slot moves to the front), the same order as the API's RoundRobin.cs.
    const shift = r % rotating.length
    const order = [teams[0] ?? null, ...rotating.slice(rotating.length - shift), ...rotating.slice(0, rotating.length - shift)]
    for (let i = 0; i < n / 2; i++) {
      const a = order[i] ?? null
      const b = order[n - 1 - i] ?? null
      if (a === null || b === null) continue
      const swap = i === 0 && r % 2 === 1
      out.push({ stage: 'regular', round: r + 1, homeTeamId: swap ? b : a, awayTeamId: swap ? a : b })
    }
  }
  if (legs === 1) return out
  return [...out, ...out.map((f) => ({ ...f, round: f.round + rounds, homeTeamId: f.awayTeamId, awayTeamId: f.homeTeamId }))]
}

export interface TableRow {
  teamId: Id
  played: number
  wins: number
  losses: number
  pointsFor: number
  pointsAgainst: number
}

const gameById = (games: readonly Game[]) => new Map(games.map((g) => [g.id, g]))

/** The finished game of a fixture, or null while it is unplayed or still live. */
export function fixtureGame(f: LeagueFixture, games: ReadonlyMap<Id, Game>): Game | null {
  const g = f.gameId ? games.get(f.gameId) : undefined
  return g && g.status === 'final' ? g : null
}

/** The winning team of a finished fixture (null for unplayed or tied). */
export function fixtureWinner(f: LeagueFixture, games: ReadonlyMap<Id, Game>): Id | null {
  const g = fixtureGame(f, games)
  if (!g) return null
  const side = winnerSide(g)
  return side === null ? null : g[side].teamId
}

/**
 * League table from regular-season games only. Every league team has a row, played or not.
 * Order: wins, then head-to-head wins among the tied teams, then point difference, then points scored.
 */
export function leagueTable(league: League, games: readonly Game[]): TableRow[] {
  const byId = gameById(games)
  const rows = new Map<Id, TableRow>(league.teamIds.map((id) => [id, { teamId: id, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 }]))
  const results: { winner: Id; loser: Id }[] = []
  for (const f of league.fixtures) {
    if (f.stage !== 'regular') continue
    const g = fixtureGame(f, byId)
    const home = rows.get(f.homeTeamId)
    const away = rows.get(f.awayTeamId)
    if (!g || !home || !away) continue
    const { score } = boxScore(g)
    // The game stores its own sides; map them back to the fixture's teams.
    const homeScore = g.home.teamId === f.homeTeamId ? score.home : score.away
    const awayScore = g.home.teamId === f.homeTeamId ? score.away : score.home
    home.played++
    away.played++
    home.pointsFor += homeScore
    home.pointsAgainst += awayScore
    away.pointsFor += awayScore
    away.pointsAgainst += homeScore
    if (homeScore > awayScore) {
      home.wins++
      away.losses++
      results.push({ winner: home.teamId, loser: away.teamId })
    } else if (awayScore > homeScore) {
      away.wins++
      home.losses++
      results.push({ winner: away.teamId, loser: home.teamId })
    }
  }
  const all = [...rows.values()]
  const h2h = (row: TableRow) => {
    const tied = new Set(all.filter((r) => r.wins === row.wins).map((r) => r.teamId))
    return results.filter((r) => r.winner === row.teamId && tied.has(r.loser)).length
  }
  const diff = (r: TableRow) => r.pointsFor - r.pointsAgainst
  const order = new Map(league.teamIds.map((id, i) => [id, i]))
  return all.sort(
    (a, b) => b.wins - a.wins || h2h(b) - h2h(a) || diff(b) - diff(a) || b.pointsFor - a.pointsFor || (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0),
  )
}

export const regularDone = (league: League, games: readonly Game[]): boolean => {
  const byId = gameById(games)
  const regular = league.fixtures.filter((f) => f.stage === 'regular')
  return regular.length > 0 && regular.every((f) => fixtureGame(f, byId) !== null)
}

/** Whether any league game was started; after that the team list is fixed. */
export const leagueStarted = (league: League): boolean => league.fixtures.some((f) => f.gameId !== null)

/** Playoff games to create now: semis from the table (1v4, 2v3) or the final, once the previous stage is decided. */
export function nextPlayoffFixtures(league: League, games: readonly Game[]): FixtureDraft[] {
  if (league.playoffSize === 0 || !regularDone(league, games)) return []
  const byId = gameById(games)
  const semis = league.fixtures.filter((f) => f.stage === 'semi')
  const hasFinal = league.fixtures.some((f) => f.stage === 'final')
  const seeds = leagueTable(league, games).map((r) => r.teamId)
  if (league.playoffSize === 4 && seeds.length >= 4 && semis.length === 0) {
    const [s1, s2, s3, s4] = seeds as [Id, Id, Id, Id]
    return [
      { stage: 'semi', round: 1, homeTeamId: s1, awayTeamId: s4 },
      { stage: 'semi', round: 1, homeTeamId: s2, awayTeamId: s3 },
    ]
  }
  if (hasFinal) return []
  if (league.playoffSize === 2 || seeds.length < 4) {
    const [s1, s2] = seeds
    return s1 && s2 ? [{ stage: 'final', round: 1, homeTeamId: s1, awayTeamId: s2 }] : []
  }
  const winners = semis.map((f) => fixtureWinner(f, byId))
  const [w1, w2] = winners
  return winners.length === 2 && w1 && w2 ? [{ stage: 'final', round: 1, homeTeamId: w1, awayTeamId: w2 }] : []
}

/** The league champion: the final's winner, or the table leader when there is no playoff and the season is done. */
export function champion(league: League, games: readonly Game[]): Id | null {
  const byId = gameById(games)
  const final = league.fixtures.find((f) => f.stage === 'final')
  if (final) return fixtureWinner(final, byId)
  if (league.playoffSize === 0 && regularDone(league, games)) return leagueTable(league, games)[0]?.teamId ?? null
  return null
}
