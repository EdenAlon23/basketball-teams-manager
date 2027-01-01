import type { AppData, Id } from '../models'

/**
 * What the team's data looked like when this device and the server last agreed: one fingerprint per record.
 * With it a merge can tell "I changed this" from "my copy is simply old", and "deleted there" from "new here".
 */
export interface SyncBase {
  players: Record<Id, string>
  teams: Record<Id, string>
  nights: Record<Id, string>
  games: Record<Id, string>
  leagues: Record<Id, string>
  settings: string
}

/** JSON with sorted keys and no undefined: the database reorders an object's keys, so the order must not count. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

/** cyrb53, a 53-bit non-cryptographic hash: with thousands of records a 32-bit one would collide now and then. */
export function fingerprint(value: unknown): string {
  const s = canonical(value)
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** introSeen belongs to the device, not to the team. */
export const settingsFingerprint = (s: AppData['settings']): string => fingerprint({ ...s, introSeen: false })

const each = (list: { id: Id }[]): Record<Id, string> => Object.fromEntries(list.map((x) => [x.id, fingerprint(x)]))

export function syncBaseOf(d: Omit<AppData, 'photos'>): SyncBase {
  return {
    players: each(d.players),
    teams: each(d.teams),
    nights: each(d.nights),
    games: each(d.games),
    leagues: each(d.leagues ?? []),
    settings: settingsFingerprint(d.settings),
  }
}
