import { describe, expect, it } from 'vitest'
import { describeResultChange } from '../src/utils/resultHistory'

/** The text without the invisible direction marks around each score. */
const plain = (s: string) => s.replace(/[\u2067\u2069]/g, '')

describe('describeResultChange', () => {
  it('says what happened to the result, with the scores', () => {
    expect(plain(describeResultChange({ kind: 'finished', before: null, after: { home: 21, away: 18 } }))).toBe('נגמר 21–18')
    expect(plain(describeResultChange({ kind: 'corrected', before: { home: 21, away: 18 }, after: { home: 21, away: 19 } }))).toBe('תוקן מ-21–18 ל-21–19')
    expect(plain(describeResultChange({ kind: 'reopened', before: { home: 12, away: 11 }, after: null }))).toBe('נפתח מחדש (היה 12–11)')
    expect(plain(describeResultChange({ kind: 'cleared', before: { home: 3, away: 2 }, after: null }))).toBe('המשחק נמחק (היה 3–2)')
  })

  it('still reads well when a score is missing', () => {
    expect(describeResultChange({ kind: 'finished', before: null, after: null })).toBe('נגמר')
    expect(describeResultChange({ kind: 'cleared', before: null, after: null })).toBe('המשחק נמחק')
  })

  it('keeps each score in its own right-to-left run, home score first', () => {
    expect(describeResultChange({ kind: 'finished', before: null, after: { home: 3, away: 1 } })).toBe('נגמר \u20673–1\u2069')
  })
})
