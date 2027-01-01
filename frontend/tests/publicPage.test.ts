import { describe, expect, it } from 'vitest'
import { addressToSave, publicPageUrl, slugError, suggestSlug } from '../src/utils/publicPage'

describe('public page address', () => {
  it('takes what the server takes', () => {
    expect(slugError('hapoel-rishon')).toBeNull()
    expect(slugError('ab')).not.toBeNull()
    expect(slugError('Hapoel')).not.toBeNull()
    expect(slugError('a--b')).not.toBeNull()
    expect(slugError('-abc')).not.toBeNull()
    expect(slugError('x'.repeat(41))).not.toBeNull()
  })

  it('suggests one from an English name and none from a Hebrew one', () => {
    expect(suggestSlug('Hapoel Rishon 2026!')).toBe('hapoel-rishon-2026')
    expect(suggestSlug('הפועל')).toBe('')
  })

  it('turns the page off with the saved address, whatever was typed', () => {
    expect(addressToSave(false, 'A B', 'hapoel')).toEqual({ slug: 'hapoel' })
    expect(addressToSave(false, 'taken-by-others', 'hapoel')).toEqual({ slug: 'hapoel' })
    expect(addressToSave(true, ' Hapoel-Rishon ', 'old')).toEqual({ slug: 'hapoel-rishon' })
    expect(addressToSave(true, 'A B', 'old')).toHaveProperty('error')
  })

  it('builds the link for the hash router', () => {
    expect(publicPageUrl('https://x.app', '/', 'hapoel')).toBe('https://x.app/#/o/hapoel')
  })
})

describe('knockout round names', () => {
  it('counts from the bracket size, not from the games made so far', async () => {
    const { knockoutRounds, koTitle } = await import('../src/pages/PublicOrgPage')
    const rounds = knockoutRounds({ kind: 'league', playoffSize: 4, teamIds: [], groups: [], advance: 2 })
    expect(rounds).toBe(2)
    expect([koTitle(1, rounds), koTitle(2, rounds)]).toEqual(['חצי גמר', 'גמר'])
    expect(knockoutRounds({ kind: 'cup', playoffSize: 0, teamIds: ['a', 'b', 'c', 'd', 'e'], groups: [], advance: 2 })).toBe(3)
    expect(knockoutRounds({ kind: 'tournament', playoffSize: 0, teamIds: [], groups: [['a'], ['b']], advance: 2 })).toBe(2)
  })
})
