import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { initialLineup, lineupError, playersPerSide } from '../domain/lineup'
import type { Game, Id, Side } from '../models'
import { usePlayerMap } from '../store/selectors'
import { useData } from '../store/useData'
import { TEAM_TEXT } from '../utils/labels'
import { Avatar } from './Avatar'
import { TeamDot } from './TeamBadge'

type Role = 'out' | 'bench' | 'start'

const ROLE_LABEL: Record<Role, string> = { out: 'לא משחק', bench: 'ספסל', start: 'פותח' }

/**
 * Before tip-off: who plays for each side (a player can be on one side only) and who starts.
 * Candidates are the team's saved roster plus whoever the game already lists; "everyone" adds the rest of the club.
 */
export function LineupSetup({ game, backTo }: { game: Game; backTo: string }) {
  const setLineup = useData((s) => s.setLineup)
  const teams = useData((s) => s.teams)
  const allPlayers = useData((s) => s.players)
  const map = usePlayerMap()
  const perSide = playersPerSide(game.format)
  const start = useMemo(() => initialLineup(game), [game])
  const [roles, setRoles] = useState<Record<Side, Record<Id, Role>>>(() => {
    const of = (side: Side) => Object.fromEntries(start[side].map((id) => [id, start.starters.includes(id) ? 'start' : 'bench'] as const))
    return { home: of('home'), away: of('away') }
  })
  const [everyone, setEveryone] = useState<Record<Side, boolean>>({ home: false, away: false })
  const [error, setError] = useState<string | null>(null)

  const candidates = (side: Side): Id[] => {
    const team = teams.find((t) => t.id === game[side].teamId)
    const listed = [...new Set([...(team?.playerIds ?? []), ...game[side].playerIds, ...Object.keys(roles[side])])]
    if (!everyone[side]) return listed
    return [...listed, ...allPlayers.map((p) => p.id).filter((id) => !listed.includes(id))]
  }
  const other = (side: Side): Side => (side === 'home' ? 'away' : 'home')
  const roleOf = (side: Side, id: Id): Role => roles[side][id] ?? 'out'
  const count = (side: Side, role: Role) => Object.values(roles[side]).filter((r) => r === role).length

  const setRole = (side: Side, id: Id, role: Role) => {
    setError(null)
    setRoles((r) => {
      const next = { ...r[side] }
      if (role === 'out') delete next[id]
      else next[id] = role
      return { ...r, [side]: next }
    })
  }

  const confirm = () => {
    const pick = (side: Side, role?: Role) =>
      Object.entries(roles[side])
        .filter(([, r]) => (role ? r === role : true))
        .map(([id]) => id)
    const draft = { home: pick('home'), away: pick('away'), starters: [...pick('home', 'start'), ...pick('away', 'start')] }
    const problem = lineupError(draft, perSide)
    if (problem) return setError(problem)
    setLineup(game.id, draft)
  }

  return (
    <div className="court-glow min-h-dvh pb-40">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 pt-3">
        <Link to={backTo} className="btn btn-ghost px-3">
          → חזרה
        </Link>
      </div>
      <div className="mx-auto mt-2 max-w-5xl px-3">
        <h1 className="text-2xl font-black">הרכבים</h1>
        <p className="mb-4 text-muted">מסמנים מי משחק בכל קבוצה ומי פותח ({perSide} במגרש). שחקן יכול להיות רק בקבוצה אחת. אפשר להחליף שחקנים במהלך המשחק.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {(['home', 'away'] as const).map((side) => (
            <section key={side} className="card p-3" aria-labelledby={`lu-${side}`}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`lu-${side}`} className={`flex items-center gap-2 text-lg font-bold ${TEAM_TEXT[game[side].color]}`}>
                  <TeamDot color={game[side].color} /> {game[side].name}
                </h2>
                <span className={`text-sm tabular-nums ${count(side, 'start') > perSide ? 'font-bold text-bad' : 'text-muted'}`}>
                  פותחים {count(side, 'start')}/{perSide} · בסגל {count(side, 'start') + count(side, 'bench')}
                </span>
              </div>
              <ul className="grid gap-2">
                {candidates(side).map((id) => {
                  const taken = roleOf(other(side), id) !== 'out'
                  const role = roleOf(side, id)
                  const name = map.get(id)?.name ?? 'שחקן לשעבר'
                  return (
                    <li key={id} className={`flex items-center gap-2 rounded-xl bg-panel-2 p-2 ${taken ? 'opacity-60' : ''}`}>
                      <Avatar playerId={id} name={name} color={game[side].color} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
                      {taken ? (
                        <button
                          type="button"
                          className="min-h-10 rounded-full border border-line px-2.5 text-xs font-semibold text-muted"
                          onClick={() => {
                            setRole(other(side), id, 'out')
                            setRole(side, id, 'bench')
                          }}
                        >
                          בקבוצה השנייה · להעביר לכאן
                        </button>
                      ) : (
                        <div className="flex shrink-0 gap-1" role="group" aria-label={name}>
                          {(['out', 'bench', 'start'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              aria-pressed={role === r}
                              className={`min-h-10 rounded-full border px-2.5 text-xs font-semibold transition ${role === r ? (r === 'start' ? 'border-ball bg-ball text-ball-ink' : 'border-ink/40 bg-panel text-ink') : 'border-line text-muted'}`}
                              onClick={() => setRole(side, id, r)}
                            >
                              {ROLE_LABEL[r]}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
              {!everyone[side] && (
                <button type="button" className="btn btn-ghost mt-2 w-full text-sm" onClick={() => setEveryone((e) => ({ ...e, [side]: true }))}>
                  + שחקן שלא ברשימה
                </button>
              )}
            </section>
          ))}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md">
        <div className="mx-auto grid max-w-md gap-2">
          {error && (
            <p role="alert" className="text-center text-sm font-semibold text-bad">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-primary min-h-12 text-lg" onClick={confirm}>
            אישור ההרכבים
          </button>
        </div>
      </div>
    </div>
  )
}
