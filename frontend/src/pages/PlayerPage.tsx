import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { SkillMeter } from '../components/SkillMeter'
import { ConfirmButton } from '../components/ConfirmButton'
import { Empty } from '../components/PageHeader'
import { PlayerEditor } from '../components/PlayerEditor'
import { TeamName } from '../components/TeamBadge'
import { MIN_MINUTES_FOR_SIMILARITY, similarPlayers } from '../domain/similarity'
import { boxScore, impactScore, pct, per10, playerTotals, sideOf } from '../domain/stats'
import { usePlayerMap } from '../store/selectors'
import { usePermissions } from '../store/useAccount'
import { usePhotos, useData } from '../store/useData'
import { dateLabel, minutes, oneDecimal, pctText } from '../utils/format'
import { HAND_LABEL, POSITION_LABEL, SIM_DIM_LABEL, STRENGTH_LABEL } from '../utils/labels'

export function PlayerPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const perms = usePermissions()
  const player = useData((s) => s.players.find((p) => p.id === id))
  const games = useData((s) => s.games)
  const nights = useData((s) => s.nights)
  const removePlayer = useData((s) => s.removePlayer)
  const setPhoto = usePhotos((s) => s.setPhoto)
  const map = usePlayerMap()
  const [editing, setEditing] = useState(false)

  const totalsMap = useMemo(() => playerTotals(games), [games])
  const t = totalsMap.get(id)
  const similar = useMemo(() => similarPlayers([...totalsMap.values()], id), [totalsMap, id])

  const log = useMemo(
    () =>
      games
        .filter((g) => g.status === 'final' && sideOf(g, id))
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
        .slice(0, 12),
    [games, id],
  )

  if (!player) return <Empty title="השחקן לא נמצא" />

  const l = t?.line
  const g = t?.games ?? 0
  const avg = (v: number): string => (g ? oneDecimal(v / g) : '—')
  const tiles: [string, string][] = l
    ? [
        ['נקודות', avg(l.pts)],
        ['ריבאונדים', avg(l.reb)],
        ['אסיסטים', avg(l.ast)],
        ['חטיפות', avg(l.stl)],
        ['חסימות', avg(l.blk)],
        ['עבירות', avg(l.fouls)],
      ]
    : []

  return (
    <>
      <section className="card relative mb-6 overflow-hidden">
        <div className="hardwood absolute inset-x-0 top-0 h-28 opacity-70" />
        <div className="relative flex flex-col items-center gap-3 px-5 pt-10 pb-6 text-center sm:flex-row sm:items-end sm:text-start">
          <Avatar playerId={player.id} name={player.name} size="xl" className="animate-pop shadow-2xl" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-wood">
              {POSITION_LABEL[player.position]} {player.jerseyNumber !== null && `· #${player.jerseyNumber}`} {player.heightCm && `· ${player.heightCm} ס"מ`}{' '}
              {player.hand && `· ${HAND_LABEL[player.hand]}`}
            </p>
            <h1 className="text-4xl leading-tight font-black">{player.name}</h1>
            {player.nickname && <p className="text-lg text-muted">"{player.nickname}"</p>}
            <SkillMeter skill={player.skill} className="mt-1" />
            {player.bio && <p className="mt-2 max-w-prose text-ink/90 italic">{player.bio}</p>}
            {player.strengths && player.strengths.length > 0 && (
              <ul className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start" aria-label="תכונות חזקות">
                {player.strengths.map((st) => (
                  <li key={st} className="rounded-full bg-panel-2 px-3 py-1 text-sm font-semibold text-ink">
                    {STRENGTH_LABEL[st]}
                  </li>
                ))}
              </ul>
            )}
            {player.traits && player.traits.length > 0 && (
              <ul className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start" aria-label="איך לשמור עליו">
                {player.traits.map((t) => (
                  <li key={t} className="rounded-full border border-ball/50 bg-ball/10 px-3 py-1 text-sm font-semibold text-ball">
                    {t}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              עריכה
            </button>
            {perms.managePlayers && (
              <ConfirmButton
                label="מחיקה"
                title="למחוק את השחקן?"
                body="השחקן יוסר מהמאגר ומהקבוצות. משחקים שכבר שוחקו נשארים בהיסטוריה."
                confirmLabel="מחיקה"
                onConfirm={() => {
                  setPhoto(player.id, null)
                  removePlayer(player.id)
                  navigate('/players')
                }}
              />
            )}
          </div>
        </div>
      </section>

      {!l ? (
        <Empty title="עוד אין משחקים">
          <p className="text-muted">הסטטיסטיקות יופיעו אחרי המשחק הראשון.</p>
        </Empty>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Big label="משחקים" value={String(g)} />
            <Big label="מאזן" value={`${t.wins}-${t.losses}`} />
            <Big label="אחוז נצחונות" value={pctText(pct(t.wins, g))} />
            <Big label="מדד השפעה" value={oneDecimal(impactScore(t) / g)} accent />
          </div>

          <h2 className="mb-3 text-xl font-bold">ממוצעים למשחק</h2>
          <div className="stagger mb-6 grid grid-cols-3 gap-3 sm:grid-cols-6">
            {tiles.map(([k, v]) => (
              <div key={k} className="card p-3 text-center">
                <p className="text-2xl font-black">{v}</p>
                <p className="text-xs text-muted">{k}</p>
              </div>
            ))}
          </div>

          <div className="mb-6 grid gap-4 md:grid-cols-2">
            <section className="card p-5">
              <h2 className="mb-1 text-xl font-bold">יחסית לדקות משחק</h2>
              <p className="mb-4 text-sm text-muted">כל 10 דקות על המגרש · {minutes(l.seconds)} דקות בסך הכל</p>
              <Bars
                rows={[
                  ['נקודות', per10(l.pts, l.seconds), 30],
                  ['ריבאונדים', per10(l.reb, l.seconds), 12],
                  ['אסיסטים', per10(l.ast, l.seconds), 10],
                  ['חטיפות', per10(l.stl, l.seconds), 5],
                  ['חסימות', per10(l.blk, l.seconds), 5],
                ]}
              />
            </section>
            <section className="card p-5">
              <h2 className="mb-4 text-xl font-bold">קליעה</h2>
              <Bars
                percent
                rows={[
                  ['מהשדה', pct(l.fgm, l.fga), 1],
                  ['לשלוש', pct(l.tpm, l.tpa), 1],
                ]}
              />
              <p className="mt-3 text-sm text-muted">
                {l.fgm}/{l.fga} מהשדה · {l.tpm}/{l.tpa} לשלוש · {l.ftm} עונשין
              </p>
            </section>
          </div>

          <section className="card mb-6 p-5">
            <h2 className="mb-1 text-xl font-bold">הכי דומה לו בסגנון</h2>
            <p className="mb-4 text-sm text-muted">השוואת פרופיל לכל דקת משחק, כך ששחקן ספסל ושחקן חמישייה ברי השוואה.</p>
            {similar.length === 0 ? (
              <p className="text-muted">צריך לפחות {MIN_MINUTES_FOR_SIMILARITY} דקות משחק לשני שחקנים לפחות.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-3">
                {similar.map((s, i) => (
                  <li key={s.playerId}>
                    <Link to={`/players/${s.playerId}`} className="flex items-center gap-3 rounded-xl border border-line p-3 transition hover:border-ball">
                      <Avatar playerId={s.playerId} name={map.get(s.playerId)?.name ?? '?'} />
                      <span className="flex-1">
                        <b className="block">{map.get(s.playerId)?.name ?? 'שחקן לשעבר'}</b>
                        <span className="text-xs text-muted">דומה ב{s.closest.map((d) => SIM_DIM_LABEL[d]).join(' ו')}</span>
                      </span>
                      <span className={`text-2xl font-black ${i === 0 ? 'text-ball' : ''}`}>{s.score}%</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-xl font-bold">משחקים אחרונים</h2>
            <ul className="grid gap-2">
              {log.map((game) => {
                const box = boxScore(game)
                const side = sideOf(game, id) ?? 'home'
                const opp = side === 'home' ? 'away' : 'home'
                const won = box.score[side] > box.score[opp]
                const line = box.players.get(id)
                const night = nights.find((n) => n.id === game.nightId)
                return (
                  <li key={game.id}>
                    <Link to={`/game/${game.id}`} className="card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:border-ball">
                      <span className={`w-6 font-black ${won ? 'text-good' : 'text-bad'}`}>{won ? 'נ' : 'ה'}</span>
                      <span className="text-sm text-muted">{night ? dateLabel(night.date) : ''}</span>
                      <span className="flex-1">
                        נגד <TeamName name={game[opp].name} color={game[opp].color} /> · {box.score[side]}-{box.score[opp]}
                      </span>
                      <span className="text-sm tabular-nums">
                        <b>{line?.pts ?? 0}</b> נק' · {line?.reb ?? 0} ריב' · {line?.ast ?? 0} אס'
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}
      <PlayerEditor open={editing} player={player} onClose={() => setEditing(false)} />
    </>
  )
}

function Big({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`card p-4 ${accent ? 'border-ball/60 bg-ball/10' : ''}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className={`text-3xl font-black ${accent ? 'text-ball' : ''}`}>{value}</p>
    </div>
  )
}

export function Bars({ rows, percent = false }: { rows: [string, number | null, number][]; percent?: boolean }) {
  return (
    <ul className="grid gap-3">
      {rows.map(([label, value, max]) => (
        <li key={label} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm">
          <span className="text-muted">{label}</span>
          <span className="h-3 overflow-hidden rounded-full bg-panel-2">
            <span
              className="block h-full origin-[inline-start] rounded-full bg-gradient-to-l from-ball to-led transition-[width] duration-700"
              style={{ width: `${Math.min(100, ((value ?? 0) / max) * 100)}%` }}
            />
          </span>
          <b className="text-end tabular-nums">{percent ? pctText(value) : oneDecimal(value)}</b>
        </li>
      ))}
    </ul>
  )
}
