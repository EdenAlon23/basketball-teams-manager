import { useState } from 'react'

const COLORS = ['bg-ball', 'bg-led', 'bg-ink', 'bg-team-blue', 'bg-wood']

/** Pure-CSS confetti burst: 60 divs, removed from layout by the parent when it unmounts. */
export function Confetti({ pieces = 60 }: { pieces?: number }) {
  const [bits] = useState(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.8,
        duration: 2.2 + Math.random() * 1.8,
        color: COLORS[i % COLORS.length] ?? 'bg-ball',
        rotate: Math.random() * 360,
      })),
  )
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
