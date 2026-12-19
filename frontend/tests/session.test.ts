import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../src/services/api'

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const session = { accessToken: 't', accessTokenExpiresAt: '2099-01-01T00:00:00Z', user: { id: 'u', fullName: 'עידן', email: null, username: 'eden' } }

afterEach(() => vi.unstubAllGlobals())

describe('session refresh', () => {
  it('shares one refresh between calls that hit 401 together', async () => {
    let refreshes = 0
    let authorized = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/health')) return json(200)
        if (url.endsWith('/auth/refresh')) {
          refreshes++
          await new Promise((r) => setTimeout(r, 10))
          authorized = true
          return json(200, session)
        }
        return authorized ? json(200, { ok: true }) : json(401)
      }),
    )
    await Promise.all([api.request('/a'), api.request('/b'), api.request('/c')])
    expect(refreshes).toBe(1)
  })

  it('reports a sleeping server as no connection, not as signed out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.endsWith('/auth/refresh') ? json(502) : json(401))),
    )
    await api.signOut().catch(() => undefined)
    await expect(api.request('/a')).rejects.toMatchObject({ status: 0 })
  })

  it('still signs out when the server says the session is over', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.endsWith('/health') ? json(200) : json(401))),
    )
    await expect(api.request('/a')).rejects.toMatchObject({ status: 401 })
  })

  it('never spends the refresh token on a server that is still waking up', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        return url.endsWith('/health') ? json(504) : json(401)
      }),
    )
    await expect(api.request('/a')).rejects.toMatchObject({ status: 0 })
    expect(calls.some((u) => u.endsWith('/auth/refresh'))).toBe(false)
  })
})
