import { useId, useState, type FormEvent } from 'react'
import * as api from '../services/api'
import { signIn } from '../store/useAccount'
import { emailError, friendlyError, MIN_PASSWORD, passwordError, teamNameError } from '../utils/accountValidation'

type Mode = 'team' | 'newTeam' | 'personal' | 'newPersonal'

const MODES: { id: Mode; label: string }[] = [
  { id: 'team', label: 'כניסת קבוצה' },
  { id: 'newTeam', label: 'קבוצה חדשה' },
  { id: 'personal', label: 'כניסה אישית' },
  { id: 'newPersonal', label: 'הרשמה אישית' },
]

const HINT: Record<Mode, string> = {
  team: 'שם משתמש אחד וסיסמה אחת לכל הקבוצה. כל השחקנים, המפגשים והסטטיסטיקות נשמרים עליו.',
  newTeam: 'יוצרים משתמש לקבוצה. מה שכבר שמור במכשיר הזה (שחקנים, מפגשים) יעלה אליו אוטומטית.',
  personal: 'משתמש אישי שלך, למשל כדי להצטרף לכמה קבוצות דרך קישור הזמנה.',
  newPersonal: 'משתמש אישי: אפשר להצטרף איתו לקבוצות שמזמינות אותך ולעבור ביניהן.',
}

/** Sign-in and sign-up forms for team and personal accounts. Calls onDone after a successful sign-in. */
export function AuthForms({ onDone, initialMode = 'team', preferTeamId }: { onDone?: () => void; initialMode?: Mode; preferTeamId?: string }) {
  const [mode, setMode] = useState<Mode>(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const isNew = mode === 'newTeam' || mode === 'newPersonal'

  const validate = (): string | null => {
    if (mode === 'team') return name.trim() ? null : 'כתבו את שם הקבוצה'
    if (mode === 'newTeam') return teamNameError(name) ?? passwordError(password)
    if (mode === 'personal') return emailError(email)
    return (name.trim() ? null : 'כתבו את השם שלכם') ?? emailError(email) ?? passwordError(password)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid = validate() ?? (password ? null : 'כתבו סיסמה')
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
      await signIn(user, preferTeamId ? { preferTeamId } : {})
      onDone?.()
    } catch (err) {
      setError(err instanceof api.ApiError ? friendlyError(err.status, err.message) : 'משהו השתבש. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  const showName = mode !== 'personal'
  const showEmail = mode === 'personal' || mode === 'newPersonal'

  return (
    <div className="card p-5">
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="סוג כניסה">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={`btn min-h-11 text-sm ${mode === m.id ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setMode(m.id)
              setError(null)
            }}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted">{HINT[mode]}</p>
      <form onSubmit={submit} className="grid gap-3" noValidate>
        {showName && (
          <div>
            <label htmlFor={`${id}-name`} className="label">
              {mode === 'newPersonal' ? 'השם שלך' : 'שם הקבוצה (שם המשתמש)'}
            </label>
            <input
              id={`${id}-name`}
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete={mode === 'newPersonal' ? 'name' : 'username'}
              maxLength={64}
              required
            />
          </div>
        )}
        {showEmail && (
          <div>
            <label htmlFor={`${id}-email`} className="label">
              מייל
            </label>
            <input
              id={`${id}-email`}
              className="input"
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete={mode === 'personal' ? 'username' : 'email'}
              maxLength={254}
              required
            />
          </div>
        )}
        <div>
          <label htmlFor={`${id}-password`} className="label">
            סיסמה{isNew ? ` (${MIN_PASSWORD} תווים לפחות)` : ''}
          </label>
          <input
            id={`${id}-password`}
            className="input"
            type="password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            maxLength={128}
            required
          />
        </div>
        {error && (
          <p className="text-sm font-semibold text-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'רגע...' : isNew ? 'יצירה וכניסה' : 'כניסה'}
        </button>
      </form>
    </div>
  )
}
