// The privacy policy the app shows, and what a person agrees to. Mirrors Pickup.Core PrivacyPolicy / PrivacyConsent.

/** Bump together with PrivacyPolicy.CurrentVersion on the server: everyone is asked to accept again. */
export const PRIVACY_POLICY_VERSION = '2026-12-22'

/** Where privacy questions and requests go (shown on the policy page). */
export const PRIVACY_CONTACT_EMAIL = 'eden.izh.alon@gmail.com'

export type AgeGroup = 'adult' | 'minor'

export interface PrivacyConsent {
  policyVersion: string
  isAdult: boolean
  guardianConsent: boolean
}

/** What the consent fields hold while a form is being filled in. */
export interface ConsentDraft {
  accepted: boolean
  age: AgeGroup | null
  guardian: boolean
}

export const EMPTY_CONSENT: ConsentDraft = { accepted: false, age: null, guardian: false }
