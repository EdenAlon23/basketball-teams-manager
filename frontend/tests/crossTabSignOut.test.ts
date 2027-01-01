import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDemoData } from '../src/services/demo'

// Two tabs of one browser: this file is the background tab, and writes to `memory` what the other one does.
// A tab that lost the device's storage never writes again, so every test loads the app anew.

const ACCOUNT_KEY = 'pickup:account'
const DATA_KEY = 'hoops-night:data'
const PHOTOS_KEY = 'hoops-night:photos'
const SIGNED_OUT_KEY = 'pickup:signed-out'
const user = { id: 'u', email: 'u@x', fullName: 'u' }

const memory = new Map<string, string>()
const listeners = new Map<string, (e: unknown) => void>()
const reload = vi.fn()
let network: 'up' | 'down' | 'hanging'
let saved: string[]
let account: typeof import('../src/store/useAccount')
let data: typeof import('../src/store/useData')

const reply = (status: number, body: unknown = null) => new Response(JSON.stringify(body), { status })

const server = async (url: string, init: RequestInit = {}): Promise<Response> => {
  if (network === 'hanging') return new Promise(() => undefined)
  if (network === 'down') throw new TypeError('offline')
  if (url.endsWith('/organizations/mine')) return reply(200, [{ id: 't', name: 't', slug: 't', role: 'Owner' }])
  if (url.endsWith('/player-links')) return reply(200, [])
  if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 })
  if (!url.includes('/workspace')) return reply(401)
  if (init.method !== 'PUT') return reply(200, { version: 1, data: buildDemoData(), updatedAt: null })
  saved.push(init.body as string)
  return reply(200, { version: 1 + saved.length, data: null, updatedAt: null })
}

const inOtherTab = (key: string, newValue: string): void => {
  memory.set(key, newValue)
  listeners.get('storage')!({ key, newValue })
}
const teamRecord = (activeTeamId: string | null) => JSON.stringify({ state: { activeTeamId } })
const editUnsaved = (name: string) => data.useData.getState().upsertPlayer({ ...data.useData.getState().players[0]!, name })

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  memory.clear()
  listeners.clear()
  reload.mockClear()
  saved = []
  network = 'up'
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
    removeItem: (k: string) => memory.delete(k),
  })
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    dispatchEvent: () => true,
    setInterval: () => 0,
    setTimeout,
    clearTimeout,
    location: { reload },
  })
  vi.stubGlobal('document', { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), visibilityState: 'visible' })
  vi.stubGlobal('fetch', vi.fn(server))
  account = await import('../src/store/useAccount')
  data = await import('../src/store/useData')
  await account.startSync()
  await account.signIn(user as never)
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The same browser with nobody signed in yet, in an app loaded anew. */
const startWithoutTeam = async () => {
  vi.resetModules()
  memory.clear()
  account = await import('../src/store/useAccount')
  data = await import('../src/store/useData')
  await account.startSync()
  data.useData.getState().upsertPlayer({ ...buildDemoData().players[0]!, id: undefined, name: 'פרטי' } as never)
}

const hidden = () => account.useAccount.getState().signedOutElsewhere

