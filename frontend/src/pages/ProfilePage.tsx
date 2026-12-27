import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { Ball } from '../components/Ball'
import { GameLog } from '../components/GameLog'
import { Icon } from '../components/Icon'
import { Empty } from '../components/PageHeader'
import { useToast } from '../components/Toast'
import { useRemote } from '../hooks/useRemote'
import { summarizeProfile } from '../domain/profile'
import { pct } from '../domain/stats'
import * as api from '../services/api'
import { shareText } from '../services/share'
import { useAccount } from '../store/useAccount'
import { HAND_LABEL, POSITION_LABEL, STRENGTH_LABEL } from '../utils/labels'
import { initials, oneDecimal, pctText } from '../utils/format'

/** Public player profile (#/p/<username>): career numbers across every team the player linked. Works signed out. */
export function ProfilePage() {
  const { username = '' } = useParams()
  const me = useAccount((s) => s.user)
  const toast = useToast((s) => s.show)
  const { data, error, waiting } = useRemote(username, () => api.getProfile(username))
  // Moving from one profile to another keeps this page mounted: never show the last one under the new address.
  const profile = data && data.username.toLowerCase() === username.toLowerCase() ? data : null

  const summary = useMemo(() => (profile ? summarizeProfile(profile.teams) : null), [profile])

  if (error)
    return (
      <Empty title="אין פרופיל להצגה">
        <p className="text-muted">
          {error instanceof api.ApiError && error.status === 404
            ? 'אין פרופיל ציבורי בשם הזה. אולי השחקן לא הדליק אותו, או שעוד לא נבחר שחקן בקבוצה.'
            : 'אי אפשר לטעון את הפרופיל כרגע. נסו שוב בעוד רגע.'}
        </p>
      </Empty>
    )
  if (!profile || !summary) return <p className="text-muted">{waiting ? 'השרת מתעורר, זה לוקח עד דקה. הפרופיל ייפתח לבד.' : 'טוען פרופיל...'}</p>

  const { total, perTeam, player, photo, log } = summary
  // The player's own card (name, nickname, line) wins over the login's name, which can be a shared team login.
  const name = player?.name || profile.displayName
  const g = total.games
  const avg = (v: number) => (g ? oneDecimal(v / g) : '—')
  const mine = me?.username !== null && me?.username?.toLowerCase() === profile.username.toLowerCase()
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#/p/${encodeURIComponent(profile.username)}`
    const r = await shareText(`${mine ? 'הפרופיל שלי' : `הפרופיל של ${name}`} בפיקאפ כדורסל:\n${url}`)
    toast(r === 'copied' ? 'הקישור הועתק' : r === 'failed' ? url : 'נשלח')
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section className="card court-glow relative mb-5 overflow-hidden">
        <div className="hardwood absolute inset-x-0 top-0 h-24 opacity-60" aria-hidden="true" />
        <div className="relative flex flex-col items-center gap-3 px-5 pt-10 pb-6 text-center sm:flex-row sm:items-end sm:text-start">
          {photo ? (
            <img src={photo} alt="" className="size-28 shrink-0 rounded-full border-4 border-ball object-cover shadow-2xl" />
          ) : (
            <span
              className="grid size-28 shrink-0 place-items-center rounded-full border-4 border-ball bg-panel-2 text-4xl font-black shadow-2xl"
              aria-hidden="true"
            >
              {initials(name)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            {player && (
              <p className="text-sm font-semibold text-wood">
                {[
                  POSITION_LABEL[player.position],
                  player.jerseyNumber != null ? `#${player.jerseyNumber}` : null,
                  player.heightCm ? `${player.heightCm} ס"מ` : null,
                  player.hand ? HAND_LABEL[player.hand] : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <h1 className="text-4xl leading-tight font-black">{name}</h1>
            {player?.nickname && <p className="text-lg text-muted">"{player.nickname}"</p>}
            <p className="text-sm text-muted" dir="ltr">
              @{profile.username}
            </p>
            {player?.bio && <p className="mt-2 max-w-prose text-lg font-semibold text-ink/90 italic">“{player.bio}”</p>}
            {player?.strengths && player.strengths.length > 0 && (
              <ul className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start" aria-label="תכונות חזקות">
                {player.strengths.map((st) => (
                  <li key={st} className="rounded-full bg-panel-2 px-3 py-1 text-sm font-semibold text-ink">
                    {STRENGTH_LABEL[st]}
                  </li>
                ))}
              </ul>
            )}
            {player?.traits && player.traits.length > 0 && (
              <ul className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start" aria-label="איך לשמור עליו">
                {player.traits.map((t) => (
                  <li key={t} className="rounded-full border border-ball/50 bg-ball/10 px-3 py-1 text-sm font-semibold text-ball">
                    {t}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button type="button" className="btn btn-primary" onClick={() => void share()}>
            <Icon name="share" size={18} /> {mine ? 'שיתוף הפרופיל' : 'שיתוף'}
          </button>
        </div>
      </section>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Big label="משחקים" value={String(g)} />
        <Big label="מאזן" value={`${total.wins}-${total.losses}`} />
        <Big label="אחוז נצחונות" value={pctText(pct(total.wins, g))} />
        <Big label="נקודות למשחק" value={avg(total.line.pts)} accent />
      </div>

      <h2 className="mb-3 text-xl font-bold">ממוצעים למשחק</h2>
      <div className="stagger mb-6 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {(
          [
            ['ריבאונדים', avg(total.line.reb)],
            ['אסיסטים', avg(total.line.ast)],
            ['חטיפות', avg(total.line.stl)],
            ['חסימות', avg(total.line.blk)],
            ['מהשדה', pctText(pct(total.line.fgm, total.line.fga))],
            ['שלשות', pctText(pct(total.line.tpm, total.line.tpa))],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="card p-3 text-center">
            <p className="text-2xl font-black">{v}</p>
            <p className="text-xs text-muted">{k}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-3 text-xl font-bold">קבוצות</h2>
      <ul className="mb-6 grid gap-2">
        {perTeam.map((t) => (
          <li key={t.teamName} className="card flex flex-wrap items-center justify-between gap-2 p-4">
            <span className="flex items-center gap-2 font-bold">
              <Ball size={20} /> {t.teamName}
            </span>
            <span className="text-sm text-muted tabular-nums">
              {t.totals.games} משחקים · {t.totals.wins}-{t.totals.losses} · {t.totals.games ? oneDecimal(t.totals.line.pts / t.totals.games) : '—'} נק׳ למשחק
            </span>
          </li>
        ))}
      </ul>

      <h2 className="mb-3 text-xl font-bold">משחקים</h2>
      <div className="mb-6">
        <GameLog entries={log} />
      </div>

      {!me && (
        <p className="text-center text-sm text-muted">
          גם אתם משחקים?{' '}
          <Link to="/" className="font-semibold text-ball underline-offset-4 hover:underline">
            פותחים קבוצה בפיקאפ כדורסל
          </Link>
        </p>
      )}
    </div>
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
