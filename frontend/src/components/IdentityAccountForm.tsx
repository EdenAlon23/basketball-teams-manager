import { useId, useState, type FormEvent } from 'react'
import { EMPTY_CONSENT, type ConsentDraft } from '../models/privacy'
import { PROVIDER_LABEL } from '../models/signIn'
import * as api from '../services/api'
import { signIn } from '../store/useAccount'
import { displayNameError, teamNameError } from '../utils/accountValidation'
import { consentError, toConsent } from '../utils/privacy'
import { signInError } from '../utils/signInMessages'
import { ConsentFields } from './ConsentFields'
import { Field, FormError, PasswordField } from './FormFields'
import { ProviderIcon } from './ProviderIcon'

/**
 * Google, Apple or the e-mail code proved who this is, but there is no account for it yet: open one (no password), or
 * link it to the username they already have. The second matters most: without it, players would end up with two.
 */
export function IdentityAccountForm({
  identity,
  inviteToken,
  rsvpToken,
  preferTeamId,
  onDone,
  onCancel,
}: {
  identity: api.SignInOutcome
  inviteToken?: string | undefined
  rsvpToken?: string | undefined
  preferTeamId?: string | undefined
  /** created: a new account was opened (and joined through the link, if there was one). */
  onDone: (created: boolean) => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<'new' | 'existing'>(identity.likelyProvider ? 'existing' : 'new')
  const [displayName, setDisplayName] = useState(identity.displayName ?? '')
  const [teamName, setTeamName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [consent, setConsent] = useState<ConsentDraft>(EMPTY_CONSENT)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const joining = !!(inviteToken ?? rsvpToken)
  const method = identity.provider === 'Email' ? 'המייל' : `חשבון ה-${PROVIDER_LABEL[identity.provider]}`

  const validate = () =>
    mode === 'existing'
      ? ((username.trim() ? null : 'כתבו שם משתמש') ?? (password ? null : 'כתבו סיסמה'))
      : (displayNameError(displayName) ?? (joining ? null : teamNameError(teamName)) ?? consentError(consent))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid = validate()
    if (invalid) return setError(invalid)
    setBusy(true)
    setError(null)
    try {
      const via = inviteToken ? { inviteToken } : rsvpToken ? { rsvpToken } : { teamName: teamName.trim() }
      const user =
        mode === 'existing' ? await api.linkIdentityToExisting(username.trim(), password) : await api.registerIdentity(displayName.trim(), via, toConsent(consent))
      await signIn(user, preferTeamId ? { preferTeamId } : {})
      onDone(mode === 'new')
    } catch (err) {
      setError(signInError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card w-full p-5 sm:p-6">
      <p className="mb-4 flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2 text-sm">
        <ProviderIcon provider={identity.provider} />
        <span className="min-w-0 break-words">
          {method} אומת{identity.email && <bdi className="block text-muted">{identity.email}</bdi>}
        </span>
      </p>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-bg p-1" role="tablist" aria-label="חשבון חדש או קיים">
        {(
          [
            ['new', 'אני חדש/ה'],
            ['existing', 'יש לי משתמש'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={`min-h-11 rounded-full px-2 font-bold transition ${mode === m ? 'bg-ball text-ball-ink' : 'text-muted hover:text-ink'}`}
            onClick={() => {
              setMode(m)
              setError(null)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {identity.likelyProvider && (
        <p className="mb-4 rounded-xl border border-led/40 bg-led/10 px-3 py-2 text-sm" role="status">
          נראה שכבר יש לך חשבון עם המייל הזה, דרך {identity.likelyProvider === 'Email' ? 'קוד למייל' : PROVIDER_LABEL[identity.likelyProvider]}. עדיף לחזור ולהיכנס
          כך, ואז לקשר את {method} בעמוד החשבון.
        </p>
      )}
      <p className="mb-4 text-sm text-muted">
        {mode === 'existing'
          ? `נכנסים פעם אחת עם שם המשתמש והסיסמה, ו${method} יקושר אליו. מהפעם הבאה אפשר להיכנס בלי סיסמה.`
          : joining
            ? 'עוד רגע בפנים: שם וגיל, ומצטרפים לקבוצה.'
            : 'פותחים קבוצה ומקבלים פרופיל מנהל. שחקן בקבוצה קיימת? פתחו את קישור ההזמנה מהמנהל.'}
      </p>
      <form onSubmit={(e) => void submit(e)} className="grid gap-3" noValidate>
        {mode === 'new' ? (
          <>
            <Field label="השם שלך" id={`${id}-display`} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={40} />
            {!joining && (
              <Field label="שם הקבוצה" id={`${id}-team`} value={teamName} onChange={(e) => setTeamName(e.target.value)} autoComplete="organization" maxLength={32} />
            )}
            <ConsentFields value={consent} onChange={setConsent} />
          </>
        ) : (
          <>
            <Field
              label="שם משתמש"
              id={`${id}-username`}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="off"
              maxLength={254}
            />
            <PasswordField id={`${id}-password`} label="סיסמה" value={password} onChange={setPassword} autoComplete="current-password" />
          </>
        )}
        <FormError>{error}</FormError>
        <button type="submit" className="btn btn-primary mt-1 min-h-12 text-lg" disabled={busy}>
          {busy ? 'רגע...' : mode === 'existing' ? 'כניסה וקישור' : joining ? 'הצטרפות לקבוצה' : 'יצירת הקבוצה'}
        </button>
        <button type="button" className="btn btn-ghost text-muted" onClick={onCancel} disabled={busy}>
          חזרה לכניסה
        </button>
      </form>
    </div>
  )
}
