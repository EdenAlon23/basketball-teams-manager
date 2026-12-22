import { describe, expect, it } from 'vitest'
import { EMPTY_CONSENT, PRIVACY_POLICY_VERSION } from '../src/models/privacy'
import { consentError, exportFileName, needsPolicyAcceptance, toConsent } from '../src/utils/privacy'

describe('sign-up consent', () => {
  it('asks for the age group, a guardian under 18, and the policy, in that order', () => {
    expect(consentError(EMPTY_CONSENT)).toMatch(/18/)
    expect(consentError({ accepted: true, age: 'minor', guardian: false })).toMatch(/הורה/)
    expect(consentError({ accepted: false, age: 'adult', guardian: false })).toMatch(/מדיניות/)
    expect(consentError({ accepted: true, age: 'adult', guardian: false })).toBeNull()
    expect(consentError({ accepted: true, age: 'minor', guardian: true })).toBeNull()
  })

  it('sends the current policy version, and a guardian OK only for a minor', () => {
    expect(toConsent({ accepted: true, age: 'adult', guardian: true })).toEqual({ policyVersion: PRIVACY_POLICY_VERSION, isAdult: true, guardianConsent: false })
    expect(toConsent({ accepted: true, age: 'minor', guardian: true })).toEqual({ policyVersion: PRIVACY_POLICY_VERSION, isAdult: false, guardianConsent: true })
  })
})

describe('accepting the policy later', () => {
  it('asks an account with no or an old version, never one from an older server', () => {
    expect(needsPolicyAcceptance(null)).toBe(false)
    expect(needsPolicyAcceptance({})).toBe(false)
    expect(needsPolicyAcceptance({ privacyPolicyVersion: null })).toBe(true)
    expect(needsPolicyAcceptance({ privacyPolicyVersion: '2020-01-01' })).toBe(true)
    expect(needsPolicyAcceptance({ privacyPolicyVersion: PRIVACY_POLICY_VERSION })).toBe(false)
  })
})

describe('the "my data" file', () => {
  it('is named after the username and the day, with nothing unsafe in it', () => {
    const day = new Date('2026-12-22T10:00:00Z')
    expect(exportFileName('דני', day)).toBe('pickup-my-data-דני-2026-12-22.json')
    expect(exportFileName('a/b\\c', day)).toBe('pickup-my-data-a-b-c-2026-12-22.json')
    expect(exportFileName(null, day)).toBe('pickup-my-data-account-2026-12-22.json')
  })
})
