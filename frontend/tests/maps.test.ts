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
