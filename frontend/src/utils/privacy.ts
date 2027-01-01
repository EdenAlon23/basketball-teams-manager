import { PRIVACY_POLICY_VERSION, type ConsentDraft, type PrivacyConsent } from '../models/privacy'
import { localDate } from './format'

/** The first thing missing from the consent fields, in Hebrew, or null when they can be sent. */
export function consentError(draft: ConsentDraft): string | null {
  if (draft.age === null) return 'בחרו אם את/ה מעל גיל 18'
  if (draft.age === 'minor' && !draft.guardian) return 'מתחת לגיל 18 צריך אישור של הורה או אפוטרופוס'
  if (!draft.accepted) return 'כדי להמשיך צריך לאשר את מדיניות הפרטיות'
  return null
}

/** The body the server expects. Call only after consentError returned null. */
export function toConsent(draft: ConsentDraft): PrivacyConsent {
  const isAdult = draft.age === 'adult'
  return { policyVersion: PRIVACY_POLICY_VERSION, isAdult, guardianConsent: !isAdult && draft.guardian }
}

/**
 * A signed-in account that hasn't accepted the current policy (made before it existed, or before it changed).
 * An older server sends no version at all (undefined): then there is nothing to accept yet.
 */
export function needsPolicyAcceptance(user: { privacyPolicyVersion?: string | null } | null): boolean {
  if (!user || user.privacyPolicyVersion === undefined) return false
  return user.privacyPolicyVersion !== PRIVACY_POLICY_VERSION
}

/** A file name for the "my data" download, e.g. pickup-my-data-dani-2026-12-22.json. */
export function exportFileName(username: string | null, now: Date): string {
  const safe = (username ?? 'account').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 32) || 'account'
  return `pickup-my-data-${safe}-${localDate(now)}.json`
}
