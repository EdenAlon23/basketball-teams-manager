import { Link, useNavigate } from 'react-router'
import { knockoutSize, roundName, seedLabel, type BracketMatch, type BracketSide } from '../domain/league'
import { boxScore } from '../domain/stats'
import type { Game, Id, League, Team } from '../models'
import { useData } from '../store/useData'
import { Icon } from './Icon'
import { TeamDot } from './TeamBadge'
import { useToast } from './Toast'

interface Props {
  league: League
  rounds: BracketMatch[][]
  gameMap: ReadonlyMap<Id, Game>
  teamMap: ReadonlyMap<Id, Team>
  championId: Id | null
}

/**
 * The knockout as a tree: one column per round, first round at the start side, the final at the end.
 * Each column is as tall as the first, and every game takes an equal share of it, so a game sits exactly
 * between the two games that feed it; the connector lines are borders drawn on each pair.
 * On a phone it scrolls sideways.
 */
export function Bracket({ league, rounds, gameMap, teamMap, championId }: Props) {
  const champion = championId ? teamMap.get(championId) : undefined
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2" role="region" aria-label="עץ הפלייאוף" tabIndex={0}>
      <ol className="flex min-w-max gap-6">
        {rounds.map((matches, r) => (
          <li key={r} className="flex w-44 shrink-0 flex-col sm:w-52">
            <h3 className="mb-2 text-center text-xs font-bold tracking-wide text-muted">{roundName(r + 1, rounds.length)}</h3>
            <ol className="flex flex-1 flex-col">
              {pairs(matches).map((pair, p) => (
                <li key={p} className="relative flex flex-1 flex-col">
                  {pair.map((m) => (
                    <div key={m.slot} className="relative flex flex-1 items-center py-1.5">
                      {/* A short line from the previous round's connector into this game. */}
                      {r > 0 && <span className="absolute inset-y-1/2 -start-3 w-3 border-t border-line" aria-hidden="true" />}
                      <MatchCard league={league} match={m} label={roundName(r + 1, rounds.length)} gameMap={gameMap} teamMap={teamMap} />
                    </div>
                  ))}
                  {/* The pair's connector: from the middle of the first game to the middle of the second, then on. */}
                  {pair.length === 2 && r < rounds.length - 1 && (
                    <span className="pointer-events-none absolute inset-y-1/4 -end-3 w-3 rounded-e-md border-y border-e border-line" aria-hidden="true" />
                  )}
                </li>
              ))}
            </ol>
          </li>
        ))}
        <li className="flex w-32 shrink-0 flex-col">
          <h3 className="mb-2 text-center text-xs font-bold tracking-wide text-muted">אלופה</h3>
          <div className="flex flex-1 items-center">
            <div
              className={`card grid w-full place-items-center gap-1 p-3 text-center ${champion ? 'border-ball bg-ball/10' : 'border-dashed'}`}
              aria-live="polite"
            >
              <Icon name="trophy" size={28} className={champion ? 'text-ball' : 'text-muted'} />
              <span className={`text-sm font-bold ${champion ? '' : 'text-muted'}`}>{champion?.name ?? 'עוד לא נקבעה'}</span>
            </div>
          </div>
        </li>
      </ol>
    </div>
  )
}

const pairs = <T,>(list: readonly T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2))
  return out
}

function MatchCard({
  league,
  match,
  label,
  gameMap,
  teamMap,
}: {
  league: League
  match: BracketMatch
  label: string
  gameMap: ReadonlyMap<Id, Game>
  teamMap: ReadonlyMap<Id, Team>
}) {
  const startFixture = useData((s) => s.startFixture)
  const navigate = useNavigate()
  const toast = useToast((s) => s.show)
  const { fixture } = match
  const game = fixture?.gameId ? gameMap.get(fixture.gameId) : undefined
  const score = game ? boxScore(game).score : null
  // The game keeps its own sides; show the score in the bracket's order.
  const flipped = !!game && game.home.teamId !== match.home.teamId
  const homeScore = score ? (flipped ? score.away : score.home) : null
  const awayScore = score ? (flipped ? score.home : score.away) : null
  const final = game?.status === 'final'
  const live = !!game && !final

  const lines = (
    <>
      <span className="sr-only">{label}: </span>
      <Line league={league} side={match.home} team={teamMap} score={homeScore} won={!!match.winner && match.winner === match.home.teamId} live={live} />
      <span className="block border-t border-line/60" aria-hidden="true" />
      <Line league={league} side={match.away} team={teamMap} score={awayScore} won={!!match.winner && match.winner === match.away.teamId} live={live} />
    </>
  )
  const frame = `card block w-full overflow-hidden p-0 text-start text-sm ${live ? 'border-led' : ''} ${match.bye ? 'opacity-60' : ''}`

  if (game)
    return (
      <Link to={`/game/${game.id}`} className={`${frame} transition hover:border-ball`}>
        {lines}
        {live && <span className="block bg-led/15 py-0.5 text-center text-[11px] font-bold text-led">משחק עכשיו</span>}
      </Link>
    )
  if (fixture)
    return (
      <button
        type="button"
        className={`${frame} transition hover:border-ball`}
        onClick={() => {
          const gameId = startFixture(league.id, fixture.id)
          if (gameId) navigate(`/game/${gameId}`)
          else toast('אחת הקבוצות נמחקה, אי אפשר להתחיל את המשחק')
        }}
      >
        {lines}
        <span className="flex items-center justify-center gap-1 bg-ball/15 py-0.5 text-[11px] font-bold text-ball">
          <Icon name="play" size={12} /> התחלה
        </span>
      </button>
    )
  return <div className={frame}>{lines}</div>
}

function Line({
  league,
  side,
  team: teams,
  score,
  won,
  live,
}: {
  league: League
  side: BracketSide
  team: ReadonlyMap<Id, Team>
  score: number | null
  won: boolean
  live: boolean
}) {
  const team = side.teamId ? teams.get(side.teamId) : undefined
  // Until the places are final, show who holds the place now, faded and marked "לפי הטבלה כרגע".
  const projected = !side.teamId && side.projected ? teams.get(side.projected) : undefined
  const empty = side.seed !== null && side.seed > knockoutSize(league)
  const placeholder = empty ? 'עולה ישירות' : side.seed !== null ? seedLabel(league, side.seed) : 'מנצחת המשחק הקודם'
  return (
    <span className={`flex min-h-9 items-center gap-2 px-2.5 ${won ? 'font-bold text-ink' : ''}`}>
      {team ? (
        <TeamDot color={team.color} />
      ) : projected ? (
        <TeamDot color={projected.color} className="opacity-50" />
      ) : (
        <span className="size-2.5 shrink-0 rounded-full border border-line" aria-hidden="true" />
      )}
      {projected ? (
        <span className="min-w-0 flex-1 truncate text-muted" title="לפי הטבלה כרגע, ייקבע בסוף השלב">
          {projected.name}
          <span className="sr-only"> (לפי הטבלה כרגע)</span>
        </span>
      ) : (
        <span className={`min-w-0 flex-1 truncate ${team ? '' : 'text-xs text-muted'}`}>{side.teamId ? (team?.name ?? 'קבוצה שנמחקה') : placeholder}</span>
      )}
      {side.seed !== null && (team || projected) && <span className="shrink-0 text-[10px] text-muted">{seedLabel(league, side.seed)}</span>}
      {score !== null && <span className={`shrink-0 font-black tabular-nums ${live ? 'text-led' : ''}`}>{score}</span>}
    </span>
  )
}
