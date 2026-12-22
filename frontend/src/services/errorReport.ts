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
  // The app routes on the hash ("#/leagues/abc?x=1"): keep the route, drop any query.
  const route = hash.replace(/^#/, '').split('?')[0] ?? ''
  return { kind, message: message.slice(0, 500) || 'Unknown error', stack, path: route ? route.slice(0, 200) : '/', appVersion: APP_VERSION }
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
