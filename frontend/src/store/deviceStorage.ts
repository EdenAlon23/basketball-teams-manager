import type { StateStorage } from 'zustand/middleware'

// The device's storage is shared by every tab of the browser, and each tab keeps its own copy in memory. All of it
// belongs to one team at a time: the one named in the account record.

export const ACCOUNT_KEY = 'pickup:account'
export const DATA_KEY = 'hoops-night:data'
export const PHOTOS_KEY = 'hoops-night:photos'
/** What the team's data looked like when last agreed with the server. */
export const SYNC_BASE_KEY = 'pickup:sync-base'
/** Changes on every sign-out, so the other tabs can tell it from opening another team. */
export const SIGNED_OUT_KEY = 'pickup:signed-out'

/** Told when the disk is full or blocked (private mode). */
export const STORAGE_ERROR_EVENT = 'hoops:storage-error'

/** The team in an account record; undefined when there is none, or it can't be read. */
export function teamIn(stored: string | null): string | null | undefined {
  if (stored === null) return undefined
  try {
    return (JSON.parse(stored) as { state?: { activeTeamId?: string | null } }).state?.activeTeamId ?? null
  } catch {
    return undefined
  }
}

/** The team this tab last read or wrote. */
let mine: string | null | undefined
let frozen = false
let onLost: (signedOut: boolean) => void = () => undefined

/** What to do when another tab has opened another team, or signed out (`signedOut`; it may follow the first). */
export const onStorageLost = (then: (signedOut: boolean) => void): void => {
  onLost = then
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const lastSignOut = (): string | null => read(SIGNED_OUT_KEY)

/** The last sign-out this tab knows of. */
let signOutSeen = lastSignOut()

/**
 * The person signed out of this browser: the other tabs are told, and whatever team the device holds is erased. Also
 * from a tab that had stopped writing, so not through safeStorage. The device then belongs to nobody, and this tab
 * may write to it again.
 */
export function releaseDevice(): void {
  try {
    // First, so that no other tab writes its copy back after the erasing.
    localStorage.setItem(SIGNED_OUT_KEY, `${Date.now()}-${Math.random()}`)
  } catch {
    /* a full or blocked disk: the account record without a team still tells it */
  }
  try {
    for (const key of [DATA_KEY, PHOTOS_KEY, SYNC_BASE_KEY]) localStorage.removeItem(key)
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ state: { activeTeamId: null }, version: 0 }))
  } catch {
    /* blocked: nothing was ever kept */
  }
  signOutSeen = lastSignOut()
  mine = null
  frozen = false
}

/** Whether another tab took the device over. */
export const lostStorage = (): boolean => frozen

/** From here on this tab writes nothing to the device. */
export function stopWriting(): void {
  frozen = true
}

/**
 * Stops this tab from writing when another tab opened another team: from there on a write of this one would leave
 * one team's data under the other team's name. The browser's storage event tells about it a moment too late, so it
 * is also checked before every write.
 *
 * A sign-out is told apart, and also noticed by a tab that already stopped writing. A device left with no team counts
 * as one too: a tab still running an older version of the app signs out without announcing it.
 */
export function checkOwnership(): void {
  const now = teamIn(read(ACCOUNT_KEY))
  const lastOut = lastSignOut()
  const switched = !frozen && now !== undefined && mine !== undefined && now !== mine
  const hadTeam = typeof mine === 'string'
  const signedOut = lastOut !== signOutSeen || (switched && now === null)
  if (!switched && !signedOut) return
  signOutSeen = lastOut
  // Any change of team ends this tab's writing, also from no team to one: its players are not that team's. Only a
  // sign-out that leaves a tab without a team as it was does not.
  if (switched || hadTeam) frozen = true
  // A tab without a team has nobody's team to hide. Not in the middle of the state change that is being written.
  setTimeout(() => onLost(signedOut && (hadTeam || !switched)), 0)
}

/** Storage that never throws into React: a full disk or private mode just reports through an event. */
export const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      const v = localStorage.getItem(k)
      // No record yet is no team: a team that appears in it later was opened by another tab.
      if (k === ACCOUNT_KEY) mine = teamIn(v) ?? null
      return v
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      checkOwnership()
      if (frozen) return
      localStorage.setItem(k, v)
      if (k === ACCOUNT_KEY) mine = teamIn(v)
    } catch {
      window.dispatchEvent(new Event(STORAGE_ERROR_EVENT))
    }
  },
  removeItem: (k) => {
    if (frozen) return
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}
