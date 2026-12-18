import { useEffect, useState } from 'react'
import { Ball } from './Ball'

/**
 * Entry animation: court lines draw in, a ball arcs into the hoop, the net swishes, the title lands.
 * Plays once per browser session, skippable, and collapses to an instant fade under reduced motion.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t1 = window.setTimeout(() => setLeaving(true), reduce ? 300 : 3000)
    return () => window.clearTimeout(t1)
  }, [])

  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(onDone, 480)
    return () => window.clearTimeout(t)
  }, [leaving, onDone])

  return (
    <div
      className={`court-glow fixed inset-0 z-[100] grid place-items-center overflow-hidden ${leaving ? 'intro-out' : ''}`}
      role="presentation"
    >
      <svg viewBox="0 0 400 400" className="absolute size-[min(110vw,110vh)] opacity-60" aria-hidden="true">
        <g fill="none" stroke="var(--color-wood)" strokeWidth="2">
          <circle className="intro-line" cx="200" cy="200" r="60" />
          <path className="intro-line" d="M0 200 H400" style={{ animationDelay: '0.1s' }} />
          <path className="intro-line" d="M120 400 V290 H280 V400" style={{ animationDelay: '0.2s' }} />
          <path className="intro-line" d="M30 400 C30 230 370 230 370 400" style={{ animationDelay: '0.3s' }} />
          <path className="intro-line" d="M120 0 V110 H280 V0" style={{ animationDelay: '0.2s' }} />
        </g>
      </svg>

      <div className="relative h-[340px] w-[340px] -translate-y-10 scale-110 md:scale-150" aria-hidden="true">
        {/* backboard + rim + net */}
        <svg viewBox="0 0 340 340" className="absolute inset-0">
          <g transform="translate(-100 0)">
          <rect x="250" y="70" width="10" height="110" rx="3" fill="var(--color-ink)" opacity="0.9" />
          <rect x="256" y="118" width="28" height="4" fill="var(--color-ink)" opacity="0.7" />
          <ellipse cx="300" cy="150" rx="34" ry="7" fill="none" stroke="var(--color-ball)" strokeWidth="5" />
          <g className="intro-net" style={{ transformBox: 'fill-box' }} fill="none" stroke="var(--color-ink)" strokeWidth="1.6" opacity="0.85">
            <path d="M268 152 L280 200 M280 155 L288 200 M292 156 L296 202 M304 156 L304 202 M316 155 L312 200 M330 152 L320 200" />
            <path d="M272 168 Q300 176 328 168 M276 184 Q300 190 324 184 M280 199 Q300 204 320 199" />
          </g>
          </g>
        </svg>
        <div className="intro-ball-drop absolute" style={{ left: 0, top: 0, width: 340, height: 340 }}>
          <div className="intro-ball absolute" style={{ left: -24, top: -24 }}>
            <Ball size={48} />
          </div>
        </div>
      </div>

      <div className="intro-title absolute bottom-[14vh] text-center">
        <p className="text-5xl font-black tracking-tight md:text-7xl">
          פיקאפ <span className="text-ball">כדורסל</span>
        </p>
        <p className="mt-2 text-muted">משחקים · סטטיסטיקות · MVP</p>
      </div>

      <button type="button" className="btn btn-ghost absolute end-4 top-4 text-muted" onClick={() => setLeaving(true)}>
        דלג
      </button>
    </div>
  )
}
