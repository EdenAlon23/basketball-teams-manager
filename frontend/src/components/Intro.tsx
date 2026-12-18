import { useEffect, useState } from 'react'
import { Ball } from './Ball'

/**
 * Entry animation: court lines draw in, a player jumps and shoots into a front-facing hoop, the net swishes, the title lands.
 * Plays once per browser session, skippable, and collapses to an instant fade under reduced motion.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t1 = window.setTimeout(() => setLeaving(true), reduce ? 300 : 3400)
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

      {/* Front view: the hoop faces us and a player, seen from behind, jumps and shoots into it. */}
      <div className="relative h-[420px] w-[340px] -translate-y-16 md:scale-125" aria-hidden="true">
        <svg viewBox="0 0 340 420" className="absolute inset-0">
          {/* backboard */}
          <rect x="95" y="18" width="150" height="96" rx="5" fill="var(--color-ink)" fillOpacity="0.06" stroke="var(--color-ink)" strokeWidth="3" />
          <rect x="143" y="62" width="54" height="40" fill="none" stroke="var(--color-ink)" strokeWidth="2.5" />
          <rect x="163" y="104" width="14" height="9" rx="2" fill="var(--color-ink)" opacity="0.8" />
          {/* back half of the rim: the ball passes in front of it */}
          <path d="M136 114 A34 7 0 0 1 204 114" fill="none" stroke="var(--color-ball-deep)" strokeWidth="5" />

          {/* shooter, from behind */}
          <g className="intro-player" style={{ transformBox: 'fill-box' }}>
            <g fill="none" stroke="var(--color-ink)" strokeWidth="10" strokeLinecap="round">
              <path d="M201 300 L198 262 L205 247" />
              <path d="M231 300 L234 262 L225 247" />
            </g>
            <circle cx="216" cy="284" r="14" fill="var(--color-ink)" />
            <path d="M202 282 A14 14 0 0 1 230 282 Q216 276 202 282 Z" fill="var(--color-ball-ink)" />
            <path d="M196 298 Q216 292 236 298 L240 352 L192 352 Z" fill="var(--color-ball)" />
            <text x="216" y="334" textAnchor="middle" fontSize="22" fontWeight="900" fill="var(--color-bg)">7</text>
            <path d="M190 350 L242 350 L246 378 L221 378 L216 366 L211 378 L186 378 Z" fill="var(--color-ink)" opacity="0.85" />
            <g fill="none" stroke="var(--color-ink)" strokeWidth="11" strokeLinecap="round">
              <path d="M202 378 L200 404" />
              <path d="M230 378 L232 404" />
            </g>
            <ellipse cx="198" cy="408" rx="9" ry="4" fill="var(--color-ink)" />
            <ellipse cx="234" cy="408" rx="9" ry="4" fill="var(--color-ink)" />
            <g className="intro-hand-ball">
              <Ball size={30} x={200} y={223} />
            </g>
          </g>
        </svg>

        <div className="intro-ball-drop absolute inset-0">
          <div className="intro-ball absolute" style={{ left: -15, top: -15 }}>
            <Ball size={30} />
          </div>
        </div>

        {/* front half of the rim and the net, drawn over the ball so it drops through */}
        <svg viewBox="0 0 340 420" className="absolute inset-0">
          <g className="intro-net" style={{ transformBox: 'fill-box' }} fill="none" stroke="var(--color-ink)" strokeWidth="1.6" opacity="0.85">
            <path d="M138 116 L152 162 M150 119 L159 163 M162 121 L165 164 M178 121 L175 164 M190 119 L181 163 M202 116 L188 162" />
            <path d="M141 130 Q170 140 199 130 M145 146 Q170 154 195 146 M151 161 Q170 167 189 161" />
          </g>
          <path d="M136 114 A34 7 0 0 0 204 114" fill="none" stroke="var(--color-ball)" strokeWidth="5" strokeLinecap="round" />
        </svg>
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
