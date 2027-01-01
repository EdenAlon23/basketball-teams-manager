import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { LEGAL_CONTACT } from '../models/legal'
import { PageHeader } from './PageHeader'

/** The frame shared by the terms of use and the accessibility statement: a readable column, one card per topic. */
export function LegalPage({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <article className="mx-auto grid max-w-3xl gap-4">
      <PageHeader title={title} subtitle={subtitle} />
      {children}
      <LegalLinks />
    </article>
  )
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  const id = `legal-${title.replace(/\s+/g, '-')}`
  return (
    <section className="card grid gap-2 p-5 leading-relaxed" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** How to reach whoever runs the service; says so plainly while a detail is not filled in yet. */
export function ContactDetails({ withCoordinator = false }: { withCoordinator?: boolean }) {
  const { operator, accessibilityCoordinator, email, phone } = LEGAL_CONTACT
  const missing = <span className="text-muted">יפורסם כאן בקרוב</span>
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="font-semibold">מפעיל השירות</dt>
      <dd>{operator ?? missing}</dd>
      {withCoordinator && (
        <>
          <dt className="font-semibold">רכז/ת נגישות</dt>
          <dd>{accessibilityCoordinator ?? missing}</dd>
        </>
      )}
      <dt className="font-semibold">דוא"ל</dt>
      <dd>{email ? <a className="underline" href={`mailto:${email}`}>{email}</a> : missing}</dd>
      {phone && (
        <>
          <dt className="font-semibold">טלפון</dt>
          <dd>
            <a className="underline" href={`tel:${phone.replace(/[^\d+]/g, '')}`} dir="ltr">
              {phone}
            </a>
          </dd>
        </>
      )}
    </dl>
  )
}

/** Links to the legal pages, for the sign-in screen, the account page and the foot of each legal page. */
export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="מסמכים" className={`flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted ${className}`}>
      <Link className="inline-flex min-h-11 items-center underline-offset-4 hover:underline" to="/terms">
        תנאי שימוש
      </Link>
      <Link className="inline-flex min-h-11 items-center underline-offset-4 hover:underline" to="/privacy">
        מדיניות פרטיות
      </Link>
      <Link className="inline-flex min-h-11 items-center underline-offset-4 hover:underline" to="/accessibility">
        הצהרת נגישות
      </Link>
    </nav>
  )
}
