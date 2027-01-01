import type { TeamColor } from '../models'
import { usePhotos } from '../store/useData'
import { initials } from '../utils/format'
import { avatarTint } from '../utils/avatarTint'
import { TEAM_BORDER } from '../utils/labels'

interface AvatarProps {
  playerId: string
  name: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  color?: TeamColor
  className?: string
}

const SIZES = { sm: 'size-8 text-xs', md: 'size-11 text-sm', lg: 'size-16 text-lg', xl: 'size-28 text-3xl' }

export function Avatar({ playerId, name, size = 'md', color, className = '' }: AvatarProps) {
  const photo = usePhotos((s) => s.photos[playerId])
  // With a team color the ring says which team; otherwise each player keeps a tint of their own, so two א's differ.
  const look = color ? `border-2 bg-panel-2 text-wood ${TEAM_BORDER[color]}` : `border border-line ${avatarTint(playerId)}`
  return (
    <span className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-bold ${SIZES[size]} ${look} ${className}`}>
      {photo ? <img src={photo} alt="" className="size-full object-cover" /> : <span aria-hidden="true">{initials(name)}</span>}
      <span className="sr-only">{name}</span>
    </span>
  )
}
