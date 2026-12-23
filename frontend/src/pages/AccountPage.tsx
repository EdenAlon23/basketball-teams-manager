import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Modal } from '../components/Modal'
import { AuthForms } from '../components/AuthForms'
import { ConfirmButton } from '../components/ConfirmButton'
import { PlayerLinkRequests } from '../components/PlayerLinkRequests'
import { SignInMethodsCard } from '../components/SignInMethodsCard'
import { forgetConfirmation } from '../store/useSignIn'
import { ConfirmIdentity, useProofNeeded } from '../components/ConfirmIdentity'
import { WhoAmI } from '../components/WhoAmI'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/PageHeader'
import { useToast } from '../components/Toast'
import * as api from '../services/api'
import { shareText } from '../services/share'
import {
  activeTeam,
  createAndOpenTeam,
  forgetDeletedAccount,
  pushNow,
  restoreSnapshot,
  signOutAndClear,
  switchTeam,
  updateUser,
  useAccount,
  type SyncState,
} from '../store/useAccount'
import { exportFileName } from '../utils/privacy'
import { friendlyError, teamNameError } from '../utils/accountValidation'

const ROLE_LABEL = api.ROLE_LABEL

const SYNC_LABEL: Record<SyncState, string> = {
  idle: 'הכל שמור בחשבון',
  saving: 'שומר...',
  offline: 'אין חיבור: נשמר במכשיר ויעלה כשיחזור חיבור',
  error: 'השמירה נכשלה, ננסה שוב',
  readonly: 'צפייה בלבד',
}

const INVITE_ROLES: api.Role[] = ['Player', 'Coach', 'TeamManager', 'LeagueManager', 'Admin']

const errorText = (e: unknown) => (e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'משהו השתבש. נסו שוב.')

export function AccountPage() {
  const status = useAccount((s) => s.status)
  const user = useAccount((s) => s.user)

  if (status === 'unknown') return <p className="text-muted">בודק חיבור...</p>
  if (!user)
    return (
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 text-center">
        <h1 className="text-3xl font-black md:text-4xl">חשבון</h1>
        <p className="text-muted">כניסה כדי לשמור את כל הנתונים של הקבוצה ולעבוד עליהם מכמה טלפונים</p>
        {status === 'unavailable' && (
          <p className="card w-full p-3 text-sm text-muted" role="status">
            השרת מתעורר (זה לוקח עד דקה) ומנסים שוב לבד. כל מה שאתם עושים נשמר בינתיים במכשיר.
          </p>
        )}
        <div className="w-full text-start">
          <AuthForms />
        </div>
      </div>
    )
  return <SignedIn />
}

