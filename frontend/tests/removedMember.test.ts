import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signIn, signOutAndClear, useAccount } from '../src/store/useAccount'
import { useData } from '../src/store/useData'
import { buildDemoData } from '../src/services/demo'

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const user = { id: 'u', fullName: 'עדן נסיון', email: null, username: 'eden.alon' }

describe('a member a manager removed from their only team', () => {
  beforeEach(() => {
    const memory = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => memory.set(k, v),
      removeItem: (k: string) => memory.delete(k),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.endsWith('/organizations/mine') ? json(200, []) : json(200))),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it("drops the old team's unsaved changes and data, so signing out works", async () => {
    useData.getState().replaceAll(buildDemoData())
    useAccount.setState({ activeTeamId: 'gone', version: 7, dirty: true })
    await signIn(user)
    expect(useAccount.getState()).toMatchObject({ activeTeamId: null, dirty: false, version: 0 })
    expect(useData.getState().players).toHaveLength(0)
    expect(await signOutAndClear()).toBe(true)
  })

  it('keeps the device data of someone signing in for the first time', async () => {
    useData.getState().replaceAll(buildDemoData())
    useAccount.setState({ activeTeamId: null, version: 0, dirty: false })
    await signIn(user)
    expect(useData.getState().players.length).toBeGreaterThan(0)
  })
})
