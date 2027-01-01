import { useId, useState, type FormEvent } from 'react'
import * as api from '../services/api'
import { forgetConfirmation } from '../store/useSignIn'
import { emailError } from '../utils/accountValidation'
import { signInError } from '../utils/signInMessages'
import { Field, FormError, PasswordField } from './FormFields'

/** An address, then the 6-digit code sent to it. Used to sign in, to add an address, and to confirm it is you. */
export function EmailCodeForm({
  purpose,
  ownEmail,
  askPassword = false,
  onOutcome,
  onCancel,
}: {
  purpose: api.SignInPurpose
  /** For Confirm: the account's own address, so nothing is typed. */
  ownEmail?: string
  askPassword?: boolean
  onOutcome: (outcome: api.SignInOutcome) => Promise<void> | void
  onCancel: () => void
}) {
  const [email, setEmail] = useState(ownEmail ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(signInError(e))
    } finally {
      setBusy(false)
    }
  }

  const send = (e: FormEvent) => {
    e.preventDefault()
    const invalid = (ownEmail ? null : emailError(email)) ?? (askPassword && !password ? 'כתבו את הסיסמה' : null)
    if (invalid) return setError(invalid)
    void run(async () => {
      await api.startEmailSignIn(ownEmail ? null : email.trim(), purpose, askPassword ? password : undefined)
      forgetConfirmation()
      setCode('')
      setSent(true)
    })
  }

  const verify = (e: FormEvent) => {
    e.preventDefault()
    if (!/^\d{6}$/.test(code)) return setError('הקוד הוא 6 ספרות')
    void run(async () => onOutcome(await api.verifyEmailCode(code)))
  }

  if (!sent)
    return (
      <form onSubmit={send} className="grid gap-3" noValidate>
        {ownEmail ? (
          <p className="text-sm">
            נשלח קוד בן 6 ספרות אל <bdi className="font-semibold">{ownEmail}</bdi>.
          </p>
        ) : (
          <Field
            label="המייל שלך"
            id={`${id}-email`}
            type="email"
            inputMode="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoCapitalize="off"
            maxLength={254}
            hint="נשלח אליו קוד בן 6 ספרות. בלי סיסמה."
          />
        )}
        {askPassword && <PasswordField id={`${id}-password`} label="הסיסמה הנוכחית שלך" value={password} onChange={setPassword} autoComplete="current-password" />}
        <FormError>{error}</FormError>
        <Actions busy={busy} submit="שליחת קוד" onCancel={onCancel} />
      </form>
    )
  return (
    <form onSubmit={verify} className="grid gap-3" noValidate>
      <p className="text-sm" role="status">
        שלחנו קוד אל <bdi className="font-semibold">{email}</bdi>. הוא תקף ל-10 דקות. לא הגיע? בדקו בספאם.
      </p>
      <Field
        label="הקוד מהמייל"
        id={`${id}-code`}
        className="input text-center text-2xl font-bold tracking-[0.4em] tabular-nums"
        dir="ltr"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        maxLength={6}
      />
      <FormError>{error}</FormError>
      <Actions
        busy={busy}
        submit="אישור"
        cancel="שליחה מחדש"
        onCancel={() => {
          setSent(false)
          setError(null)
        }}
      />
    </form>
  )
}

function Actions({ busy, submit, cancel = 'ביטול', onCancel }: { busy: boolean; submit: string; cancel?: string; onCancel: () => void }) {
  return (
    <div className="flex gap-2">
      <button type="submit" className="btn btn-primary min-h-12 flex-1" disabled={busy}>
        {busy ? 'רגע...' : submit}
      </button>
      <button type="button" className="btn btn-ghost min-h-12" onClick={onCancel} disabled={busy}>
        {cancel}
      </button>
    </div>
  )
}