describe('signing out in another tab', () => {
  it.each(['down', 'hanging'] as const)('with unsaved edits and the server %s: hides the team at once and reloads', async (state) => {
    network = state
    editUnsaved('לא נשמר')
    inOtherTab(SIGNED_OUT_KEY, 'now')
    inOtherTab(ACCOUNT_KEY, teamRecord(null))
    await vi.advanceTimersByTimeAsync(0)
    expect(hidden()).toBe(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(reload).toHaveBeenCalledOnce()
    expect(memory.get(ACCOUNT_KEY)).toBe(teamRecord(null))
  })

  it('with a connection the last edit is still saved, as the whole team and not an empty one', async () => {
    editUnsaved('נשמר ברגע האחרון')
    inOtherTab(SIGNED_OUT_KEY, 'now')
    await vi.advanceTimersByTimeAsync(3000)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toContain('נשמר ברגע האחרון')
    expect((JSON.parse(saved[0]!) as { data: { players: unknown[] } }).data.players).toHaveLength(buildDemoData().players.length)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('also when the tab was already waiting to save after the other one switched teams', async () => {
    network = 'down'
    editUnsaved('ממתין')
    inOtherTab(ACCOUNT_KEY, teamRecord('B'))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(hidden()).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    inOtherTab(SIGNED_OUT_KEY, 'now')
    await vi.advanceTimersByTimeAsync(3000)
    expect(hidden()).toBe(true)
    expect(reload).toHaveBeenCalled()
  })

  it('also when the next person already opened the same team, and the tab only wakes up now', async () => {
    network = 'down'
    memory.set(SIGNED_OUT_KEY, 'now')
    memory.set(DATA_KEY, 'of the next person')
    listeners.get('visibilitychange')!({})
    await vi.advanceTimersByTimeAsync(3000)
    expect(hidden()).toBe(true)
    expect(reload).toHaveBeenCalledOnce()
    expect(memory.get(DATA_KEY)).toBe('of the next person')
  })

  it('by a tab of an older version, which does not announce it', async () => {
    network = 'down'
    editUnsaved('לא נשמר')
    inOtherTab(ACCOUNT_KEY, teamRecord(null))
    await vi.advanceTimersByTimeAsync(0)
    expect(hidden()).toBe(true)
  })

  it('is announced by the tab that signs out, which itself goes on working', async () => {
    expect(await account.signOutAndClear()).toBe(true)
    expect(memory.get(SIGNED_OUT_KEY)).toBeTruthy()
    await vi.advanceTimersByTimeAsync(5000)
    expect(hidden()).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    // A sign-out elsewhere means nothing to a tab where nobody is signed in: it can still sign in and save.
    inOtherTab(SIGNED_OUT_KEY, 'again')
    await vi.advanceTimersByTimeAsync(5000)
    expect(reload).not.toHaveBeenCalled()
    await account.signIn(user as never)
    expect(memory.get(ACCOUNT_KEY)).toContain('"activeTeamId":"t"')
  })
})

describe('signing out from a tab that stopped writing, after another tab switched teams', () => {
  const SYNC_BASE_KEY = 'pickup:sync-base'
  const switchElsewhereWhileOffline = async () => {
    network = 'down'
    editUnsaved('ממתין לחיבור')
    for (const key of [DATA_KEY, PHOTOS_KEY, SYNC_BASE_KEY]) memory.set(key, 'private to team B')
    inOtherTab(ACCOUNT_KEY, teamRecord('B'))
    await vi.advanceTimersByTimeAsync(6000)
    network = 'up'
  }

  it('leaves nothing of any team on the device', async () => {
    await switchElsewhereWhileOffline()
    expect(await account.signOutAndClear()).toBe(true)
    expect(saved[0]).toContain('ממתין לחיבור')
    for (const key of [DATA_KEY, PHOTOS_KEY, SYNC_BASE_KEY]) expect(memory.get(key) ?? '').not.toContain('private')
    expect(memory.get(ACCOUNT_KEY)).toContain('"activeTeamId":null')
    const left = [...memory.values()].join()
    for (const p of buildDemoData().players) expect(left).not.toContain(p.name)
  })

  it('and the tab then works as a new one: no reload under whoever signs in, and its team is kept', async () => {
    await switchElsewhereWhileOffline()
    await account.signOutAndClear()
    await account.signIn(user as never)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(reload).not.toHaveBeenCalled()
    expect(memory.get(ACCOUNT_KEY)).toContain('"activeTeamId":"t"')
    expect(memory.get(DATA_KEY)).toContain(buildDemoData().players[0]!.name)
  })

  it('the same when the account is deleted', async () => {
    await switchElsewhereWhileOffline()
    account.forgetDeletedAccount()
    for (const key of [DATA_KEY, PHOTOS_KEY, SYNC_BASE_KEY]) expect(memory.get(key) ?? '').not.toContain('private')
  })
})

describe('a tab without a team, while another tab joins one', () => {
  // The other tab chose not to bring this device's own players into the team.
  const joinElsewhere = () => {
    memory.set(ACCOUNT_KEY, teamRecord('t'))
    memory.set(DATA_KEY, 'the data of the team')
  }

  it('never writes its own players over the data of that team, and starts over', async () => {
    await startWithoutTeam()
    expect(memory.get(DATA_KEY)).toContain('פרטי')
    joinElsewhere()
    // The browser has not told this tab yet.
    data.useData.getState().createNight({ title: 'מפגש', date: '2027-01-01', location: '', attendeeIds: [] } as never)
    await vi.advanceTimersByTimeAsync(0)
    expect(memory.get(DATA_KEY)).toBe('the data of the team')
    expect(memory.get(ACCOUNT_KEY)).toBe(teamRecord('t'))
    expect(reload).toHaveBeenCalled()
  })

  it('nor when someone signed out in between', async () => {
    await startWithoutTeam()
    memory.set(SIGNED_OUT_KEY, 'now')
    joinElsewhere()
    data.useData.getState().createNight({ title: 'מפגש', date: '2027-01-01', location: '', attendeeIds: [] } as never)
    await vi.advanceTimersByTimeAsync(0)
    expect(memory.get(DATA_KEY)).toBe('the data of the team')
    expect(reload).toHaveBeenCalled()
  })

  it('nor when the tab opened before this browser had any account record', async () => {
    vi.resetModules()
    memory.clear()
    data = await import('../src/store/useData')
    account = await import('../src/store/useAccount')
    joinElsewhere()
    await account.startSync()
    data.useData.getState().createNight({ title: 'מפגש', date: '2027-01-01', location: '', attendeeIds: [] } as never)
    await vi.advanceTimersByTimeAsync(0)
    expect(memory.get(ACCOUNT_KEY)).toBe(teamRecord('t'))
    expect(memory.get(DATA_KEY)).toBe('the data of the team')
    expect(reload).toHaveBeenCalled()
  })

  it('but a sign-out alone leaves it working', async () => {
    await startWithoutTeam()
    inOtherTab(SIGNED_OUT_KEY, 'now')
    data.useData.getState().createNight({ title: 'מפגש', date: '2027-01-01', location: '', attendeeIds: [] } as never)
    await vi.advanceTimersByTimeAsync(5000)
    expect(memory.get(DATA_KEY)).toContain('מפגש')
    expect(reload).not.toHaveBeenCalled()
  })
})
