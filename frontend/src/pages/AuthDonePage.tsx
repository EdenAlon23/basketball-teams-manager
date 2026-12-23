import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { IdentityAccountForm } from '../components/IdentityAccountForm'
import { useToast } from '../components/Toast'
import { PROVIDER_LABEL } from '../models/signIn'
import * as api from '../services/api'
import { signIn, useAccount } from '../store/useAccount'
import { markConfirmed, readSignInContext } from '../store/useSignIn'
import { signInError } from '../utils/signInMessages'

/** One request per landing, even when React runs the effect twice: the identity can be used only once. */
let completing: Promise<api.SignInOutcome> | null = null

function complete(): Promise<api.SignInOutcome> {
  completing ??= api.completeExternalSignIn().finally(() => {
    window.setTimeout(() => {
      completing = null
    }, 0)
  })
  return completing
}

/** Where Google and Apple send people back (#/auth/done): finishes what was started, then returns to that page. */
export function AuthDonePage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast((s) => s.show)
  const status = useAccount((s) => s.status)
  const [context] = useState(readSignInContext)
  const [identity, setIdentity] = useState<api.SignInOutcome | null>(null)
  const failure = params.get('error')
  const [error, setError] = useState<string | null>(
    failure === 'cancelled' ? 'הכניסה בוטלה.' : failure ? 'הכניסה לא הושלמה. נסו שוב.' : null,
  )
  const back = context.returnTo ?? '/'
  // First let the app settle whether a session exists: two answers at once could overwrite each other's cookie.
  const ready = status === 'anonymous' || status === 'signedIn'

  useEffect(() => {
    if (failure || !ready) return
    let live = true
    const finish = async () => {
      const outcome = await complete()
      if (!live) return
      if (outcome.status === 'NeedsAccount') return setIdentity(outcome)
      if (outcome.status === 'Confirmed') markConfirmed()
      if (outcome.status === 'Linked') toast(`חשבון ה-${PROVIDER_LABEL[outcome.provider]} קושר`)
      if (outcome.auth) await signIn(outcome.auth.user, context.preferTeamId ? { preferTeamId: context.preferTeamId } : {})
      navigate(back, { replace: true })
    }
    finish().catch((e: unknown) => live && setError(signInError(e)))
    return () => {
      live = false
    }
    // Signing in changes the status; the sign-in must not start again because of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure, ready])

  if (identity)
    return (
      <div className="mx-auto max-w-md">
        <h1 className="mb-4 text-center text-3xl font-black">עוד צעד אחד</h1>
        <IdentityAccountForm
          identity={identity}
          inviteToken={context.inviteToken}
          rsvpToken={context.rsvpToken}
          preferTeamId={context.preferTeamId}
          onDone={(created) => navigate(back, { replace: true, state: created && context.inviteToken ? { joined: true } : null })}
          onCancel={() => navigate(back, { replace: true })}
        />
      </div>
    )
  if (error)
    return (
      <div className="card mx-auto grid max-w-md gap-4 p-6 text-center">
        <p className="font-semibold" role="alert">
          {error}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => navigate(back, { replace: true })}>
          חזרה
        </button>
      </div>
    )
  return (
    <p className="grid min-h-60 place-items-center text-muted" role="status">
      {status === 'unavailable' ? 'השרת מתעורר (זה לוקח עד דקה)...' : 'מסיים את הכניסה...'}
    </p>
  )
}
