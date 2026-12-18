import { describe, expect, it } from 'vitest'
import { summarizeProfile } from '../src/domain/profile'
import type { Game } from '../src/models'

const game = (id: string, mine: 'home' | 'away', myPts: 'made2' | 'made3', otherScores: number): Game => ({
  id,
  nightId: null,
  format: '3v3',
  scoring: 'classic',
  home: { teamId: null, name: 'A', color: 'orange', playerIds: mine === 'home' ? ['me'] : [] },
  away: { teamId: null, name: 'B', color: 'blue', playerIds: mine === 'away' ? ['me'] : [] },
  durationSec: 600,
  targetScore: null,
  elapsedSec: 600,
  secondsPlayed: { me: 300 },
  onCourt: [],
  // The server removed other players' ids: their baskets stay as team events so the score is right.
  events: [
    { id: 'e1', side: mine, playerId: 'me', kind: myPts, atSec: 1, createdAt: 1 },
    ...Array.from({ length: otherScores }, (_, i) => ({
      id: `o${i}`,
      side: mine === 'home' ? ('away' as const) : ('home' as const),
      playerId: null,
      kind: 'made2' as const,
      atSec: 2,
      createdAt: 2,
    })),
  ],
  status: 'final',
  startedAt: 0,
  endedAt: 1,
  createdAt: 0,
})

describe('public profile summary', () => {
  it('adds up the player across teams and keeps a line per team', () => {
    const s = summarizeProfile([
      {
        teamName: 'שלישיסל',
        playerRef: 'me',
        data: { players: [{ id: 'me', name: 'יוסי' }], photos: { me: 'data:x' }, games: [game('g1', 'home', 'made3', 1), game('g2', 'away', 'made2', 2)] },
      },
      { teamName: 'ליגת שישי', playerRef: 'me', data: { games: [game('g3', 'home', 'made2', 0)] } },
    ])
    expect(s.player?.name).toBe('יוסי')
    expect(s.photo).toBe('data:x')
    expect(s.total.games).toBe(3)
    expect(s.total.line.pts).toBe(7)
    expect(s.total.wins).toBe(2) // 3-2 win, 2-4 loss, 2-0 win
    expect(s.total.losses).toBe(1)
    expect(s.perTeam.map((t) => [t.teamName, t.totals.games])).toEqual([
      ['שלישיסל', 2],
      ['ליגת שישי', 1],
    ])
  })

  it('lists every game newest first, with the team and the player line', () => {
    const later = { ...game('g3', 'home', 'made2', 0), endedAt: 50 }
    const s = summarizeProfile([
      { teamName: 'שלישיסל', playerRef: 'me', data: { games: [game('g1', 'home', 'made3', 1), { ...game('g2', 'away', 'made2', 2), endedAt: 20 }] } },
      { teamName: 'ליגת שישי', playerRef: 'me', data: { games: [later] } },
    ])
    expect(s.log.map((e) => [e.game.id, e.teamName, e.won, e.scored, e.allowed, e.line.pts])).toEqual([
      ['g3', 'ליגת שישי', true, 2, 0, 2],
      ['g2', 'שלישיסל', false, 2, 4, 2],
      ['g1', 'שלישיסל', true, 3, 2, 3],
    ])
  })

  it('copes with a team that has no data yet', () => {
    const s = summarizeProfile([{ teamName: 'חדשה', playerRef: 'me', data: null }])
    expect(s.total.games).toBe(0)
    expect(s.player).toBeNull()
  })
})
