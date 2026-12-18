import type { AppData, Id, League, Night } from '../models'

/** True when the device holds nothing a team would miss (a fresh install, or data already cleared). */
export function isEmptyData(d: Pick<AppData, 'players' | 'teams' | 'nights' | 'games'>): boolean {
  return d.players.length === 0 && d.teams.length === 0 && d.nights.length === 0 && d.games.length === 0
}

function byId<T extends { id: Id }>(remote: T[], local: T[], pick: (r: T, l: T) => T = (_r, l) => l): T[] {
  const out = new Map(remote.map((x) => [x.id, x]))
  for (const l of local) {
    const r = out.get(l.id)
    out.set(l.id, r ? pick(r, l) : l)
  }
  return [...out.values()]
}

const union = (a: Id[], b: Id[]): Id[] => [...new Set([...a, ...b])]

/**
 * Combines this device's data with the team's saved copy when both changed (two phones at one session).
 * Records are matched by id and the union is kept, so nothing recorded on either phone is lost; for a record
 * edited on both, this device's version wins, except that a session keeps every game and team either side added.
 * Known limit: something deleted on one phone comes back if the other phone still had it.
 */
export function mergeData(local: AppData, remote: AppData): AppData {
  const night = (r: Night, l: Night): Night => ({
    ...l,
    attendeeIds: union(r.attendeeIds, l.attendeeIds),
    teamIds: union(r.teamIds, l.teamIds),
    gameIds: union(r.gameIds, l.gameIds),
  })
  return {
    version: 1,
    players: byId(remote.players, local.players),
    teams: byId(remote.teams, local.teams),
    nights: byId(remote.nights, local.nights, night),
    games: byId(remote.games, local.games),
    // A fixture that one phone already started keeps its game, whichever phone it was.
    leagues: byId(remote.leagues ?? [], local.leagues ?? [], (r: League, l: League) => ({
      ...l,
      fixtures: byId(r.fixtures, l.fixtures, (rf, lf) => ({ ...lf, gameId: lf.gameId ?? rf.gameId })),
    })),
    settings: local.settings,
    photos: { ...remote.photos, ...local.photos },
  }
}
