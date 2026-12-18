import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Ball } from '../components/Ball'
import { Icon } from '../components/Icon'
import { Empty } from '../components/PageHeader'
import { useToast } from '../components/Toast'
import { summarizeProfile } from '../domain/profile'
import { pct } from '../domain/stats'
import * as api from '../services/api'
import { shareText } from '../services/share'
import { useAccount } from '../store/useAccount'
import { POSITION_LABEL } from '../utils/labels'
import { oneDecimal, pctText } from '../utils/format'

/** Public player profile (#/p/<username>): career numbers across every team the player linked. Works signed out. */
export function ProfilePage() {
  const { username = '' } = useParams()
  const me = useAccount((s) => s.user)
  const toast = useToast((s) => s.show)
  const [profile, setProfile] = useState<api.PublicProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .getProfile(username)
      .then(setProfile)
      .catch((e: unknown) =>
        setError(
          e instanceof api.ApiError && e.status === 404
            ? 'לא מצאנו פרופיל בשם הזה, או שעוד לא נבחר שחקן בקבוצה'
            : 'אי אפשר לטעון את הפרופיל כרגע. נסו שוב בעוד רגע.',
        ),
      )
  }, [username])

  const summary = useMemo(() => (profile ? summarizeProfile(profile.teams) : null), [profile])

  if (error)
    return (
      <Empty title="אין פרופיל להצגה">
        <p className="text-muted">{error}</p>
      </Empty>
    )
  if (!profile || !summary) return <p className="text-muted">טוען פרופיל...</p>

  const { total, perTeam, player, photo } = summary
  const g = total.games
  const avg = (v: number) => (g ? oneDecimal(v / g) : '—')
  const mine = me?.username !== null && me?.username?.toLowerCase() === profile.username.toLowerCase()
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#/p/${encodeURIComponent(profile.username)}`
    const r = await shareText(`הפרופיל שלי בפיקאפ כדורסל:\n${url}`)
    toast(r === 'copied' ? 'הקישור הועתק' : r === 'failed' ? url : 'נשלח')
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section className="card court-glow relative mb-5 overflow-hidden">
        <div className="flex flex-col items-center gap-3 px-5 pt-8 pb-6 text-center sm:flex-row sm:text-start">
          {photo ? (
            <img src={photo} alt="" className="size-28 shrink-0 rounded-full border-4 border-ball object-cover" />
          ) : (
            <span className="grid size-28 shrink-0 place-items-center rounded-full border-4 border-ball bg-panel-2 text-4xl font-black" aria-hidden="true">
              {profile.displayName.slice(0, 1)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            {player && (
              <p className="text-sm font-semibold text-wood">
                {POSITION_LABEL[player.position] ?? ''} {player.jerseyNumber != null && `· #${player.jerseyNumber}`}
              </p>
            )}
            <h1 className="text-4xl leading-tight font-black">{profile.displayName}</h1>
            <p className="text-muted" dir="ltr">
              @{profile.username}
            </p>
            {player?.bio && <p className="mt-2 max-w-prose italic">{player.bio}</p>}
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