function SignedIn() {
  const user = useAccount((s) => s.user)
  const teams = useAccount((s) => s.teams)
  const team = useAccount(activeTeam)
  const sync = useAccount((s) => s.sync)
  const dirty = useAccount((s) => s.dirty)
  const lastSyncedAt = useAccount((s) => s.lastSyncedAt)
  const toast = useToast((s) => s.show)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const onSignOut = () =>
    run(async () => {
      if (!(await signOutAndClear())) toast('יש שינויים שעוד לא נשמרו בשרת. התחברו לאינטרנט ונסו שוב.')
    })

  return (
    <>
      <PageHeader
        title={team?.name ?? user?.fullName ?? 'חשבון'}
        subtitle={`מחובר/ת בתור ${user?.fullName ?? ''}${user?.username ? ` (${user.username})` : ''}`}
        actions={
          <button type="button" className="btn btn-ghost" onClick={onSignOut} disabled={busy}>
            יציאה
          </button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-5" aria-labelledby="sync-title">
          <h2 id="sync-title" className="mb-2 text-lg font-bold">
            שמירה
          </h2>
          <p className="font-semibold" role="status">
            {dirty && sync === 'idle' ? 'יש שינויים שממתינים לשמירה' : SYNC_LABEL[sync]}
          </p>
          {lastSyncedAt && <p className="mt-1 text-sm text-muted">נשמר לאחרונה: {new Date(lastSyncedAt).toLocaleString('he-IL')}</p>}
          {team && (
            <button type="button" className="btn mt-3" onClick={() => run(pushNow)} disabled={busy}>
              שמירה עכשיו
            </button>
          )}
        </section>

        <section className="card p-5" aria-labelledby="teams-title">
          <h2 id="teams-title" className="mb-3 text-lg font-bold">
            הקבוצות שלי
          </h2>
          {teams.length === 0 ? (
            <p className="text-muted">עוד אין קבוצות בחשבון הזה. צרו אחת למטה או הצטרפו דרך קישור.</p>
          ) : (
            <ul className="grid gap-2">
              {teams.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className={`btn w-full justify-between ${t.id === team?.id ? 'btn-primary' : ''}`}
                    aria-current={t.id === team?.id}
                    disabled={busy}
                    onClick={() => run(() => switchTeam(t.id))}
                  >
                    <span className="font-bold">{t.name}</span>
                    <span className="text-sm opacity-80">{t.id === team?.id ? 'פעילה' : ROLE_LABEL[t.role]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <NewTeamForm disabled={busy} onCreate={(name) => run(() => createAndOpenTeam(name))} />
        </section>

        {team && user?.username && <ProfileCard team={team} username={user.username} />}
        {team && api.roleAtLeast(team.role, 'TeamManager') && <InviteCard team={team} />}
        {team && api.roleAtLeast(team.role, 'TeamManager') && <PlayerLinksCard />}
        {team && api.roleAtLeast(team.role, 'Admin') && <MembersCard team={team} />}
        {team && api.roleAtLeast(team.role, 'TeamManager') && <HistoryCard team={team} />}
        <SignInMethodsCard />
        <PrivacyCard />
      </div>
    </>
  )
}

/** "Which player is me" in the active team, and the link to the public profile that collects it. */
function ProfileCard({ team, username }: { team: api.MyTeam; username: string }) {
  const toast = useToast((s) => s.show)
  // An older server has no switch: its profiles are public as before.
  const isPublic = useAccount((s) => s.user?.profileIsPublic ?? s.user?.privacyPolicyVersion === undefined)
  const path = `/p/${encodeURIComponent(username)}`
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#${path}`
    const r = await shareText(`הפרופיל שלי בפיקאפ כדורסל:\n${url}`)
    toast(r === 'copied' ? 'הקישור הועתק' : r === 'failed' ? url : 'נשלח')
  }
  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="profile-title">
      <h2 id="profile-title" className="mb-1 text-lg font-bold">
        הפרופיל שלי
      </h2>
      <p className="mb-3 text-sm text-muted">
        {team.playerRef ? 'זה את/ה בקבוצה הזאת. אפשר להחליף או לשתף את הפרופיל.' : `מי את/ה ב${team.name}? בוחרים, והסטטיסטיקות שלך נכנסות לפרופיל.`}
      </p>
      <WhoAmI />
      {team.playerRef && !team.playerApproved && <p className="mt-3 text-sm text-led">ממתין לאישור של מנהל הקבוצה. עד אז הסטטיסטיקות לא מופיעות בפרופיל.</p>}
      {team.playerRef && team.playerApproved && !isPublic && (
        <p className="mt-3 text-sm text-muted">הפרופיל הציבורי כבוי, אז רק חברי הקבוצה רואים את הסטטיסטיקות. אפשר להדליק אותו בכרטיס "פרטיות" למטה.</p>
      )}
      {team.playerRef && team.playerApproved && isPublic && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <Link to={path} className="btn">
            <Icon name="user" size={18} /> לפרופיל
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void share()}>
            <Icon name="share" size={18} /> שיתוף הפרופיל
          </button>
        </div>
      )}
    </section>
  )
}

function PlayerLinksCard() {
  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="links-title">
      <h2 id="links-title" className="mb-1 text-lg font-bold">
        מי זה מי
      </h2>
      <p className="mb-3 text-sm text-muted">
        כל מי שבחר &quot;זה אני&quot; מחכה לאישור שלך. רק אחרי אישור הוא יכול לערוך את השחקן שלו, והסטטיסטיקות נכנסות לפרופיל שלו.
      </p>
      <PlayerLinkRequests />
    </section>
  )
}

