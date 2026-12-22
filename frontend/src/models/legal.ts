// Who runs the service, for the terms of use and the accessibility statement. The accessibility regulations
// (Equal Rights for Persons with Disabilities, service accessibility regs, reg. 35) require a named contact.
// Fill these in before the pages go live; while a value is null the page says the detail is on its way.

export interface LegalContact {
  /** The operator: a person's name or a business name. */
  operator: string | null
  /** The accessibility coordinator's name. */
  accessibilityCoordinator: string | null
  /** Where to write about the terms, accessibility or anything else. */
  email: string | null
  phone: string | null
}

export const LEGAL_CONTACT: LegalContact = {
  operator: null,
  accessibilityCoordinator: null,
  email: 'eden.izh.alon@gmail.com',
  phone: null,
}

/** Shown on each page; change it whenever the page's content changes. */
export const TERMS_UPDATED = '2026-12-22'
export const ACCESSIBILITY_UPDATED = '2026-12-22'

/** "22 בדצמבר 2026" from "2026-12-22". */
export function hebrewDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
