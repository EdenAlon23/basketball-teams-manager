import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamName } from '../components/TeamBadge'
import { similarPlayers } from '../domain/similarity'
import { impactScore, pct, per10, playerTotals, standings, type PlayerTotals, type StatLine } from '../domain/stats'
import { usePlayerMap } from '../store/selectors'
import { useData } from '../store/useData'
import { minutes, oneDecimal, pctText } from '../utils/format'
import { SIM_DIM_LABEL } from '../utils/labels'

type Mode = 'avg' | 'per10' | 'total'
type Metric = 'pts' | 'reb' | 'ast' | 'stl' | 'blk' | 'tpm' | 'fg' | 'win' | 'impact'

const METRICS: { key: Metric; label: string }[] = [
  { key: 'pts', label: 'נקודות' },
  { key: 'reb', label: 'ריבאונדים' },
  { key: 'ast', label: 'אסיסטים' },
  { key: 'stl', label: 'חטיפות' },
  { key: 'blk', label: 'חסימות' },
  { key: 'tpm', label: 'שלשות' },
  { key: 'fg', label: 'אחוז קליעה' },
  { key: 'win', label: 'אחוז נצחונות' },
  { key: 'impact', label: 'מדד השפעה' },
]
const MODES: { key: Mode; label: string }[] = [
  { key: 'avg', label: 'למשחק' },
  { key: 'per10', label: 'ל-10 דקות' },
  { key: 'total', label: 'סה"כ' },
]

function value(t: PlayerTotals, metric: Metric, mode: Mode): number | null {
  if (metric === 'fg') return pct(t.line.fgm, t.line.fga)
  if (metric === 'win') return pct(t.wins, t.games)
  const raw = metric === 'impact' ? impactScore(t) : t.line[metric as keyof StatLine]
  if (mode === 'total') return raw
  if (mode === 'avg') return t.games ? raw / t.games : null
  return per10(raw, t.line.seconds)
}

