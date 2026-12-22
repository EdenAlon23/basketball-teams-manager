import { ClockRulesFields, minutesLabel } from '../components/ClockRulesFields'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamDot } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { competitionError, GROUP_COUNTS, GROUP_LETTERS, summarizeCompetition, type CompetitionSummary } from '../domain/league'
import { boxScore } from '../domain/stats'
import { FORMAT_DEFAULTS } from '../domain/rules'
import {
  COMPETITION_KINDS,
  GAME_FORMATS,
  PLAYOFF_SIZES,
  type CompetitionKind,
  type Game,
  type GameFormat,
  type Id,
  type League,
  type PlayoffSize,
  type ScoringSystem,
  type Team,
  type PeriodCount,
} from '../models'
import * as api from '../services/api'
import { parseAppData } from '../services/backup'
import { switchTeam, useAccount, usePermissions } from '../store/useAccount'
import { useData } from '../store/useData'
import { createLeague } from '../store/leagueSync'
import { ADVANCE_LABEL, KIND_HINT, KIND_LABEL, LEGS_LABEL, PLAYOFF_LABEL } from '../utils/competitionLabels'
import { friendlyError } from '../utils/accountValidation'
import { FORMAT_LABEL, SCORING_LABEL } from '../utils/labels'
import { TeamEditor } from './TeamsPage'

type Filter = 'all' | CompetitionKind

/**
 * Follow every league, tournament and cup in one place: games on court now, what is next, each competition's
 * stage, and the competitions of the person's other teams.
 */
