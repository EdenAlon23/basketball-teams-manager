import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { isEmptyData, mergeData, type MergeBase, type MergeRules } from '../domain/merge'
import { syncBaseOf, type SyncBase } from '../domain/syncBase'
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
import { DEFAULT_SETTINGS, exportAll, safeStorage, useData, usePhotos } from './useData'

// Sync model: the app stays local-first (every tap is saved on the phone at once, offline included), and the
// active team's copy on the server follows a moment later. The server copy carries a version; a save based on
// an old version is refused, and then the two copies are merged (nothing recorded on either phone is lost). The
// device also keeps a fingerprint of every record as last agreed with the server, so the merge knows who changed what.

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
  /**
   * The team whose opening waits for the person to choose what happens to this device's own data: into the team, or
   * off this device. `data` is null when nothing was ever saved in the team.
   */
  pendingChoice: { teamId: string; version: number; data: AppData | null } | null
  /** That choice is still open. Kept on the device, so closing the app before answering asks again. */
  undecided: boolean
  /** Who claimed which player in the active team (approved or waiting for a manager). */
  links: api.PlayerLink[]
  /** A fingerprint of each photo as the server has it, so a save uploads only the photos that changed. */
  photoBase: Record<string, string>
}

const DEBOUNCE_MS = 1500
/** A run of quick changes (a fast break, say) is saved at least this often, not only once it ends. */
const MAX_WAIT_MS = 5000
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
      undecided: false,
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
        undecided: s.undecided,
        lastSyncedAt: s.lastSyncedAt,
        photoBase: s.photoBase,
      }),
    },
  ),
)

const set = useAccount.setState
const get = useAccount.getState

/**
 * The team data as last agreed with the server, as fingerprints. A store of its own: it can reach ~100 KB, and the
 * account store above is written on every small status change.
 */
export const useSyncBase = create<{ teamId: string | null; data: SyncBase | null }>()(
  persist((): { teamId: string | null; data: SyncBase | null } => ({ teamId: null, data: null }), {
    name: 'pickup:sync-base',
    storage: createJSONStorage(() => safeStorage),
  }),
)

function setBase(teamId: string, data: Omit<AppData, 'photos'>): void {
  useSyncBase.setState({ teamId, data: syncBaseOf(data) })
}

function forgetBase(): void {
  useSyncBase.setState({ teamId: null, data: null })
}

function mergeBase(teamId: string): MergeBase | undefined {
  const { teamId: of, data } = useSyncBase.getState()
  return data && of === teamId ? { data, photos: get().photoBase, photoFingerprint } : undefined
}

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

/** The server's copy replaces this device's, and both now agree on it. */
function adopt(teamId: string, data: AppData, version: number): void {
  applyToDevice(data)
  setBase(teamId, exportAll())
  set({ version, photoBase: fingerprints(data.photos), dirty: false, lastSyncedAt: Date.now() })
}

function clearDevice(): void {
  forgetBase()
  set({ photoBase: {} })
  applyToDevice({ version: 1, players: [], teams: [], nights: [], games: [], settings: DEFAULT_SETTINGS, photos: {} })
}

