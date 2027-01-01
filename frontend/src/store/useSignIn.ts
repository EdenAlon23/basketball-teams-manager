import { useEffect } from 'react'
import { create } from 'zustand'
import * as api from '../services/api'

/** What the page left for Google or Apple with, so the person lands back where they were. Never a token of ours. */
export interface SignInContext {
  inviteToken?: string | undefined
  rsvpToken?: string | undefined
  preferTeamId?: string | undefined
  /** An in-app path to return to. */
  returnTo?: string | undefined
}

/** A little under the server's 20 minutes. */
const PROOF_MS = 18 * 60_000
const CONTEXT_KEY = 'pickup:sign-in-context'

interface SignInState {
  providers: api.SignInProviders | null
  /** When the signed-in person last confirmed it is them (accounts without a password). In memory only. */
  confirmedAt: number | null
}

export const useSignIn = create<SignInState>()(() => ({ providers: null, confirmedAt: null }))

let loading: Promise<void> | null = null

/** Loads once; a failure (the server is waking up) is tried again by the next screen that asks. */
function loadProviders(): Promise<void> {
  loading ??= api
    .getSignInProviders()
    .then((providers) => useSignIn.setState({ providers }))
    .catch(() => undefined)
    .finally(() => {
      loading = null
    })
  return loading
}

const RETRY_MS = 5000

/** Which ways to sign in to offer, or null while unknown. Keeps trying while a sleeping server wakes up. */
export function useProviders(): api.SignInProviders | null {
  const providers = useSignIn((s) => s.providers)
  useEffect(() => {
    if (providers) return
    void loadProviders()
    const timer = window.setInterval(() => void loadProviders(), RETRY_MS)
    return () => window.clearInterval(timer)
  }, [providers])
  return providers
}

export const markConfirmed = () => useSignIn.setState({ confirmedAt: Date.now() })

/** Starting another sign-in replaces the browser's proof on the server, so forget it here too. */
export const forgetConfirmation = () => useSignIn.setState({ confirmedAt: null })

export const isConfirmed = (confirmedAt: number | null, now = Date.now()): boolean => confirmedAt !== null && now - confirmedAt < PROOF_MS

function save(context: SignInContext): void {
  try {
    sessionStorage.setItem(CONTEXT_KEY, JSON.stringify(context))
  } catch {
    /* private mode: the person lands on the home page instead */
  }
}

export function readSignInContext(): SignInContext {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(CONTEXT_KEY) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return {}
    const text = (key: keyof SignInContext) => {
      const value = (raw as Record<string, unknown>)[key]
      return typeof value === 'string' ? value : undefined
    }
    const returnTo = text('returnTo')
    return {
      inviteToken: text('inviteToken'),
      rsvpToken: text('rsvpToken'),
      preferTeamId: text('preferTeamId'),
      returnTo: returnTo?.startsWith('/') && !returnTo.startsWith('//') ? returnTo : undefined,
    }
  } catch {
    return {}
  }
}

/** Leaves the app for Google's or Apple's sign-in page. It comes back to #/auth/done. */
export async function goToProvider(provider: 'Google' | 'Apple', purpose: api.SignInPurpose, context: SignInContext, password?: string): Promise<void> {
  const { url } = await api.startExternalSignIn(provider, purpose, password)
  forgetConfirmation()
  save(context)
  window.location.assign(url)
}
