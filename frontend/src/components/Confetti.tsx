import { useEffect, useState } from 'react'

const COLORS = ['bg-ball', 'bg-led', 'bg-ink', 'bg-team-blue', 'bg-wood']
const MAX_DELAY_S = 0.15
const MIN_DURATION_S = 1.6
const DURATION_SPREAD_S = 0.8

/**
 * One confetti burst: every piece starts together, falls once, and the whole layer removes itself when the
 * last piece lands, so nothing keeps drifting over the page afterwards.
 */
export function Confetti({ pieces = 60 }: { pieces?: number }) {
  const [bits] = useState(() =>
    Array.from({ length: pieces }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * MAX_DELAY_S,
      duration: MIN_DURATION_S + Math.random() * DURATION_SPREAD_S,
      color: COLORS[i % COLORS.length] ?? 'bg-ball',
      rotate: Math.random() * 360,
    })),
  )
  const [done, setDone] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setDone(true), (MAX_DELAY_S + MIN_DURATION_S + DURATION_SPREAD_S) * 1000 + 100)
    return () => window.clearTimeout(id)
  }, [])
  if (done) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden="true">
      {bits.map((b, i) => (
        <span
          key={i}
          className={`confetti ${b.color}`}
          style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.duration}s`, rotate: `${b.rotate}deg` }}
        />
      ))}
    </div>
  )
}
