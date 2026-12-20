import { useState, type FormEvent } from 'react'
import { locationError } from '../utils/maps'
import type { Night } from '../models'
import * as api from '../services/api'
import { useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { Modal } from './Modal'
import { useToast } from './Toast'

/**
 * Name, date and place of a session. When the session already has an "are you coming" link, the link follows
 * the new details (same code, so the message already sent in WhatsApp keeps working).
 */
export function NightDetailsEditor({ night, open, onClose }: { night: Night; open: boolean; onClose: () => void }) {
  const updateNight = useData((s) => s.updateNight)
  const teamId = useAccount((s) => (s.status === 'signedIn' ? s.activeTeamId : null))
  const toast = useToast((s) => s.show)
  const [title, setTitle] = useState(night.title)
  const [date, setDate] = useState(night.date)
  const [location, setLocation] = useState(night.location)
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const details = { title: title.trim().slice(0, 80), date, location: location.trim() }
    if (!details.title) return setError('צריך שם למפגש')
    if (!details.date) return setError('צריך תאריך')
    const placeError = locationError(details.location)
    if (placeError) return setError(placeError)
    updateNight(night.id, details)
    onClose()
    if (night.rsvpToken && teamId) {
      api.updateRsvpLink(teamId, night.id, details).then(
        () => toast('המפגש עודכן, גם בקישור האישור'),
        () => toast('המפגש עודכן. את קישור האישור לא הצלחתי לעדכן: אפשר ליצור קישור חדש.'),
      )
    } else toast('המפגש עודכן')
  }

  return (
    <Modal
      open={open}
      title="פרטי המפגש"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button type="submit" form="night-details" className="btn btn-primary">
            שמירה
          </button>
        </>
      }
    >
      <form id="night-details" onSubmit={submit} className="grid gap-4" noValidate>
        <div>
          <label className="label" htmlFor="nd-title">
            שם המפגש
          </label>
          <input id="nd-title" className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="nd-date">
            תאריך
          </label>
          <input id="nd-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="nd-loc">
            מקום
          </label>
          <input id="nd-loc" className="input" placeholder="כתובת, מגרש או קישור למפה" value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
