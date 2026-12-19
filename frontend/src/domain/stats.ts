import type { Game, Id, Side, StatKind } from '../models'
import { pointsFor } from './rules'

export interface StatLine {
  pts: number
  fgm: number
  fga: number
  tpm: number
  tpa: number
  ftm: number
  reb: number
  ast: number
  stl: number
  blk: number
  tov: number
  fouls: number
  seconds: number
}

export const emptyLine = (): StatLine => ({
  pts: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  reb: 0,
  ast: 0,
  stl: 0,
  blk: 0,
  tov: 0,
  fouls: 0,
  seconds: 0,
})

export function addLines(a: StatLine, b: StatLine): StatLine {
  const out = emptyLine()
  for (const k of Object.keys(out) as (keyof StatLine)[]) out[k] = a[k] + b[k]
  return out
}

function apply(line: StatLine, kind: StatKind, points: number): void {
  line.pts += points
  switch (kind) {
    case 'made1':
      line.ftm += 1
      break
    case 'made2':
      line.fgm += 1
      line.fga += 1
      break
    case 'made3':
      line.fgm += 1
      line.fga += 1
      line.tpm += 1
      line.tpa += 1
      break
    case 'miss2':
      line.fga += 1
      break
    case 'miss3':
      line.fga += 1
      line.tpa += 1
      break
    case 'reb':
      line.reb += 1
      break
    case 'ast':
      line.ast += 1
      break
    case 'stl':
      line.stl += 1
      break
    case 'blk':
      line.blk += 1
      break
    case 'tov':
      line.tov += 1
      break
    case 'foul':
      line.fouls += 1
      break
  }
}

export interface BoxScore {
  score: Record<Side, number>
  teamFouls: Record<Side, number>
  players: Map<Id, StatLine>
}

/** Event-sourced box score: the event list is the single source of truth, so undo = drop the last event. */
export function boxScore(game: Game): BoxScore {
  const score: Record<Side, number> = { home: 0, away: 0 }
  const teamFouls: Record<Side, number> = { home: 0, away: 0 }
  const players = new Map<Id, StatLine>()
  for (const id of [...game.home.playerIds, ...game.away.playerIds]) {
    const line = emptyLine()
    line.seconds = game.secondsPlayed[id] ?? 0
    players.set(id, line)
  }
  for (const e of game.events) {
    const pts = pointsFor(e.kind, game.scoring)
    score[e.side] += pts
    if (e.kind === 'foul') teamFouls[e.side] += 1
    if (e.playerId) {
      const line = players.get(e.playerId) ?? emptyLine()
      apply(line, e.kind, pts)
      players.set(e.playerId, line)
    }
  }
  return { score, teamFouls, players }
}

export type Outcome = 'win' | 'loss' | 'tie'

/** The score is level (whatever the game's status). */
export const isTied = (game: Game): boolean => {
  const { score } = boxScore(game)
  return score.home === score.away
}

export function winnerSide(game: Game): Side | null {
  if (game.status !== 'final') return null
  const { score } = boxScore(game)
  if (score.home === score.away) return null
  return score.home > score.away ? 'home' : 'away'
}

export function sideOf(game: Game, playerId: Id): Side | null {
  if (game.home.playerIds.includes(playerId)) return 'home'
  if (game.away.playerIds.includes(playerId)) return 'away'
  return null
}

export interface PlayerTotals {
  playerId: Id
  games: number
  wins: number
  losses: number
  line: StatLine
}

/** Career (or any subset of games) totals per player. Only final games count. */
export function playerTotals(games: Game[]): Map<Id, PlayerTotals> {
  const out = new Map<Id, PlayerTotals>()
  for (const g of games) {
    if (g.status !== 'final') continue
    const box = boxScore(g)
    const win = winnerSide(g)
    for (const [id, line] of box.players) {
      const side = sideOf(g, id)
      const t = out.get(id) ?? { playerId: id, games: 0, wins: 0, losses: 0, line: emptyLine() }
      t.games += 1
      if (win && side === win) t.wins += 1
      else if (win && side && side !== win) t.losses += 1
      t.line = addLines(t.line, line)
      out.set(id, t)
    }
  }
  return out
}

export interface TeamRecord {
  teamId: Id
  name: string
  played: number
  wins: number
  losses: number
  pointsFor: number
  pointsAgainst: number
}

/** Standings keyed by team id. Order: wins, then point differential, then points scored. */
export function standings(games: Game[]): TeamRecord[] {
  const map = new Map<Id, TeamRecord>()
  const get = (teamId: Id, name: string): TeamRecord => {
    const r = map.get(teamId) ?? { teamId, name, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 }
    map.set(teamId, r)
    return r
  }
  for (const g of games) {
    if (g.status !== 'final') continue
    const { score } = boxScore(g)
    const h = get(g.home.teamId, g.home.name)
    const a = get(g.away.teamId, g.away.name)
    h.played += 1
    a.played += 1
    h.pointsFor += score.home
    h.pointsAgainst += score.away
    a.pointsFor += score.away
    a.pointsAgainst += score.home
    if (score.home > score.away) {
      h.wins += 1
      a.losses += 1
    } else if (score.away > score.home) {
      a.wins += 1
      h.losses += 1
    }
  }
  return [...map.values()].sort((x, y) => y.wins - x.wins || y.pointsFor - y.pointsAgainst - (x.pointsFor - x.pointsAgainst) || y.pointsFor - x.pointsFor)
}

/**
 * Impact score for MVP: a simplified Hollinger "Game Score" adapted to pickup (no free-throw attempts tracked),
 * plus a bonus per win because in pickup winning decides who keeps the court.
 */
export function impactScore(t: Pick<PlayerTotals, 'wins' | 'line'>): number {
  const l = t.line
  const misses = l.fga - l.fgm
  return l.pts + 1.2 * l.reb + 1.5 * l.ast + 2 * l.stl + 2 * l.blk - 1.5 * l.tov - 0.5 * misses - 0.5 * l.fouls + 3 * t.wins
}

export function mvp(games: Game[]): PlayerTotals | null {
  let best: PlayerTotals | null = null
  for (const t of playerTotals(games).values()) {
    if (!best || impactScore(t) > impactScore(best)) best = t
  }
  return best && best.games > 0 ? best : null
}

export function pct(made: number, att: number): number | null {
  return att > 0 ? made / att : null
}

/** Rate per 10 minutes on court: pickup games are short, so "per 36" would exaggerate tiny samples. */
export function per10(value: number, seconds: number): number | null {
  return seconds >= 60 ? (value * 600) / seconds : null
}

export interface GameLogEntry {
  game: Game
  side: Side
  /** Points for and against, from the player's side. */
  scored: number
  allowed: number
  won: boolean | null
  line: StatLine
  /** When the game ended (or started), for sorting and the date column. */
  at: number
}

/** Every finished game the player was in, newest first, with their own line. */
export function playerGameLog(games: readonly Game[], playerId: Id): GameLogEntry[] {
  return games
    .flatMap((game): GameLogEntry[] => {
      const side = game.status === 'final' ? sideOf(game, playerId) : null
      if (!side) return []
      const box = boxScore(game)
      const other: Side = side === 'home' ? 'away' : 'home'
      const scored = box.score[side]
      const allowed = box.score[other]
      return [
        {
          game,
          side,
          scored,
          allowed,
          won: scored === allowed ? null : scored > allowed,
          line: box.players.get(playerId) ?? emptyLine(),
          at: game.endedAt ?? game.startedAt ?? game.createdAt,
        },
      ]
    })
    .sort((a, b) => b.at - a.at)
}
