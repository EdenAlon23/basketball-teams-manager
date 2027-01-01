import { useEffect, useState } from 'react'
import { PROVIDER_LABEL } from '../models/signIn'
import * as api from '../services/api'
import { useAccount } from '../store/useAccount'
import { goToProvider, isConfirmed, markConfirmed, useProviders, useSignIn } from '../store/useSignIn'
import { signInError } from '../utils/signInMessages'
import { EmailCodeForm } from './EmailCodeForm'
import { FormError } from './FormFields'
import { ProviderIcon } from './ProviderIcon'

/**
 * What a sensitive change asks for: the password, or (without one) a fresh confirmation. An older server doesn't
 * answer; every account there has a password.
 */
export function useProofNeeded(active: boolean): { usesPassword: boolean; ready: boolean; methods: api.SignInMethods | null } {
  const userId = useAccount((s) => s.user?.id)
  const confirmedAt = useSignIn((s) => s.confirmedAt)
  const [methods, setMethods] = useState<api.SignInMethods | null>(null)
  useEffect(() => {
    if (!active || !userId) return
    let live = true
    api
      .getSignInMethods()
      .then((m) => live && setMethods(m))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [active, userId])
  const usesPassword = methods?.hasPassword ?? true
  return { usesPassword, ready: usesPassword || isConfirmed(confirmedAt), methods }
}

/** "Is it you?" for an account without a password: again with Google, Apple or a code to its own address. */
export function ConfirmIdentity({ methods }: { methods: api.SignInMethods | null }) {
  const confirmedAt = useSignIn((s) => s.confirmedAt)
  const providers = useProviders()
  const [email, setEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (isConfirmed(confirmedAt))
    return (
      <p className="rounded-xl border border-good/40 bg-good/10 px-3 py-2 text-sm font-semibold" role="status">
        אומת שזה את/ה. אפשר להמשיך.
      </p>
    )
  if (!methods || !providers) return <p className="text-sm text-muted">טוען...</p>
  if (email && methods.email)
    return <EmailCodeForm purpose="Confirm" ownEmail={methods.email} onOutcome={() => markConfirmed()} onCancel={() => setEmail(false)} />

  const linked = methods.linked.map((l) => l.provider).filter((p) => (p === 'Google' ? providers.google : p === 'Apple' && providers.apple)) as ('Google' | 'Apple')[]
  const go = async (provider: 'Google' | 'Apple') => {
    setBusy(true)
    setError(null)
    try {
      await goToProvider(provider, 'Confirm', { returnTo: '/account' })
    } catch (e) {
      setError(signInError(e))
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm font-semibold">לפני זה מאמתים שזה את/ה:</p>
      {linked.map((p) => (
        <button key={p} type="button" className="btn min-h-12" disabled={busy} onClick={() => void go(p)}>
          <ProviderIcon provider={p} /> אימות עם {PROVIDER_LABEL[p]}
        </button>
      ))}
      {methods.emailVerified && providers.email && (
        <button type="button" className="btn min-h-12" disabled={busy} onClick={() => setEmail(true)}>
          <ProviderIcon provider="Email" /> אימות עם קוד למייל
        </button>
      )}
      <FormError>{error}</FormError>
    </div>
  )
}
