import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { PROVIDER_LABEL, type SignInProvider } from '../models/signIn'
import * as api from '../services/api'
import { updateUser } from '../store/useAccount'
import { forgetConfirmation, goToProvider, isConfirmed, useProviders, useSignIn } from '../store/useSignIn'
import { passwordError, usernameError } from '../utils/accountValidation'
import { signInError } from '../utils/signInMessages'
import { ConfirmIdentity } from './ConfirmIdentity'
import { EmailCodeForm } from './EmailCodeForm'
import { Field, FormError, PasswordField } from './FormFields'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { ProviderIcon } from './ProviderIcon'
import { useToast } from './Toast'

type Action = { kind: 'password' } | { kind: 'link' | 'remove'; provider: SignInProvider }

/** The ways into this account: username and password, e-mail, Google, Apple. Add, change or remove each. */
export function SignInMethodsCard() {
  const providers = useProviders()
  const toast = useToast((s) => s.show)
  const [methods, setMethods] = useState<api.SignInMethods | null>(null)
  const [action, setAction] = useState<Action | null>(null)

  const load = useCallback(() => {
    api
      .getSignInMethods()
      .then(setMethods)
      // An older server has no such list: then there is nothing to show.
      .catch(() => undefined)
  }, [])
  useEffect(load, [load])

  if (!methods) return null
  const close = (message?: string) => {
    setAction(null)
    if (!message) return
    toast(message)
    load()
  }
  const available = (p: 'Google' | 'Apple') => (p === 'Google' ? providers?.google : providers?.apple) ?? false

  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="methods-title">
      <h2 id="methods-title" className="mb-1 text-lg font-bold">
        דרכי כניסה
      </h2>
      <p className="mb-3 text-sm text-muted">כל דרך שמופיעה כאן כמקושרת פותחת את אותו חשבון. כדאי שיהיו לפחות שתיים.</p>
      <ul className="grid gap-2">
        <Row icon={<Icon name="user" size={20} />} title="שם משתמש וסיסמה" detail={methods.hasPassword ? methods.username : null}>
          <button type="button" className="btn" onClick={() => setAction({ kind: 'password' })}>
            {methods.hasPassword ? 'שינוי סיסמה' : 'הגדרה'}
          </button>
        </Row>
        {(providers?.email || methods.email) && (
          <Row icon={<ProviderIcon provider="Email" />} title="קוד למייל" detail={methods.emailVerified ? methods.email : null}>
            {methods.emailVerified ? (
              <button type="button" className="btn btn-ghost" onClick={() => setAction({ kind: 'remove', provider: 'Email' })} aria-label="ניתוק המייל">
                ניתוק
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => setAction({ kind: 'link', provider: 'Email' })} aria-label="הוספת מייל">
                הוספה
              </button>
            )}
          </Row>
        )}
        {(['Google', 'Apple'] as const).map((p) => {
          const linked = methods.linked.find((l) => l.provider === p)
          if (!linked && !available(p)) return null
          return (
            <Row key={p} icon={<ProviderIcon provider={p} />} title={PROVIDER_LABEL[p]} detail={linked ? (linked.email ?? 'מקושר') : null}>
              {linked ? (
                <button type="button" className="btn btn-ghost" onClick={() => setAction({ kind: 'remove', provider: p })} aria-label={`ניתוק ${p}`}>
                  ניתוק
                </button>
              ) : (
                <button type="button" className="btn" onClick={() => setAction({ kind: 'link', provider: p })} aria-label={`קישור ${p}`}>
                  קישור
                </button>
              )}
            </Row>
          )
        })}
      </ul>
      <ActionDialog action={action} methods={methods} onClose={close} />
    </section>
  )
}

function Row({ icon, title, detail, children }: { icon: ReactNode; title: string; detail: string | null; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block truncate text-sm text-muted">{detail ? <bdi>{detail}</bdi> : 'לא מוגדר'}</span>
      </span>
      {children}
    </li>
  )
}

const TITLE = (a: Action, methods: api.SignInMethods) =>
  a.kind === 'password'
    ? methods.hasPassword
      ? 'שינוי סיסמה'
      : 'הגדרת שם משתמש וסיסמה'
    : a.kind === 'link'
      ? a.provider === 'Email'
        ? 'הוספת מייל'
        : `קישור חשבון ${PROVIDER_LABEL[a.provider]}`
      : `ניתוק ${a.provider === 'Email' ? 'המייל' : `חשבון ה-${PROVIDER_LABEL[a.provider]}`}`

