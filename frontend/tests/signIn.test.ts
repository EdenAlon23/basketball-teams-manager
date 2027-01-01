import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../src/services/api'
import { goToProvider, isConfirmed, readSignInContext } from '../src/store/useSignIn'
import { signInError } from '../src/utils/signInMessages'

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('sign-in with Google, Apple or an e-mail code', () => {
  const stored = new Map<string, string>()
  const assign = vi.fn()
  beforeEach(() => {
    stored.clear()
    assign.mockReset()
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) })
    vi.stubGlobal('window', { location: { assign }, setTimeout, clearTimeout })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('offers nothing when the server is older and has no such route', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(404, {})))
    expect(await api.getSignInProviders()).toEqual({ google: false, apple: false, email: false })
  })

  it('remembers where the person was before leaving for Google', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { url: 'https://accounts.google.com/x' }))
    vi.stubGlobal('fetch', fetchMock)
    await goToProvider('Google', 'SignIn', { inviteToken: 'abc', returnTo: '/join/abc' })
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/auth/identity/google/start')
    expect(assign).toHaveBeenCalledWith('https://accounts.google.com/x')
    expect(readSignInContext()).toMatchObject({ inviteToken: 'abc', returnTo: '/join/abc' })
  })

  it('returns only to a path inside the app', () => {
    for (const returnTo of ['https://evil.example', '//evil.example', 7]) {
      stored.set('pickup:sign-in-context', JSON.stringify({ returnTo }))
      expect(readSignInContext().returnTo).toBeUndefined()
    }
    stored.set('pickup:sign-in-context', 'not json')
    expect(readSignInContext()).toEqual({})
  })

  it('lets a confirmation lapse before the server does', () => {
    expect(isConfirmed(null)).toBe(false)
    expect(isConfirmed(0, 17 * 60_000)).toBe(true)
    expect(isConfirmed(0, 19 * 60_000)).toBe(false)
  })

  it('says what went wrong in words, not "the link is invalid"', () => {
    const say = (status: number, message: string) => signInError(new api.ApiError(status, message))
    expect(say(400, 'The code is wrong.')).toContain('הקוד שגוי')
    expect(say(422, "This code can't be used any more. Ask for a new one.")).toContain('קוד חדש')
    expect(say(422, 'This is the only way into the account. Add another one first.')).toContain('הדרך היחידה')
    expect(say(409, 'This Google account is already linked to another user.')).toContain('Google')
    expect(say(429, 'Too many codes were sent to this address. Try again later.')).toContain('יותר מדי קודים')
    expect(say(409, 'This username is already taken.')).toBe('השם הזה כבר תפוס')
  })
})
