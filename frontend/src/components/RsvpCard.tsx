import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { Night } from '../models'
import * as api from '../services/api'
import { usePermissions, useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { friendlyError } from '../utils/accountValidation'
import { rsvpShareText } from '../utils/rsvp'
import { ConfirmButton } from './ConfirmButton'
import { useToast } from './Toast'

/**
 * The session's "are you coming" link. Team managers and up create and revoke it (one live link per session, expiring the
 * day after); every member can re-share it and see the answers; the "going" list joins the session in one tap.
 */
export function RsvpCard({ night }: { night: Night }) {
  const signedIn = useAccount((s) => s.status === 'signedIn')
  const teamId = useAccount((s) => s.activeTeamId)
  const { manageTeam } = usePermissions()
  const players = useData((s) => s.players)
  const updateNight = useData((s) => s.updateNight)
  const upsertPlayer = useData((s) => s.upsertPlayer)
  const toast = useToast((s) => s.show)
  const [board, setBoard] = useState<api.RsvpBoard | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const token = night.rsvpToken

  const load = useCallback(() => {
    if (!teamId || !token) return
    api
      .getRsvpBoard(teamId, night.id)
      .then(setBoard)
      .catch(() => undefined)
  }, [teamId, token, night.id])

  useEffect(load, [load])

  if (!signedIn || !teamId) {
    if (night.status !== 'open') return null
    return (
      <section className="card mb-6 p-5">
        <h2 className="mb-1 text-xl font-bold">אישור הגעה בווצאפ</h2>
        <p className="text-sm text-muted">
          שולחים לקבוצה קישור, וכל אחד מאשר אם הוא מגיע. זמין כשמחוברים לקבוצה.{' '}
          <Link to="/account" className="font-bold text-ball underline">
            כניסה
          </Link>
        </p>
      </section>
    )
  }

  const fail = (e: unknown) => setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'משהו השתבש. נסו שוב.')

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const link = await api.createRsvpLink(teamId, night.id, night)
      updateNight(night.id, { rsvpToken: link.token })
      setBoard({ link: { expiresAt: link.expiresAt, active: true, joinCount: 0 }, responses: board?.responses ?? [] })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async () => {
    setError(null)
    try {
      await api.revokeRsvpLink(teamId, night.id)
      updateNight(night.id, { rsvpToken: undefined })
      setBoard((b) => (b?.link ? { ...b, link: { ...b.link, active: false } } : b))
      toast('הקישור בוטל')
    } catch (e) {
      fail(e)
    }
  }

  const url = token ? api.rsvpUrl(token) : ''
  const text = token ? rsvpShareText(night, url) : ''
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast('ההודעה הועתקה')
    } catch {
      toast('לא הצלחתי להעתיק')
    }
  }

  const live = !!token && board?.link?.active !== false
  const responses = board?.responses ?? []
  const byStatus = (s: api.RsvpStatus) => responses.filter((r) => r.status === s)
  // Each answer's player: the one the person picked ("this is me"), else a player with exactly their name.
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase()
  const playerOf = (r: api.RsvpAnswer): string | undefined => {
    if (r.playerRef && players.some((p) => p.id === r.playerRef)) return r.playerRef
    const named = players.filter((p) => norm(p.name) === norm(r.displayName))
    return named.length === 1 ? named[0]?.id : undefined
  }
  const going = byStatus('Going')
  const toAdd = going.flatMap((r) => {
    const pid = playerOf(r)
    return pid && !night.attendeeIds.includes(pid) ? [pid] : []
  })

  const addGoing = () => {
    updateNight(night.id, { attendeeIds: [...new Set([...night.attendeeIds, ...toAdd])] })
    toast(`${toAdd.length} נוספו למפגש`)
  }

  const addAsNewPlayer = (r: api.RsvpAnswer) => {
    const id = upsertPlayer({ name: r.displayName.slice(0, 40), nickname: '', jerseyNumber: null, position: 'SF', skill: 5, heightCm: null })
    updateNight(night.id, { attendeeIds: [...new Set([...night.attendeeIds, id])] })
    toast(`${r.displayName} נוסף/ה כשחקן/ית`)
  }

  return (
    <section className="card mb-6 p-5" aria-labelledby={`rsvp-${night.id}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id={`rsvp-${night.id}`} className="text-xl font-bold">
          אישור הגעה
        </h2>
        {token && (
          <button type="button" className="btn btn-ghost min-h-11 text-sm" onClick={load}>
            רענון
          </button>
        )}
      </div>

      {live ? (
        <>
          <p className="mb-3 text-sm text-muted">
            מי שיש לו פרופיל מאשר בלחיצה; מי שאין לו יוצר פרופיל ומצטרף לקבוצה כשחקן.
            {' הקישור פעיל עד סוף היום שאחרי המפגש.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
              שליחה בווצאפ
            </a>
            <button type="button" className="btn" onClick={() => void copy()}>
              העתקת ההודעה
            </button>
            {manageTeam && (
              <ConfirmButton
                className="btn btn-ghost"
                label="ביטול הקישור"
                title="לבטל את הקישור?"
                body="מי שיפתח אותו יראה שהוא לא תקף. התשובות שכבר נשלחו נשמרות, ואפשר ליצור קישור חדש."
                confirmLabel="ביטול הקישור"
                onConfirm={() => void revoke()}
              />
            )}
          </div>
        </>
      ) : manageTeam ? (
        <>
          <p className="mb-3 text-sm text-muted">
            {token ? 'הקישור הקודם פג או בוטל. ' : ''}
            יוצרים קישור ושולחים לקבוצה בווצאפ: "{night.title}", התאריך, והקישור לאישור הגעה.
          </p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
            {busy ? 'יוצר...' : token ? 'קישור חדש' : 'יצירת קישור לאישור הגעה'}
          </button>
        </>
      ) : (
        <p className="text-sm text-muted">{token ? 'הקישור פג או בוטל.' : 'מנהל הקבוצה עוד לא שלח קישור לאישור הגעה.'}</p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {error}
        </p>
      )}

      {responses.length > 0 && (
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {api.RSVP_STATUSES.map((s) => (
            <div key={s}>
              <h3 className="mb-2 text-sm font-bold">
                {api.RSVP_LABEL[s]} <span className="text-muted">({byStatus(s).length})</span>
              </h3>
              <ul className="space-y-1 text-sm">
                {byStatus(s).map((r) => (
                  <li key={r.userId} className="flex min-h-9 items-center justify-between gap-2">
                    <span className="truncate">{r.displayName}</span>
                    {s === 'Going' && !playerOf(r) && (
                      <button type="button" className="btn btn-ghost min-h-9 shrink-0 px-2 text-xs" onClick={() => addAsNewPlayer(r)}>
                        + כשחקן חדש
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {toAdd.length > 0 && (
        <button type="button" className="btn btn-primary mt-4" onClick={addGoing}>
          הוספת {toAdd.length} המגיעים למפגש
        </button>
      )}
    </section>
  )
}
