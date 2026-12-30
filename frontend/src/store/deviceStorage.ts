import type { StateStorage } from 'zustand/middleware'

// The device's storage is shared by every tab of the browser, and each tab keeps its own copy in memory. All of it
// belongs to one team at a time: the one named in the account record.

export const ACCOUNT_KEY = 'pickup:account'
export const DATA_KEY = 'hoops-night:data'
export const PHOTOS_KEY = 'hoops-night:photos'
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

/** Tells the other tabs that the person signed out of this browser. */
export function announceSignOut(): void {
  // Not through safeStorage: its check before every write would take this for someone else's sign-out.
  try {
    localStorage.setItem(SIGNED_OUT_KEY, `${Date.now()}-${Math.random()}`)
  } catch {
    /* a full or blocked disk: the account record without a team still tells it */
  }
  signOutSeen = lastSignOut()
}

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
  const signedOut = lastOut !== signOutSeen || (!frozen && now === null && typeof mine === 'string')
  if (!signedOut && (frozen || now === undefined || mine === undefined || now === mine)) return
  signOutSeen = lastOut
  // A tab with no team open goes on: onLost decides, by whether someone is signed in there.
  if (typeof mine === 'string') frozen = true
  // Not in the middle of the state change that is being written.
  setTimeout(() => onLost(signedOut), 0)
}

/** Storage that never throws into React: a full disk or private mode just reports through an event. */
export const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      const v = localStorage.getItem(k)
      if (k === ACCOUNT_KEY) mine = teamIn(v)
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
