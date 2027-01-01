import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_REPORTS, reportError, resetErrorReporting, routeTemplate, toReport } from '../src/services/errorReport'

describe('toReport', () => {
  it('keeps the route as its template and drops the query string', () => {
    const r = toReport('render', new Error('x is undefined'), '#/leagues/abc?token=secret')
    expect(r).toMatchObject({ kind: 'render', message: 'x is undefined', path: '/leagues/:id' })
    expect(r.stack).toContain('x is undefined')
  })

  it('never sends the token of an invite or RSVP link, a username or an id', () => {
    expect(routeTemplate('#/join/Zq3-secret-token')).toBe('/join/:id')
    expect(routeTemplate('#/rsvp/another-secret')).toBe('/rsvp/:id')
    expect(routeTemplate('#/p/eden.alon')).toBe('/p/:id')
    expect(routeTemplate('#/nights/n1/summary')).toBe('/nights/:id/summary')
    expect(routeTemplate('#/nights/new')).toBe('/nights/new')
    expect(routeTemplate('#/a-token-pasted-at-the-root')).toBe('/*')
    expect(routeTemplate('')).toBe('/')
  })

  it('cuts long text to what the server takes and copes with non-errors', () => {
    expect(toReport('error', 'y'.repeat(900), '').message).toHaveLength(500)
    expect(toReport('rejection', { weird: true }, '')).toMatchObject({ message: 'Unknown error', stack: null, path: '/' })
  })
})

describe('reportError', () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
  beforeEach(() => {
    resetErrorReporting()
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { hash: '#/' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sends each error once, without credentials', () => {
    reportError('error', new Error('a'))
    reportError('error', new Error('a'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]).toMatchObject(['/api/v1/client-errors', { method: 'POST', credentials: 'omit' }])
  })

  it('stops after a few reports so a loop does not flood the server', () => {
    for (let i = 0; i < 20; i++) reportError('error', new Error(`e${i}`))
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REPORTS)
  })

  it('never throws, even when sending fails', () => {
    vi.stubGlobal('fetch', () => {
      throw new Error('offline')
    })
    expect(() => reportError('error', new Error('b'))).not.toThrow()
  })
})
