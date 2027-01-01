// Thin client for the Pickup API. The site calls it on its own origin (/api/v1, rewritten by Vercel to the
// API host), so the refresh cookie is first-party with SameSite=Strict and the CSP can stay connect-src 'self'.
// The access token lives only in memory: script injected into the page could read localStorage, not this.

import type { PrivacyConsent } from '../models/privacy'
import type { SignInMethods, SignInOutcome, SignInProvider, SignInProviders, SignInPurpose } from '../models/signIn'

export type { SignInMethods, SignInOutcome, SignInProvider, SignInProviders, SignInPurpose }

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface AccountUser {
  id: string
  fullName: string
  email: string | null
  username: string | null
  /** The privacy policy version accepted, null if none yet. Absent from an older server. */
  privacyPolicyVersion?: string | null
  isMinor?: boolean
  /** The public player page (#/p/username) is on. Only the person can turn it on, never under 18. */
  profileIsPublic?: boolean
}

export interface AuthResponse {
  accessToken: string
  accessTokenExpiresAt: string
  user: AccountUser
}

let accessToken: string | null = null

async function send(path: string, init: RequestInit = {}, auth = true): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  if (auth && accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  try {
    return await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'אין חיבור לשרת')
  }
}

async function readError(res: Response): Promise<ApiError> {
  let title = ''
  try {
    const body = (await res.json()) as { title?: string; errors?: Record<string, string[]> }
    title = Object.values(body.errors ?? {})[0]?.[0] ?? body.title ?? ''
  } catch {
    /* not JSON (for example a proxy error page) */
  }
  return new ApiError(res.status, title)
}

/** Calls an authorized endpoint; on 401 it refreshes the session once through the cookie and retries. */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await send(path, init)
  if (res.status === 401) {
    const refreshed = await refreshSession()
    // A server that is waking up is not a signed-out user: report it as "no connection", never as 401.
    if (refreshed === 'down') throw new ApiError(0, 'השרת לא זמין')
    if (refreshed === 'ok') res = await send(path, init)
  }
  if (!res.ok) throw await readError(res)
  return (await res.json()) as T
}

/** Like request, for calls that answer 204 with no body. */
async function requestVoid(path: string, init: RequestInit = {}): Promise<void> {
  let res = await send(path, init)
  if (res.status === 401) {
    const refreshed = await refreshSession()
    if (refreshed === 'down') throw new ApiError(0, 'השרת לא זמין')
    if (refreshed === 'ok') res = await send(path, init)
  }
  if (!res.ok) throw await readError(res)
}

async function authenticate(path: string, body: unknown): Promise<AccountUser> {
  const res = await send(path, { method: 'POST', body: JSON.stringify(body) }, false)
  if (!res.ok) throw await readError(res)
  const data = (await res.json()) as AuthResponse
  accessToken = data.accessToken
  return data.user
}

export const signInTeam = (username: string, password: string) => authenticate('/auth/team/login', { username, password })

/** Creates a shared team login; the server creates its team too, owned by that login. */
export const registerTeam = (username: string, password: string, consent: PrivacyConsent) =>
  authenticate('/auth/team/register', { username, password, consent })

/** Opens a new team owned by the manager's own profile (their name, username and password). */
export const registerManager = (displayName: string, teamName: string, username: string, password: string, consent: PrivacyConsent) =>
  authenticate('/auth/team/register', { username, password, teamName, displayName, consent })

/** Creates a player profile from an invite link (name, username, password) and joins that team. */
export const registerWithInvite = (token: string, displayName: string, username: string, password: string, consent: PrivacyConsent) =>
  authenticate('/auth/invite/register', { token, displayName, username, password, consent })

export const signInPersonal = (email: string, password: string) => authenticate('/auth/login', { email, password })

export const registerPersonal = (fullName: string, email: string, password: string, consent: PrivacyConsent) =>
  authenticate('/auth/register', { fullName, email, password, consent })

// ---- Google, Apple and e-mail codes. The server keeps the sign-in in progress; this browser holds only its cookie. ----

