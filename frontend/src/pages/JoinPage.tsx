import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { AuthForms } from '../components/AuthForms'
import { PageHeader } from '../components/PageHeader'
import * as api from '../services/api'
import { joinWithLink, useAccount } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'

/** Opened from an invite link (#/join/<token>): shows the team, signs the person in if needed, then joins. */
export function JoinPage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const user = useAccount((s) => s.user)
  const status = useAccount((s) => s.status)
  const [preview, setPreview] = useState<api.InvitationPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
      navigate('/account')
    } catch (e) {
      setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'ההצטרפות נכשלה')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <PageHeader title="הקישור לא עובד" subtitle={error} />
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
        </div>
      ) : (
        <div className="mx-auto max-w-md">
          <p className="mb-3 text-muted">קודם נכנסים או נרשמים, ואז מצטרפים.</p>
          <AuthForms initialMode="newPersonal" onDone={join} />
        </div>
      )}
    </>
  )
}
