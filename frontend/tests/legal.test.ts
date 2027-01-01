import { describe, expect, it } from 'vitest'
import { ACCESSIBILITY_UPDATED, hebrewDate, TERMS_UPDATED } from '../src/models/legal'

describe('legal pages', () => {
  it('show their update date in Hebrew', () => {
    expect(hebrewDate('2026-12-22')).toBe('22 בדצמבר 2026')
  })

  it('carry real dates', () => {
    for (const d of [TERMS_UPDATED, ACCESSIBILITY_UPDATED]) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
