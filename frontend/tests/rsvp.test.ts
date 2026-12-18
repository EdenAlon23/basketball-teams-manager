import { describe, expect, it } from 'vitest'
import { rsvpShareText } from '../src/utils/rsvp'

describe('session RSVP link', () => {
  it('writes the WhatsApp message with the session name, date, place and link', () => {
    const text = rsvpShareText({ title: 'כדורסל יום שלישי', date: '2026-12-22', location: 'אולם השלום' }, 'https://x.app/#/rsvp/abc')
    const lines = text.split('\n')
    expect(lines[0]).toContain('כדורסל יום שלישי')
    expect(lines[1]).toContain('אולם השלום')
    expect(lines[2]).toBe('מאשרים הגעה כאן: https://x.app/#/rsvp/abc')
  })

  it('leaves out an empty place', () => {
    expect(rsvpShareText({ title: 'T', date: '2026-12-22', location: ' ' }, 'u').split('\n')[1]).not.toContain('·')
  })
})
