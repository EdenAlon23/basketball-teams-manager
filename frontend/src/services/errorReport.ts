// Error monitoring without a third party: a crash in the app is sent to the API, which writes it to its log next
// to the server's own errors. Only what helps find the bug goes: the kind, the message, the stack and the page's
// route. No user, no team, no query string.

import { APP_VERSION } from './api'

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'

export type ErrorKind = 'render' | 'error' | 'rejection'

export interface ErrorReport {
  kind: ErrorKind
  message: string
  stack: string | null
  path: string | null
  appVersion: number
}

/** At most this many reports per page load, so a crash in a loop doesn't flood the server. */
export const MAX_REPORTS = 5

/** The report for one error, cut to what the server takes. */
export function toReport(kind: ErrorKind, error: unknown, hash: string): ErrorReport {
  const message = error instanceof Error ? error.message || error.name : typeof error === 'string' ? error : 'Unknown error'
  const stack = error instanceof Error && error.stack ? error.stack.slice(0, 4000) : null
  return { kind, message: message.slice(0, 500) || 'Unknown error', stack, path: routeTemplate(hash), appVersion: APP_VERSION }
}

/** The app's top-level pages and the fixed words under them; everything else in a route is a value. */
const PAGES = new Set(['players', 'account', 'join', 'rsvp', 'p', 'privacy', 'terms', 'accessibility', 'teams', 'nights', 'leagues', 'game', 'stats', 'timer', 'admin', 'o'])
const WORDS = new Set(['new', 'summary'])

/**
 * The page's route as its template ("#/join/<invite token>?x" is "/join/:id"): an invite or RSVP link's token, a
 * username or an id must never reach a log, where anyone who reads it could use the link.
 */
export function routeTemplate(hash: string): string {
  const segments = (hash.replace(/^#/, '').split(/[?#]/)[0] ?? '').split('/').filter((s) => s.length > 0)
  if (segments.length === 0) return '/'
  const [page = '', ...rest] = segments
  if (!PAGES.has(page)) return '/*'
  return `/${[page, ...rest.map((s) => (WORDS.has(s) ? s : ':id'))].join('/')}`.slice(0, 200)
}

let sent = 0
const seen = new Set<string>()

/** Sends the error once (same message, once per page load). Never throws: reporting must not crash the app. */
export function reportError(kind: ErrorKind, error: unknown): void {
  try {
    const report = toReport(kind, error, typeof location === 'undefined' ? '' : location.hash)
    const key = `${report.kind}:${report.message}`
    if (sent >= MAX_REPORTS || seen.has(key)) return
    seen.add(key)
    sent++
    void fetch(`${BASE}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    /* nothing more to do */
  }
}

/** Reports uncaught errors and rejected promises from anywhere in the page. */
export function installErrorReporting(target: Window): void {
  target.addEventListener('error', (e) => reportError('error', e.error ?? e.message))
  target.addEventListener('unhandledrejection', (e) => reportError('rejection', e.reason))
}

/** For tests. */
export function resetErrorReporting(): void {
  sent = 0
  seen.clear()
}
