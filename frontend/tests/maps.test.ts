import { describe, expect, it } from 'vitest'
import { locationError, mapLinks } from '../src/utils/maps'

describe('navigation links for a session place', () => {
  it('none without a place', () => {
    expect(mapLinks('   ')).toBeNull()
  })

  it('searches Waze and Google Maps for an address, encoded', () => {
    const links = mapLinks(' אולם הספורט, הרצל 1 ראשון לציון ')!
    const q = encodeURIComponent('אולם הספורט, הרצל 1 ראשון לציון')
    expect(links.waze).toBe(`https://waze.com/ul?q=${q}&navigate=yes`)
    expect(links.google).toBe(`https://www.google.com/maps/search/?api=1&query=${q}`)
  })

  it('opens a pasted map link as is', () => {
    expect(mapLinks('https://maps.app.goo.gl/abc123')).toEqual({ waze: null, google: 'https://maps.app.goo.gl/abc123' })
  })

  it('opens only links to map services; any other site is searched for as text, never linked (QA 2026-12-20)', () => {
    expect(mapLinks('https://www.google.com/maps/place/x')?.google).toBe('https://www.google.com/maps/place/x')
    expect(mapLinks('https://ul.waze.com/ul?ll=1,2')?.google).toBe('https://ul.waze.com/ul?ll=1,2')
    for (const bad of [
      'https://evil.example/maps',
      'https://www.google.com/url?q=https://evil.example',
      'https://google.abc.co/maps',
      'https://maps.app.goo.gl.evil.example/x',
      'http://maps.app.goo.gl/abc',
      'https://user@maps.app.goo.gl/abc',
    ]) {
      const links = mapLinks(bad)!
      expect(links.google).toBe(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(bad)}`)
      expect(links.waze).toBe(`https://waze.com/ul?q=${encodeURIComponent(bad)}&navigate=yes`)
    }
  })

  it('never links another scheme', () => {
    const links = mapLinks('javascript:alert(1)')!
    expect(links.google.startsWith('https://www.google.com/maps/')).toBe(true)
    expect(links.waze?.startsWith('https://waze.com/')).toBe(true)
  })
})

describe('a place that is too long', () => {
  it('is refused, never cut, and a long map link gets a hint about share links', () => {
    expect(locationError('x'.repeat(80))).toBeNull()
    expect(locationError('x'.repeat(81))).toContain('80')
    expect(locationError(`https://www.google.com/maps/place/${'a'.repeat(80)}`)).toContain('maps.app.goo.gl')
  })
})