export function LeaguesPage() {
  const leagues = useData((s) => s.leagues)
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const perms = usePermissions()
  const gameMap = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams])
  const summaries = useMemo(() => [...leagues].sort((a, b) => b.createdAt - a.createdAt).map((l) => summarizeCompetition(l, games)), [leagues, games])
  const kinds = new Set(summaries.map((s) => s.kind))
  const shown = summaries.filter((s) => filter === 'all' || s.kind === filter)
  const onCourt = useMemo(() => liveGames(leagues, gameMap), [leagues, gameMap])
  const upcoming = useMemo(() => nextGames(leagues, gameMap), [leagues, gameMap])

  return (
    <>
      <PageHeader
        title="ליגות וטורנירים"
        subtitle="כל התחרויות במקום אחד: מה משוחק עכשיו, מה הבא, ומי מובילה"
        actions={
          perms.manageLeagues && (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} /> תחרות חדשה
            </button>
          )
        }
      />

      {onCourt.length > 0 && (
        <section className="mb-5" aria-labelledby="hub-live">
          <h2 id="hub-live" className="mb-2 flex items-center gap-2 text-lg font-bold">
            <span className="size-2.5 animate-pulse rounded-full bg-led" aria-hidden="true" /> עכשיו במגרש
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {onCourt.map(({ league, game }) => (
              <li key={game.id}>
                <GameRow to={`/game/${game.id}`} caption={league.name} game={game} teamMap={teamMap} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {summaries.length === 0 ? (
        <Empty title="עוד אין ליגות או טורנירים">
          <p className="text-muted">פותחים ליגה, טורניר עם בתים או גביע, בוחרים קבוצות, ולוח המשחקים והעץ נבנים לבד.</p>
        </Empty>
      ) : (
        <>
          {kinds.size > 1 && (
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="סינון">
              {(['all', ...COMPETITION_KINDS.filter((k) => kinds.has(k))] as const).map((k) => (
                <button key={k} type="button" className="chip min-h-11" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                  {k === 'all' ? 'הכל' : KIND_LABEL[k]}
                </button>
              ))}
            </div>
          )}
          <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((s) => (
              <li key={s.id}>
                <CompetitionCard summary={s} to={`/leagues/${s.id}`} championName={s.championId ? teamMap.get(s.championId)?.name : undefined} />
              </li>
            ))}
          </ul>
        </>
      )}

      {upcoming.length > 0 && (
        <section className="mt-6" aria-labelledby="hub-next">
          <h2 id="hub-next" className="mb-2 text-lg font-bold">
            המשחקים הבאים
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {upcoming.map(({ league, homeTeamId, awayTeamId, label, key }) => (
              <li key={key}>
                <Link to={`/leagues/${league.id}`} className="card flex items-center gap-3 p-3 transition hover:border-ball">
                  <div className="grid min-w-0 flex-1 gap-1 text-sm">
                    <span className="text-xs text-muted">
                      {league.name} · {label}
                    </span>
                    <TeamName team={teamMap.get(homeTeamId)} />
                    <TeamName team={teamMap.get(awayTeamId)} />
                  </div>
                  <Icon name="play" size={18} className="shrink-0 text-ball" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <OtherTeamsCompetitions />

      {creating && <LeagueForm onClose={() => setCreating(false)} />}
    </>
  )
}

function CompetitionCard({
  summary: s,
  to,
  championName,
  onOpen,
}: {
  summary: CompetitionSummary
  to?: string
  championName?: string | undefined
  onOpen?: () => void
}) {
  const body = (
    <>
      <div className="mb-2 flex items-start justify-between gap-2">
        <h3 className="text-lg font-bold">{s.name}</h3>
        <span className="chip shrink-0">{KIND_LABEL[s.kind]}</span>
      </div>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span className={s.phase === 'knockout' ? 'font-semibold text-ball' : ''}>{s.stageLabel}</span>
        <span aria-hidden="true">·</span>
        <span>
          {s.played}/{s.scheduled} משחקים
        </span>
        {s.live > 0 && <span className="font-semibold text-led">· {s.live} עכשיו</span>}
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-panel-2" aria-hidden="true">
        <div className="h-full rounded-full bg-ball" style={{ inlineSize: `${s.scheduled ? (s.played / s.scheduled) * 100 : 0}%` }} />
      </div>
      {s.championId && (
        <p className="mt-3 flex items-center gap-2 font-bold text-ball">
          <Icon name="trophy" size={18} /> אלופה: {championName ?? 'קבוצה שנמחקה'}
        </p>
      )}
    </>
  )
  const cls = 'card block w-full p-4 text-start transition hover:border-ball'
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" className={cls} onClick={onOpen}>
      {body}
    </button>
  )
}

function TeamName({ team }: { team: Team | undefined }) {
  return (
    <span className="flex min-w-0 items-center gap-2 font-semibold">
      {team && <TeamDot color={team.color} />}
      <span className="truncate">{team?.name ?? 'קבוצה שנמחקה'}</span>
    </span>
  )
}

function GameRow({ to, caption, game, teamMap }: { to: string; caption: string; game: Game; teamMap: Map<Id, Team> }) {
  const { score } = boxScore(game)
  return (
    <Link to={to} className="card flex items-center gap-3 border-led/60 p-3 transition hover:border-ball">
      <div className="grid min-w-0 flex-1 gap-1 text-sm">
        <span className="text-xs text-muted">{caption}</span>
        {(['home', 'away'] as const).map((side) => (
          <span key={side} className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <TeamName team={teamMap.get(game[side].teamId ?? '') ?? { ...fallbackTeam, name: game[side].name, color: game[side].color }} />
            </span>
            <span className="font-black text-led tabular-nums">{score[side]}</span>
          </span>
        ))}
      </div>
    </Link>
  )
}

const fallbackTeam: Team = { id: '', name: '', color: 'orange', playerIds: [], saved: false, createdAt: 0 }

/** Competition games that were started and are not finished, across all competitions. */
function liveGames(leagues: readonly League[], games: ReadonlyMap<Id, Game>): { league: League; game: Game }[] {
  return leagues.flatMap((league) =>
    league.fixtures.flatMap((f) => {
      const game = f.gameId ? games.get(f.gameId) : undefined
      return game && game.status !== 'final' ? [{ league, game }] : []
    }),
  )
}

/** The next unstarted games: up to two per competition, earliest round first. */
function nextGames(leagues: readonly League[], games: ReadonlyMap<Id, Game>) {
  const stageOrder = { regular: 0, group: 0, ko: 1 } as const
  return leagues
    .flatMap((league) =>
      league.fixtures
        .filter((f) => f.gameId === null || !games.has(f.gameId))
        .sort((a, b) => stageOrder[a.stage] - stageOrder[b.stage] || a.round - b.round)
        .slice(0, 2)
        .map((f) => ({
          key: f.id,
          league,
          homeTeamId: f.homeTeamId,
          awayTeamId: f.awayTeamId,
          label: f.stage === 'ko' ? 'נוקאאוט' : f.stage === 'group' ? `בית ${GROUP_LETTERS[f.group ?? 0]} · מחזור ${f.round}` : `מחזור ${f.round}`,
        })),
    )
    .slice(0, 6)
}

interface OtherTeam {
  teamId: string
  teamName: string
  summaries: (CompetitionSummary & { championName: string | undefined })[]
}

/** The competitions of the person's other teams, read-only here; opening one switches to that team. */
function OtherTeamsCompetitions() {
  const user = useAccount((s) => s.user)
  const myTeams = useAccount((s) => s.teams)
  const activeTeamId = useAccount((s) => s.activeTeamId)
  const navigate = useNavigate()
  const toast = useToast((s) => s.show)
  const others = useMemo(() => (user ? myTeams.filter((t) => t.id !== activeTeamId) : []), [user, myTeams, activeTeamId])
  const [loaded, setLoaded] = useState<OtherTeam[] | null>(null)

  useEffect(() => {
    if (others.length === 0) return
    let cancelled = false
    void Promise.allSettled(
      others.map(async (t): Promise<OtherTeam> => {
        const ws = await api.getWorkspace(t.id)
        const parsed = ws.data ? parseAppData(ws.data) : null
        const data = parsed?.ok ? parsed.data : null
        const names = new Map((data?.teams ?? []).map((x) => [x.id, x.name]))
        const summaries = (data?.leagues ?? [])
          .map((l) => summarizeCompetition(l, data?.games ?? []))
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((s) => ({ ...s, championName: s.championId ? names.get(s.championId) : undefined }))
        return { teamId: t.id, teamName: t.name, summaries }
      }),
    ).then((results) => {
      if (!cancelled) setLoaded(results.flatMap((r) => (r.status === 'fulfilled' && r.value.summaries.length ? [r.value] : [])))
    })
    return () => {
      cancelled = true
    }
  }, [others])

  if (others.length === 0 || !loaded || loaded.length === 0) return null
  return (
    <section className="mt-8" aria-labelledby="hub-others">
      <h2 id="hub-others" className="mb-1 text-lg font-bold">
        מהקבוצות האחרות שלי
      </h2>
      <p className="mb-3 text-sm text-muted">פתיחה של תחרות עוברת לקבוצה שלה.</p>
      {loaded.map((team) => (
        <div key={team.teamId} className="mb-4">
          <h3 className="mb-2 text-sm font-semibold text-muted">{team.teamName}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {team.summaries.map((s) => (
              <li key={s.id}>
                <CompetitionCard
                  summary={s}
                  championName={s.championName}
                  onOpen={() => {
                    switchTeam(team.teamId)
                      .then(() => navigate(`/leagues/${s.id}`))
                      .catch((e: unknown) => toast(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'לא הצלחנו לעבור קבוצה'))
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** Team chips plus "new team" in place, so a league can be set up without leaving the form. */
export function TeamPicker({ selected, onChange, ranked = false }: { selected: Id[]; onChange: (ids: Id[]) => void; ranked?: boolean }) {
  const allTeams = useData((s) => s.teams)
  const upsertTeam = useData((s) => s.upsertTeam)
  const saved = useMemo(() => allTeams.filter((t) => t.saved), [allTeams])
  const [adding, setAdding] = useState(false)
  return (
    <fieldset>
      <legend className="label">קבוצות משתתפות ({selected.length})</legend>
      {ranked && <p className="mb-2 text-xs text-muted">סדר הבחירה הוא הדירוג: הראשונה שבוחרים היא דירוג 1, והחזקות עולות ישירות כשחסרות קבוצות.</p>}
      <ul className="flex flex-wrap gap-2">
        {saved.map((t) => {
          const on = selected.includes(t.id)
          return (
            <li key={t.id}>
              <button
                type="button"
                className="chip min-h-11"
                aria-pressed={on}
                onClick={() => onChange(on ? selected.filter((x) => x !== t.id) : [...selected, t.id])}
              >
                {ranked && on ? <span className="font-black text-ball">{selected.indexOf(t.id) + 1}</span> : <TeamDot color={t.color} />} {t.name}
              </button>
            </li>
          )
        })}
        <li>
          <button type="button" className="chip min-h-11 border-dashed" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> קבוצה חדשה
          </button>
        </li>
      </ul>
      {saved.length < 2 && <p className="mt-2 text-sm text-muted">צריך לפחות שתי קבוצות קבועות. אפשר ליצור אותן כאן.</p>}
      {adding && (
        <TeamEditor
          team={null}
          onClose={() => setAdding(false)}
          onSave={(name, color, ids) => {
            const id = upsertTeam({ name, color, playerIds: ids, saved: true })
            onChange([...selected, id])
            setAdding(false)
          }}
        />
      )}
    </fieldset>
  )
}

function LeagueForm({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const defaultFormat = useData((s) => s.settings.defaultFormat)
  const shotClockDefault = useData((s) => s.settings.shotClockSec)
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [teamIds, setTeamIds] = useState<Id[]>([])
  const [format, setFormat] = useState<GameFormat>(defaultFormat)
  const [minutes, setMinutes] = useState(FORMAT_DEFAULTS[defaultFormat].minutes)
  const [target, setTarget] = useState(String(FORMAT_DEFAULTS[defaultFormat].target ?? ''))
  const [scoring, setScoring] = useState<ScoringSystem>(FORMAT_DEFAULTS[defaultFormat].scoring)
  const [legs, setLegs] = useState<1 | 2>(1)
  const [periods, setPeriods] = useState<PeriodCount>(1)
  const [shotClock, setShotClock] = useState(shotClockDefault)
  const [playoff, setPlayoff] = useState<PlayoffSize>(0)
  const [kind, setKind] = useState<CompetitionKind>('league')
  const [groupCount, setGroupCount] = useState(2)
  const [advance, setAdvance] = useState<1 | 2>(2)
  const [error, setError] = useState<string | null>(null)

  const pickFormat = (f: GameFormat) => {
    setFormat(f)
    setMinutes(FORMAT_DEFAULTS[f].minutes)
    setTarget(String(FORMAT_DEFAULTS[f].target ?? ''))
    setScoring(FORMAT_DEFAULTS[f].scoring)
  }

  const save = () => {
    const cleanName = name.trim().slice(0, 60)
    if (!cleanName) return setError('צריך שם')
    const problem = competitionError({ kind, teamCount: teamIds.length, playoffSize: playoff, groupCount, advance })
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    createLeague({
      name: cleanName,
      teamIds,
      format,
      scoring,
      gameMinutes: Math.min(60, Math.max(0, minutes || 0)),
      periods,
      shotClockSec: shotClock,
      targetScore: target ? Number(target) : null,
      legs,
      playoffSize: kind === 'league' ? playoff : 0,
      kind,
      groupCount,
      advance,
    })
      .then((id) => {
        onClose()
        navigate(`/leagues/${id}`)
      })
      .catch((e: unknown) => setError(e instanceof Error && e.message ? e.message : 'השמירה בשרת נכשלה. נסו שוב.'))
      .finally(() => setBusy(false))
  }

  return (
    <Modal
      open
      title={`${KIND_LABEL[kind]} חדש${kind === 'league' ? 'ה' : ''}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            יצירה
          </button>
        </>
      }
    >
      <div className="grid gap-5">
        <fieldset>
          <legend className="label">מה פותחים</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {COMPETITION_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                className="chip min-h-11 flex-col items-start gap-0.5 py-2 text-start"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
              >
                <span className="font-bold">{KIND_LABEL[k]}</span>
                <span className="text-xs font-normal text-muted">{KIND_HINT[k]}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="label" htmlFor="lg-name">
            שם
          </label>
          <input
            id="lg-name"
            className="input"
            value={name}
            maxLength={60}
            placeholder={kind === 'league' ? 'ליגת החורף' : kind === 'tournament' ? 'טורניר הקיץ' : 'גביע השכונה'}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <TeamPicker selected={teamIds} onChange={setTeamIds} ranked={kind === 'cup'} />
        {kind === 'tournament' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset>
              <legend className="label">מספר בתים</legend>
              <div className="flex flex-wrap gap-2">
                {GROUP_COUNTS.map((n) => (
                  <button key={n} type="button" className="chip min-h-11" aria-pressed={groupCount === n} onClick={() => setGroupCount(n)}>
                    {n} בתים
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">עולות לנוקאאוט</legend>
              <div className="flex flex-wrap gap-2">
                {([1, 2] as const).map((n) => (
                  <button key={n} type="button" className="chip min-h-11" aria-pressed={advance === n} onClick={() => setAdvance(n)}>
                    {ADVANCE_LABEL[n]}
                  </button>
                ))}
              </div>
            </fieldset>
            <p className="text-xs text-muted sm:col-span-2">
              הקבוצות מתחלקות לבתים לפי סדר הבחירה, בשיטת נחש, כך שהחזקות מתפזרות. בנוקאאוט מנצחת בית פוגשת סגנית מבית אחר.
            </p>
          </div>
        )}
        <fieldset>
          <legend className="label">סוג משחק</legend>
          <div className="flex flex-wrap gap-2">
            {GAME_FORMATS.map((f) => (
              <button key={f} type="button" className="chip min-h-11" aria-pressed={format === f} onClick={() => pickFormat(f)}>
                {FORMAT_LABEL[f]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="lg-min">
              {minutesLabel(periods)}
            </label>
            <input id="lg-min" className="input" type="number" min={0} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
          </div>
          <div>
            <label className="label" htmlFor="lg-target">
              משחקים עד (נקודות)
            </label>
            <input
              id="lg-target"
              className="input"
              inputMode="numeric"
              placeholder="בלי יעד"
              value={target}
              onChange={(e) => setTarget(e.target.value.replace(/\D/g, '').slice(0, 3))}
            />
          </div>
        </div>
        <fieldset>
          <legend className="label">ספירת נקודות</legend>
          <div className="flex flex-wrap gap-2">
            {(['classic', 'street'] as const).map((s) => (
              <button key={s} type="button" className="chip min-h-11" aria-pressed={scoring === s} onClick={() => setScoring(s)}>
                {SCORING_LABEL[s]}
              </button>
            ))}
          </div>
        </fieldset>
        <ClockRulesFields idPrefix="lg" periods={periods} onPeriods={setPeriods} shotClock={shotClock} onShotClock={setShotClock} />
        {kind !== 'cup' && (
          <fieldset>
            <legend className="label">{kind === 'tournament' ? 'בכל בית' : 'מחזורים'}</legend>
            <div className="flex flex-wrap gap-2">
              {([1, 2] as const).map((n) => (
                <button key={n} type="button" className="chip min-h-11" aria-pressed={legs === n} onClick={() => setLegs(n)}>
                  {LEGS_LABEL[n]}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {kind === 'league' && (
          <fieldset>
            <legend className="label">פלייאוף בסוף העונה</legend>
            <div className="flex flex-wrap gap-2">
              {PLAYOFF_SIZES.map((p) => (
                <button key={p} type="button" className="chip min-h-11" aria-pressed={playoff === p} onClick={() => setPlayoff(p)}>
                  {PLAYOFF_LABEL[p]}
                </button>
              ))}
            </div>
          </fieldset>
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
