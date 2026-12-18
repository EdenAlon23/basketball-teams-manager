import type { GameFormat, Position, PositionGroup, ScoringSystem, StatKind } from '../models'

export const PLAYERS_PER_SIDE: Record<GameFormat, number> = {
  '1v1': 1,
  '2v2': 2,
  '3v3': 3,
  '4v4': 4,
  '5v5': 5,
}

export const POSITION_GROUP: Record<Position, PositionGroup> = {
  PG: 'guard',
  SG: 'guard',
  SF: 'forward',
  PF: 'forward',
  C: 'big',
}

/** Points a made shot is worth under each scoring system. Street rules: inside = 1, beyond the arc = 2. */
export function pointsFor(kind: StatKind, scoring: ScoringSystem): number {
  if (scoring === 'street') {
    if (kind === 'made1' || kind === 'made2') return 1
    if (kind === 'made3') return 2
    return 0
  }
  if (kind === 'made1') return 1
  if (kind === 'made2') return 2
  if (kind === 'made3') return 3
  return 0
}

/** Typical defaults per format, so creating a night needs only one tap. */
export const FORMAT_DEFAULTS: Record<GameFormat, { minutes: number; target: number | null; scoring: ScoringSystem }> = {
  '1v1': { minutes: 5, target: 11, scoring: 'street' },
  '2v2': { minutes: 7, target: 15, scoring: 'street' },
  '3v3': { minutes: 10, target: 21, scoring: 'street' },
  '4v4': { minutes: 10, target: 21, scoring: 'classic' },
  '5v5': { minutes: 12, target: null, scoring: 'classic' },
}
