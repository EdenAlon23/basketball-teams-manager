import { useEffect, useState } from 'react'
import * as api from '../services/api'
import { isTemporary, retryDelay } from '../utils/retry'

export interface Remote<T> {
  data: T | null
  /** The last failure that will not pass on its own (or that lasted too long). */
  error: unknown
  /** The server did not answer yet and the page is trying again by itself. */
  waiting: boolean
  retry: () => void
}

/**
 * Loads something once per `key` (null: not yet) and keeps trying while the server is only waking up.
 * A link opened from WhatsApp is often the first request of the day, so "no answer yet" is the normal case there
 * and must not read as "this link is broken".
 */
export function useRemote<T>(key: string | null, load: () => Promise<T>): Remote<T> & { setData: (v: T) => void } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [waiting, setWaiting] = useState(false)
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (key === null) return
    let live = true
    let timer: number | undefined
    const attempt = (n: number): void => {
      load().then(
        (v) => {
          if (!live) return
          setData(v)
          setError(null)
          setWaiting(false)
        },
        (e: unknown) => {
          if (!live) return
          const delay = e instanceof api.ApiError && isTemporary(e.status) ? retryDelay(n) : null
          setWaiting(delay !== null)
          if (delay === null) setError(e)
          else timer = window.setTimeout(() => attempt(n + 1), delay)
        },
      )
    }
    setError(null)
    attempt(0)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
    // `load` is a new function on every render; `key` says when what it loads really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round])

  return { data, error, waiting, setData, retry: () => setRound((r) => r + 1) }
}