function parseRemote(ws: api.Workspace): AppData | null {
  if (ws.data === null || ws.data === undefined) return null
  const r = parseAppData(ws.data)
  if (!r.ok) throw new api.ApiError(422, r.error)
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

let saving: Promise<void> | null = null
/** Counts this device's changes, so a save can tell whether something changed while it was on its way. */
let changes = 0
/** A save was asked for while another one was running: it carried an older copy, so one more must follow. */
let saveAgain = false
/**
 * True while a restore is on its way. Saving then would send the copy from before the restore on the old version,
 * and the 409 merge would put it back over the restored data, so saves wait and the restored data replaces it.
 */
let restoring = false

/** No answer, or only the proxy's: the free host sleeps and needs about a minute to wake up. */
const isUnreachable = (e: unknown): boolean => e instanceof api.ApiError && [0, 502, 503, 504].includes(e.status)

function onNetworkError(e: unknown): void {
  if (e instanceof api.ApiError && e.status === 401) {
    set({ user: null, status: 'anonymous', teams: [] })
    return
  }
  if (e instanceof api.ApiError && e.status === 426) {
    set({ sync: 'outdated' })
    return
  }
  set({ sync: isUnreachable(e) ? 'offline' : 'error' })
}

export function pushNow(): Promise<void> {
  if (saving) {
    saveAgain = true
    return saving
  }
  cancelScheduledPush()
  saving = doPush().finally(() => {
    saving = null
    if (saveAgain && get().dirty) schedulePush()
    saveAgain = false
  })
  return saving
}

/** Saves until nothing is left: a save already on its way may have started before the last change. */
async function flush(): Promise<void> {
  for (let i = 0; i < 3 && get().dirty; i++) {
    await pushNow()
    if (get().sync !== 'idle') return
  }
}

/** Before this device's copy is replaced by another team's. Throws when something could not be saved. */
async function saveBeforeLeaving(): Promise<void> {
  await flush()
  if (get().dirty || !(await sendLeagueGamesBeforeLeaving())) throw new api.ApiError(0, 'השינויים האחרונים עוד לא נשמרו בשרת. בדקו את החיבור ונסו שוב.')
}

async function doPush(attempt = 0): Promise<void> {
  const { activeTeamId, version, user } = get()
  // An outdated app keeps its changes on the phone; the reloaded page saves them. An open "merge or replace?"
  // question: saving now would answer it for the person.
  if (!user || !activeTeamId || !canWrite() || restoring || get().sync === 'outdated' || get().undecided) return
  set({ sync: 'saving' })
  try {
    const seen = changes
    await pushPhotos(activeTeamId, 'upload')
    const sent = dataToSave()
    const saved = await api.saveWorkspace(activeTeamId, version, sent)
    if (get().activeTeamId !== activeTeamId) return
    setBase(activeTeamId, sent)
    set({ version: saved.version })
    await pushPhotos(activeTeamId, 'remove')
    // Something recorded while this save was on its way is not on the server yet.
    set({ dirty: changes !== seen, sync: 'idle', lastSyncedAt: Date.now() })
  } catch (e) {
    // 409: another phone saved first. 403: this copy holds a player this member may not change (an old copy of
    // someone's own player, say). Either way: take the saved copy, merge ours on top by the same rules as the
    // server, and save again on its version.
    if (e instanceof api.ApiError && (e.status === 409 || e.status === 403) && attempt < 3) {
      try {
        if (e.status === 403) await refreshLinks()
        const remote = await api.getWorkspace(activeTeamId)
        if (get().activeTeamId !== activeTeamId || restoring) return
        const data = parseRemote(remote)
        if (data) {
          applyToDevice(mergeData(exportAll(), data, mergeRules(), mergeBase(activeTeamId)))
          setBase(activeTeamId, data)
          set({ photoBase: fingerprints(data.photos) })
        }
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

let changeTimer: number | undefined
let quietTimer: number | undefined
let waitingSince: number | null = null

function cancelScheduledPush(): void {
  clearTimeout(changeTimer)
  clearTimeout(quietTimer)
  waitingSince = null
}

function saveInBackground(): void {
  if (get().dirty) void pushNow()
}

/** Saves shortly after the last change, and at least every few seconds while changes keep coming. */
function schedulePush(): void {
  waitingSince ??= Date.now()
  clearTimeout(changeTimer)
  changeTimer = setTimeout(saveInBackground, Math.min(DEBOUNCE_MS, Math.max(0, waitingSince + MAX_WAIT_MS - Date.now()))) as unknown as number
}

/**
 * The running clock changes the game every second. It must not keep pushing a basket's save back (the phones that
 * watch would see the score late), nor cause a save every second: it rides along, and is saved once it stops.
 */
function scheduleQuietPush(): void {
  clearTimeout(quietTimer)
  quietTimer = setTimeout(saveInBackground, DEBOUNCE_MS) as unknown as number
}

type DataState = ReturnType<typeof useData.getState>

/** Only the clock of a game moved: no basket, no substitution, no change of status. */
export function onlyClockMoved(now: DataState, before: DataState): boolean {
  if (now.players !== before.players || now.teams !== before.teams || now.nights !== before.nights) return false
  if (now.leagues !== before.leagues || now.settings !== before.settings || now.games.length !== before.games.length) return false
  return now.games.every((g, i) => {
    const b = before.games[i]
    return (
      g === b ||
      (b !== undefined && g.id === b.id && g.status === b.status && g.events === b.events && g.onCourt === b.onCourt && g.elapsedSec !== b.elapsedSec)
    )
  })
}

// ---- loading ----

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

/**
 * Gets newer team data from the server when this device has nothing unsaved; otherwise saves first.
 * Watching a live game asks every few seconds and leaves the player links out.
 */
export async function pull({ links = true }: { links?: boolean } = {}): Promise<void> {
  const { activeTeamId, user, dirty, version, undecided } = get()
  if (!user || !activeTeamId) return
  if (links) void refreshLinks()
  // Replacing this device's data is the person's call while the question is open.
  if (undecided || restoring) return
  if (dirty && canWrite()) return pushNow()
  try {
    const remote = await api.getWorkspace(activeTeamId, version)
    if (get().activeTeamId !== activeTeamId || restoring || get().undecided) return
    // Something was recorded here while the answer was on its way: merge it, never replace it.
    if (get().dirty && canWrite()) return pushNow()
    if (remote.version > get().version) {
      const data = parseRemote(remote)
      if (data) adopt(activeTeamId, data, remote.version)
      else set({ version: remote.version, lastSyncedAt: Date.now() })
    } else if (remote.version === get().version && remote.version > 0 && !mergeBase(activeTeamId)) {
      // A device from before the fingerprints existed: nothing unsaved here, so its copy is the server's.
      setBase(activeTeamId, exportAll())
    }
    if (get().sync !== 'outdated') set({ sync: canWrite() ? 'idle' : 'readonly' })
  } catch (e) {
    onNetworkError(e)
  }
  await refreshLeagues()
}

/**
 * Opens a team on this device. A device that belongs to no team yet may hold data from before the account (Eden's
 * players). A team the person just created takes it as is. Any other team asks first, also an empty one: everyone in
 * it would see what this device holds, and whoever sent the link may be a stranger. The role proves nothing here,
 * since an owner can be made of anyone.
 * The device moves to the team only once its data arrived: a failure halfway must not leave one team's data under
 * another team's name, where the next save would mix them.
 */
async function openTeam(teamId: string, justCreated = false): Promise<void> {
  const before = get().activeTeamId
  const carryLocal = before === null || get().undecided
  set({ sync: 'saving' })
  let remote: api.Workspace
  let data: AppData | null
  try {
    remote = await api.getWorkspace(teamId)
    data = parseRemote(remote)
  } catch (e) {
    onNetworkError(e)
    throw e
  }
  if (!carryLocal && before !== teamId) await saveBeforeLeaving()
  const local = exportAll()
  set({ activeTeamId: teamId, pendingChoice: null, undecided: false, links: [] })
  void refreshLinks()
  const write = canWrite()
  const hasOwnData = carryLocal && write && !isEmptyData(local)
  if (hasOwnData && !(justCreated && !data)) {
    set({ pendingChoice: { teamId, version: remote.version, data }, undecided: true, dirty: false })
  } else if (!data) {
    if (!hasOwnData) clearDevice()
    forgetBase()
    set({ version: remote.version, photoBase: {}, dirty: hasOwnData })
    if (hasOwnData) await pushNow()
  } else adopt(teamId, data, remote.version)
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
  await flush()
  if (get().dirty) throw new api.ApiError(0, 'יש שינויים שעוד לא נשמרו בשרת. התחברו לאינטרנט ונסו שוב.')
  restoring = true
  try {
    const restored = await api.restoreWorkspaceSnapshot(teamId, snapshotId, get().version)
    if (get().activeTeamId !== teamId) return
    cancelScheduledPush()
    const data = parseRemote(restored)
    if (data) adopt(teamId, data, restored.version)
    else set({ version: restored.version, dirty: false, lastSyncedAt: Date.now() })
  } finally {
    restoring = false
  }
  await refreshLeagues()
}

/** The person's answer: this device's own data goes into the team ('merge'), or is removed from the device ('replace'). */
export async function resolveChoice(choice: 'merge' | 'replace'): Promise<void> {
  const pending = get().pendingChoice
  if (!pending) return
  set({ pendingChoice: null, undecided: false })
  if (!pending.data) {
    forgetBase()
    if (choice === 'replace') clearDevice()
    set({ version: pending.version, photoBase: {}, dirty: choice === 'merge' })
    if (choice === 'merge') await pushNow()
    await refreshLeagues()
    return
  }
  if (choice === 'replace') {
    adopt(pending.teamId, pending.data, pending.version)
    await refreshLeagues()
    return
  }
  // No common past: this device's data was never the team's, so the merge keeps everything of both.
  applyToDevice(mergeData(exportAll(), pending.data, mergeRules()))
  setBase(pending.teamId, pending.data)
  set({ version: pending.version, photoBase: fingerprints(pending.data.photos), dirty: true })
  await pushNow()
  await refreshLeagues()
}

async function loadTeams(preferred: string | null, justCreated = false): Promise<void> {
  const teams = await api.listMyTeams()
  set({ teams })
  const known = get().activeTeamId
  const stillIn = teams.find((t) => t.id === known)
  if (known !== null && !stillIn) {
    // The team this device had open is gone (a manager removed this member, say): its unsaved changes can never
    // be saved, so drop them with its data instead of blocking sign-out forever. Data that never became the
    // team's (the question is still open) is the device's own and stays.
    resetLeagueSync()
    if (!get().undecided) clearDevice()
    set({ activeTeamId: null, version: 0, dirty: false, pendingChoice: null, undecided: false, links: [], sync: 'idle' })
  }
  let target = teams.find((t) => t.id === preferred) ?? stillIn ?? teams[0]
  if (!target) return
  if (stillIn && target.id !== known && get().dirty) {
    // Signed in again (through a link to another team, say) with changes from before: they are saved to their own
    // team first, and if that fails the device stays there rather than losing them.
    await flush()
    if (get().dirty) target = stillIn
  }
  // Same team as last time on this device: just catch up. A different team, or an open question: open it.
  if (target.id === get().activeTeamId && !get().undecided) await pull()
  else await openTeam(target.id, justCreated)
}

// ---- public actions for the pages ----

/** `newTeam`: the person registered together with a team of their own, so there is nobody else in it yet. */
export async function signIn(user: api.AccountUser, options: { preferTeamId?: string; newTeam?: boolean } = {}): Promise<void> {
  set({ user, status: 'signedIn' })
  try {
    await loadTeams(options.preferTeamId ?? null, options.newTeam)
  } catch (e) {
    // Signed in, but the team did not arrive: keep trying in the background, like at app start.
    if (isUnreachable(e)) retryLater(0)
    throw e
  }
}

export async function switchTeam(teamId: string): Promise<void> {
  if (teamId === get().activeTeamId) return
  await saveBeforeLeaving()
  await openTeam(teamId)
}

export async function createAndOpenTeam(name: string): Promise<void> {
  await saveBeforeLeaving()
  const team = await api.createTeam(name)
  set({ teams: [...get().teams, { id: team.id, name: team.name, slug: team.slug, role: team.myRole }] })
  await openTeam(team.id, true)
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
    canRemovePlayer: (id) => playerAccess(s, id).canRemove,
  }
}

const mergeRules = (): MergeRules => mergeRulesOf(get())

export const usePlayerAccess = (playerId: string): PlayerAccess => {
  const s = useAccount()
  return playerAccess(s, playerId)
}

export async function joinWithLink(token: string): Promise<api.MyTeam> {
  await saveBeforeLeaving()
  const team = await api.acceptInvitation(token)
  set({ teams: await api.listMyTeams() })
  await openTeam(team.id)
  return team
}

/**
 * After joining a team some other way (a session link): reload the team list and open that team. Returns false when
 * the device stayed on its current team, because that team's last changes could not be saved yet.
 */
export async function openJoinedTeam(teamId: string): Promise<boolean> {
  set({ teams: await api.listMyTeams() })
  if (get().activeTeamId === teamId) return true
  await flush()
  if (get().dirty || !(await sendLeagueGamesBeforeLeaving())) return false
  await openTeam(teamId)
  return true
}

/** Saves what is left, signs out, and clears the team's data from this device (it is kept on the server). */
export async function signOutAndClear(): Promise<boolean> {
  await flush()
  if (get().dirty || !(await sendLeagueGamesBeforeLeaving())) return false
  await api.signOut()
  resetLeagueSync()
  clearDevice()
  set({
    user: null,
    status: 'anonymous',
    teams: [],
    activeTeamId: null,
    version: 0,
    dirty: false,
    lastSyncedAt: null,
    pendingChoice: null,
    undecided: false,
    links: [],
  })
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
  set({
    user: null,
    status: 'anonymous',
    teams: [],
    activeTeamId: null,
    version: 0,
    dirty: false,
    lastSyncedAt: null,
    pendingChoice: null,
    undecided: false,
    links: [],
  })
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

  const markDirty = (clockOnly: boolean) => {
    if (applying || isApplyingServer()) return
    changes++
    const { status, activeTeamId } = get()
    // While the server is still waking up, a signed-in device keeps recording; it is saved once connected.
    if ((status === 'unknown' || status === 'unavailable') && activeTeamId !== null) {
      if (!get().dirty) set({ dirty: true })
      return
    }
    if (status !== 'signedIn' || !canWrite()) return
    if (!get().dirty) set({ dirty: true })
    if (clockOnly) scheduleQuietPush()
    else schedulePush()
  }
  // In a league game kept on the server, every tap and clock second goes to the server as the game's own save;
  // the team's data saves only when something in it changed.
  let lastParts = savedParts(useData.getState(), currentMode())
  useData.subscribe((state, before) => {
    const mode = currentMode()
    const parts = savedParts(state, mode)
    const changed = !sameParts(parts, lastParts)
    lastParts = parts
    if (applying || isApplyingServer()) return
    if (mode === 'server') {
      scheduleGamePush()
      if (!changed) return
    }
    markDirty(onlyClockMoved(state, before))
  })
  usePhotos.subscribe(() => markDirty(false))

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
    await loadTeams(null)
  } catch {
    set({ sync: 'offline' })
    retryLater(attempt)
  }
}

function retryLater(attempt: number): void {
  window.clearTimeout(retryTimer)
  retryTimer = window.setTimeout(() => void connect(attempt + 1), Math.min(5000 * 2 ** attempt, 30_000))
}

/** Tries the server again now (for example when the phone comes back online). */
export function reconnect(): void {
  if (get().status === 'unavailable') void connect()
}