function ActionDialog({ action, methods, onClose }: { action: Action | null; methods: api.SignInMethods; onClose: (done?: string) => void }) {
  return (
    <Modal open={action !== null} title={action ? TITLE(action, methods) : ''} onClose={() => onClose()}>
      {/* Mounted per action, so no password stays in a closed dialog. */}
      {action && <ActionForm key={JSON.stringify(action)} action={action} methods={methods} onClose={onClose} />}
    </Modal>
  )
}

function ActionForm({ action, methods, onClose }: { action: Action; methods: api.SignInMethods; onClose: (done?: string) => void }) {
  const confirmed = useSignIn((s) => isConfirmed(s.confirmedAt))
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [username, setUsername] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Sending an e-mail code uses the confirmation up, so once past it the form doesn't ask again.
  const [proceed, setProceed] = useState(confirmed)
  const id = useId()

  if (!methods.hasPassword && !proceed)
    return (
      <div className="grid gap-3">
        <ConfirmIdentity methods={methods} />
        {confirmed && (
          <button type="button" className="btn btn-primary min-h-12" onClick={() => setProceed(true)}>
            המשך
          </button>
        )}
      </div>
    )

  if (action.kind === 'link' && action.provider === 'Email')
    return <EmailCodeForm purpose="Link" askPassword={methods.hasPassword} onOutcome={() => onClose('המייל נוסף לחשבון')} onCancel={() => onClose()} />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const invalid =
      (methods.hasPassword && !current ? 'כתבו את הסיסמה הנוכחית' : null) ??
      (action.kind === 'password' ? ((methods.username ? null : usernameError(username)) ?? passwordError(next)) : null)
    if (invalid) return setError(invalid)
    const password = methods.hasPassword ? current : undefined
    setBusy(true)
    setError(null)
    try {
      if (action.kind === 'password') {
        updateUser(await api.setPassword(next, { ...(password ? { currentPassword: password } : {}), ...(methods.username ? {} : { username: username.trim() }) }))
        onClose('הסיסמה נשמרה. שאר המכשירים יצאו מהחשבון.')
      } else if (action.kind === 'remove') {
        await api.removeSignInMethod(action.provider, password)
        onClose('הקישור נותק')
      } else if (action.provider !== 'Email') {
        await goToProvider(action.provider, 'Link', { returnTo: '/account' }, password)
      }
    } catch (err) {
      setBusy(false)
      // The server no longer accepts the confirmation: ask for a new one.
      if (!methods.hasPassword && err instanceof api.ApiError && /confirm it is you/i.test(err.message)) {
        forgetConfirmation()
        setProceed(false)
      } else setError(signInError(err))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-3" noValidate>
      {action.kind === 'link' && <p className="text-sm">עוברים ל-{PROVIDER_LABEL[action.provider]} לבחור חשבון, וחוזרים לכאן. אחר כך אפשר להיכנס איתו בלחיצה.</p>}
      {action.kind === 'remove' && <p className="text-sm">אחרי הניתוק אי אפשר יהיה להיכנס כך לחשבון הזה. שום דבר אחר לא נמחק.</p>}
      {action.kind === 'password' && !methods.username && (
        <Field
          label="שם משתמש"
          id={`${id}-username`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="off"
          maxLength={32}
          hint="3-32 תווים, אותיות ומספרים. הוא גם הכתובת של הפרופיל שלך."
        />
      )}
      {methods.hasPassword && <PasswordField id={`${id}-current`} label="הסיסמה הנוכחית שלך" value={current} onChange={setCurrent} autoComplete="current-password" />}
      {action.kind === 'password' && <PasswordField id={`${id}-new`} label="סיסמה חדשה (10 תווים לפחות)" value={next} onChange={setNext} autoComplete="new-password" />}
      <FormError>{error}</FormError>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => onClose()} disabled={busy}>
          ביטול
        </button>
        <button type="submit" className={`btn ${action.kind === 'remove' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
          {busy ? 'רגע...' : action.kind === 'remove' ? 'ניתוק' : action.kind === 'password' ? 'שמירה' : `המשך ל-${PROVIDER_LABEL[action.provider]}`}
        </button>
      </div>
    </form>
  )
}
