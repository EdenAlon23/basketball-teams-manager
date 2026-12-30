import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { League, Night, Player } from '../src/models'
import { avatarTint } from '../src/utils/avatarTint'
import { scoreText, signed } from '../src/utils/format'
import { pageTitle } from '../src/utils/pageTitle'

// Findings of the live UI pass of 2026-12-30 (docs/qa/2026-12-30.md).

describe('the scoring buttons stay on the screen', () => {
  // A page animation on `transform` that keeps filling turns <main> into the containing block of position:fixed
  // children: on phones the scoring sheet opened below the visible screen.
  it('the page entry animation does not fill forwards', () => {
    const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
    const rule = /--animate-page:([^;]+);/.exec(css)?.[1] ?? ''
    expect(rule).toContain('page-in')
    expect(rule).not.toMatch(/\b(both|forwards)\b/)
  })
})

describe('numbers inside Hebrew text', () => {
  it('keeps the sign on the left of the number', () => {
    expect(signed(7)).toBe('\u200E+7')
    expect(signed(-3)).toBe('\u200E-3')
    expect(signed(0)).toBe('\u200E0')
  })
  it('spaces a result, so each score sits next to its own team', () => {
    expect(scoreText(28, 25)).toBe('28 - 25')
  })
})

describe('page titles', () => {
  const data = {
    players: [{ id: 'p1', name: 'עידן' }] as Player[],
    nights: [{ id: 'n1', title: 'מפגש שלישי' }] as Night[],
    leagues: [{ id: 'l1', name: 'ליגת השכונה' }] as League[],
  }
  it.each([
    ['/', 'פיקאפ כדורסל'],
    ['/players', 'שחקנים · פיקאפ כדורסל'],
    ['/players/p1', 'עידן · פיקאפ כדורסל'],
    ['/nights/new', 'מפגש חדש · פיקאפ כדורסל'],
    ['/nights/n1/summary', 'סיכום: מפגש שלישי · פיקאפ כדורסל'],
    ['/leagues/l1', 'ליגת השכונה · פיקאפ כדורסל'],
    ['/leagues/gone', 'ליגות וטורנירים · פיקאפ כדורסל'],
    ['/constructor', 'פיקאפ כדורסל'],
  ])('%s', (path, title) => expect(pageTitle(path, data)).toBe(title))
})

describe('player tints', () => {
  it('are stable per player and differ between players', () => {
    expect(avatarTint('abc')).toBe(avatarTint('abc'))
    expect(new Set(Array.from({ length: 40 }, (_, i) => avatarTint(`player-${i}`))).size).toBeGreaterThan(3)
  })
})