function NewTeamForm({ disabled, onCreate }: { disabled: boolean; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid = teamNameError(name)
    setError(invalid)
    if (invalid) return
    await onCreate(name.trim())
    setName('')
  }
  return (
    <form onSubmit={submit} className="mt-4 grid gap-2 border-t border-line pt-4" noValidate>
      <label htmlFor={id} className="label">
        קבוצה חדשה
      </label>
      <div className="flex gap-2">
        <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="למשל: ליגת שישי" />
        <button type="submit" className="btn btn-primary shrink-0" disabled={disabled}>
          <Icon name="plus" size={18} /> יצירה
        </button>
      </div>
      {error && (
        <p className="text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      <p className="text-xs text-muted">הקבוצה החדשה מתחילה ריקה. הנתונים של הקבוצה הנוכחית נשארים שמורים בה.</p>
    </form>
  )
}

/**
 * Earlier copies of the team's data, for undoing a bad save (a deleted session, a wrong merge). The server keeps one
 * copy per hour of activity, the newest ten, and keeps the replaced data whenever a copy is put back.
 */
function HistoryCard({ team }: { team: api.MyTeam }) {
  const toast = useToast((s) => s.show)
  const version = useAccount((s) => s.version)
  const [copies, setCopies] = useState<api.WorkspaceSnapshot[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    api
      .listWorkspaceSnapshots(team.id)
      .then((list) => live && setCopies(list))
      .catch((e: unknown) => live && toast(errorText(e)))
    return () => {
      live = false
    }
  }, [team.id, version, toast])

  const restore = async (copy: api.WorkspaceSnapshot) => {
    setBusy(true)
    try {
      await restoreSnapshot(copy.id)
      toast(`הנתונים הוחזרו למצב של ${when(copy.savedAt)}`)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="history-title">
      <h2 id="history-title" className="mb-1 text-lg font-bold">
        גרסאות קודמות
      </h2>
      <p className="mb-3 text-sm text-muted">
        השרת שומר עותק של נתוני הקבוצה פעם בשעה של פעילות (עשרת האחרונים). אם משהו נמחק או השתבש, אפשר להחזיר עותק. הנתונים הנוכחיים נשמרים גם הם כעותק, כך
        שאפשר לבטל את ההחזרה. שחקנים שאושרו לחברים אחרים והתמונות נשארים כמו שהם עכשיו.
      </p>
      {copies === null ? (
        <p className="text-sm text-muted">טוען…</p>
      ) : copies.length === 0 ? (
        <p className="text-sm text-muted">עוד אין עותקים. העותק הראשון נשמר בשמירה הבאה.</p>
      ) : (
        <ul className="grid gap-2">
          {copies.map((copy) => (
            <li key={copy.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-panel-2 px-3 py-2">
              <span>
                <span className="font-semibold">{when(copy.savedAt)}</span>
                {copy.savedByName && <span className="text-sm text-muted"> · נשמר על ידי {copy.savedByName}</span>}
              </span>
              <ConfirmButton
                label="החזרה"
                className="btn"
                title="להחזיר את העותק הזה?"
                body={`נתוני הקבוצה יחזרו למצב של ${when(copy.savedAt)} בכל הטלפונים. מה שנשמר מאז נשאר בעותק, ואפשר לחזור אליו מכאן.`}
                confirmLabel="החזרה"
                onConfirm={() => {
                  if (!busy) void restore(copy)
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })

/** Members and their roles. Admins change roles below their own; the owner changes anyone. */
function MembersCard({ team }: { team: api.MyTeam }) {
  const me = useAccount((s) => s.user)
  const toast = useToast((s) => s.show)
  const [members, setMembers] = useState<api.Member[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    api
      .listMembers(team.id)
      .then((m) => live && setMembers(m))
      .catch((e: unknown) => live && toast(errorText(e)))
    return () => {
      live = false
    }
  }, [team.id, toast])

  const change = async (userId: string, role: api.Role) => {
    setBusy(true)
    try {
      const updated = await api.changeMemberRole(team.id, userId, role)
      setMembers((list) => list?.map((m) => (m.userId === userId ? { ...m, role: updated.role } : m)) ?? null)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (userId: string) => {
    setBusy(true)
    try {
      await api.removeMember(team.id, userId)
      setMembers((list) => list?.filter((m) => m.userId !== userId) ?? null)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const grantable = api.ROLES.filter((r) => api.roleAtLeast(team.role, r))
  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="members-title">
      <h2 id="members-title" className="mb-3 text-lg font-bold">
        חברי הקבוצה ותפקידים
      </h2>
      {!members ? (
        <p className="text-muted">טוען...</p>
      ) : (
        <ul className="grid gap-2">
          {members.map((m) => {
            const self = m.userId === me?.id
            const editable = !self && (team.role === 'Owner' || !api.roleAtLeast(m.role, team.role))
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-2 rounded-xl bg-panel-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {m.fullName} {self && <span className="text-sm text-muted">(את/ה)</span>}
                </span>
                {editable ? (
                  <>
                    <label className="sr-only" htmlFor={`role-${m.userId}`}>
                      תפקיד של {m.fullName}
                    </label>
                    <select
                      id={`role-${m.userId}`}
                      className="input min-h-11 w-auto py-1"
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => void change(m.userId, e.target.value as api.Role)}
                    >
                      {grantable.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                    <ConfirmButton
                      label="הסרה"
                      title={`להסיר את ${m.fullName} מהקבוצה?`}
                      body="הנתונים של הקבוצה נשארים. אפשר להזמין שוב בקישור."
                      confirmLabel="הסרה"
                      className="btn btn-ghost min-h-11 text-bad"
                      onConfirm={() => void remove(m.userId)}
                    />
                  </>
                ) : (
                  <span className="chip">{ROLE_LABEL[m.role]}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function InviteCard({ team }: { team: api.MyTeam }) {
  const [role, setRole] = useState<api.Role>('Player')
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast((s) => s.show)
  const allowed = INVITE_ROLES.filter((r) => api.roleAtLeast(team.role, r))

  const create = async () => {
    setBusy(true)
    try {
      const invite = await api.createTeamLink(team.id, role)
      // The token travels in the hash, so it never reaches a server log or a Referer header.
      const url = `${window.location.origin}${window.location.pathname}#/join/${invite.token}`
      setLink(url)
      const r = await shareText(`הוזמנת להצטרף לקבוצה "${team.name}" בפיקאפ כדורסל:\n${url}`)
      toast(r === 'copied' ? 'הקישור הועתק, אפשר להדביק בוואטסאפ' : r === 'shared' ? 'שותף' : 'העתיקו את הקישור מהתיבה')
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="invite-title">
      <h2 id="invite-title" className="mb-1 text-lg font-bold">
        הזמנת אנשים לקבוצה
      </h2>
      <p className="mb-3 text-sm text-muted">
        יוצרים קישור ושולחים בוואטסאפ. מי שפותח אותו נרשם ונכנס ישר לקבוצה. הקישור תקף לשבוע ולעד 100 אנשים.
      </p>
      <fieldset className="mb-3 flex flex-wrap gap-2">
        <legend className="label">מה מי שמצטרף יכול לעשות</legend>
        {allowed.map((r) => (
          <button key={r} type="button" className="chip" aria-pressed={role === r} onClick={() => setRole(r)}>
            {ROLE_LABEL[r]}
          </button>
        ))}
      </fieldset>
      <p className="mb-3 text-xs text-muted">
        כל אחד יכול לרשום סטטיסטיקות של משחק. מאמן גם עורך ומוחק שחקנים וקבוצות. מנהל קבוצה גם מזמין אנשים. מנהל ליגה גם פותח ליגות וטורנירים. אדמין גם משנה
        תפקידים.
      </p>
      <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
        <Icon name="link" size={18} /> יצירת קישור הזמנה
      </button>
      {link && <input className="input mt-3 text-sm" dir="ltr" readOnly value={link} aria-label="קישור ההזמנה" onFocus={(e) => e.currentTarget.select()} />}
    </section>
  )
}

/** The person's own privacy controls: the policy, the public page switch, a copy of their data, deleting the account. */
function PrivacyCard() {
  const user = useAccount((s) => s.user)
  const toast = useToast((s) => s.show)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  if (!user) return null
  const supported = user.privacyPolicyVersion !== undefined

  const toggle = async () => {
    setBusy(true)
    try {
      updateUser(await api.setProfileVisibility(!user.profileIsPublic))
    } catch (e) {
      toast(e instanceof api.ApiError && e.status === 422 ? 'מתחת לגיל 18, או לפני אישור מדיניות הפרטיות, הפרופיל נשאר פרטי' : errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const download = async () => {
    setBusy(true)
    try {
      const data = await api.exportMyData()
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName(user.username, new Date())
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="privacy-title">
      <h2 id="privacy-title" className="mb-1 text-lg font-bold">
        פרטיות
      </h2>
      <p className="mb-4 text-sm text-muted">
        מה נשמר עליך, מי רואה אותו ואיך מוחקים:{' '}
        <Link to="/privacy" className="font-semibold text-ball underline underline-offset-2">
          מדיניות הפרטיות
        </Link>
      </p>
      {supported && user.username && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
          <div>
            <p className="font-semibold" id="public-profile-label">
              פרופיל ציבורי
            </p>
            <p className="text-sm text-muted">
              {user.isMinor
                ? 'מתחת לגיל 18 הפרופיל תמיד פרטי.'
                : user.profileIsPublic
                  ? 'כל מי שיש לו את הקישור רואה את הסטטיסטיקות והתמונה שלך.'
                  : 'כבוי: רק חברי הקבוצה רואים את הסטטיסטיקות שלך.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!!user.profileIsPublic}
            aria-labelledby="public-profile-label"
            className={`btn min-w-24 ${user.profileIsPublic ? 'btn-primary' : ''}`}
            disabled={busy || user.isMinor}
            onClick={() => void toggle()}
          >
            {user.profileIsPublic ? 'דולק' : 'כבוי'}
          </button>
        </div>
      )}
      {supported && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={busy} onClick={() => void download()}>
            <Icon name="download" size={18} /> הורדת המידע שלי
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setDeleting(true)}>
            מחיקת החשבון
          </button>
        </div>
      )}
      <DeleteAccountDialog open={deleting} onClose={() => setDeleting(false)} />
    </section>
  )
}

/** Deleting the account: final, so it asks for the password and says what goes and what stays. */
function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // An account without a password confirms with Google, Apple or a code instead.
  const proof = useProofNeeded(open)
  const navigate = useNavigate()
  const toast = useToast((s) => s.show)
  const id = useId()

  const close = () => {
    setPassword('')
    setError(null)
    onClose()
  }

  const confirm = async (e: FormEvent) => {
    e.preventDefault()
    if (!proof.ready) return
    if (proof.usesPassword && !password) return setError('כתבו את הסיסמה')
    setBusy(true)
    setError(null)
    try {
      await api.deleteAccount(proof.usesPassword ? password : undefined)
      forgetDeletedAccount()
      toast('החשבון נמחק')
      navigate('/')
    } catch (err) {
      if (!proof.usesPassword && err instanceof api.ApiError && err.status === 400) forgetConfirmation()
      if (err instanceof api.ApiError && err.status === 400) setError(proof.usesPassword ? 'הסיסמה שגויה' : 'עבר יותר מדי זמן. צריך לאמת שוב.')
      else if (err instanceof api.ApiError && err.status === 409)
        setError(`את/ה הבעלים היחיד/ה של קבוצה שיש בה עוד חברים. קודם הפכו חבר אחר לבעלים (בכרטיס החברים): ${err.message.split(':')[1]?.trim().replace(/\.$/, '') ?? ''}`)
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title="מחיקת החשבון" onClose={close}>
      <div className="mb-3 grid gap-3">
        <p className="text-sm">המחיקה סופית. נמחקים: החשבון, החברות בקבוצות, אישורי ההגעה והתמונה בכרטיס השחקן שלך.</p>
        <p className="text-sm text-muted">
          קבוצה שרק את/ה חבר/ה בה נמחקת יחד עם החשבון. התוצאות והסטטיסטיקה במשחקים שכבר נרשמו נשארים בקבוצות האחרות. רוצים עותק קודם? &quot;הורדת
          המידע שלי&quot;.
        </p>
        {/* Has a form of its own (the e-mail code), so it must stay outside the deletion form: submits bubble. */}
        {!proof.usesPassword && <ConfirmIdentity methods={proof.methods} />}
      </div>
      <form onSubmit={(e) => void confirm(e)} className="grid gap-3" noValidate>
        {proof.usesPassword && (
          <div>
            <label htmlFor={id} className="label">
              הסיסמה שלך
            </label>
            <input
              id={id}
              className="input"
              type="password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              maxLength={128}
            />
          </div>
        )}
        {error && (
          <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
            ביטול
          </button>
          <button type="submit" className="btn btn-danger" disabled={busy || !proof.ready}>
            {busy ? 'מוחק...' : 'מחיקה לצמיתות'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
