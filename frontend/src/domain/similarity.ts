import type { Id } from '../models'
import type { PlayerTotals } from './stats'

export const SIMILARITY_DIMENSIONS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fouls', 'tpm', 'fga'] as const
export type SimilarityDimension = (typeof SIMILARITY_DIMENSIONS)[number]

/** Below this many minutes on court a per-minute profile is mostly noise, so the player is left out. */
export const MIN_MINUTES_FOR_SIMILARITY = 8

export interface SimilarMatch {
  playerId: Id
  /** 0..100 */
  score: number
  /** Dimensions where the two players are closest, for the "why" line in the UI. */
  closest: SimilarityDimension[]
}

/**
 * Who plays most like whom, independent of how much they play.
 *
 * 1. Each stat becomes a per-minute rate (so a bench player and a starter are comparable).
 * 2. Each dimension is z-scored across the group (so points, which are large numbers, don't drown out blocks).
 * 3. Cosine similarity of the z-vectors compares the *shape* of the profile: scorer vs passer vs defender.
 *    Opposite or unrelated profiles (cos ≤ 0) score 0; identical shapes score 100.
 */
export function similarPlayers(totals: PlayerTotals[], targetId: Id, limit = 3): SimilarMatch[] {
  const eligible = totals.filter((t) => t.line.seconds >= MIN_MINUTES_FOR_SIMILARITY * 60)
  if (!eligible.some((t) => t.playerId === targetId) || eligible.length < 2) return []

  const rates = eligible.map((t) =>
    SIMILARITY_DIMENSIONS.map((d) => (t.line[d] * 60) / Math.max(1, t.line.seconds)),
  )
  const dims = SIMILARITY_DIMENSIONS.length
  const mean = Array.from({ length: dims }, (_, d) => rates.reduce((s, r) => s + (r[d] ?? 0), 0) / rates.length)
  const sd = Array.from({ length: dims }, (_, d) => {
    const m = mean[d] ?? 0
    const v = rates.reduce((s, r) => s + ((r[d] ?? 0) - m) ** 2, 0) / rates.length
    return Math.sqrt(v)
  })
  const z = rates.map((r) => r.map((x, d) => ((sd[d] ?? 0) > 0 ? (x - (mean[d] ?? 0)) / (sd[d] ?? 1) : 0)))

  const ti = eligible.findIndex((t) => t.playerId === targetId)
  const target = z[ti] as number[]

  const matches: SimilarMatch[] = []
  eligible.forEach((t, i) => {
    if (i === ti) return
    const other = z[i] as number[]
    const cos = cosine(target, other)
    const closest = SIMILARITY_DIMENSIONS.map((d, k) => ({ d, gap: Math.abs((target[k] ?? 0) - (other[k] ?? 0)) }))
      .sort((a, b) => a.gap - b.gap)
      .slice(0, 2)
      .map((x) => x.d)
    matches.push({ playerId: t.playerId, score: Math.round(Math.max(0, cos) * 100), closest })
  })
  return matches.sort((a, b) => b.score - a.score).slice(0, limit)
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (na === 0 || nb === 0) return 0
  return dot / Math.sqrt(na * nb)
}
