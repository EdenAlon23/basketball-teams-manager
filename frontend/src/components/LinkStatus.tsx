import * as api from '../services/api'
import { friendlyError } from '../utils/accountValidation'
import { isBadLink } from '../utils/retry'
import { PageHeader } from './PageHeader'

/** What a page opened from a shared link shows until its data arrives: loading, a server waking up, or a failure. */
export function LinkStatus({ error, waiting, onRetry, loading, badLink }: { error: unknown; waiting: boolean; onRetry: () => void; loading: string; badLink: string }) {
  if (!error)
    return (
      <p className="text-muted" role="status">
        {waiting ? 'השרת מתעורר, זה לוקח עד דקה. הדף ייפתח לבד, אין צורך לרענן.' : loading}
      </p>
    )
  const status = error instanceof api.ApiError ? error.status : null
  if (status !== null && isBadLink(status)) return <PageHeader title="הקישור לא עובד" subtitle={badLink} />
  return (
    <>
      <PageHeader title="אי אפשר לפתוח כרגע" subtitle={`${error instanceof api.ApiError ? friendlyError(error.status, error.message) : 'משהו השתבש.'} הקישור עצמו בסדר.`} />
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        לנסות שוב
      </button>
    </>
  )
}
