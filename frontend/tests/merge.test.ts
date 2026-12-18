import { describe, expect, it } from 'vitest'
import { isEmptyData, mergeData } from '../src/domain/merge'
import { parseAppData } from '../src/services/backup'
import { buildDemoData } from '../src/services/demo'

describe('merging this device with the team copy', () => {
  it('keeps records from both sides and prefers this device for the same record', () => {
    const base = buildDemoData()
    const [a, b, c] = base.players
    const local = { ...base, players: [{ ...a!, name: 'מקומי' }, b!] }
    const remote = { ...base, players: [{ ...a!, name: 'מרוחק' }, c!] }
    const merged = mergeData(local, remote)
    expect(merged.players.map((p) => p.id).sort()).toEqual([a!.id, b!.id, c!.id].sort())
    expect(merged.players.find((p) => p.id === a!.id)?.name).toBe('מקומי')
  })

  it('keeps every game either phone added to the same session', () => {
    const base = buildDemoData()
    const night = base.nights[0]!
    const local = { ...base, nights: [{ ...night, gameIds: ['g-local'] }] }
    const remote = { ...base, nights: [{ ...night, gameIds: ['g-remote'] }] }
    expect(mergeData(local, remote).nights[0]?.gameIds.sort()).toEqual(['g-local', 'g-remote'])
  })

  it('treats a fresh device as empty and validates server data like a backup file', () => {
    const data = buildDemoData()
    expect(isEmptyData({ players: [], teams: [], nights: [], games: [] })).toBe(true)
    expect(isEmptyData(data)).toBe(false)
    expect(parseAppData(JSON.parse(JSON.stringify(data))).ok).toBe(true)
    expect(parseAppData({ ...data, players: 'nope' }).ok).toBe(false)
  })
})
