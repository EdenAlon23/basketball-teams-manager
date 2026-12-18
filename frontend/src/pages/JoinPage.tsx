import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AuthForms } from '../components/AuthForms'
import { PageHeader } from '../components/PageHeader'
import { WhoAmI } from '../components/WhoAmI'
import * as api from '../services/api'
import { joinWithLink, useAccount } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'

/**
 * Opened from an invite link (#/join/<code>). Signed out: create a player profile and join in one step.
 * Signed in: join with the current login. Then: "which player is you?" for the profile's stats.
 */
export function JoinPage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const user = useAccount((s) => s.user)
  const status = useAccount((s) => s.status)
  const [preview, setPreview] = useState<api.InvitationPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [joined, setJoined] = useState(false)

  useEffect(() => {
    api
      .previewInvitation(token)
      .then(setPreview)
      .catch((e: unknown) => setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'הקישור לא תקף'))
  }, [token])

  const join = async () => {
    setBusy(true)
    try {
      await joinWithLink(token)
      setJoined(true)
    } catch (e) {
      setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'ההצטרפות נכשלה')
    } finally {
      setBusy(false)
    }
  }

  if (joined)
    return (
      <>
        <PageHeader title="מי את/ה ברשימה?" subtitle="בוחרים את השחקן שלך, והסטטיסטיקות שלו יופיעו בפרופיל שלך." />
        <div className="card mb-4 p-5">
          <WhoAmI onDone={() => navigate('/account')} />
        </div>
        <Link to="/" className="btn btn-ghost">
          אחר כך
        </Link>
      </>
    )
  if (error && !preview) return <PageHeader title="הקישור לא עובד" subtitle={error} />
  if (!preview || status === 'unknown') return <p className="text-muted">טוען הזמנה...</p>

  return (
    <>
      <PageHeader title={`הצטרפות ל${preview.organizationName}`} subtitle="הוזמנת להצטרף לקבוצה. כל השחקנים, המפגשים והסטטיסטיקות שלה יופיעו אצלך." />
      {user ? (
        <div className="card max-w-xl p-5">
          <p className="mb-4">
            את/ה מחובר/ת בתור <strong>{user.fullName}</strong>.
          </p>
          <button type="button" className="btn btn-primary" onClick={join} disabled={busy}>
            {busy ? 'מצטרף...' : 'הצטרפות לקבוצה'}
          </button>
          {error && (
            <p role="alert" className="mt-3 text-sm text-bad">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="mx-auto max-w-md">
          <AuthForms initialMode="link" inviteToken={token} onDone={(mode) => (mode === 'link' ? setJoined(true) : void join())} />
        </div>
      )}
    </>
  )
}
