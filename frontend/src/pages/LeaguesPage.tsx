import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamDot } from '../components/TeamBadge'
import { champion, fixtureGame } from '../domain/league'
import { FORMAT_DEFAULTS } from '../domain/rules'
import { GAME_FORMATS, PLAYOFF_SIZES, type GameFormat, type Id, type PlayoffSize, type ScoringSystem } from '../models'
import { usePermissions } from '../store/useAccount'
import { useData } from '../store/useData'
import { FORMAT_LABEL, SCORING_LABEL } from '../utils/labels'
import { TeamEditor } from './TeamsPage'

export const PLAYOFF_LABEL: Record<PlayoffSize, string> = { 0: 'בלי פלייאוף', 2: 'גמר בין שתי הראשונות', 4: 'חצי גמר וגמר' }
export const LEGS_LABEL: Record<1 | 2, string> = { 1: 'כל זוג פעם אחת', 2: 'בית וחוץ (פעמיים)' }

/** All leagues of the team, newest first, with progress and the champion once decided. */
export function LeaguesPage() {
  const leagues = useData((s) => s.leagues)
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const [creating, setCreating] = useState(false)
  const perms = usePermissions()
  const gameMap = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams])
  const sorted = useMemo(() => [...leagues].sort((a, b) => b.createdAt - a.createdAt), [leagues])

  return (
    <>
      <PageHeader
        title="ליגות"
        subtitle="בוחרים קבוצות, מקבלים לוח משחקים, טבלה ופלייאוף"
        actions={
          perms.manageLeagues && (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} /> ליגה חדשה
            </button>
          )
        }
      />
      {sorted.length === 0 ? (
        <Empty title="עוד אין ליגות">
          <p className="text-muted">פותחים ליגה, בוחרים את הקבוצות הקבועות שמשתתפות בה, ולוח המשחקים נבנה לבד.</p>
        </Empty>
      ) : (
        <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((l) => {
            const played = l.fixtures.filter((f) => fixtureGame(f, gameMap)).length
            const winnerId = champion(l, games)
            const winner = winnerId ? teamMap.get(winnerId) : undefined
            return (
              <li key={l.id}>
                <Link to={`/leagues/${l.id}`} className="card block p-4 transition hover:border-ball">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <h2 className="text-lg font-bold">{l.name}</h2>
                    <span className="chip shrink-0">{FORMAT_LABEL[l.format]}</span>
                  </div>
                  <p className="text-sm text-muted">
                    {l.teamIds.length} קבוצות · {played}/{l.fixtures.length} משחקים שוחקו
                  </p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-panel-2" aria-hidden="true">
                    <div className="h-full rounded-full bg-ball" style={{ inlineSize: `${l.fixtures.length ? (played / l.fixtures.length) * 100 : 0}%` }} />
                  </div>
                  {winner && (
                    <p className="mt-3 flex items-center gap-2 font-bold text-ball">
                      <Icon name="trophy" size={18} /> אלופה: {winner.name}
                    </p>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {creating && <LeagueForm onClose={() => setCreating(false)} />}
    </>
  )
}

/** Team chips plus "new team" in place, so a league can be set up without leaving the form. */
export function TeamPicker({ selected, onChange }: { selected: Id[]; onChange: (ids: Id[]) => void }) {
  const allTeams = useData((s) => s.teams)
  const upsertTeam = useData((s) => s.upsertTeam)
  const saved = useMemo(() => allTeams.filter((t) => t.saved), [allTeams])
  const [adding, setAdding] = useState(false)
  return (
    <fieldset>
      <legend className="label">קבוצות בליגה ({selected.length})</legend>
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
                <TeamDot color={t.color} /> {t.name}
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

export function playoffError(teamCount: number, playoff: PlayoffSize): string | null {
  if (teamCount < 2) return 'בחרו לפחות שתי קבוצות'
  if (teamCount > 16) return 'עד 16 קבוצות בליגה'
  if (playoff === 4 && teamCount < 4) return 'חצי גמר צריך לפחות 4 קבוצות'
  if (playoff === 2 && teamCount < 3) return 'עם שתי קבוצות אין צורך בגמר נפרד'
  return null
}

function LeagueForm({ onClose }: { onClose: () => void }) {
  const createLeague = useData((s) => s.createLeague)
  const defaultFormat = useData((s) => s.settings.defaultFormat)
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [teamIds, setTeamIds] = useState<Id[]>([])
  const [format, setFormat] = useState<GameFormat>(defaultFormat)
  const [minutes, setMinutes] = useState(FORMAT_DEFAULTS[defaultFormat].minutes)
  const [target, setTarget] = useState(String(FORMAT_DEFAULTS[defaultFormat].target ?? ''))
  const [scoring, setScoring] = useState<ScoringSystem>(FORMAT_DEFAULTS[defaultFormat].scoring)
  const [legs, setLegs] = useState<1 | 2>(1)
  const [playoff, setPlayoff] = useState<PlayoffSize>(0)
  const [error, setError] = useState<string | null>(null)

  const pickFormat = (f: GameFormat) => {
    setFormat(f)
    setMinutes(FORMAT_DEFAULTS[f].minutes)
    setTarget(String(FORMAT_DEFAULTS[f].target ?? ''))
    setScoring(FORMAT_DEFAULTS[f].scoring)
  }

  const save = () => {
    const cleanName = name.trim().slice(0, 60)
    if (!cleanName) return setError('צריך שם לליגה')
    const problem = playoffError(teamIds.length, playoff)
    if (problem) return setError(problem)
    const id = createLeague({
      name: cleanName,
      teamIds,
      format,
      scoring,
      gameMinutes: Math.min(60, Math.max(0, minutes || 0)),
      targetScore: target ? Number(target) : null,
      legs,
      playoffSize: playoff,
    })
    onClose()
    navigate(`/leagues/${id}`)
  }

  return (
    <Modal
      open
      title="ליגה חדשה"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button type="button" className="btn btn-primary" onClick={save}>
            יצירת הליגה
          </button>
        </>
      }
    >
      <div className="grid gap-5">
        <div>
          <label className="label" htmlFor="lg-name">
            שם הליגה
          </label>
          <input id="lg-name" className="input" value={name} maxLength={60} placeholder="ליגת החורף" onChange={(e) => setName(e.target.value)} />
        </div>
        <TeamPicker selected={teamIds} onChange={setTeamIds} />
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
              דקות למשחק (0 = בלי שעון)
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
        <fieldset>
          <legend className="label">מחזורים</legend>
          <div className="flex flex-wrap gap-2">
            {([1, 2] as const).map((n) => (
              <button key={n} type="button" className="chip min-h-11" aria-pressed={legs === n} onClick={() => setLegs(n)}>
                {LEGS_LABEL[n]}
              </button>
            ))}
          </div>
        </fieldset>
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
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
