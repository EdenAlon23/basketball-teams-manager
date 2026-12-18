import { useEffect, useRef } from 'react'

/**
 * Calls onTick(deltaSeconds) ~10x/second while running, measured with performance.now().
 * Why deltas and not "count interval calls": background tabs and busy phones throttle timers,
 * so counting calls drifts; measuring real elapsed time does not.
 */
export function useTicker(running: boolean, onTick: (delta: number) => void): void {
  const cb = useRef(onTick)
  useEffect(() => {
    cb.current = onTick
  })
  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const h = window.setInterval(() => {
      const now = performance.now()
      cb.current((now - last) / 1000)
      last = now
    }, 100)
    return () => window.clearInterval(h)
  }, [running])
}

/** Keeps the phone screen on while a clock runs (ignored where unsupported). */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        lock = l
      })
      .catch(() => undefined)
    return () => {
      void lock?.release()
    }
  }, [active])
}
