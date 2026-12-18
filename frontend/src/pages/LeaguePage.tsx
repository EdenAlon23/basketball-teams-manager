import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ConfirmButton } from '../components/ConfirmButton'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamDot } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { champion, leagueStarted, leagueTable, nextPlayoffFixtures, regularDone } from '../domain/league'
import { boxScore } from '../domain/stats'
import type { Game, Id, League, LeagueFixture, Team } from '../models'
import { usePermissions } from '../store/useAccount'
import { useData } from '../store/useData'
import { FORMAT_LABEL } from '../utils/labels'
import { LEGS_LABEL, PLAYOFF_LABEL, playoffError, TeamPicker } from './LeaguesPage'

const STAGE_LABEL = { semi: 'חצי גמר', final: 'גמר' } as const

export function LeaguePage() {
  const { id } = useParams()
  const league = useData((s) => s.leagues.find((l) => l.id === id))
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const { addPlayoffFixtures, removeLeague } = useData()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const perms = usePermissions()
  const gameMap = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams])

  if (!league)
    return (
      <Empty title="הליגה לא נמצאה">
        <Link to="/leagues" className="btn btn-primary">
          לכל הליגות
        </Link>
      </Empty>
    )

  const table = leagueTable(league, games)
  const winnerId = champion(league, games)
  const nextPlayoff = nextPlayoffFixtures(league, games)
  const regular = league.fixtures.filter((f) => f.stage === 'regular')
  const playoff = league.fixtures.filter((f) => f.stage !== 'regular')
  const rounds = [...new Set(regular.map((f) => f.round))].sort((a, b) => a - b)
  const done = regularDone(league, games)
  const started = leagueStarted(league)

  return (
    <>
      <PageHeader
        title={league.name}
        subtitle={`${FORMAT_LABEL[league.format]} · ${league.teamIds.length} קבוצות · ${LEGS_LABEL[league.legs]} · ${PLAYOFF_LABEL[league.playoffSize]}`}
        actions={
          perms.manageLeagues && (
            <>
              {!started && (
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  עריכת קבוצות
                </button>
              )}
              <ConfirmButton
                label="מחיקה"
                title="למחוק את הליגה?"
                body="הטבלה ולוח המשחקים יימחקו. משחקים ששוחקו נשמרים בסטטיסטיקות של השחקנים."
                confirmLabel="מחיקה"
                className="btn btn-ghost text-bad"
                onConfirm={() => {
                  removeLeague(league.id)
                  navigate('/leagues')
                }}
              />
            </>
          )
        }
      />

      {winnerId && (
        <section className="card mb-4 flex items-center gap-4 border-ball bg-ball/10 p-5" aria-live="polite">
          <Icon name="trophy" size={36} className="shrink-0 text-ball" />
          <div>
            <p className="text-sm text-muted">אלופת הליגה</p>
            <p className="text-2xl font-black">{teamMap.get(winnerId)?.name ?? 'קבוצה שנמחקה'}</p>
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="card overflow-hidden p-0" aria-labelledby="lg-table">
          <h2 id="lg-table" className="px-4 pt-4 pb-2 text-lg font-bold">
            טבלה
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-muted">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 text-start font-medium">#</th>
                  <th className="px-2 py-2 text-start font-medium">קבוצה</th>
                  <th className="px-2 py-2 font-medium" title="משחקים">
                    מש׳
                  </th>
                  <th className="px-2 py-2 font-medium" title="ניצחונות">
                    נצ׳
                  </th>
                  <th className="px-2 py-2 font-medium" title="הפסדים">
                    הפ׳
                  </th>
                  <th className="px-3 py-2 font-medium" title="הפרש נקודות">
                    +/-
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.map((r, i) => {
                  const t = teamMap.get(r.teamId)
                  const inPlayoff = league.playoffSize > 0 && i < league.playoffSize
                  const diff = r.pointsFor - r.pointsAgainst
                  return (
                    <tr key={r.teamId} className="border-b border-line/60 last:border-0">
                      <td className={`px-3 py-2.5 font-bold ${inPlayoff ? 'text-ball' : 'text-muted'}`}>{i + 1}</td>
                      <td className="px-2 py-2.5">
                        <span className="flex items-center gap-2 font-semibold">
                          {t && <TeamDot color={t.color} />}
                          <span className="truncate">{t?.name ?? 'קבוצה שנמחקה'}</span>
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-center">{r.played}</td>
                      <td className="px-2 py-2.5 text-center font-bold">{r.wins}</td>
                      <td className="px-2 py-2.5 text-center">{r.losses}</td>
                      <td className={`px-3 py-2.5 text-center ${diff > 0 ? 'text-good' : diff < 0 ? 'text-bad' : ''}`}>{diff > 0 ? `+${diff}` : diff}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {league.playoffSize > 0 && (
            <p className="px-4 py-3 text-xs text-muted">המקומות המסומנים עולים לפלייאוף. שוויון בניצחונות נשבר לפי מפגש ישיר, ואז הפרש נקודות.</p>
          )}
        </section>

        <div className="grid content-start gap-4">
          {league.playoffSize > 0 && (
            <section className="card p-4" aria-labelledby="lg-playoff">
              <h2 id="lg-playoff" className="mb-3 text-lg font-bold">
                פלייאוף
              </h2>
              {playoff.length > 0 && <FixtureList fixtures={playoff} league={league} gameMap={gameMap} teamMap={teamMap} />}
              {nextPlayoff.length > 0 && perms.manageLeagues ? (
                <button type="button" className="btn btn-primary mt-3 w-full sm:w-auto" onClick={() => addPlayoffFixtures(league.id)}>
                  <Icon name="trophy" size={18} /> {nextPlayoff[0]?.stage === 'final' ? 'קביעת הגמר' : 'קביעת חצאי הגמר'}
                </button>
              ) : (
                playoff.length === 0 && <p className="text-sm text-muted">{done ? 'מחכים לתוצאות.' : 'הפלייאוף נקבע לפי הטבלה בסוף העונה הסדירה.'}</p>
              )}
            </section>
          )}

          <section className="card p-4" aria-labelledby="lg-fixtures">
            <h2 id="lg-fixtures" className="mb-1 text-lg font-bold">
              לוח משחקים
            </h2>
            {rounds.map((r) => (
              <div key={r} className="mt-3">
                <h3 className="mb-2 text-sm font-semibold text-muted">מחזור {r}</h3>
                <FixtureList fixtures={regular.filter((f) => f.round === r)} league={league} gameMap={gameMap} teamMap={teamMap} />
              </div>
            ))}
          </section>
        </div>
      </div>

      {editing && <EditTeams league={league} onClose={() => setEditing(false)} />}
    </>
  )
}

function FixtureList({ fixtures, league, gameMap, teamMap }: { fixtures: LeagueFixture[]; league: League; gameMap: Map<Id, Game>; teamMap: Map<Id, Team> }) {
  const startFixture = useData((s) => s.startFixture)
  const navigate = useNavigate()
  const toast = useToast((s) => s.show)
  return (
    <ul className="grid gap-2">
      {fixtures.map((f) => {
        const home = teamMap.get(f.homeTeamId)
        const away = teamMap.get(f.awayTeamId)
        const game = f.gameId ? gameMap.get(f.gameId) : undefined
        const score = game ? boxScore(game).score : null
        // The game keeps its own sides; show the score in the fixture's home/away order.
        const [hs, as] = score && game ? (game.home.teamId === f.homeTeamId ? [score.home, score.away] : [score.away, score.home]) : [null, null]
        const final = game?.status === 'final'
        return (
          <li key={f.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
            {/* Scoreboard style: one line per team, so long names fit on a narrow phone. */}
            <div className="grid min-w-0 flex-1 gap-1">
              {f.stage !== 'regular' && <span className="text-xs font-semibold text-ball">{STAGE_LABEL[f.stage]}</span>}
              <TeamLine team={home} score={hs} won={final && hs !== null && as !== null && hs > as} live={!!game && !final} />
              <TeamLine team={away} score={as} won={final && hs !== null && as !== null && as > hs} live={!!game && !final} />
            </div>
            {game ? (
              <Link to={`/game/${game.id}`} className={`btn min-h-11 ${final ? 'btn-ghost' : 'btn-primary'}`}>
                {final ? 'סיכום' : 'להמשך'}
              </Link>
            ) : (
              <button
                type="button"
                className="btn min-h-11"
                disabled={!home || !away}
                onClick={() => {
                  const gameId = startFixture(league.id, f.id)
                  if (gameId) navigate(`/game/${gameId}`)
                  else toast('אחת הקבוצות נמחקה, אי אפשר להתחיל את המשחק')
                }}
              >
                <Icon name="play" size={16} /> התחלה
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function TeamLine({ team, score, won, live }: { team: Team | undefined; score: number | null; won: boolean; live: boolean }) {
  return (
    <span className={`flex min-w-0 items-center gap-2 ${won ? 'font-bold text-ink' : ''}`}>
      {team && <TeamDot color={team.color} />}
      <span className="min-w-0 flex-1 truncate">{team?.name ?? 'קבוצה שנמחקה'}</span>
      {score !== null && <span className={`shrink-0 font-black tabular-nums ${live ? 'text-led' : ''}`}>{score}</span>}
    </span>
  )
}

function EditTeams({ league, onClose }: { league: League; onClose: () => void }) {
  const setLeagueTeams = useData((s) => s.setLeagueTeams)
  const [ids, setIds] = useState<Id[]>(league.teamIds)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal
      open
      title="קבוצות בליגה"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const problem = playoffError(ids.length, league.playoffSize)
              if (problem) return setError(problem)
              setLeagueTeams(league.id, ids)
              onClose()
            }}
          >
            שמירה
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-muted">אפשר לשנות קבוצות עד שהמשחק הראשון מתחיל. לוח המשחקים נבנה מחדש.</p>
        <TeamPicker selected={ids} onChange={setIds} />
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
