import { useMemo } from 'react'
import type { Id, Player } from '../models'
import { useData } from './useData'

export function usePlayerMap(): Map<Id, Player> {
  const players = useData((s) => s.players)
  return useMemo(() => new Map(players.map((p) => [p.id, p])), [players])
}

/** Name for display; deleted players keep showing in old box scores instead of breaking them. */
export function displayName(map: Map<Id, Player>, id: Id): string {
  const p = map.get(id)
  if (!p) return 'שחקן לשעבר'
  return p.nickname ? `${p.name} "${p.nickname}"` : p.name
}

export function shortName(map: Map<Id, Player>, id: Id): string {
  return map.get(id)?.name ?? 'לשעבר'
}
