import { useState } from 'react'
import { MapLinks } from '../components/MapLinks'
import { Link, useParams } from 'react-router'
import { AuthForms } from '../components/AuthForms'
import { LinkStatus } from '../components/LinkStatus'
import { PageHeader } from '../components/PageHeader'
import { useToast } from '../components/Toast'
import { WhoAmI } from '../components/WhoAmI'
import { useRemote } from '../hooks/useRemote'
import * as api from '../services/api'
import { openJoinedTeam, useAccount } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'
import { dateLabel } from '../utils/format'

const ANSWER_STYLE: Record<api.RsvpStatus, string> = {
  Going: 'border-good bg-good/15',
  Maybe: 'border-ball bg-ball/15',
  NotGoing: 'border-bad bg-bad/15',
}

/**
 * Opened from a session's "are you coming" link (#/rsvp/<code>), usually from WhatsApp.
 * Signed in: answer in one tap (joining the team as a player if needed). Signed out: make a profile or sign in, then answer.
 */
export function RsvpPage() {
  const { token = '' } = useParams()
  // Another link opened in the same tab starts over: the last session must not stay on screen under the new one.
  return <Rsvp key={token} token={token} />
}

function Rsvp({ token }: { token: string }) {
  const user = useAccount((s) => s.user)
  const status = useAccount((s) => s.status)
  const teams = useAccount((s) => s.teams)
  // Fetched again once the session is known and whenever the person signs in: the answer and membership depend on who asks.
  const {
    data: preview,
    setData: setPreview,
    ...load
  } = useRemote(status === 'unknown' ? null : `${token}:${status === 'signedIn' ? (user?.id ?? '') : ''}`, () => api.previewRsvp(token))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<api.RsvpStatus | null>(null)
  const [askWho, setAskWho] = useState(false)
  const toast = useToast((s) => s.show)

  const answer = async (choice: api.RsvpStatus) => {
    setBusy(choice)
    setError(null)
    try {
      const next = await api.respondRsvp(token, choice)
      setPreview(next)
      toast(choice === 'Going' ? 'נתראה במגרש!' : choice === 'Maybe' ? 'נרשם: אולי' : 'נרשם: לא מגיע/ה')
      if (next.organizationId) {
        // The answer is saved by now: a team that can't open yet must not read as "your answer failed".
        const opened = await openJoinedTeam(next.organizationId).catch(() => false)
        if (!opened) {
          toast('התשובה נשמרה. הקבוצה תיפתח כשהחיבור יחזור.')
          return
        }
        const team = useAccount.getState().teams.find((t) => t.id === next.organizationId)
        // Someone new to the team says which player they are, so the organizer can add them to the session.
        if (team && !team.playerRef) setAskWho(true)
      }
    } catch (e) {
      setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'השמירה נכשלה')
    } finally {
      setBusy(null)
    }
  }

  if (!preview) return <LinkStatus {...load} onRetry={load.retry} loading="טוען..." badLink="הקישור לא תקף או שפג תוקפו. אפשר לבקש מהמארגן קישור חדש." />

  const where = [dateLabel(preview.date), preview.location].filter(Boolean).join(' · ')
  const counts = `${preview.going} מגיעים${preview.maybe ? ` · ${preview.maybe} אולי` : ''}`

  if (askWho)
    return (
      <>
        <PageHeader title="מי את/ה ברשימה?" subtitle="בוחרים את השחקן שלך בקבוצה, כדי שהמארגן יוכל לצרף אותך למפגש בלחיצה." />
        <div className="card mb-4 max-w-xl p-5">
          <WhoAmI onDone={() => setAskWho(false)} />
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => setAskWho(false)}>
          דלג, אבחר אחר כך
        </button>
      </>
    )

  return (
    <>
      <PageHeader title={preview.title} subtitle={`${preview.teamName} · ${where}`} />
      <p className="mb-4 text-sm text-muted">{counts}</p>
      <MapLinks location={preview.location} className="mb-4" />

      {user ? (
        <section className="card max-w-xl p-5" aria-labelledby="rsvp-q">
          <h2 id="rsvp-q" className="mb-1 text-lg font-bold">
            {preview.myStatus ? 'התשובה שלך' : 'מגיע/ה?'}
          </h2>
          <p className="mb-4 text-sm text-muted">
            {preview.member
              ? `עונים בתור ${user.fullName}. אפשר לשנות עד המפגש.`
              : `עונים בתור ${user.fullName}. התשובה מצרפת אותך ל${preview.teamName} כשחקן/ית.`}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {api.RSVP_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={preview.myStatus === s}
                disabled={busy !== null}
                onClick={() => void answer(s)}
                className={`min-h-14 rounded-brand border-2 px-2 font-bold transition ${preview.myStatus === s ? ANSWER_STYLE[s] : 'border-line hover:border-muted'}`}
              >
                {busy === s ? '...' : api.RSVP_LABEL[s]}
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="mt-3 text-sm text-bad">
              {error}
            </p>
          )}
          {preview.myStatus && teams.length > 0 && (
            <Link to="/" className="btn btn-ghost mt-4">
              לאתר הקבוצה
            </Link>
          )}
        </section>
      ) : (
        <div className="mx-auto max-w-md">
          <p className="mb-3 text-sm">כדי לאשר הגעה יוצרים פרופיל שחקן ב{preview.teamName} (שם, שם משתמש וסיסמה), או נכנסים עם משתמש קיים.</p>
          {/* Signing in re-runs the preview above; the answer buttons appear right after. */}
          <AuthForms initialMode="link" rsvpToken={token} />
        </div>
      )}
    </>
  )
}
