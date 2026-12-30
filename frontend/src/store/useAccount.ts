import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { isEmptyData, mergeData, type MergeRules } from '../domain/merge'
import type { AppData } from '../models'
import * as api from '../services/api'
import { parseAppData } from '../services/backup'
import {
  connectLeagueSync,
  currentMode,
  isApplyingServer,
  keepServerLeagues,
  refreshLeagues,
  resetLeagueSync,
  sameParts,
  savedParts,
  scheduleGamePush,
  sendLeagueGamesBeforeLeaving,
  withoutLeagues,
} from './leagueSync'
import { DEFAULT_SETTINGS, exportAll, useData, usePhotos } from './useData'

// Sync model: the app stays local-first (every tap is saved on the phone at once, offline included), and the
// active team's copy on the server follows a moment later. The server copy carries a version; a save based on
// an old version is refused, and then the two copies are merged (nothing recorded on either phone is lost).

/** outdated: the server needs a newer app to save (426); the page must be reloaded. */
export type SyncState = 'idle' | 'saving' | 'offline' | 'error' | 'readonly' | 'outdated'

interface AccountState {
  user: api.AccountUser | null
  /** 'unknown' until the first session check finishes; 'unavailable' when the server cannot be reached. */
  status: 'unknown' | 'anonymous' | 'signedIn' | 'unavailable'
  teams: api.MyTeam[]
  activeTeamId: string | null
  /** The server version this device's data is based on, for the active team. */
  version: number
  /** This device changed something that is not on the server yet. */
  dirty: boolean
  sync: SyncState
  lastSyncedAt: number | null
  /** Team data that is waiting for the person to choose: replace this device, or merge both. */
  pendingChoice: { teamId: string; version: number; data: AppData } | null
  /** Who claimed which player in the active team (approved or waiting for a manager). */
  links: api.PlayerLink[]
  /** A fingerprint of each photo as the server has it, so a save uploads only the photos that changed. */
  photoBase: Record<string, string>
}

const DEBOUNCE_MS = 1500
const PULL_EVERY_MS = 30_000

export const useAccount = create<AccountState>()(
  persist(
    (): AccountState => ({
      user: null,
      status: 'unknown',
      teams: [],
      activeTeamId: null,
      version: 0,
      dirty: false,
      sync: 'idle',
      lastSyncedAt: null,
      pendingChoice: null,
      links: [],
      photoBase: {},
    }),
    {
      name: 'pickup:account',
      storage: createJSONStorage(() => localStorage),
      // Only sync bookkeeping is kept on the device; never a token or password.
      partialize: (s) => ({
        activeTeamId: s.activeTeamId,
        version: s.version,
        dirty: s.dirty,
        lastSyncedAt: s.lastSyncedAt,
        photoBase: s.photoBase,
      }),
    },
  ),
)

const set = useAccount.setState
const get = useAccount.getState

export const activeTeam = (s: AccountState): api.MyTeam | null => s.teams.find((t) => t.id === s.activeTeamId) ?? null

// Every member saves the team's data: any player can record a game. The recorder lock keeps it to one per game.
const canWrite = (): boolean => activeTeam(get()) !== null

export interface Permissions {
  /** Edit and delete players and saved teams. */
  managePlayers: boolean
  /** Invite people and open the admin page. */
  manageTeam: boolean
  /** Create, edit and delete leagues and tournaments. */
  manageLeagues: boolean
  /** Change members' roles and remove members. */
  manageMembers: boolean
  role: api.Role | null
}

/** What the signed-in member may do in the active team. Without an account (device only) everything is allowed. */
export function permissionsOf(s: AccountState): Permissions {
  const team = activeTeam(s)
  if (s.status !== 'signedIn' || !team) return { managePlayers: true, manageTeam: true, manageLeagues: true, manageMembers: true, role: null }
  const at = (r: api.Role) => api.roleAtLeast(team.role, r)
  return { managePlayers: at('Coach'), manageTeam: at('TeamManager'), manageLeagues: at('LeagueManager'), manageMembers: at('Admin'), role: team.role }
}

