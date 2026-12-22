import { useEffect, useId, useState } from 'react'
import * as api from '../services/api'
import { shareText } from '../services/share'
import { addressToSave, publicPageUrl, suggestSlug } from '../utils/publicPage'
import { Icon } from './Icon'
import { useToast } from './Toast'

/** Admins: show the team's leagues, tables and results to anyone with a link (#/o/address). Off by default. */
export function PublicPageCard({ team }: { team: api.MyTeam }) {
  const toast = useToast((s) => s.show)
  const slugId = useId()
  const [settings, setSettings] = useState<api.TeamSettings | null>(null)
  const [slug, setSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api
      .getTeamSettings(team.id)
      .then((s) => {
        if (!live) return
        setSettings(s)
        setSlug(s.slug)
      })
      .catch(() => live && setError('לא הצלחנו לטעון את ההגדרות.'))
    return () => {
      live = false
    }
  }, [team.id])

  if (!settings) return error ? <p className="text-sm text-bad">{error}</p> : null

  const url = publicPageUrl(window.location.origin, window.location.pathname, settings.slug)
  const save = async (publicPagesEnabled: boolean) => {
    const address = addressToSave(publicPagesEnabled, slug, settings.slug)
    if ('error' in address) return setError(address.error)
    const wanted = address.slug
    setBusy(true)
    setError(null)
    try {
      const saved = await api.updateTeamSettings(team.id, { name: settings.name, publicPagesEnabled, slug: wanted })
      setSettings(saved)
      if (!publicPagesEnabled) setSlug(saved.slug)
      toast(publicPagesEnabled ? 'הדף הציבורי פעיל' : 'הדף הציבורי כבוי')
    } catch (e) {
      setError(e instanceof api.ApiError && e.status === 409 ? 'הכתובת הזאת תפוסה. נסו אחרת.' : e instanceof Error && e.message ? e.message : 'השמירה נכשלה. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="public-title">
      <h2 id="public-title" className="mb-1 text-lg font-bold">
        דף ציבורי לליגות
      </h2>
      <p className="mb-3 text-sm text-muted">
        מי שיש לו את הקישור רואה את הליגות והטורנירים: טבלאות, תוצאות ועץ, עם שמות הקבוצות. בלי שחקנים, בלי סטטיסטיקה אישית ובלי חברי הקבוצה.
      </p>
      <label htmlFor={slugId} className="label">
        כתובת הדף
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted" dir="ltr">
          #/o/
        </span>
        <input
          id={slugId}
          className="input max-w-xs"
          dir="ltr"
          value={slug}
          maxLength={40}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={error ? `${slugId}-error` : undefined}
          onChange={(e) => setSlug(e.target.value)}
          placeholder={suggestSlug(settings.name) || 'my-league'}
        />
      </div>
      {error && (
        <p id={`${slugId}-error`} role="alert" className="mt-2 text-sm text-bad">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {settings.publicPagesEnabled ? (
          <>
            <button type="button" className="btn btn-primary min-h-11" disabled={busy} onClick={() => void shareText(url).then((r) => toast(r === 'copied' ? 'הקישור הועתק' : r === 'failed' ? url : 'נשלח'))}>
              <Icon name="link" size={18} /> שיתוף הקישור
            </button>
            {slug.trim().toLowerCase() !== settings.slug && (
              <button type="button" className="btn min-h-11" disabled={busy} onClick={() => void save(true)}>
                שמירת הכתובת
              </button>
            )}
            <button type="button" className="btn btn-ghost min-h-11" disabled={busy} onClick={() => void save(false)}>
              כיבוי הדף
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary min-h-11" disabled={busy} onClick={() => void save(true)}>
            הפעלת הדף
          </button>
        )}
      </div>
    </section>
  )
}
