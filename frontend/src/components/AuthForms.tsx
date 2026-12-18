import { useId, useState, type FormEvent, type InputHTMLAttributes } from 'react'
import * as api from '../services/api'
import { signIn } from '../store/useAccount'
import { emailError, friendlyError, MIN_PASSWORD, passwordError, teamNameError } from '../utils/accountValidation'
import { Icon } from './Icon'

export type AuthMode = 'team' | 'newTeam' | 'personal' | 'newPersonal'

const TEAM_TABS: { id: AuthMode; label: string }[] = [
  { id: 'team', label: 'כניסה לקבוצה' },
  { id: 'newTeam', label: 'קבוצה חדשה' },
]
const PERSONAL_TABS: { id: AuthMode; label: string }[] = [
  { id: 'personal', label: 'כניסה אישית' },
  { id: 'newPersonal', label: 'הרשמה אישית' },
]

const HINT: Record<AuthMode, string> = {
  team: 'שם הקבוצה והסיסמה שלה. כל השחקנים, המפגשים והסטטיסטיקות שמורים עליה.',
  newTeam: 'אין לכם עדיין קבוצה? בוחרים שם וסיסמה, וכל מי שיודע אותם נכנס לאותה קבוצה מכל טלפון.',
  personal: 'משתמש אישי שלך, למשל כדי להיות בכמה קבוצות ולעבור ביניהן.',
  newPersonal: 'משתמש אישי: מצטרפים איתו לקבוצות שמזמינות אותך בקישור, ועוברים ביניהן.',
}

const isNewMode = (m: AuthMode) => m === 'newTeam' || m === 'newPersonal'

/** Sign-in and sign-up for team and personal accounts. Team modes come first; personal ones are one tap away. */
export function AuthForms({ onDone, initialMode = 'team', preferTeamId }: { onDone?: () => void; initialMode?: AuthMode; preferTeamId?: string }) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const isNew = isNewMode(mode)
  const personal = mode === 'personal' || mode === 'newPersonal'
  const tabs = personal ? PERSONAL_TABS : TEAM_TABS

  const switchMode = (m: AuthMode) => {
    setMode(m)
    setError(null)
    setConfirm('')
  }

  const validate = (): string | null => {
    if (mode === 'team') return name.trim() ? null : 'כתבו את שם הקבוצה'
    if (mode === 'newTeam') return teamNameError(name) ?? passwordError(password)
    if (mode === 'personal') return emailError(email)
    return (name.trim() ? null : 'כתבו את השם שלכם') ?? emailError(email) ?? passwordError(password)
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
        mode === 'team'
          ? await api.signInTeam(name.trim(), password)
          : mode === 'newTeam'
            ? await api.registerTeam(name.trim(), password)
            : mode === 'personal'
              ? await api.signInPersonal(email.trim(), password)
              : await api.registerPersonal(name.trim(), email.trim(), password)
      setPassword('')
      setConfirm('')
      await signIn(user, preferTeamId ? { preferTeamId } : {})
      onDone?.()
    } catch (err) {
      setError(err instanceof api.ApiError ? friendlyError(err.status, err.message) : 'משהו השתבש. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card w-full p-5 sm:p-6">
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-full bg-bg p-1" role="tablist" aria-label="סוג כניסה">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            className={`min-h-11 rounded-full px-3 font-bold transition ${mode === t.id ? 'bg-ball text-ball-ink' : 'text-muted hover:text-ink'}`}
            onClick={() => switchMode(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted">{HINT[mode]}</p>

      <form onSubmit={submit} className="grid gap-3" noValidate>
        {mode !== 'personal' && (
          <Field
            label={mode === 'newPersonal' ? 'השם שלך' : mode === 'newTeam' ? 'שם הקבוצה' : 'שם הקבוצה (שם המשתמש)'}
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete={mode === 'newPersonal' ? 'name' : 'username'}
            maxLength={64}
            hint={mode === 'newTeam' ? '3-32 תווים, אותיות ומספרים. זה גם שם המשתמש לכניסה.' : undefined}
          />
        )}
        {personal && (
          <Field
            label="מייל"
            id={`${id}-email`}
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete={mode === 'personal' ? 'username' : 'email'}
            maxLength={254}
          />
        )}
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
          {busy ? 'רגע...' : mode === 'newTeam' ? 'יצירת הקבוצה' : isNew ? 'הרשמה וכניסה' : 'כניסה'}
        </button>
      </form>

      <button
        type="button"
        className="mt-4 w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
        onClick={() => switchMode(personal ? 'team' : 'personal')}
      >
        {personal ? 'חזרה לכניסה עם קבוצה' : 'יש לי משתמש אישי או קישור הזמנה'}
      </button>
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
