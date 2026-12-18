import type { Game } from '../../src/models'

// A finished game with the given score: one basket event per two points keeps it simple.
export function game(id: string, home: string, away: string, homePts: number, awayPts: number): Game {
  const events = [
    ...Array.from({ length: homePts / 2 }, (_, i) => ({
      id: `${id}h${i}`,
      side: 'home' as const,
      playerId: null,
      kind: 'made2' as const,
      atSec: 0,
      createdAt: 0,
    })),
    ...Array.from({ length: awayPts / 2 }, (_, i) => ({
      id: `${id}a${i}`,
      side: 'away' as const,
      playerId: null,
      kind: 'made2' as const,
      atSec: 0,
      createdAt: 0,
    })),
  ]
  const side = (teamId: string) => ({ teamId, name: teamId, color: 'orange' as const, playerIds: [] })
  return {
    id,
    nightId: null,
    format: '5v5',
    scoring: 'classic',
    home: side(home),
    away: side(away),
    durationSec: 600,
    targetScore: null,
    elapsedSec: 600,
    secondsPlayed: {},
    onCourt: [],
    events,
    status: 'final',
    startedAt: 0,
    endedAt: 0,
    createdAt: 0,
  }
}

