import type { Game, Id } from '../models'
import { winnerSide } from './stats'

/**
 * "Winner stays" rotation used on most pickup courts:
 * the last game's winner stays on; the challenger is the team that has waited longest since it last played.
 * Before any game, the first two teams play.
 */
export function suggestNextMatchup(teamIds: Id[], games: Game[]): [Id, Id] | null {
  if (teamIds.length < 2) return null
  const finals = games.filter((g) => g.status === 'final' && teamIds.includes(g.home.teamId) && teamIds.includes(g.away.teamId))
  const last = finals.at(-1)
  if (!last) return [teamIds[0] as Id, teamIds[1] as Id]
  const w = winnerSide(last)
  const stays = w ? last[w].teamId : last.home.teamId
  const lastPlayed = (tid: Id): number => {
    for (let i = finals.length - 1; i >= 0; i--) {
      const g = finals[i] as Game
      if (g.home.teamId === tid || g.away.teamId === tid) return i
    }
    return -1
  }
  const challengers = teamIds.filter((t) => t !== stays && t !== (w ? last[w === 'home' ? 'away' : 'home'].teamId : last.away.teamId))
  const pool = challengers.length > 0 ? challengers : teamIds.filter((t) => t !== stays)
  const next = [...pool].sort((a, b) => lastPlayed(a) - lastPlayed(b))[0]
  return next ? [stays, next] : null
}
