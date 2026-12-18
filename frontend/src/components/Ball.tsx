interface BallProps {
  size?: number
  className?: string
  /** Position when nested inside another SVG. */
  x?: number
  y?: number
}

/** A drawn basketball (seams included), so the brand works offline with zero image requests. */
export function Ball({ size = 40, className = '', x, y }: BallProps) {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="ballShade" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="var(--color-team-orange)" />
          <stop offset="70%" stopColor="var(--color-ball)" />
          <stop offset="100%" stopColor="var(--color-ball-deep)" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill="url(#ballShade)" stroke="var(--color-ball-ink)" strokeWidth="3" />
      <g fill="none" stroke="var(--color-ball-ink)" strokeWidth="3" strokeLinecap="round">
        <path d="M3 50 H97" />
        <path d="M50 3 V97" />
        <path d="M18 14 C38 32 38 68 18 86" />
        <path d="M82 14 C62 32 62 68 82 86" />
      </g>
    </svg>
  )
}
