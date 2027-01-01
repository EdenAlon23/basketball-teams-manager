import { useState } from 'react'
import { useLocation } from 'react-router'
import { PROVIDER_LABEL } from '../models/signIn'
import type { SignInOutcome } from '../services/api'
import { goToProvider, useProviders, type SignInContext } from '../store/useSignIn'
import { signInError } from '../utils/signInMessages'
import { EmailCodeForm } from './EmailCodeForm'
import { FormError } from './FormFields'
import { ProviderIcon } from './ProviderIcon'

/** "Or continue with": Google, Apple and a code by e-mail, whichever the server is set up for. */
export function SignInOptions({ context, onOutcome }: { context: SignInContext; onOutcome: (outcome: SignInOutcome) => Promise<void> | void }) {
  const providers = useProviders()
  const { pathname } = useLocation()
  const [email, setEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!providers || !(providers.google || providers.apple || providers.email)) return null

  const go = async (provider: 'Google' | 'Apple') => {
    setBusy(true)
    setError(null)
    try {
      await goToProvider(provider, 'SignIn', { ...context, returnTo: pathname })
    } catch (e) {
      setError(signInError(e))
      setBusy(false)
    }
  }

  return (
    <div className="mt-5">
      <p className="mb-3 flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">או</p>
      {email ? (
        <EmailCodeForm purpose="SignIn" onOutcome={onOutcome} onCancel={() => setEmail(false)} />
      ) : (
        <div className="grid gap-2">
          {(['Google', 'Apple'] as const)
            .filter((p) => (p === 'Google' ? providers.google : providers.apple))
            .map((p) => (
              <button key={p} type="button" className="btn min-h-12 w-full" disabled={busy} onClick={() => void go(p)}>
                <ProviderIcon provider={p} /> המשך עם {PROVIDER_LABEL[p]}
              </button>
            ))}
          {providers.email && (
            <button type="button" className="btn min-h-12 w-full" disabled={busy} onClick={() => setEmail(true)}>
              <ProviderIcon provider="Email" /> המשך עם קוד למייל
            </button>
          )}
          <FormError>{error}</FormError>
        </div>
      )}
    </div>
  )
}
