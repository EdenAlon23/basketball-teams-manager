import { describe, expect, it } from 'vitest'
import { atPeriodBreak, currentPeriod, durationFor, nextStop, periodName } from '../src/domain/clock'

describe('halves and quarters', () => {
  const quarters = { periods: 4 as const, durationSec: durationFor(4, 10) }

  it('counts minutes per period', () => {
    expect(quarters.durationSec).toBe(2400)
    expect(durationFor(1, 12)).toBe(720)
  })

  it('stops at the end of every period, then the next one starts', () => {
    expect(currentPeriod(quarters, 0)).toBe(1)
    expect(nextStop(quarters, 0)).toBe(600)
    expect(nextStop(quarters, 599)).toBe(600)
    expect(atPeriodBreak(quarters, 600)).toBe(true)
    expect(currentPeriod(quarters, 600)).toBe(2)
    expect(nextStop(quarters, 600)).toBe(1200)
    expect(atPeriodBreak(quarters, 601)).toBe(false)
  })

  it('the end of the last period is the end of the game, not a break', () => {
    expect(atPeriodBreak(quarters, 2400)).toBe(false)
    expect(currentPeriod(quarters, 2400)).toBe(4)
    expect(nextStop(quarters, 2400)).toBe(2400)
  })

  it('old games and games without a clock have one period and never break', () => {
    expect(currentPeriod({ durationSec: 600 }, 300)).toBe(1)
    expect(atPeriodBreak({ durationSec: 600 }, 300)).toBe(false)
    expect(nextStop({ periods: 4, durationSec: 0 }, 50)).toBe(Infinity)
  })

  it('names periods', () => {
    expect(periodName(4, 3)).toBe('רבע 3')
    expect(periodName(2, 2)).toBe('חצי 2')
    expect(periodName(1, 1)).toBe('')
  })
})
