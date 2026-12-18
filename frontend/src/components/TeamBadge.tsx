import type { TeamColor } from '../models'
import { TEAM_BG } from '../utils/labels'

export function TeamDot({ color, className = '' }: { color: TeamColor; className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-3 shrink-0 rounded-full ring-2 ring-black/30 ${TEAM_BG[color]} ${className}`} />
}

export function TeamName({ name, color }: { name: string; color: TeamColor }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold">
      <TeamDot color={color} />
      {name}
    </span>
  )
}
