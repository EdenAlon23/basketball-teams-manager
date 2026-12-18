import type { Game, Player } from '../models'
import { addLines, emptyLine, playerTotals, type PlayerTotals } from './stats'

/** One team's part of a public profile, after the server removed everyone else. */
export interface ProfileTeamInput {
  teamName: string
  playerRef: string
  data: unknown
}

export interface ProfileSummary {
  /** The player record from the first team that has one (name, photo, position...). */
  player: Player | null
  photo: string | null
  total: PlayerTotals
  perTeam: { teamName: string; totals: PlayerTotals }[]
}

interface ProfileData {
  players?: Player[]
  games?: Game[]
  photos?: Record<string, string>
}

const asData = (data: unknown): ProfileData => (data && typeof data === 'object' ? (data as ProfileData) : {})

/** Career totals across every team the player linked, plus a line per team. Pure: reuses the app's stat rules. */
export function summarizeProfile(teams: readonly ProfileTeamInput[]): ProfileSummary {
  let player: Player | null = null
  let photo: string | null = null
  const total: PlayerTotals = { playerId: '', games: 0, wins: 0, losses: 0, line: emptyLine() }
  const perTeam: ProfileSummary['perTeam'] = []
  for (const t of teams) {
    const d = asData(t.data)
    player ??= d.players?.find((p) => p.id === t.playerRef) ?? null
    photo ??= d.photos?.[t.playerRef] ?? null
    const totals = playerTotals(Array.isArray(d.games) ? d.games : []).get(t.playerRef) ?? {
      playerId: t.playerRef,
      games: 0,
      wins: 0,
      losses: 0,
      line: emptyLine(),
    }
    perTeam.push({ teamName: t.teamName, totals })
    total.games += totals.games
    total.wins += totals.wins
    total.losses += totals.losses
    total.line = addLines(total.line, totals.line)
  }
  return { player, photo, total, perTeam }
}
