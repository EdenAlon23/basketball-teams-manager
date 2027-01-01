import { useId, useState, type FormEvent, type InputHTMLAttributes } from 'react'
import * as api from '../services/api'
import { useNavigate } from 'react-router'
import { signIn } from '../store/useAccount'
import { displayNameError, friendlyError, parseInviteToken, usernameError, MIN_PASSWORD, passwordError, teamNameError } from '../utils/accountValidation'
import { Icon } from './Icon'
import { ConsentFields } from './ConsentFields'
import { EMPTY_CONSENT, type ConsentDraft } from '../models/privacy'
import { consentError, toConsent } from '../utils/privacy'

export type AuthMode = 'login' | 'newTeam' | 'link'

const HINT: Record<AuthMode, string> = {
  login: 'שם המשתמש והסיסמה שלך (או של הקבוצה, אם נפתחה עם שם וסיסמה).',
  newTeam: 'פותחים קבוצה ומקבלים פרופיל מנהל. אחר כך מזמינים את השחקנים בקישור.',
  link: 'בוחרים שם משתמש וסיסמה, ונכנסים ישר לקבוצה. איתם נכנסים מכל טלפון.',
}

/**
 * Sign-in: a username and password, or a new team with the manager's own profile. On the join page
 * (inviteToken set) it opens on a short sign-up for that team, with sign-in one tap away.
 */
export function AuthForms({
  onDone,
  initialMode = 'login',
  preferTeamId,
  inviteToken,
  rsvpToken,
}: {
  onDone?: (mode: AuthMode) => void
  initialMode?: AuthMode
  preferTeamId?: string
  inviteToken?: string
  /** A session's "are you coming" link: the new profile joins that team as a player. */
  rsvpToken?: string
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [displayName, setDisplayName] = useState('')
  const [teamName, setTeamName] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [consent, setConsent] = useState<ConsentDraft>(EMPTY_CONSENT)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const joinToken = inviteToken ?? rsvpToken
  const tabs: { id: AuthMode; label: string }[] = joinToken
    ? [
        { id: 'link', label: 'אני חדש/ה' },
        { id: 'login', label: 'יש לי משתמש' },
      ]
    : [
        { id: 'login', label: 'כניסה' },
        { id: 'newTeam', label: 'קבוצה חדשה' },
      ]

  const switchMode = (m: AuthMode) => {
    setMode(m)
    setError(null)
    setConfirm('')
  }

  const validate = (): string | null => {
    if (mode === 'login') return (name.trim() ? null : 'כתבו שם משתמש') ?? (password ? null : 'כתבו סיסמה')
    const common = displayNameError(displayName) ?? usernameError(name) ?? passwordError(password)
    if (mode === 'link') return common ?? consentError(consent)
    return (
      displayNameError(displayName) ??
      teamNameError(teamName) ??
      usernameError(name) ??
      passwordError(password) ??
      (confirm === password ? null : 'הסיסמאות לא זהות') ??
      consentError(consent)
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid = validate()
    if (invalid) {
      setError(invalid)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const user =
        mode === 'login'
          ? await api.signInTeam(name.trim(), password)
          : mode === 'newTeam'
            ? await api.registerManager(displayName.trim(), teamName.trim(), name.trim(), password, toConsent(consent))
            : rsvpToken
              ? await api.registerWithRsvp(rsvpToken, displayName.trim(), name.trim(), password, toConsent(consent))
              : await api.registerWithInvite(inviteToken ?? '', displayName.trim(), name.trim(), password, toConsent(consent))
      setPassword('')
      setConfirm('')
      await signIn(user, { newTeam: mode === 'newTeam', ...(preferTeamId ? { preferTeamId } : {}) })
      onDone?.(mode)
    } catch (err) {
      setError(err instanceof api.ApiError ? friendlyError(err.status, err.message) : 'משהו השתבש. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card w-full p-5 sm:p-6">
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-bg p-1" role="tablist" aria-label="סוג כניסה">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            className={`min-h-11 rounded-full px-2 font-bold transition ${mode === t.id ? 'bg-ball text-ball-ink' : 'text-muted hover:text-ink'}`}
            onClick={() => switchMode(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted">{HINT[mode]}</p>

      <form onSubmit={submit} className="grid gap-3" noValidate>
        {mode !== 'login' && (
          <Field label="השם שלך" id={`${id}-display`} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={40} />
        )}
        {mode === 'newTeam' && (
          <Field
            label="שם הקבוצה"
            id={`${id}-team`}
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            autoComplete="organization"
            maxLength={32}
          />
        )}
        <Field
          label="שם משתמש"
          id={`${id}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username"
          autoCapitalize="off"
          maxLength={64}
          hint={mode === 'login' ? undefined : '3-32 תווים, אותיות ומספרים. איתו נכנסים, והוא גם הכתובת של הפרופיל שלך.'}
        />
        <PasswordField
          id={`${id}-password`}
          label={mode === 'login' ? 'סיסמה' : `סיסמה (${MIN_PASSWORD} תווים לפחות)`}
          value={password}
          onChange={setPassword}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        />
        {mode === 'newTeam' && <PasswordField id={`${id}-confirm`} label="אימות סיסמה" value={confirm} onChange={setConfirm} autoComplete="new-password" />}
        {mode !== 'login' && <ConsentFields value={consent} onChange={setConsent} />}

        {error && (
          <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary mt-1 min-h-12 text-lg" disabled={busy}>
          {busy ? 'רגע...' : mode === 'newTeam' ? 'יצירת הקבוצה' : mode === 'link' ? (rsvpToken ? 'יצירת הפרופיל' : 'הצטרפות לקבוצה') : 'כניסה'}
        </button>
      </form>
      {!joinToken && <InviteLinkOpener />}
    </div>
  )
}

/** "I got an invite link": paste it here to open the join page (handy when the link was copied, not tapped). */
function InviteLinkOpener() {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const id = useId()
  if (!open)
    return (
      <button
        type="button"
        className="mt-4 w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
        onClick={() => setOpen(true)}
      >
        קיבלתי קישור הזמנה
      </button>
    )
  return (
    <form
      className="mt-4 grid gap-2 border-t border-line pt-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        const token = parseInviteToken(value)
        if (!token) return setError('הדביקו את הקישור שקיבלתם')
        navigate(`/join/${token}`)
      }}
    >
      <label htmlFor={id} className="label">
        קישור ההזמנה
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          className="input"
          dir="ltr"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
        />
        <button type="submit" className="btn btn-primary shrink-0">
          פתיחה
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </form>
  )
}

function Field({ label, id, hint, ...input }: { label: string; id: string; hint?: string | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input id={id} className="input" required aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

/** Password input with a show/hide toggle, so people can check what they typed on a phone keyboard. */
function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          // The input is LTR inside an RTL form: its inline start is the left, where the toggle sits.
          className="input ps-12"
          type={visible ? 'text' : 'password'}
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={128}
          required
        />
        <button
          type="button"
          className="absolute inset-y-0 end-0 grid w-12 place-items-center text-muted hover:text-ink"
          aria-label={visible ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </div>
    </div>
  )
}
