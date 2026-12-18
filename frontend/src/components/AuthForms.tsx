import { useId, useState, type FormEvent, type InputHTMLAttributes } from 'react'
import * as api from '../services/api'
import { signIn } from '../store/useAccount'
import { displayNameError, friendlyError, parseInviteToken, usernameError, MIN_PASSWORD, passwordError, teamNameError } from '../utils/accountValidation'
import { Icon } from './Icon'

export type AuthMode = 'login' | 'newTeam' | 'link'

const TABS: { id: AuthMode; label: string }[] = [
  { id: 'login', label: 'כניסה' },
  { id: 'newTeam', label: 'קבוצה חדשה' },
  { id: 'link', label: 'קישור הזמנה' },
]

const HINT: Record<AuthMode, string> = {
  login: 'שם המשתמש של הקבוצה או של פרופיל השחקן שלך, והסיסמה.',
  newTeam: 'אין לכם עדיין קבוצה? בוחרים שם וסיסמה, וכל מי שיודע אותם נכנס לאותה קבוצה מכל טלפון.',
  link: 'קיבלתם קישור הזמנה? יוצרים פרופיל שחקן משלכם ומצטרפים לקבוצה. עם הפרופיל נכנסים מכל טלפון, מצטרפים לעוד קבוצות ומשתפים את הסטטיסטיקות.',
}

/**
 * Sign-in: a username (team or player profile) and password, a new team, or a profile created from an invite link.
 * With inviteToken (the join page) the link tab does not ask for the link.
 */
export function AuthForms({
  onDone,
  initialMode = 'login',
  preferTeamId,
  inviteToken,
}: {
  onDone?: (mode: AuthMode) => void
  initialMode?: AuthMode
  preferTeamId?: string
  inviteToken?: string
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [link, setLink] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const isNew = mode !== 'login'

  const switchMode = (m: AuthMode) => {
    setMode(m)
    setError(null)
    setConfirm('')
  }

  const validate = (): string | null => {
    if (mode === 'login') return name.trim() ? null : 'כתבו שם משתמש'
    if (mode === 'newTeam') return teamNameError(name) ?? passwordError(password)
    return (
      (inviteToken || parseInviteToken(link) ? null : 'הדביקו את קישור ההזמנה') ??
      displayNameError(displayName) ??
      usernameError(name) ??
      passwordError(password)
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid = validate() ?? (password ? null : 'כתבו סיסמה') ?? (isNew && confirm !== password ? 'הסיסמאות לא זהות' : null)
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
            ? await api.registerTeam(name.trim(), password)
            : await api.registerWithInvite(inviteToken ?? parseInviteToken(link) ?? '', displayName.trim(), name.trim(), password)
      setPassword('')
      setConfirm('')
      await signIn(user, preferTeamId ? { preferTeamId } : {})
      onDone?.(mode)
    } catch (err) {
      setError(err instanceof api.ApiError ? friendlyError(err.status, err.message) : 'משהו השתבש. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card w-full p-5 sm:p-6">
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-full bg-bg p-1" role="tablist" aria-label="סוג כניסה">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            className={`min-h-11 rounded-full px-2 text-sm leading-tight font-bold transition sm:text-base ${mode === t.id ? 'bg-ball text-ball-ink' : 'text-muted hover:text-ink'}`}
            onClick={() => switchMode(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted">{HINT[mode]}</p>

      <form onSubmit={submit} className="grid gap-3" noValidate>
        {mode === 'link' && !inviteToken && (
          <Field
            label="קישור או קוד הזמנה"
            id={`${id}-link`}
            dir="ltr"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={300}
          />
        )}
        {mode === 'link' && (
          <Field label="השם שלך" id={`${id}-display`} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={40} />
        )}
        <Field
          label={mode === 'newTeam' ? 'שם הקבוצה' : mode === 'link' ? 'שם משתמש לפרופיל' : 'שם משתמש'}
          id={`${id}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username"
          autoCapitalize="off"
          maxLength={64}
          hint={
            mode === 'newTeam'
              ? '3-32 תווים, אותיות ומספרים. זה גם שם המשתמש לכניסה.'
              : mode === 'link'
                ? '3-32 תווים, אותיות ומספרים. איתו נכנסים, והוא גם הכתובת של הפרופיל לשיתוף.'
                : undefined
          }
        />
        <PasswordField
          id={`${id}-password`}
          label={isNew ? `סיסמה (${MIN_PASSWORD} תווים לפחות)` : 'סיסמה'}
          value={password}
          onChange={setPassword}
          autoComplete={isNew ? 'new-password' : 'current-password'}
        />
        {isNew && <PasswordField id={`${id}-confirm`} label="אימות סיסמה" value={confirm} onChange={setConfirm} autoComplete="new-password" />}

        {error && (
          <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary mt-1 min-h-12 text-lg" disabled={busy}>
          {busy ? 'רגע...' : mode === 'newTeam' ? 'יצירת הקבוצה' : mode === 'link' ? 'יצירת פרופיל והצטרפות' : 'כניסה'}
        </button>
      </form>
    </div>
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
