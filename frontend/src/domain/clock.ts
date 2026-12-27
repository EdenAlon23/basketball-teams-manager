import type { Game, PeriodCount } from '../models'

export const SHOT_CLOCK_MAX = 60

/** Name of period n (1-based): "רבע 2", "חצי 1"; a one-piece game has none. */
export function periodName(count: PeriodCount, n: number): string {
  if (count === 4) return `רבע ${n}`
  if (count === 2) return `חצי ${n}`
  return ''
}

export const periodsOf = (game: Pick<Game, 'periods'>): PeriodCount => game.periods ?? 1

/** Seconds in one period (the whole game when it is one piece). 0 when the game has no clock. */
export const periodLength = (game: Pick<Game, 'periods' | 'durationSec'>): number => game.durationSec / periodsOf(game)

/**
 * The period being played at `elapsed` seconds. Exactly on a boundary the next period is the current one,
 * because the clock stops there and the next tap starts that period.
 */
export function currentPeriod(game: Pick<Game, 'periods' | 'durationSec'>, elapsed: number): number {
  const len = periodLength(game)
  if (len <= 0) return 1
  return Math.min(periodsOf(game), Math.floor(elapsed / len + 1e-9) + 1)
}

/** Where the clock must stop next: the end of the current period (or of the game). */
export function nextStop(game: Pick<Game, 'periods' | 'durationSec'>, elapsed: number): number {
  const len = periodLength(game)
  if (len <= 0) return Infinity
  return Math.min(game.durationSec, currentPeriod(game, elapsed) * len)
}

/** The clock stands on the end of a period that is not the last one: a break, then the next period. */
export function atPeriodBreak(game: Pick<Game, 'periods' | 'durationSec'>, elapsed: number): boolean {
  const len = periodLength(game)
  if (len <= 0 || elapsed <= 0 || elapsed >= game.durationSec - 1e-9) return false
  return Math.abs(elapsed / len - Math.round(elapsed / len)) < 1e-9
}

/** Total game seconds from the minutes of one period. */
export const durationFor = (periods: PeriodCount, minutesPerPeriod: number): number => Math.round(minutesPerPeriod * 60) * periods

/**
 * How much of `delta` really counts on the game clock. The clock stops at the end of the period, and when the shot
 * clock runs out (`shot` is what is left on it, null without one). A phone that slept or showed another app reports
 * minutes at once: without the shot clock's limit they would all be taken off the game (QA 2026-12-27).
 */
export function clockStep(game: Pick<Game, 'periods' | 'durationSec'>, elapsed: number, shot: number | null, delta: number): number {
  const left = nextStop(game, elapsed) - elapsed
  const shotCounts = shot !== null && !shotClockOff(left, shot, game.durationSec > 0)
  return Math.max(0, Math.min(delta, left, shotCounts ? shot : Infinity))
}

/**
 * The shot clock is switched off when less time is left in the period than on the shot clock, as on a real
 * scoreboard: it can't expire before the period does, so it would only stop the game for nothing.
 */
export const shotClockOff = (periodLeft: number, shot: number, hasClock: boolean): boolean => hasClock && periodLeft <= shot