export const usePermissions = (): Permissions => {
  const s = useAccount()
  return permissionsOf(s)
}

// ---- applying data to the device without it counting as a local change ----

let applying = false

function applyToDevice(data: AppData): void {
  applying = true
  try {
    const { photos, ...rest } = keepServerLeagues(data)
    const introSeen = useData.getState().settings.introSeen
    useData.getState().replaceAll({ ...rest, settings: { ...DEFAULT_SETTINGS, ...rest.settings, introSeen } })
    usePhotos.getState().replacePhotos(photos)
  } finally {
    applying = false
  }
}

function clearDevice(): void {
  set({ photoBase: {} })
  applyToDevice({ version: 1, players: [], teams: [], nights: [], games: [], settings: DEFAULT_SETTINGS, photos: {} })
}

function parseRemote(ws: api.Workspace): AppData | null {
  if (ws.data === null || ws.data === undefined) return null
  const r = parseAppData(ws.data)
  if (!r.ok) throw new api.ApiError(422, r.error)
  set({ photoBase: fingerprints(r.data.photos) })
  return r.data
}

/** FNV-1a over the data URL: enough to notice that a photo changed, without keeping a second copy of it. */
export function photoFingerprint(dataUrl: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < dataUrl.length; i++) {
    h ^= dataUrl.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${dataUrl.length}:${(h >>> 0).toString(36)}`
}

function fingerprints(photos: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(photos).map(([id, url]) => [id, photoFingerprint(url)]))
}

/** Which photos to upload or remove: those that differ from what the server last had. */
export function photoChanges(local: Record<string, string>, base: Record<string, string>): { upload: [string, string][]; remove: string[] } {
  const upload = Object.entries(local).filter(([id, url]) => base[id] !== photoFingerprint(url))
  const remove = Object.keys(base).filter((id) => !(id in local))
  return { upload, remove }
}

/** Set when the server has no photo endpoints yet (an older API): photos then travel inside the team's data. */
let photosInData = false

/**
 * Sends this phone's photo changes. New and changed photos go before the team's data (a player this member just
 * added is not saved yet, so its photo is theirs to set); removals go after it, so a manager who deletes another
 * member's player removes its photo once the player is gone from the saved data, which the server then allows.
 */
async function pushPhotos(teamId: string, part: 'upload' | 'remove'): Promise<void> {
  if (photosInData) return
  const { upload, remove } = photoChanges(usePhotos.getState().photos, get().photoBase)
  try {
    if (part === 'upload') {
      for (const [id, url] of upload) {
        await api.setPlayerPhoto(teamId, id, url)
        set((s) => ({ photoBase: { ...s.photoBase, [id]: photoFingerprint(url) } }))
      }
      return
    }
    for (const id of remove) {
      await api.removePlayerPhoto(teamId, id)
      set((s) => {
        const photoBase = { ...s.photoBase }
        delete photoBase[id]
        return { photoBase }
      })
    }
  } catch (e) {
    if (e instanceof api.ApiError && (e.status === 404 || e.status === 405)) photosInData = true
    else throw e
  }
}

/** The team's data as saved: photos go separately, unless the server is an older one. */
function dataToSave(): Omit<AppData, 'photos'> & { photos?: AppData['photos'] } {
  const { photos, ...all } = exportAll()
  // Leagues kept on the server are not part of the team's data (nor are their games).
  const rest = currentMode() === 'server' ? withoutLeagues(all, useData.getState().leagues) : all
  return photosInData ? { ...rest, photos } : rest
}

// ---- saving ----

let timer: number | undefined
let saving: Promise<void> | null = null
/**
 * True while a restore is on its way. Saving then would send the copy from before the restore on the old version,
 * and the 409 merge would put it back over the restored data, so saves wait and the restored data replaces it.
 */
let restoring = false

function onNetworkError(e: unknown): void {
  if (e instanceof api.ApiError && e.status === 401) {
    set({ user: null, status: 'anonymous', teams: [] })
    return
  }
  if (e instanceof api.ApiError && e.status === 426) {
    set({ sync: 'outdated' })
    return
  }
  set({ sync: e instanceof api.ApiError && e.status === 0 ? 'offline' : 'error' })
}

export function pushNow(): Promise<void> {
  saving ??= doPush().finally(() => {
    saving = null
  })
  return saving
}

async function doPush(attempt = 0): Promise<void> {
  const { activeTeamId, version, user } = get()
  // An outdated app keeps its changes on the phone; the reloaded page saves them.
  if (!user || !activeTeamId || !canWrite() || restoring || get().sync === 'outdated') return
  set({ sync: 'saving' })
  try {
    await pushPhotos(activeTeamId, 'upload')
    const saved = await api.saveWorkspace(activeTeamId, version, dataToSave())
    if (get().activeTeamId !== activeTeamId) return
    set({ version: saved.version })
    await pushPhotos(activeTeamId, 'remove')
    set({ version: saved.version, dirty: false, sync: 'idle', lastSyncedAt: Date.now() })
  } catch (e) {
    // 409: another phone saved first. 403: this copy holds a player this member may not change (an old copy of
    // someone's own player, say). Either way: take the saved copy, merge ours on top by the same rules as the
    // server, and save again on its version.
    if (e instanceof api.ApiError && (e.status === 409 || e.status === 403) && attempt < 3) {
      try {
        if (e.status === 403) await refreshLinks()
        const remote = await api.getWorkspace(activeTeamId)
        const data = parseRemote(remote)
        if (data) applyToDevice(mergeData(exportAll(), data, mergeRules()))
        set({ version: remote.version })
      } catch (again) {
        onNetworkError(again)
        return
      }
      return doPush(attempt + 1)
    }
    onNetworkError(e)
  }
}

function schedulePush(): void {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void pushNow(), DEBOUNCE_MS)
}

// ---- loading ----

/** Gets newer team data from the server when this device has nothing unsaved. */
/** Reloads who claimed which player. Failures keep the last list: it only shapes what the app offers. */
export async function refreshLinks(): Promise<void> {
  const teamId = get().activeTeamId
  if (!get().user || !teamId) return
  try {
    const links = await api.listPlayerLinks(teamId)
    if (get().activeTeamId === teamId) set({ links })
  } catch {
    /* offline or an older server */
  }
}

export async function pull(): Promise<void> {
  const { activeTeamId, user, dirty, version } = get()
  if (!user || !activeTeamId) return
  void refreshLinks()
  if (dirty && canWrite()) return pushNow()
  try {
    const remote = await api.getWorkspace(activeTeamId)
    if (get().activeTeamId !== activeTeamId) return
    if (remote.version > version) {
      const data = parseRemote(remote)
      if (data) applyToDevice(data)
      set({ version: remote.version, dirty: false, lastSyncedAt: Date.now() })
    }
    if (get().sync !== 'outdated') set({ sync: canWrite() ? 'idle' : 'readonly' })
  } catch (e) {
    onNetworkError(e)
  }
  await refreshLeagues()
}

/**
 * Opens a team on this device. `carryLocal` is true right after signing in on a device that may hold data
 * from before the account (Eden's players): an empty team takes it as is, a team with data asks first.
 */
async function openTeam(teamId: string, carryLocal: boolean): Promise<void> {
  set({ activeTeamId: teamId, pendingChoice: null, sync: 'saving', links: [] })
  void refreshLinks()
  const remote = await api.getWorkspace(teamId)
  const data = parseRemote(remote)
  const local = exportAll()
  const write = canWrite()
  if (!data) {
    if (!carryLocal) clearDevice()
    set({ version: remote.version, photoBase: {}, dirty: write && !isEmptyData(local) && carryLocal })
    if (get().dirty) await pushNow()
  } else if (carryLocal && !isEmptyData(local) && write) {
    set({ pendingChoice: { teamId, version: remote.version, data } })
  } else {
    applyToDevice(data)
    set({ version: remote.version, dirty: false, lastSyncedAt: Date.now() })
  }
  set({ sync: write ? 'idle' : 'readonly' })
  if (!get().pendingChoice) await refreshLeagues()
}

/**
 * Puts an earlier copy of the team's data back (team manager and up). Unsaved changes on this phone are saved first,
 * so the restore applies to the latest version and nothing of this phone's is lost silently: it stays in the copy
 * the server keeps of the replaced data.
 */
export async function restoreSnapshot(snapshotId: string): Promise<void> {
  const teamId = get().activeTeamId
  if (!get().user || !teamId) return
  if (get().dirty) await pushNow()
  if (get().dirty) throw new api.ApiError(0, 'יש שינויים שעוד לא נשמרו בשרת. התחברו לאינטרנט ונסו שוב.')
  restoring = true
  try {
    const restored = await api.restoreWorkspaceSnapshot(teamId, snapshotId, get().version)
    if (get().activeTeamId !== teamId) return
    window.clearTimeout(timer)
    const data = parseRemote(restored)
    if (data) applyToDevice(data)
    set({ version: restored.version, dirty: false, lastSyncedAt: Date.now() })
  } finally {
    restoring = false
  }
  await refreshLeagues()
}

/** The person's answer when the team already has data and so does this device. */
export async function resolveChoice(choice: 'merge' | 'replace'): Promise<void> {
  const pending = get().pendingChoice
  if (!pending) return
  applyToDevice(choice === 'merge' ? mergeData(exportAll(), pending.data, mergeRules()) : pending.data)
  set({ pendingChoice: null, version: pending.version, dirty: choice === 'merge' })
  if (choice === 'merge') await pushNow()
  await refreshLeagues()
}

async function loadTeams(preferred: string | null, carryLocal: boolean): Promise<void> {
  const teams = await api.listMyTeams()
  set({ teams })
  const known = get().activeTeamId
  const target = teams.find((t) => t.id === preferred) ?? teams.find((t) => t.id === known) ?? teams[0]
  if (!target) {
    // The team this device had open is gone (a manager removed this member, say): its unsaved changes can never
    // be saved, so drop them with its data instead of blocking sign-out forever.
    if (known !== null) {
      resetLeagueSync()
      clearDevice()
      set({ activeTeamId: null, version: 0, dirty: false, pendingChoice: null, links: [], sync: 'idle' })
    } else set({ activeTeamId: null })
    return
  }
  // Same team as last time on this device: just catch up. A different team: open it fresh.
  if (target.id === known && !carryLocal) await pull()
  else await openTeam(target.id, carryLocal)
}

// ---- public actions for the pages ----

export async function signIn(user: api.AccountUser, options: { preferTeamId?: string } = {}): Promise<void> {
  const firstOnDevice = get().activeTeamId === null
  set({ user, status: 'signedIn' })
  await loadTeams(options.preferTeamId ?? null, firstOnDevice)
}

export async function switchTeam(teamId: string): Promise<void> {
  if (teamId === get().activeTeamId) return
  if (get().dirty) await pushNow()
  if (get().dirty || !(await sendLeagueGamesBeforeLeaving())) throw new api.ApiError(0, 'השינויים האחרונים עוד לא נשמרו בשרת. בדקו את החיבור ונסו שוב.')
  await openTeam(teamId, false)
}

export async function createAndOpenTeam(name: string): Promise<void> {
  if (get().dirty) await pushNow()
  await sendLeagueGamesBeforeLeaving()
  const team = await api.createTeam(name)
  set({ teams: [...get().teams, { id: team.id, name: team.name, slug: team.slug, role: team.myRole }] })
  await openTeam(team.id, false)
}

/** Records which player in the active team is the signed-in person (waits for a manager unless they are one). */
export async function linkMyPlayer(teamId: string, playerRef: string | null): Promise<api.MyTeam> {
  const updated = await api.setMyPlayer(teamId, playerRef)
  set({
    teams: get().teams.map((t) => (t.id === teamId ? { ...t, playerRef: updated.playerRef ?? null, playerApproved: updated.playerApproved ?? false } : t)),
  })
  void refreshLinks()
  return updated
}

export interface PlayerAccess {
  /** May change this player's details and photo. */
  canEdit: boolean
  /** May change this player's level (it steers the balanced split): coaches and up, for every player. */
  canEditSkill: boolean
  /** May delete this player. */
  canRemove: boolean
  /** The member whose approved profile this player is (not the viewer), if any. */
  owner: string | null
  /** Someone claimed this player and is waiting for a manager. */
  pendingBy: string | null
}

/**
 * Who may edit a player: the person whose approved profile it is, only them; a player nobody owns yet, coaches
 * and up who have no approved player of their own, and team managers and up either way. The level is the coaches'. Removing a player someone owns,
 * or (for a member with an approved player) anyone else's, takes a team manager. Without an account (this device
 * only) everything is allowed. The server enforces the same rules.
 */
export function playerAccess(s: AccountState, playerId: string): PlayerAccess {
  const team = activeTeam(s)
  if (s.status !== 'signedIn' || !team) return { canEdit: true, canEditSkill: true, canRemove: true, owner: null, pendingBy: null }
  const at = (r: api.Role) => api.roleAtLeast(team.role, r)
  const link = s.links.find((l) => l.playerRef === playerId)
  const mine = !!s.user && link?.userId === s.user.id && !!link.approved
  // Once your own player is approved, that is the only one you edit (Eden's rule), unless you manage the team:
  // a team manager keeps editing the players nobody owns (Eden, 2026-12-20).
  const ownOnly = !!team.playerRef && !!team.playerApproved && !at('TeamManager')
  const guarded = (!!link?.approved && !mine) || (ownOnly && team.playerRef !== playerId)
  const canRemove = guarded ? at('TeamManager') : at('Coach')
  if (link?.approved) return { canEdit: mine, canEditSkill: at('Coach'), canRemove, owner: mine ? null : link.displayName, pendingBy: null }
  return {
    canEdit: !ownOnly && at('Coach'),
    canEditSkill: at('Coach'),
    canRemove,
    owner: null,
    pendingBy: link && link.userId !== s.user?.id ? link.displayName : null,
  }
}

/** The merge keeps the saved copy of whatever this device may not change, so its next save is accepted. */
export function mergeRulesOf(s: AccountState): MergeRules {
  return {
    player: (r, l) => {
      const access = playerAccess(s, r.id)
      if (!access.canEdit) return access.canEditSkill ? { ...r, skill: l.skill } : r
      return access.canEditSkill ? l : { ...l, skill: r.skill }
    },
    canEditPhoto: (id) => playerAccess(s, id).canEdit,
  }
}

const mergeRules = (): MergeRules => mergeRulesOf(get())

export const usePlayerAccess = (playerId: string): PlayerAccess => {
  const s = useAccount()
  return playerAccess(s, playerId)
}

export async function joinWithLink(token: string): Promise<api.MyTeam> {
  if (get().dirty) await pushNow()
  await sendLeagueGamesBeforeLeaving()
  const team = await api.acceptInvitation(token)
  set({ teams: await api.listMyTeams() })
  await openTeam(team.id, false)
  return team
}

/** After joining a team some other way (a session link): reload the team list and open that team. */
export async function openJoinedTeam(teamId: string): Promise<void> {
  set({ teams: await api.listMyTeams() })
  if (get().activeTeamId === teamId) return
  if (get().dirty) await pushNow()
  await sendLeagueGamesBeforeLeaving()
  await openTeam(teamId, false)
}

/** Saves what is left, signs out, and clears the team's data from this device (it is kept on the server). */
export async function signOutAndClear(): Promise<boolean> {
  if (get().dirty) await pushNow()
  if (get().dirty || !(await sendLeagueGamesBeforeLeaving())) return false
  await api.signOut()
  resetLeagueSync()
  clearDevice()
  set({ user: null, status: 'anonymous', teams: [], activeTeamId: null, version: 0, dirty: false, lastSyncedAt: null, pendingChoice: null, links: [] })
  return true
}

/** The server sent a newer copy of the signed-in person (after accepting the policy or changing the public page). */
export function updateUser(user: api.AccountUser): void {
  if (get().user?.id === user.id) set({ user })
}

/** After the account was deleted on the server: nothing to save any more, just clear this device. */
export function forgetDeletedAccount(): void {
  // Leagues first: otherwise clearing keeps the server's leagues and their games on the device, as it does when
  // the device only reloads its team.
  resetLeagueSync()
  clearDevice()
  set({ user: null, status: 'anonymous', teams: [], activeTeamId: null, version: 0, dirty: false, lastSyncedAt: null, pendingChoice: null, links: [] })
}

let started = false

connectLeagueSync(() => {
  const { user, status, activeTeamId } = get()
  return user && status === 'signedIn' && activeTeamId && activeTeam(get()) ? { teamId: activeTeamId } : null
})

/** Restores the session, then keeps the active team in sync. Call once at app start. */
export async function startSync(): Promise<void> {
  if (started) return
  started = true

  const markDirty = () => {
    if (applying || isApplyingServer()) return
    const { status, activeTeamId } = get()
    // While the server is still waking up, a signed-in device keeps recording; it is saved once connected.
    if ((status === 'unknown' || status === 'unavailable') && activeTeamId !== null) {
      set({ dirty: true })
      return
    }
    if (status !== 'signedIn' || !canWrite()) return
    set({ dirty: true })
    schedulePush()
  }
  // In a league game kept on the server, every tap and clock second goes to the server as the game's own save;
  // the team's data saves only when something in it changed.
  let lastParts = savedParts(useData.getState(), currentMode())
  useData.subscribe((state) => {
    const mode = currentMode()
    const parts = savedParts(state, mode)
    const changed = !sameParts(parts, lastParts)
    lastParts = parts
    if (applying || isApplyingServer()) return
    if (mode === 'server') {
      scheduleGamePush()
      if (!changed) return
    }
    markDirty()
  })
  usePhotos.subscribe(markDirty)

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      reconnect()
      void pull()
    } else if (get().dirty) void pushNow()
  })
  window.addEventListener('online', () => {
    reconnect()
    void pull()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void pull()
  }, PULL_EVERY_MS)

  await connect()
}

let retryTimer: number | undefined

/**
 * Checks the session. A server that cannot be reached (the free host sleeps and needs about a minute to wake up)
 * is not a sign-out: the device keeps working on its saved data and tries again, sooner at first.
 */
async function connect(attempt = 0): Promise<void> {
  window.clearTimeout(retryTimer)
  try {
    const user = await api.restoreSession()
    if (!user) {
      set({ status: 'anonymous' })
      return
    }
    set({ user, status: 'signedIn' })
  } catch (e) {
    if (!(e instanceof api.ApiError && e.status === 0)) {
      set({ status: 'anonymous' })
      return
    }
    set({ status: 'unavailable' })
    retryLater(attempt)
    return
  }
  try {
    await loadTeams(null, false)
  } catch {
    set({ sync: 'offline' })
    retryLater(attempt)
  }
}

function retryLater(attempt: number): void {
  retryTimer = window.setTimeout(() => void connect(attempt + 1), Math.min(5000 * 2 ** attempt, 30_000))
}

/** Tries the server again now (for example when the phone comes back online). */
export function reconnect(): void {
  if (get().status === 'unavailable') void connect()
}