export function StatsPage() {
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const players = useData((s) => s.players)
  const map = usePlayerMap()
  const [metric, setMetric] = useState<Metric>('pts')
  const [mode, setMode] = useState<Mode>('avg')
  const [minGames, setMinGames] = useState(1)
  const [simTarget, setSimTarget] = useState<string>('')

  const totals = useMemo(() => [...playerTotals(games).values()], [games])
  const rows = totals
    .filter((t) => t.games >= minGames)
    .map((t) => ({ t, v: value(t, metric, mode) }))
    .filter((r) => r.v !== null)
    .sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
  const maxV = Math.max(...rows.map((r) => r.v ?? 0), 0.0001)
  const isPct = metric === 'fg' || metric === 'win'

  const teamTable = useMemo(() => standings(games).filter((r) => r.played > 0), [games])
  const target = simTarget || rows[0]?.t.playerId || ''
  const similar = useMemo(() => (target ? similarPlayers(totals, target, 5) : []), [totals, target])

  if (totals.length === 0)
    return (
      <>
        <PageHeader title="סטטיסטיקות" />
        <Empty title="עוד אין משחקים שהסתיימו">
          <p className="text-muted">אחרי המשחק הראשון יופיעו כאן טבלאות מובילים, קבוצות ודמיון בין שחקנים.</p>
        </Empty>
      </>
    )

  return (
    <>
      <PageHeader title="סטטיסטיקות" subtitle={`${games.filter((g) => g.status === 'final').length} משחקים · ${totals.length} שחקנים`} />

      <section className="card mb-6 p-5">
        <div className="chip-row mb-3" role="group" aria-label="מדד">
          {METRICS.map((m) => (
            <button key={m.key} type="button" className="chip" aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          {!isPct &&
            MODES.map((m) => (
              <button key={m.key} type="button" className="chip" aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>
                {m.label}
              </button>
            ))}
          <label className="ms-auto flex items-center gap-2 text-sm text-muted">
            מינימום משחקים
            <select className="input w-20 min-h-9" value={minGames} onChange={(e) => setMinGames(Number(e.target.value))}>
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ol className="stagger grid gap-2">
          {rows.slice(0, 15).map(({ t, v }, i) => (
            <li key={t.playerId}>
              <Link
                to={`/players/${t.playerId}`}
                className="grid grid-cols-[1.5rem_auto_minmax(0,5.5rem)_1fr_3rem] items-center gap-2 sm:grid-cols-[1.5rem_auto_minmax(0,8rem)_1fr_3.5rem] sm:gap-3 rounded-xl p-1 hover:bg-panel-2"
              >
                <span className={`text-center font-black ${i < 3 ? 'text-ball' : 'text-muted'}`}>{i + 1}</span>
                <Avatar playerId={t.playerId} name={map.get(t.playerId)?.name ?? '?'} size="sm" />
                <span className="truncate font-medium">{map.get(t.playerId)?.name ?? 'לשעבר'}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-panel-2">
                  <span
                    className="block h-full rounded-full bg-gradient-to-l from-ball to-led transition-[width] duration-700"
                    style={{ width: `${((v ?? 0) / maxV) * 100}%` }}
                  />
                </span>
                <b className="text-end tabular-nums">{isPct ? pctText(v) : mode === 'total' && metric !== 'impact' ? v : oneDecimal(v)}</b>
              </Link>
            </li>
          ))}
        </ol>
        {mode === 'per10' && !isPct && (
          <p className="mt-3 text-sm text-muted">מנורמל לכל 10 דקות על המגרש (מינימום דקה), כדי להשוות בין מי ששיחק הרבה למי ששיחק מעט.</p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-1 text-xl font-bold">למי הנתונים הכי דומים</h2>
          <p className="mb-4 text-sm text-muted">פרופיל לכל דקת משחק (נקודות, ריבאונדים, אסיסטים, הגנה, איבודים, שלשות), מנורמל ומושווה בדמיון קוסינוס.</p>
          <select className="input mb-4" value={target} onChange={(e) => setSimTarget(e.target.value)} aria-label="בחירת שחקן להשוואה">
            {players
              .filter((p) => totals.some((t) => t.playerId === p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          {similar.length === 0 ? (
            <p className="text-muted">צריך עוד דקות משחק כדי להשוות.</p>
          ) : (
            <ul className="grid gap-2">
              {similar.map((s) => (
                <li key={s.playerId} className="flex items-center gap-3">
                  <Avatar playerId={s.playerId} name={map.get(s.playerId)?.name ?? '?'} size="sm" />
                  <span className="flex-1">
                    <b>{map.get(s.playerId)?.name ?? 'לשעבר'}</b>
                    <span className="block text-xs text-muted">קרוב ב{s.closest.map((d) => SIM_DIM_LABEL[d]).join(' ו')}</span>
                  </span>
                  <span className="w-28">
                    <span className="block h-2 overflow-hidden rounded-full bg-panel-2">
                      <span className="block h-full rounded-full bg-ball" style={{ width: `${s.score}%` }} />
                    </span>
                  </span>
                  <b className="w-12 text-end tabular-nums">{s.score}%</b>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-xl font-bold">קבוצות</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] text-sm tabular-nums">
              <thead className="text-muted">
                <tr className="text-center">
                  <th className="py-1 text-start font-medium">קבוצה</th>
                  <th className="font-medium">מש'</th>
                  <th className="font-medium">נ-ה</th>
                  <th className="font-medium">%</th>
                  <th className="font-medium">נק' בעד</th>
                  <th className="font-medium">נגד</th>
                </tr>
              </thead>
              <tbody>
                {teamTable.slice(0, 12).map((r) => {
                  const t = teams.find((x) => x.id === r.teamId)
                  return (
                    <tr key={r.teamId} className="border-t border-line text-center">
                      <td className="py-2 text-start">
                        <TeamName name={t?.name ?? r.name} color={t?.color ?? 'orange'} />
                      </td>
                      <td>{r.played}</td>
                      <td>
                        {r.wins}-{r.losses}
                      </td>
                      <td>{pctText(pct(r.wins, r.played))}</td>
                      <td>{oneDecimal(r.pointsFor / r.played)}</td>
                      <td>{oneDecimal(r.pointsAgainst / r.played)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted">דקות משחק כוללות: {minutes(totals.reduce((s, t) => s + t.line.seconds, 0))}</p>
        </section>
      </div>
    </>
  )
}
