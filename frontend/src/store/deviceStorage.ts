import type { StateStorage } from 'zustand/middleware'

// The device's storage is shared by every tab of the browser, and each tab keeps its own copy in memory. All of it
// belongs to one team at a time: the one named in the account record.

export const ACCOUNT_KEY = 'pickup:account'
export const DATA_KEY = 'hoops-night:data'
export const PHOTOS_KEY = 'hoops-night:photos'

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
let onLost: () => void = () => undefined

/** What to do, once, when another tab has opened another team. */
export const onStorageLost = (then: () => void): void => {
  onLost = then
}

/**
 * Stops this tab from writing when another tab opened another team: from there on a write of this one would leave
 * one team's data under the other team's name. The browser's storage event tells about it a moment too late, so it
 * is also checked before every write.
 */
export function checkOwnership(): void {
  if (frozen) return
  const now = teamIn(localStorage.getItem(ACCOUNT_KEY))
  if (now === undefined || mine === undefined || now === mine) return
  frozen = true
  // Not in the middle of the state change that is being written.
  setTimeout(onLost, 0)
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
