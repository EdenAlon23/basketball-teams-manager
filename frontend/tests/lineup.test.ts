import { describe, expect, it } from 'vitest'
import { initialLineup, lineupError, needsLineup, playersPerSide, substitute } from '../src/domain/lineup'
import type { Game } from '../src/models'

const side = (playerIds: string[]) => ({ teamId: null, name: 'x', color: 'orange' as const, playerIds })
const base = { format: '5v5' as const, home: side(['a', 'b', 'c', 'd', 'e', 'f']), away: side(['g', 'h', 'i', 'j', 'k']), onCourt: [] as string[] }

describe('lineup', () => {
  it('knows how many play per side', () => {
    expect(playersPerSide('5v5')).toBe(5)
    expect(playersPerSide('3v3')).toBe(3)
  })

  it('keeps a shared player on one side only and fills the starters', () => {
    const d = initialLineup({ ...base, away: side(['a', 'g', 'h']) })
    expect(d.away).toEqual(['g', 'h'])
    expect(d.starters).toEqual(['a', 'b', 'c', 'd', 'e', 'g', 'h'])
    expect(lineupError(d, 5)).toBeNull()
  })

  it('rejects a player on both sides, too many starters, or an empty side', () => {
    expect(lineupError({ home: ['a'], away: ['a', 'b'], starters: ['a', 'b'] }, 5)).toMatch(/שתי הקבוצות/)
    expect(lineupError({ home: ['a', 'b', 'c', 'd'], away: ['e'], starters: ['a', 'b', 'c', 'd', 'e'] }, 3)).toMatch(/עד 3/)
    expect(lineupError({ home: [], away: ['e'], starters: ['e'] }, 3)).not.toBeNull()
    expect(lineupError({ home: ['a'], away: ['e'], starters: ['e'] }, 3)).toMatch(/פותח/)
  })

  it('subs one for one on the same side, or into a free spot', () => {
    const g = { ...base, onCourt: ['a', 'b', 'c', 'd', 'e', 'g', 'h', 'i', 'j'] }
    expect(substitute(g, 'f', 'a')?.sort()).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])
    expect(substitute(g, 'f', null)).toBeNull() // home already has five
    expect(substitute(g, 'f', 'g')).toBeNull() // other side
    expect(substitute(g, 'k', null)).toContain('k') // away has a free spot
    expect(substitute(g, 'a', 'b')).toBeNull() // already on court
  })

  it('asks for a lineup only before the game starts', () => {
    const g = { status: 'ready', events: [], elapsedSec: 0 } as unknown as Game
    expect(needsLineup(g)).toBe(true)
    expect(needsLineup({ ...g, lineupSet: true })).toBe(false)
    expect(needsLineup({ ...g, elapsedSec: 3 })).toBe(false)
  })
})
