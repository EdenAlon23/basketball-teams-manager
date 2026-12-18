import type { Id, Position, ShuffleMode } from '../models'
import { POSITION_GROUP } from './rules'
import { shuffleInPlace, type Rng } from './rng'

export interface ShufflePlayer {
  id: Id
  skill: number
  position: Position
}

export interface ShuffleOptions {
  mode: ShuffleMode
  teamCount: number
  /** Fixed players per team; extra players go to the bench. null = everyone plays, sizes differ by ≤ 1. */
  teamSize: number | null
}

export interface ShuffleResult {
  teams: Id[][]
  bench: Id[]
}

/**
 * How many teams fit: as many full teams of `perSide` as possible, never fewer than 2.
 * Leftovers wait on the bench and rotate in ("winner stays" style).
 */
export function suggestTeamCount(playerCount: number, perSide: number): number {
  return Math.max(2, Math.floor(playerCount / Math.max(1, perSide)))
}

/** Capacities that differ by at most one: e.g. 11 players / 3 teams → [4, 4, 3]. */
function capacities(total: number, teamCount: number): number[] {
  const base = Math.floor(total / teamCount)
  const extra = total % teamCount
  return Array.from({ length: teamCount }, (_, i) => base + (i < extra ? 1 : 0))
}

export function shuffleTeams(players: ShufflePlayer[], options: ShuffleOptions, rng: Rng): ShuffleResult {
  const teamCount = Math.max(1, Math.floor(options.teamCount))
  const pool = shuffleInPlace([...players], rng)

  // Who sits is random, so nobody is benched every time just for being rated low.
  const playing = options.teamSize === null ? pool : pool.slice(0, teamCount * options.teamSize)
  const bench = options.teamSize === null ? [] : pool.slice(teamCount * options.teamSize).map((p) => p.id)

  const caps = capacities(playing.length, teamCount)
  const teams: ShufflePlayer[][] = caps.map(() => [])

  if (options.mode === 'random') {
    playing.forEach((p, i) => teams[i % teamCount]?.push(p))
  } else if (options.mode === 'balanced') {
    assignGreedy(bySkillDesc(playing), teams, caps)
    improveBySwaps(teams)
  } else {
    assignByPosition(playing, teams, caps)
  }

  return { teams: teams.map((t) => t.map((p) => p.id)), bench }
}

/** Stable sort on an already-shuffled array: equal skills stay in random order. */
function bySkillDesc(list: ShufflePlayer[]): ShufflePlayer[] {
  return [...list].sort((a, b) => b.skill - a.skill)
}

const total = (team: ShufflePlayer[]): number => team.reduce((s, p) => s + p.skill, 0)

/**
 * Greedy "largest first into the weakest team" (LPT scheduling). Strongest players are placed first while
 * the gaps are still easy to close; LPT is a classic 4/3-approximation for balancing sums, and the swap pass
 * below removes most of the remaining gap at this size (≤ ~30 players).
 */
function assignGreedy(sorted: ShufflePlayer[], teams: ShufflePlayer[][], caps: number[]): void {
  for (const p of sorted) {
    let best = -1
    for (let i = 0; i < teams.length; i++) {
      const t = teams[i] as ShufflePlayer[]
      if (t.length >= (caps[i] ?? 0)) continue
      if (best === -1 || total(t) < total(teams[best] as ShufflePlayer[])) best = i
    }
    if (best >= 0) teams[best]?.push(p)
  }
}

/**
 * Hill-climb: swap a pair across two teams whenever it shrinks their skill difference. Sizes never change.
 * A swap moving skill d from a to b changes the sum of squared team totals by 2d(d - diff), which is negative
 * exactly when |diff - 2d| < |diff|. So every accepted swap strictly lowers the variance of team totals and
 * the loop terminates; the cap only bounds worst-case time.
 */
function improveBySwaps(teams: ShufflePlayer[][], maxSwaps = 200): void {
  for (let n = 0; n < maxSwaps; n++) {
    if (!trySwap(teams)) return
  }
}

function trySwap(teams: ShufflePlayer[][]): boolean {
  for (let a = 0; a < teams.length; a++) {
    for (let b = a + 1; b < teams.length; b++) {
      const ta = teams[a] as ShufflePlayer[]
      const tb = teams[b] as ShufflePlayer[]
      const diff = total(ta) - total(tb)
      for (let i = 0; i < ta.length; i++) {
        for (let j = 0; j < tb.length; j++) {
          const pa = ta[i] as ShufflePlayer
          const pb = tb[j] as ShufflePlayer
          if (Math.abs(diff - 2 * (pa.skill - pb.skill)) < Math.abs(diff)) {
            ta[i] = pb
            tb[j] = pa
            return true
          }
        }
      }
    }
  }
  return false
}

/**
 * Spread guards / forwards / bigs evenly, then balance skill inside that constraint.
 * Scarcest group first (usually bigs), because those are the hardest to spread.
 */
function assignByPosition(playing: ShufflePlayer[], teams: ShufflePlayer[][], caps: number[]): void {
  const groups = new Map<string, ShufflePlayer[]>()
  for (const p of playing) {
    const g = POSITION_GROUP[p.position]
    groups.set(g, [...(groups.get(g) ?? []), p])
  }
  const ordered = [...groups.values()].sort((a, b) => a.length - b.length)
  for (const group of ordered) {
    for (const p of bySkillDesc(group)) {
      const g = POSITION_GROUP[p.position]
      let best = -1
      for (let i = 0; i < teams.length; i++) {
        const t = teams[i] as ShufflePlayer[]
        if (t.length >= (caps[i] ?? 0)) continue
        if (best === -1) {
          best = i
          continue
        }
        const bt = teams[best] as ShufflePlayer[]
        const cnt = (x: ShufflePlayer[]): number => x.filter((q) => POSITION_GROUP[q.position] === g).length
        const key = (x: ShufflePlayer[]): [number, number, number] => [cnt(x), total(x), x.length]
        const [c1, s1, l1] = key(t)
        const [c2, s2, l2] = key(bt)
        if (c1 < c2 || (c1 === c2 && (s1 < s2 || (s1 === s2 && l1 < l2)))) best = i
      }
      if (best >= 0) teams[best]?.push(p)
    }
  }
}

/** Max minus min team skill total: the balance metric shown to the organiser. */
export function skillSpread(teams: Id[][], skillOf: (id: Id) => number): number {
  if (teams.length === 0) return 0
  const sums = teams.map((t) => t.reduce((s, id) => s + skillOf(id), 0))
  return Math.max(...sums) - Math.min(...sums)
}
