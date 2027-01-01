import { useState } from 'react'
import { useLocation } from 'react-router'
import { EMPTY_CONSENT, type ConsentDraft } from '../models/privacy'
import * as api from '../services/api'
import { updateUser, useAccount } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'
import { consentError, needsPolicyAcceptance, toConsent } from '../utils/privacy'
import { ConsentFields } from './ConsentFields'
import { Modal } from './Modal'

/**
 * Accounts made before the privacy policy (or before it last changed) are asked to accept it. "Later" hides it until
 * the app opens again, so nobody is stopped in the middle of scoring a game.
 */
export function PolicyGate() {
  const user = useAccount((s) => s.user)
  const status = useAccount((s) => s.status)
  const { pathname } = useLocation()
  const [later, setLater] = useState(false)
  const [draft, setDraft] = useState<ConsentDraft>(EMPTY_CONSENT)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const open = status === 'signedIn' && needsPolicyAcceptance(user) && !later && pathname !== '/privacy' && pathname !== '/auth/done'

  const accept = async () => {
    const invalid = consentError(draft)
    if (invalid) return setError(invalid)
    setBusy(true)
    setError(null)
    try {
      updateUser(await api.acceptPrivacyPolicy(toConsent(draft)))
    } catch (e) {
      setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'משהו השתבש. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title="מדיניות הפרטיות"
      onClose={() => setLater(true)}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => setLater(true)} disabled={busy}>
            אחר כך
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void accept()} disabled={busy}>
            {busy ? 'רגע...' : 'אישור'}
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">
        הוספנו מדיניות פרטיות שמסבירה איזה מידע נשמר ואיך מוחקים אותו. כדי להמשיך להשתמש בחשבון, אשרו אותה וספרו לנו אם את/ה מעל גיל 18.
      </p>
      <ConsentFields value={draft} onChange={setDraft} />
      {error && (
        <p className="mt-3 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
