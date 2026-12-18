import { describe, expect, it } from 'vitest'
import { parseBackup } from '../src/services/backup'
import { buildDemoData } from '../src/services/demo'
import { MAX_STRENGTHS, MAX_TRAIT_LENGTH, MAX_TRAITS } from '../src/models'

describe('backup with player profile fields', () => {
  it('round-trips demo data, including traits', () => {
    const data = buildDemoData()
    const parsed = parseBackup(JSON.stringify(data))
    expect(parsed.ok).toBe(true)
    expect(data.players.some((p) => (p.traits?.length ?? 0) > 0)).toBe(true)
  })

  it('accepts older backups without the new fields', () => {
    const data = buildDemoData()
    const old = { ...data, players: data.players.map(({ bio: _bio, traits: _traits, ...rest }) => rest) }
    expect(parseBackup(JSON.stringify(old)).ok).toBe(true)
  })

  it('rejects too many or too long traits', () => {
    const data = buildDemoData()
    const first = data.players[0]!
    const many = { ...data, players: [{ ...first, traits: Array.from({ length: MAX_TRAITS + 1 }, (_, i) => `t${i}`) }] }
    const long = { ...data, players: [{ ...first, traits: ['x'.repeat(MAX_TRAIT_LENGTH + 1)] }] }
    expect(parseBackup(JSON.stringify(many)).ok).toBe(false)
    expect(parseBackup(JSON.stringify(long)).ok).toBe(false)
  })

  it('accepts hand and several strengths, and rejects unknown ones', () => {
    const data = buildDemoData()
    const first = data.players[0]!
    const ok = { ...data, players: [{ ...first, hand: 'left', strengths: ['three', 'drive', 'midrange', 'defense', 'rebound'] }] }
    const unknown = { ...data, players: [{ ...first, strengths: ['flying'] }] }
    const tooMany = { ...data, players: [{ ...first, strengths: Array(MAX_STRENGTHS + 1).fill('three') }] }
    expect(parseBackup(JSON.stringify(ok)).ok).toBe(true)
    expect(parseBackup(JSON.stringify(unknown)).ok).toBe(false)
    expect(parseBackup(JSON.stringify(tooMany)).ok).toBe(false)
  })
})
