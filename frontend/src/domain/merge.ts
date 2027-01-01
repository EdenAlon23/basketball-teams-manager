import type { AppData, Game, Id, League, Night, Player } from '../models'
import { leagueStarted } from './league'
import { fingerprint, settingsFingerprint, type SyncBase } from './syncBase'

/** True when the device holds nothing a team would miss (a fresh install, or data already cleared). */
export function isEmptyData(d: Pick<AppData, 'players' | 'teams' | 'nights' | 'games'>): boolean {
  return d.players.length === 0 && d.teams.length === 0 && d.nights.length === 0 && d.games.length === 0
}

type Pick2<T> = (remote: T, local: T) => T

interface Lists<T> {
  remote: T[]
  local: T[]
  /** For a record changed on both sides. Default: this device's version. */
  pick?: Pick2<T> | undefined
  /** Fingerprints of the records as last agreed with the server, if known. */
  base?: Record<Id, string> | undefined
  /** This device deleted a record the team still has: may it? Default: yes. */
  mayRemove?: ((id: Id) => boolean) | undefined
}

/**
 * Three-way merge of one list. Without a base (nothing agreed yet) every record of both sides is kept.
 * With one, a record only one side touched since then takes that side, a deletion included.
 */
function byId<T extends { id: Id }>({ remote, local, pick = (_r, l) => l, base, mayRemove = () => true }: Lists<T>): T[] {
  const mine = new Map(local.map((x) => [x.id, x]))
  const theirs = new Set(remote.map((x) => x.id))
  const same = (x: T): boolean => base !== undefined && base[x.id] === fingerprint(x)
  const out: T[] = []
  for (const r of remote) {
    const l = mine.get(r.id)
    if (l) out.push(same(l) ? r : pick(r, l))
    // Not here: deleted on this device, unless the team changed it since (or it is not this device's to delete).
    else if (!same(r) || !mayRemove(r.id)) out.push(r)
  }
  // Not there: new on this device, or deleted by the team and edited here since. An untouched one stays deleted.
  for (const l of local) if (!theirs.has(l.id) && !same(l)) out.push(l)
  return out
}

const union = (a: Id[], b: Id[]): Id[] => [...new Set([...a, ...b])]

/** Rules from outside the data: which players this device may change (the server refuses the rest). */
export interface MergeRules {
  /** For a game both copies changed: the version to keep. Default: this device's. */
  game?: (remote: Game, local: Game) => Game
  /** For a player both copies have: the version to keep. Default: this device's. */
  player?: (remote: Player, local: Player) => Player
  /** Whether this device may change this player's photo. Default: yes. */
  canEditPhoto?: (playerId: Id) => boolean
  /** Whether this device may delete this player. Default: yes. */
  canRemovePlayer?: (playerId: Id) => boolean
}

/** The last state this device and the server agreed on, with the fingerprint of each photo. */
export interface MergeBase {
  data: SyncBase
  photos: Record<Id, string>
  photoFingerprint: (dataUrl: string) => string
}

/** Nothing happened in it yet: no stat, no second on the clock. Only such a duplicate is safe to drop. */
const untouched = (g: Game | undefined): boolean => !g || (g.events.length === 0 && g.elapsedSec === 0 && Object.keys(g.secondsPlayed).length === 0)

/** Whether both copies hold the same season: the same teams, and the same games of the table or the groups. */
function sameSchedule(a: League, b: League): boolean {
  const ids = (l: League) =>
    l.fixtures
      .filter((f) => f.stage !== 'ko')
      .map((f) => f.id)
      .sort()
      .join()
  return JSON.stringify(a.teamIds) === JSON.stringify(b.teamIds) && ids(a) === ids(b)
}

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
 * Records are matched by id. With `base` (what both sides last agreed on) a record only one phone changed takes that
 * phone's version, so a phone that merely held an old copy never undoes someone else's work, and what was deleted
 * stays deleted. For a record changed on both, this device's version wins, except that a session keeps every game
 * and team either side added, and a player this device may not change keeps the saved copy (see {@link MergeRules}).
 * Without a base (first sign-in on a phone that already has data) nothing is ever dropped.
 * Two phones that started the same league game each made one: the fixture keeps one of them, and the other is
 * dropped when nothing was recorded in it, so it can't count twice.
 */