/** Which ways in the server is set up for. An older server has none of them. */
export async function getSignInProviders(): Promise<SignInProviders> {
  const res = await send('/auth/providers', {}, false)
  if (res.status === 404) return { google: false, apple: false, email: false }
  if (!res.ok) throw await readError(res)
  return (await res.json()) as SignInProviders
}

/** The address at Google or Apple to send the browser to. */
export const startExternalSignIn = (provider: 'Google' | 'Apple', purpose: SignInPurpose, password?: string) =>
  request<{ url: string }>(`/auth/identity/${provider.toLowerCase()}/start`, { method: 'POST', body: JSON.stringify({ purpose, password: password ?? null }) })

/** Sends a 6-digit code. For Confirm the server uses the account's own address. */
export const startEmailSignIn = (email: string | null, purpose: SignInPurpose, password?: string) =>
  requestVoid('/auth/identity/email/start', { method: 'POST', body: JSON.stringify({ email, purpose, password: password ?? null }) })

export const verifyEmailCode = (code: string) => outcomeOf('/auth/identity/email/verify', { code })

/** After coming back from Google or Apple. */
export const completeExternalSignIn = () => outcomeOf('/auth/identity/complete')

async function outcomeOf(path: string, body?: unknown): Promise<SignInOutcome> {
  // request, not send: linking and confirming need the session, and its token may have run out meanwhile.
  const outcome = await request<SignInOutcome>(path, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  if (outcome.auth) accessToken = outcome.auth.accessToken
  return outcome
}

/** A new account for the identity just proven: with a new team, or through an invite or session link. No password. */
export const registerIdentity = (
  displayName: string,
  via: { teamName: string } | { inviteToken: string } | { rsvpToken: string },
  consent: PrivacyConsent,
) => authenticate('/auth/identity/register', { displayName, ...via, consent })

/** Signs in with an existing username and password and links the identity just proven to that account. */
export const linkIdentityToExisting = (username: string, password: string) => authenticate('/auth/identity/link-existing', { username, password })

export const getSignInMethods = () => request<SignInMethods>('/auth/methods')

export const removeSignInMethod = (provider: SignInProvider, password?: string) =>
  request<SignInMethods>(`/auth/methods/${provider.toLowerCase()}/remove`, { method: 'POST', body: JSON.stringify({ password: password ?? null }) })

/** Sets a first password (with a username if there is none yet) or changes it. Other devices are signed out. */
export async function setPassword(newPassword: string, options: { username?: string; currentPassword?: string }): Promise<AccountUser> {
  const auth = await request<AuthResponse>('/auth/methods/password', { method: 'PUT', body: JSON.stringify({ newPassword, ...options }) })
  accessToken = auth.accessToken
  return auth.user
}

/** Restores a session from the HttpOnly refresh cookie. Returns the user, or null when there is no session. */
export function restoreSession(): Promise<AccountUser | null> {
  // One refresh at a time: calls that need it together share it. Sending the same refresh cookie twice would
  // look like a replayed (stolen) token to the server.
  inFlight ??= refreshOnce().finally(() => {
    inFlight = null
  })
  return inFlight
}

let inFlight: Promise<AccountUser | null> | null = null

/**
 * The refresh token is spent only on a server that is awake. A refresh sent to a sleeping host can be carried out
 * after the proxy has given up on it: the token is rotated but the answer (and the new cookie) never arrives. So a
 * cheap health check goes first, and while the host wakes up the device just reports "no connection".
 */
async function serverAwake(): Promise<boolean> {
  try {
    return (await send('/health', {}, false)).ok
  } catch {
    return false
  }
}

async function refreshOnce(): Promise<AccountUser | null> {
  if (!(await serverAwake())) throw new ApiError(0, 'השרת לא זמין')
  const res = await send('/auth/refresh', { method: 'POST' }, false)
  if (res.status === 401) {
    accessToken = null
    return null
  }
  // Anything else that is not OK (404 from a host with no API behind it, 5xx) means the server is not reachable.
  if (!res.ok) throw new ApiError(0, 'השרת לא זמין')
  const data = (await res.json()) as AuthResponse
  accessToken = data.accessToken
  return data.user
}

function refreshSession(): Promise<'ok' | 'expired' | 'down'> {
  return restoreSession().then(
    (user) => (user ? 'ok' : 'expired'),
    () => 'down',
  )
}

export async function signOut(): Promise<void> {
  try {
    await send('/auth/logout', { method: 'POST' }, false)
  } finally {
    accessToken = null
  }
}

// ---- teams (organizations on the server) ----

export const ROLES = ['Player', 'Coach', 'TeamManager', 'LeagueManager', 'Admin', 'Owner'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABEL: Record<Role, string> = {
  Player: 'שחקן',
  Coach: 'מאמן',
  TeamManager: 'מנהל קבוצה',
  LeagueManager: 'מנהל ליגה',
  Admin: 'אדמין',
  Owner: 'מנהל ראשי',
}

/** Roles compare by rank: Owner > Admin > LeagueManager > TeamManager > Coach > Player. */
export const roleAtLeast = (role: Role, atLeast: Role): boolean => ROLES.indexOf(role) >= ROLES.indexOf(atLeast)

export interface MyTeam {
  id: string
  name: string
  slug: string
  role: Role
  /** The member's own player in this team's data ("this is me"), or null. */
  playerRef?: string | null
  /** A team manager confirmed the link; until then it gives no rights. */
  playerApproved?: boolean
}

/** Who said which player is them, and whether a team manager confirmed it. */
export interface PlayerLink {
  userId: string
  displayName: string
  playerRef: string
  approved: boolean
}

export interface InvitationCreated {
  id: string
  role: Role
  expiresAt: string
  token: string
}

export interface InvitationPreview {
  organizationName: string
  role: Role
  expiresAt: string
}

export interface Workspace {
  version: number
  data: unknown
  updatedAt: string | null
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })

export const listMyTeams = () => request<MyTeam[]>('/organizations/mine')

/** Links the signed-in member to their player in this team ("this is me"); null unlinks. */
export const setMyPlayer = (teamId: string, playerRef: string | null) =>
  request<MyTeam>(`/organizations/${encodeURIComponent(teamId)}/me/player`, { method: 'PUT', ...json({ playerRef }) })

export const listPlayerLinks = (teamId: string) => request<PlayerLink[]>(`/organizations/${encodeURIComponent(teamId)}/player-links`)

/** Team managers and up confirm that a member really is the player they picked. */
export const approvePlayerLink = (teamId: string, userId: string) =>
  request<PlayerLink>(`/organizations/${encodeURIComponent(teamId)}/player-links/${encodeURIComponent(userId)}/approve`, { method: 'POST' })

/** Team managers and up reject a claim or unlink a member. */
export async function removePlayerLink(teamId: string, userId: string): Promise<void> {
  const res = await send(`/organizations/${encodeURIComponent(teamId)}/player-links/${encodeURIComponent(userId)}`, { method: 'DELETE' })
  if (!res.ok) throw await readError(res)
}

export interface ProfileTeam {
  teamName: string
  playerRef: string
  /** Redacted team data: only this player, their finished games, and their own events. */
  data: unknown
}

export interface PublicProfile {
  displayName: string
  username: string
  teams: ProfileTeam[]
}

/** A public, shareable player profile. Works signed out. */
export async function getProfile(username: string): Promise<PublicProfile> {
  const res = await send(`/profiles/${encodeURIComponent(username)}`, {}, false)
  if (!res.ok) throw await readError(res)
  return (await res.json()) as PublicProfile
}

export interface Member {
  userId: string
  fullName: string
  role: Role
  joinedAt: string
}

export const listMembers = (teamId: string) => request<Member[]>(`/organizations/${encodeURIComponent(teamId)}/members`)

export const changeMemberRole = (teamId: string, userId: string, role: Role) =>
  request<Member>(`/organizations/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/role`, { method: 'PUT', ...json({ role }) })

export async function removeMember(teamId: string, userId: string): Promise<void> {
  const res = await send(`/organizations/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' })
  if (!res.ok) throw await readError(res)
}

export interface GameRecorder {
  gameId: string
  userId: string
  displayName: string
  heartbeatAt: string
  active: boolean
}

export const listRecorders = (teamId: string) => request<GameRecorder[]>(`/organizations/${encodeURIComponent(teamId)}/recorders`)

/** Takes the game for recording (or keeps it: call again as a heartbeat). 409 names who records it now. */
export const claimRecorder = (teamId: string, gameId: string, force = false) =>
  request<GameRecorder>(`/organizations/${encodeURIComponent(teamId)}/recorders/${encodeURIComponent(gameId)}`, { method: 'POST', ...json({ force }) })

export async function releaseRecorder(teamId: string, gameId: string): Promise<void> {
  const res = await send(`/organizations/${encodeURIComponent(teamId)}/recorders/${encodeURIComponent(gameId)}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw await readError(res)
}

export const createTeam = (name: string) =>
  request<{ id: string; name: string; slug: string; myRole: Role }>('/organizations', { method: 'POST', ...json({ name }) })

/** A shareable link token: anyone signed in who opens it joins with this role, for 7 days. */
export const createTeamLink = (teamId: string, role: Role) =>
  request<InvitationCreated>(`/organizations/${encodeURIComponent(teamId)}/invitations`, { method: 'POST', ...json({ email: null, role }) })

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const res = await send(`/organizations/invitations/preview?token=${encodeURIComponent(token)}`, {}, false)
  if (!res.ok) throw await readError(res)
  return (await res.json()) as InvitationPreview
}

export const acceptInvitation = (token: string) => request<MyTeam>('/organizations/invitations/accept', { method: 'POST', ...json({ token }) })

/** `since`: the version this device has. When it is still the latest, the answer carries the version without the data. */
export const getWorkspace = (teamId: string, since = 0) =>
  request<Workspace>(`/organizations/${encodeURIComponent(teamId)}/workspace${since > 0 ? `?since=${since}` : ''}`)

export const saveWorkspace = (teamId: string, baseVersion: number, data: unknown) =>
  request<Workspace>(`/organizations/${encodeURIComponent(teamId)}/workspace`, { method: 'PUT', ...json({ baseVersion, data }) })

const photoPath = (teamId: string, playerId: string) => `/organizations/${encodeURIComponent(teamId)}/photos/${encodeURIComponent(playerId)}`

/** Player photos are saved one by one, apart from the team's data; they come back inside it on every load. */
export const setPlayerPhoto = (teamId: string, playerId: string, dataUrl: string) =>
  requestVoid(photoPath(teamId, playerId), { method: 'PUT', ...json({ dataUrl }) })

export const removePlayerPhoto = (teamId: string, playerId: string) => requestVoid(photoPath(teamId, playerId), { method: 'DELETE' })

/** An earlier copy of the team's data (kept at most hourly; the newest ten stay). Team manager and up. */
export interface WorkspaceSnapshot {
  id: string
  version: number
  savedAt: string
  savedByName: string
  sizeBytes: number
}

export const listWorkspaceSnapshots = (teamId: string) => request<WorkspaceSnapshot[]>(`/organizations/${encodeURIComponent(teamId)}/workspace/snapshots`)

/** Puts a copy back as a new version; the server keeps the replaced data as a copy too, so this can be undone. */
export const restoreWorkspaceSnapshot = (teamId: string, snapshotId: string, baseVersion: number) =>
  request<Workspace>(`/organizations/${encodeURIComponent(teamId)}/workspace/snapshots/${encodeURIComponent(snapshotId)}/restore`, {
    method: 'POST',
    ...json({ baseVersion }),
  })

// ---- session RSVP links ("are you coming?") ----

export const RSVP_STATUSES = ['Going', 'Maybe', 'NotGoing'] as const
export type RsvpStatus = (typeof RSVP_STATUSES)[number]

export const RSVP_LABEL: Record<RsvpStatus, string> = { Going: 'מגיע/ה', Maybe: 'אולי', NotGoing: 'לא מגיע/ה' }

export interface RsvpLinkCreated {
  token: string
  expiresAt: string
}

export interface RsvpAnswer {
  userId: string
  displayName: string
  /** The person's player in the team's data ("this is me"), when they set it. */
  playerRef: string | null
  status: RsvpStatus
  respondedAt: string
}

export interface RsvpBoard {
  link: { expiresAt: string; active: boolean; joinCount: number } | null
  responses: RsvpAnswer[]
}

/** What a link is for. Counts only: names are for the team's members on the board. */
export interface RsvpPreview {
  teamName: string
  title: string
  date: string
  location: string | null
  going: number
  maybe: number
  member: boolean
  organizationId: string | null
  myStatus: RsvpStatus | null
}

const nightPath = (teamId: string, nightId: string) => `/organizations/${encodeURIComponent(teamId)}/nights/${encodeURIComponent(nightId)}`

/** Team managers and up. A new link for the session replaces its earlier one. */
export const createRsvpLink = (teamId: string, nightId: string, night: { title: string; date: string; location: string }) =>
  request<RsvpLinkCreated>(`${nightPath(teamId, nightId)}/rsvp-link`, {
    method: 'POST',
    ...json({ title: night.title, date: night.date, location: night.location.trim() || null }),
  })

/** The session moved or was renamed: its shared link keeps the code and follows the new details. */
export const updateRsvpLink = (teamId: string, nightId: string, night: { title: string; date: string; location: string }) =>
  request<NonNullable<RsvpBoard['link']>>(`${nightPath(teamId, nightId)}/rsvp-link`, {
    method: 'PUT',
    ...json({ title: night.title, date: night.date, location: night.location.trim() || null }),
  })

export async function revokeRsvpLink(teamId: string, nightId: string): Promise<void> {
  const res = await send(`${nightPath(teamId, nightId)}/rsvp-link`, { method: 'DELETE' })
  if (!res.ok) throw await readError(res)
}

export const getRsvpBoard = (teamId: string, nightId: string) => request<RsvpBoard>(`${nightPath(teamId, nightId)}/rsvps`)

/** Works signed out; signed in it also says whether the caller is in the team and what they answered. */
export async function previewRsvp(token: string): Promise<RsvpPreview> {
  const res = await send(`/rsvp?token=${encodeURIComponent(token)}`)
  if (!res.ok) throw await readError(res)
  return (await res.json()) as RsvpPreview
}

/** Answers (or changes the answer); joins the team as a player first when the caller is not in it. */
export const respondRsvp = (token: string, status: RsvpStatus) =>
  request<RsvpPreview>(`/rsvp?token=${encodeURIComponent(token)}`, { method: 'POST', ...json({ status }) })

/** Creates a player profile from a session link and joins that team (the answer comes next). */
export const registerWithRsvp = (token: string, displayName: string, username: string, password: string, consent: PrivacyConsent) =>
  authenticate('/auth/rsvp/register', { token, displayName, username, password, consent })

export const rsvpUrl = (token: string) => `${window.location.origin}${window.location.pathname}#/rsvp/${token}`

// ---- the person's own privacy controls ----

/** Accepts the current privacy policy (and records the age group). */
export const acceptPrivacyPolicy = (consent: PrivacyConsent) =>
  request<AccountUser>('/account/consent', { method: 'PUT', body: JSON.stringify(consent) })

/** Shows or hides the public player page. The server refuses "show" under 18. */
export const setProfileVisibility = (isPublic: boolean) =>
  request<AccountUser>('/account/profile-visibility', { method: 'PUT', body: JSON.stringify({ isPublic }) })

/** Everything the server keeps about the signed-in person, as JSON (to save as a file). */
export const exportMyData = () => request<unknown>('/account/export')

/** Deletes the account for good. Asks for the password again; without one, the person confirms another way first. */
export const deleteAccount = async (password?: string): Promise<void> => {
  await requestVoid('/account/delete', { method: 'POST', body: JSON.stringify({ password: password ?? null }) })
  accessToken = null
}
