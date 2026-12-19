import type { AppData, Game, Id, League, Night, Player } from '../models'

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

/** Rules from outside the data: which players this device may change (the server refuses the rest). */
export interface MergeRules {
  /** For a player both copies have: the version to keep. Default: this device's. */
  player?: (remote: Player, local: Player) => Player
  /** Whether this device may change this player's photo. Default: yes. */
  canEditPhoto?: (playerId: Id) => boolean
}

/** Nothing happened in it yet: no stat, no second on the clock. Only such a duplicate is safe to drop. */
const untouched = (g: Game | undefined): boolean => !g || (g.events.length === 0 && g.elapsedSec === 0 && Object.keys(g.secondsPlayed).length === 0)

/** Of two games started for one fixture (two phones at once), the one to keep: more recorded, more played, then older. */
function keptGame(a: Game | undefined, b: Game | undefined): Game | undefined {
  if (!a || !b) return a ?? b
  if (a.events.length !== b.events.length) return a.events.length > b.events.length ? a : b
  if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec > b.elapsedSec ? a : b
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? a : b
  return a.id < b.id ? a : b
}

/**
 * Combines this device's data with the team's saved copy when both changed (two phones at one session).
 * Records are matched by id and the union is kept, so nothing recorded on either phone is lost; for a record
 * edited on both, this device's version wins, except that a session keeps every game and team either side added,
 * and a player this device may not change keeps the saved copy (see {@link MergeRules}).
 * Two phones that started the same league game each made one: the fixture keeps one of them, and the other is
 * dropped when nothing was recorded in it, so it can't count twice.
 * Known limit: something deleted on one phone comes back if the other phone still had it.
 */
export function mergeData(local: AppData, remote: AppData, rules: MergeRules = {}): AppData {
  const night = (r: Night, l: Night): Night => ({
    ...l,
    attendeeIds: union(r.attendeeIds, l.attendeeIds),
    teamIds: union(r.teamIds, l.teamIds),
    gameIds: union(r.gameIds, l.gameIds),
  })
  const allGames = byId(remote.games, local.games)
  const gameMap = new Map(allGames.map((g) => [g.id, g]))
  const dropped = new Set<Id>()
  const leagues = byId(remote.leagues ?? [], local.leagues ?? [], (r: League, l: League) => ({
    ...l,
    fixtures: byId(r.fixtures, l.fixtures, (rf, lf) => {
      if (!lf.gameId || !rf.gameId || lf.gameId === rf.gameId) return { ...lf, gameId: lf.gameId ?? rf.gameId }
      const keep = keptGame(gameMap.get(lf.gameId), gameMap.get(rf.gameId))
      const other = keep?.id === lf.gameId ? rf.gameId : lf.gameId
      if (untouched(gameMap.get(other))) dropped.add(other)
      return { ...lf, gameId: keep?.id ?? lf.gameId }
    }),
  }))
  const canEditPhoto = rules.canEditPhoto ?? (() => true)
  const photos = { ...remote.photos }
  const savedPlayers = new Set(remote.players.map((p) => p.id))
  for (const [id, photo] of Object.entries(local.photos)) {
    // A saved player's photo this device may not change stays exactly as saved, a removal included.
    if (canEditPhoto(id) || !savedPlayers.has(id)) photos[id] = photo
  }
  return {
    version: 1,
    players: byId(remote.players, local.players, rules.player),
    teams: byId(remote.teams, local.teams),
    nights: byId(remote.nights, local.nights, night).map((n) => (dropped.size ? { ...n, gameIds: n.gameIds.filter((g) => !dropped.has(g)) } : n)),
    games: dropped.size ? allGames.filter((g) => !dropped.has(g.id)) : allGames,
    leagues,
    settings: local.settings,
    photos,
  }
}
