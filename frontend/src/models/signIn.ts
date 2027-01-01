// Ways to sign in besides a username and password. Mirrors Pickup.Core SignInDtos.
import type { AuthResponse } from '../services/api'

export type SignInProvider = 'Email' | 'Google' | 'Apple'

/** SignIn: come in or open an account. Link: add a way in. Confirm: prove it is still you before a sensitive change. */
export type SignInPurpose = 'SignIn' | 'Link' | 'Confirm'

export interface SignInProviders {
  google: boolean
  apple: boolean
  email: boolean
}

export interface SignInOutcome {
  status: 'SignedIn' | 'NeedsAccount' | 'Linked' | 'Confirmed'
  provider: SignInProvider
  auth: AuthResponse | null
  /** A name to start the sign-up form with. */
  displayName: string | null
  email: string | null
  /** Another way in that already uses this address, so the person probably has an account. */
  likelyProvider: SignInProvider | null
}

export interface SignInMethods {
  username: string | null
  hasPassword: boolean
  email: string | null
  emailVerified: boolean
  linked: { provider: SignInProvider; email: string | null; linkedAt: string }[]
}

export const PROVIDER_LABEL: Record<SignInProvider, string> = { Email: 'מייל', Google: 'Google', Apple: 'Apple' }
