import { ClockRulesFields, minutesLabel } from '../components/ClockRulesFields'
import { useEffect, useMemo, useState, type SyntheticEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Bracket } from '../components/Bracket'
import { ConfirmButton } from '../components/ConfirmButton'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamDot } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import {
  bracket,
  champion,
  competitionError,
  competitionPhase,
  GROUP_LETTERS,
  groupTables,
  knockoutStarted,
  leagueStarted,
  leagueTable,
  knockoutSize,
  type TableRow,
} from '../domain/league'
import { boxScore } from '../domain/stats'
import { PLAYOFF_SIZES, type Game, type Id, type League, type LeagueFixture, type PeriodCount, type PlayoffSize, type Team } from '../models'
import { usePermissions } from '../store/useAccount'
import { useData } from '../store/useData'
import * as leagues from '../store/leagueSync'
import type { ResultChangeDto } from '../services/leagueApi'
import { changeTime, describeResultChange } from '../utils/resultHistory'
import { ADVANCE_LABEL, describeCompetition, KIND_LABEL, PLAYOFF_LABEL } from '../utils/competitionLabels'
import { TeamPicker } from './LeaguesPage'

export function LeaguePage() {
  const { id } = useParams()
  const league = useData((s) => s.leagues.find((l) => l.id === id))
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const toast = useToast((s) => s.show)
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const perms = usePermissions()
  // Re-render when the team's leagues move to the server (the history lives there).
  const syncMode = leagues.useLeagueSync((s) => s.mode)
  const onServer = syncMode === 'server' && leagues.currentMode() === 'server'
  const gameMap = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams])

  if (!league)
    return (
      <Empty title="לא מצאנו את התחרות">
        <Link to="/leagues" className="btn btn-primary">
          לכל הליגות
        </Link>
      </Empty>
    )

  const winnerId = champion(league, games)
  const tree = bracket(league, games)
  const phase = competitionPhase(league, games)
  const qualifying = league.fixtures.filter((f) => f.stage !== 'ko')
  const rounds = [...new Set(qualifying.map((f) => f.round))].sort((a, b) => a - b)
  // While the table or groups are still being played the bracket is a preview, so it goes below them.
  const bracketFirst = phase === 'knockout' || phase === 'done' || league.kind === 'cup'

  const bracketSection = tree && (
    <section className="card p-4" aria-labelledby="lg-bracket">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="lg-bracket" className="text-lg font-bold">
          {league.kind === 'league' ? 'פלייאוף' : 'עץ הנוקאאוט'}
        </h2>
        {!bracketFirst && (
          <p className="text-xs text-muted">
            {league.kind === 'tournament'
              ? 'מוצג לפי טבלאות הבתים כרגע ומתעדכן אוטומטית. נקבע סופית בסוף שלב הבתים'
              : 'מוצג לפי הטבלה כרגע ומתעדכן אוטומטית. נקבע סופית בסוף העונה'}
          </p>
        )}
      </div>
      <Bracket league={league} rounds={tree} gameMap={gameMap} teamMap={teamMap} championId={winnerId} />
    </section>
  )

  return (
    <>
      <PageHeader
        title={league.name}
        subtitle={describeCompetition(league)}
        actions={
          perms.manageLeagues && (
            <>
              <button type="button" className="btn" onClick={() => setEditing(true)}>
                הגדרות
              </button>
              <ConfirmButton
                label="מחיקה"
                title={`למחוק את ה${KIND_LABEL[league.kind]}?`}
                body="הטבלאות ולוח המשחקים יימחקו. משחקים ששוחקו נשמרים בסטטיסטיקות של השחקנים."
                confirmLabel="מחיקה"
                className="btn btn-ghost text-bad"
                onConfirm={() => {
                  void leagues
                    .removeLeague(league.id)
                    .then(() => navigate('/leagues'))
                    .catch((e: unknown) => toast(e instanceof Error && e.message ? e.message : 'השמירה בשרת נכשלה. נסו שוב.'))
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
            <p className="text-sm text-muted">אלופת ה{KIND_LABEL[league.kind]}</p>
            <p className="text-2xl font-black">{teamMap.get(winnerId)?.name ?? 'קבוצה שנמחקה'}</p>
          </div>
        </section>
      )}

      <div className="grid gap-4">
        {bracketFirst && bracketSection}

        {league.kind !== 'cup' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div className="grid content-start gap-4">
              {league.kind === 'league' ? (
                <StandingsTable
                  title="טבלה"
                  rows={leagueTable(league, games)}
                  teamMap={teamMap}
                  highlight={knockoutSize(league)}
                  note={league.playoffSize > 0 ? 'המקומות המסומנים עולים לפלייאוף.' : undefined}
                />
              ) : (
                groupTables(league, games).map((rows, g) => (
                  <StandingsTable
                    key={g}
                    title={`בית ${GROUP_LETTERS[g] ?? g + 1}`}
                    rows={rows}
                    teamMap={teamMap}
                    highlight={league.advance}
                    note={g === league.groups.length - 1 ? 'המסומנות עולות לנוקאאוט.' : undefined}
                  />
                ))
              )}
            </div>

            <section className="card content-start p-4" aria-labelledby="lg-fixtures">
              <h2 id="lg-fixtures" className="mb-1 text-lg font-bold">
                {league.kind === 'tournament' ? 'משחקי הבתים' : 'לוח משחקים'}
              </h2>
              {rounds.map((r) => (
                <div key={r} className="mt-3">
                  <h3 className="mb-2 text-sm font-semibold text-muted">מחזור {r}</h3>
                  <FixtureList fixtures={qualifying.filter((f) => f.round === r)} league={league} gameMap={gameMap} teamMap={teamMap} />
                </div>
              ))}
            </section>
          </div>
        )}

        {!bracketFirst && bracketSection}

        {league.kind === 'league' && league.playoffSize === 0 && (
          <section className="card flex flex-wrap items-center justify-between gap-3 border-dashed p-4">
            <p className="text-muted">בליגה הזאת אין פלייאוף, אז אין עץ. אפשר להוסיף פלייאוף בכל שלב של העונה.</p>
            {perms.manageLeagues && (
              <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
                <Icon name="trophy" size={18} /> הוספת פלייאוף
              </button>
            )}
          </section>
        )}

        {perms.manageLeagues && onServer && (
          <ResultHistory key={league.id} leagueId={league.id} teamMap={teamMap} results={resultsKey(league, gameMap)} />
        )}
      </div>

      {editing && <EditTeams league={league} onClose={() => setEditing(false)} />}
    </>
  )
}

