// Edge cases from the QA audit of 2026-12-20: each test keeps one of them from coming back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bracket, champion, laterGameStarted, syncKnockout } from '../src/domain/league'
import type { League } from '../src/models'
import { useData } from '../src/store/useData'
import { game } from './helpers/games'

const cup = {
  id: 'c',
  name: 'C',
  kind: 'cup',
  groups: [],
  advance: 2,
  teamIds: ['a', 'b', 'c', 'd'],
  format: '5v5',
  scoring: 'classic',
  gameMinutes: 10,
  targetScore: null,
  legs: 1,
  playoffSize: 4,
  fixtures: [],
  createdAt: 0,
} as unknown as League

describe('a result that a later knockout game depends on is locked', () => {
  beforeEach(() => {
    const memory = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => memory.set(k, v),
      removeItem: (k: string) => memory.delete(k),
    })
    useData.getState().resetAll()
    let n = 0
    const scheduled = syncKnockout(cup, [], () => `f${n++}`)
    const [semi1, semi2] = scheduled.fixtures
    // Semis a-d and b-c, both won by the home team; the final a-b is then scheduled by the store.
    useData.setState({
      teams: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, color: 'orange' as const, playerIds: [], saved: true, createdAt: 0 })),
      leagues: [
        {
          ...scheduled,
          fixtures: [
            { ...semi1!, gameId: 's1' },
            { ...semi2!, gameId: 's2' },
          ],
        },
      ],
      games: [game('s1', semi1!.homeTeamId, semi1!.awayTeamId, 10, 2), game('s2', semi2!.homeTeamId, semi2!.awayTeamId, 10, 2)],
    })
    useData.getState().reopenGame('s2')
    useData.getState().finishGame('s2')
  })

  const finalFixture = () => useData.getState().leagues[0]!.fixtures.find((f) => f.round === 2)!

  it('a semi can still be reopened while its final has not started', () => {
    expect(laterGameStarted(useData.getState().leagues, 's1')).toBe(false)
    expect(useData.getState().reopenGame('s1')).toBe(true)
  })

  it('once the final started, its semis can be neither reopened nor deleted, so the champion won its semi', () => {
    const finalId = useData.getState().startFixture('c', finalFixture().id)!
    useData.getState().addEvent(finalId, 'home', null, 'made2')

    expect(useData.getState().reopenGame('s1')).toBe(false)
    expect(useData.getState().removeGame('s1')).toBe(false)
    expect(useData.getState().games.find((g) => g.id === 's1')?.status).toBe('final')

    useData.getState().finishGame(finalId)
    const { leagues, games } = useData.getState()
    const final = bracket(leagues[0]!, games)!.at(-1)![0]!
    expect([final.home.teamId, final.away.teamId]).toEqual(['a', 'b'])
    expect(champion(leagues[0]!, games)).toBe('a')
  })

  it('deleting the final first unlocks its semis again', () => {
    const finalId = useData.getState().startFixture('c', finalFixture().id)!
    expect(useData.getState().removeGame(finalId)).toBe(true)
    expect(useData.getState().reopenGame('s1')).toBe(true)
  })
})

describe('a regular season game is locked once the playoff started', () => {
  it('reports the lock for a regular game when any knockout game has a game', () => {
    const league = {
      ...cup,
      kind: 'league',
      fixtures: [
        { id: 'r1', stage: 'regular', round: 1, homeTeamId: 'a', awayTeamId: 'b', gameId: 'g1' },
        { id: 'k1', stage: 'ko', round: 1, slot: 0, homeTeamId: 'a', awayTeamId: 'd', gameId: null },
      ],
    } as unknown as League
    expect(laterGameStarted([league], 'g1')).toBe(false)
    const started = { ...league, fixtures: league.fixtures.map((f) => (f.id === 'k1' ? { ...f, gameId: 'k' } : f)) }
    expect(laterGameStarted([started], 'g1')).toBe(true)
  })
})