export function mergeData(local: AppData, remote: AppData, rules: MergeRules = {}, base?: MergeBase): AppData {
  const night = (r: Night, l: Night): Night => ({
    ...l,
    attendeeIds: union(r.attendeeIds, l.attendeeIds),
    teamIds: union(r.teamIds, l.teamIds),
    gameIds: union(r.gameIds, l.gameIds),
  })
  const allGames = byId({ remote: remote.games, local: local.games, pick: rules.game, base: base?.data.games })
  const gameMap = new Map(allGames.map((g) => [g.id, g]))
  const dropped = new Set<Id>()
  const leagues = byId<League>({
    remote: remote.leagues ?? [],
    local: local.leagues ?? [],
    base: base?.data.leagues,
    pick: (r, l) => {
      if (!sameSchedule(r, l)) {
        // One side rebuilt the schedule for other teams: both lists together would be two seasons in one. The one
        // that is already being played stays, else this device's.
        const kept = leagueStarted(r) && !leagueStarted(l) ? r : l
        return { ...l, teamIds: kept.teamIds, groups: kept.groups, fixtures: kept.fixtures }
      }
      const fixtures = byId({
        remote: r.fixtures,
        local: l.fixtures,
        pick: (rf, lf) => {
          if (!lf.gameId || !rf.gameId || lf.gameId === rf.gameId) return { ...lf, gameId: lf.gameId ?? rf.gameId }
          const keep = keptGame(gameMap.get(lf.gameId), gameMap.get(rf.gameId))
          const other = keep?.id === lf.gameId ? rf.gameId : lf.gameId
          if (untouched(gameMap.get(other))) dropped.add(other)
          return { ...lf, gameId: keep?.id ?? lf.gameId }
        },
      })
      return { ...l, fixtures }
    },
  })
  const players = byId({ remote: remote.players, local: local.players, pick: rules.player, base: base?.data.players, mayRemove: rules.canRemovePlayer })
  const teams = byId({ remote: remote.teams, local: local.teams, base: base?.data.teams })
  const nights = byId({ remote: remote.nights, local: local.nights, pick: night, base: base?.data.nights })
  const games = dropped.size ? allGames.filter((g) => !dropped.has(g.id)) : allGames

  // Lists of ids may still name what this merge left out (deleted on one phone while the other added it somewhere).
  const gone = (key: 'players' | 'teams' | 'games', kept: { id: Id }[]): Set<Id> => {
    const have = new Set(kept.map((x) => x.id))
    return new Set([...remote[key], ...local[key]].map((x) => x.id).filter((id) => !have.has(id)))
  }
  const gonePlayers = gone('players', players)
  const goneTeams = gone('teams', teams)
  const goneGames = gone('games', games)
  const without = (ids: Id[], out: Set<Id>): Id[] => (ids.some((id) => out.has(id)) ? ids.filter((id) => !out.has(id)) : ids)

  return {
    version: 1,
    players,
    teams: teams.map((t) => ({ ...t, playerIds: without(t.playerIds, gonePlayers) })),
    nights: nights.map((n) => ({
      ...n,
      attendeeIds: without(n.attendeeIds, gonePlayers),
      teamIds: without(n.teamIds, goneTeams),
      gameIds: without(n.gameIds, goneGames),
    })),
    games,
    leagues: leagues.map((l) => ({ ...l, fixtures: l.fixtures.map((f) => (f.gameId && goneGames.has(f.gameId) ? { ...f, gameId: null } : f)) })),
    settings: base && settingsFingerprint(local.settings) === base.data.settings ? remote.settings : local.settings,
    photos: mergePhotos(local, remote, rules, base, new Set(players.map((p) => p.id))),
  }
}

function mergePhotos(local: AppData, remote: AppData, rules: MergeRules, base: MergeBase | undefined, players: Set<Id>): AppData['photos'] {
  const canEdit = rules.canEditPhoto ?? (() => true)
  const saved = new Set(remote.players.map((p) => p.id))
  // A saved player's photo this device may not change stays exactly as saved, a removal included.
  const mine = (id: Id): boolean => canEdit(id) || !saved.has(id) || !players.has(id)
  const same = (id: Id, url: string): boolean => base !== undefined && base.photos[id] === base.photoFingerprint(url)
  const photos: AppData['photos'] = {}
  for (const [id, r] of Object.entries(remote.photos)) {
    const l = local.photos[id]
    if (l !== undefined) photos[id] = mine(id) && !same(id, l) ? l : r
    else if (!same(id, r) || !mine(id)) photos[id] = r
  }
  for (const [id, l] of Object.entries(local.photos)) if (!(id in remote.photos) && mine(id) && !same(id, l)) photos[id] = l
  return photos
}