/** Which games have which result: the history is loaded again when this changes while it is open. */
function resultsKey(league: League, gameMap: Map<Id, Game>): string {
  return league.fixtures
    .map((f) => {
      const g = f.gameId ? gameMap.get(f.gameId) : undefined
      return `${f.id}:${f.gameId ?? ''}:${g?.status ?? ''}:${g?.endedAt ?? ''}`
    })
    .join('|')
}

/**
 * Who finished, corrected, reopened or deleted which game, newest first. Loaded each time it is opened, and again
 * while it is open whenever the league's games change (a finish sent from this phone, or one from another phone).
 */
function ResultHistory({ leagueId, teamMap, results }: { leagueId: Id; teamMap: Map<Id, Team>; results: string }) {
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<{ key: string; changes?: ResultChangeDto[]; error?: string } | null>(null)
  const name = (id: Id) => teamMap.get(id)?.name ?? 'קבוצה שנמחקה'
  const wanted = `${leagueId}|${results}|${attempt}`

  useEffect(() => {
    if (!open) return
    let current = true
    leagues
      .loadResultHistory(leagueId)
      .then((list) => current && setAnswer({ key: wanted, changes: list ?? [] }))
      .catch((e: unknown) => current && setAnswer({ key: wanted, error: e instanceof Error && e.message ? e.message : 'לא הצלחנו לטעון את ההיסטוריה. נסו שוב.' }))
    return () => {
      current = false
    }
  }, [open, leagueId, wanted])

  // The last list stays on screen while a newer one loads.
  const loading = open && answer?.key !== wanted
  const changes = answer?.changes ?? null
  const error = answer?.key === wanted ? (answer.error ?? null) : null

  const onToggle = (e: SyntheticEvent<HTMLDetailsElement>) => setOpen(e.currentTarget.open)
  const load = () => setAttempt((n) => n + 1)

  return (
    <details className="card p-4" onToggle={onToggle}>
      <summary className="flex min-h-11 cursor-pointer items-center text-lg font-bold">היסטוריית תוצאות</summary>
      <p className="mt-1 text-sm text-muted">כל סיום, תיקון, פתיחה מחדש ומחיקה של משחק, ומי עשה אותם. רק מנהלי ליגה רואים את זה.</p>
      <div className="mt-3" aria-live="polite">
        {loading && <p className="text-muted">טוען…</p>}
        {error && (
          <p className="text-bad">
            {error}{' '}
            <button type="button" className="btn btn-ghost" onClick={load}>
              ניסיון נוסף
            </button>
          </p>
        )}
        {changes && changes.length === 0 && <p className="text-muted">עוד לא נרשמו תוצאות.</p>}
        {changes && changes.length > 0 && (
          <ol className="grid gap-2">
            {changes.map((c) => (
              <li key={c.id} className="rounded-xl border border-line p-3">
                <p className="font-semibold">
                  {name(c.homeTeamId)} נגד {name(c.awayTeamId)}
                </p>
                <p>{describeResultChange(c)}</p>
                <p className="text-sm text-muted">
                  {c.byName ?? 'המערכת'} · <time dateTime={new Date(c.at).toISOString()}>{changeTime(c.at)}</time>
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  )
}

function StandingsTable({
  title,
  rows,
  teamMap,
  highlight,
  note,
}: {
  title: string
  rows: TableRow[]
  teamMap: Map<Id, Team>
  highlight: number
  note?: string | undefined
}) {
  return (
    <section className="card overflow-hidden p-0">
      <h2 className="px-4 pt-4 pb-2 text-lg font-bold">{title}</h2>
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
            {rows.map((r, i) => {
              const t = teamMap.get(r.teamId)
              const up = i < highlight
              const diff = r.pointsFor - r.pointsAgainst
              return (
                <tr key={r.teamId} className="border-b border-line/60 last:border-0">
                  <td className={`px-3 py-2.5 font-bold ${up ? 'text-ball' : 'text-muted'}`}>{i + 1}</td>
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
      {note && <p className="px-4 py-3 text-xs text-muted">{note} שוויון בניצחונות נשבר לפי מפגש ישיר, ואז הפרש נקודות.</p>}
    </section>
  )
}

function FixtureList({ fixtures, league, gameMap, teamMap }: { fixtures: LeagueFixture[]; league: League; gameMap: Map<Id, Game>; teamMap: Map<Id, Team> }) {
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
              {f.stage === 'group' && <span className="text-xs font-semibold text-ball">בית {GROUP_LETTERS[f.group ?? 0]}</span>}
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
                  const gameId = leagues.startFixture(league.id, f.id)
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
  const [busy, setBusy] = useState(false)
  const teamsLocked = leagueStarted(league)
  const shapeLocked = knockoutStarted(league)
  const [name, setName] = useState(league.name)
  const [ids, setIds] = useState<Id[]>(league.teamIds)
  const [playoff, setPlayoff] = useState<PlayoffSize>(league.playoffSize)
  const [advance, setAdvance] = useState<1 | 2>(league.advance)
  const shotDefault = useData((s) => s.settings.shotClockSec)
  const [minutes, setMinutes] = useState(league.gameMinutes)
  const [periods, setPeriods] = useState<PeriodCount>(league.periods ?? 1)
  const [shotClock, setShotClock] = useState(league.shotClockSec ?? shotDefault)
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    const cleanName = name.trim().slice(0, 60)
    if (!cleanName) return setError('צריך שם')
    const problem = competitionError({ kind: league.kind, teamCount: ids.length, playoffSize: playoff, groupCount: league.groups.length, advance })
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    void (async () => {
      if (!teamsLocked && ids.join() !== league.teamIds.join()) await leagues.setLeagueTeams(league.id, ids)
      await leagues.updateLeagueSettings(league.id, {
        name: cleanName,
        playoffSize: playoff,
        advance,
        gameMinutes: Math.min(60, Math.max(0, Math.round(minutes) || 0)),
        periods,
        shotClockSec: shotClock,
      })
    })()
      .then(onClose)
      .catch((e: unknown) => setError(e instanceof Error && e.message ? e.message : 'השמירה בשרת נכשלה. נסו שוב.'))
      .finally(() => setBusy(false))
  }
  return (
    <Modal
      open
      title="הגדרות"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            שמירה
          </button>
        </>
      }
    >
      <div className="grid gap-5">
        <div>
          <label className="label" htmlFor="ls-name">
            שם
          </label>
          <input id="ls-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ls-min">
            {minutesLabel(periods)}
          </label>
          <input id="ls-min" className="input" type="number" min={0} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </div>
        <ClockRulesFields idPrefix="ls" periods={periods} onPeriods={setPeriods} shotClock={shotClock} onShotClock={setShotClock} />
        <p className="-mt-3 text-xs text-muted">חל על המשחקים הבאים. משחק שכבר התחיל ממשיך עם ההגדרות שלו.</p>
        {league.kind === 'league' && (
          <fieldset disabled={shapeLocked}>
            <legend className="label">פלייאוף בסוף העונה</legend>
            <div className="flex flex-wrap gap-2">
              {PLAYOFF_SIZES.map((p) => (
                <button key={p} type="button" className="chip min-h-11" aria-pressed={playoff === p} onClick={() => setPlayoff(p)}>
                  {PLAYOFF_LABEL[p]}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">
              {shapeLocked ? 'הפלייאוף כבר התחיל, אי אפשר לשנות אותו.' : 'אפשר להוסיף או לשנות פלייאוף גם באמצע העונה, עד שמשחק הפלייאוף הראשון מתחיל.'}
            </p>
          </fieldset>
        )}
        {league.kind === 'tournament' && (
          <fieldset disabled={shapeLocked}>
            <legend className="label">עולות לנוקאאוט</legend>
            <div className="flex flex-wrap gap-2">
              {([1, 2] as const).map((n) => (
                <button key={n} type="button" className="chip min-h-11" aria-pressed={advance === n} onClick={() => setAdvance(n)}>
                  {ADVANCE_LABEL[n]}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {teamsLocked ? (
          <p className="text-sm text-muted">המשחק הראשון כבר התחיל, אז הקבוצות קבועות.</p>
        ) : (
          <div className="grid gap-2">
            <p className="text-sm text-muted">אפשר לשנות קבוצות עד שהמשחק הראשון מתחיל. לוח המשחקים (והבתים) נבנים מחדש. בגביע, סדר הבחירה הוא הדירוג.</p>
            <TeamPicker selected={ids} onChange={setIds} ranked={league.kind === 'cup'} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
