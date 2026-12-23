import type { SignInProvider } from '../models/signIn'
import { Icon } from './Icon'

/** Google's and Apple's own marks (their brand rules fix the shapes and colors), and an envelope for e-mail. */
export function ProviderIcon({ provider, size = 20 }: { provider: SignInProvider; size?: number }) {
  if (provider === 'Email') return <Icon name="mail" size={size} />
  if (provider === 'Apple')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M17.05 12.54c-.03-2.7 2.2-4 2.3-4.06-1.25-1.83-3.2-2.08-3.9-2.11-1.66-.17-3.24.98-4.08.98-.84 0-2.14-.95-3.52-.93-1.81.03-3.48 1.05-4.41 2.67-1.88 3.26-.48 8.1 1.35 10.75.9 1.3 1.97 2.75 3.37 2.7 1.35-.05 1.86-.87 3.5-.87 1.63 0 2.1.87 3.52.85 1.46-.03 2.38-1.32 3.27-2.62 1.03-1.51 1.46-2.97 1.48-3.05-.03-.01-2.84-1.09-2.88-4.31zM14.37 4.62c.74-.9 1.25-2.16 1.11-3.41-1.07.04-2.37.71-3.14 1.61-.69.8-1.3 2.08-1.13 3.3 1.19.1 2.41-.6 3.16-1.5z" />
      </svg>
    )
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}
