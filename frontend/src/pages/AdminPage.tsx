import { useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ConfirmButton } from '../components/ConfirmButton'
import { Icon } from '../components/Icon'
import { Empty, PageHeader } from '../components/PageHeader'
import { useToast } from '../components/Toast'
import { GAME_FORMATS, type GameFormat, type Settings } from '../models'
import { parseBackup, serializeBackup } from '../services/backup'
import { buildDemoData } from '../services/demo'
import { usePermissions } from '../store/useAccount'
import { exportAll, usePhotos, useData } from '../store/useData'
import { sha256Hex } from '../utils/crypto'
import { todayLocal } from '../utils/format'
import { FORMAT_LABEL, SCORING_LABEL } from '../utils/labels'

// Admin unlock lives in memory only: reloading the page locks it again.
let unlockedThisSession = false

export function AdminPage() {
  const perms = usePermissions()
  if (!perms.manageTeam)
    return (
      <Empty title="הניהול פתוח למנהלי הקבוצה">
        <p className="text-muted">אפשר לבקש ממנהל הקבוצה תפקיד של מנהל קבוצה בעמוד החשבון.</p>
      </Empty>
    )
  return <AdminArea />
}

function AdminArea() {
  const pinHash = useData((s) => s.settings.adminPinHash)
  const [unlocked, setUnlocked] = useState(unlockedThisSession || pinHash === null)
  if (!unlocked && pinHash)
    return (
      <PinGate
        hash={pinHash}
        onOk={() => {
          unlockedThisSession = true
          setUnlocked(true)
        }}
      />
    )
  return <AdminPanel />
}

function PinGate({ hash, onOk }: { hash: string; onOk: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if ((await sha256Hex(pin)) === hash) onOk()
    else {
      setError(true)
      setPin('')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="card mx-auto mt-10 grid max-w-sm gap-4 p-6 text-center">
      <Icon name="admin" size={40} className="mx-auto text-ball" />
      <h1 className="text-2xl font-black">עמוד ניהול</h1>
      <label htmlFor="pin" className="text-muted">
        הקוד של המנהל
      </label>
      <input
        id="pin"
        className="input text-center text-2xl tracking-[0.5em]"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
      />
      {error && (
        <p role="alert" className="text-bad">
          קוד שגוי
        </p>
      )}
      <button type="submit" className="btn btn-primary">
        כניסה
      </button>
    </form>
  )
}

function AdminPanel() {
  const settings = useData((s) => s.settings)
  const counts = useData(useShallow((s) => ({ players: s.players.length, nights: s.nights.length, games: s.games.length })))
  const { updateSettings, replaceAll, resetAll } = useData()
  const replacePhotos = usePhotos((s) => s.replacePhotos)
  const toast = useToast((s) => s.show)
  const [newPin, setNewPin] = useState('')
  const [importText, setImportText] = useState<string | null>(null)

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => updateSettings({ [k]: v } as Partial<Settings>)

  const backup = serializeBackup(exportAll())
  const sizeKb = Math.round(new Blob([backup]).size / 1024)

  const download = () => {
    const url = URL.createObjectURL(new Blob([backup], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `pickup-basketball-backup-${todayLocal()}.json`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const applyImport = (text: string) => {
    const r = parseBackup(text)
    if (!r.ok) {
      toast(r.error)
      return
    }
    const { photos, ...data } = r.data
    replaceAll({ ...data, settings: { ...data.settings, adminPinHash: settings.adminPinHash, introSeen: true } })
    replacePhotos(photos)
    setImportText(null)
    toast(`נטענו ${data.players.length} שחקנים ו-${data.games.length} משחקים`)
  }

  return (
    <>
      <PageHeader title="ניהול" subtitle={`${counts.players} שחקנים · ${counts.nights} מפגשים · ${counts.games} משחקים · ${sizeKb} KB`} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card grid gap-4 p-5">
          <h2 className="text-xl font-bold">ברירות מחדל למשחק</h2>
          <fieldset>
            <legend className="label">סוג משחק</legend>
            <div className="flex flex-wrap gap-2">
              {GAME_FORMATS.map((f: GameFormat) => (
                <button key={f} type="button" className="chip" aria-pressed={settings.defaultFormat === f} onClick={() => set('defaultFormat', f)}>
                  {FORMAT_LABEL[f]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">ספירת נקודות</legend>
            <div className="flex flex-wrap gap-2">
              {(['classic', 'street'] as const).map((s) => (
                <button key={s} type="button" className="chip" aria-pressed={settings.defaultScoring === s} onClick={() => set('defaultScoring', s)}>
                  {SCORING_LABEL[s]}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <NumberField id="s-min" label="דקות למשחק" value={settings.defaultGameMinutes} min={0} max={60} onChange={(v) => set('defaultGameMinutes', v)} />
            <NumberField
              id="s-target"
              label="משחקים עד"
              value={settings.defaultTargetScore ?? 0}
              min={0}
              max={200}
              onChange={(v) => set('defaultTargetScore', v === 0 ? null : v)}
            />
            <NumberField id="s-fouls" label="עבירות עד הרחקה" value={settings.foulLimit} min={1} max={20} onChange={(v) => set('foulLimit', v)} />
            <NumberField id="s-shot" label="שעון זריקה (0 = כבוי)" value={settings.shotClockSec} min={0} max={60} onChange={(v) => set('shotClockSec', v)} />
          </div>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 accent-ball" checked={settings.sound} onChange={(e) => set('sound', e.target.checked)} />
            צלילים (באזר, שריקה, סל)
          </label>
          <button
            type="button"
            className="btn justify-self-start"
            onClick={() => {
              try {
                sessionStorage.removeItem('hoops-night:intro-played')
              } catch {
                /* ignore */
              }
              window.location.reload()
            }}
          >
            להציג שוב את הנפשת הפתיחה
          </button>
        </section>

        <section className="card grid content-start gap-4 p-5">
          <h2 className="text-xl font-bold">גיבוי והעברה בין מכשירים</h2>
          <p className="text-sm text-muted">
            כל הנתונים נשמרים בדפדפן של המכשיר הזה. כדי להעביר לטלפון אחר או לשמור עותק: מורידים גיבוי וטוענים אותו במכשיר השני.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={download}>
              הורדת גיבוי
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                navigator.clipboard.writeText(backup).then(
                  () => toast('הגיבוי הועתק'),
                  () => toast('ההעתקה נחסמה'),
                )
              }
            >
              העתקה
            </button>
            <label className="btn cursor-pointer">
              טעינת גיבוי
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  if (f.size > 8_000_000) return toast('הקובץ גדול מדי')
                  void f.text().then(setImportText)
                }}
              />
            </label>
          </div>
          {importText !== null && (
            <div className="rounded-xl border border-ball p-3">
              <p className="mb-2 font-bold">טעינת הגיבוי תחליף את כל הנתונים במכשיר הזה.</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary" onClick={() => applyImport(importText)}>
                  להחליף
                </button>
                <button type="button" className="btn" onClick={() => setImportText(null)}>
                  ביטול
                </button>
              </div>
            </div>
          )}

          <hr className="border-line" />
          <h2 className="text-xl font-bold">נתוני דוגמה</h2>
          <p className="text-sm text-muted">15 שחקנים ושני מפגשים מדומים, כדי לראות את הסטטיסטיקות וה-MVP בפעולה.</p>
          <ConfirmButton
            label="טעינת נתוני דוגמה"
            className="btn justify-self-start"
            title="לטעון נתוני דוגמה?"
            body="הנתונים הנוכחיים במכשיר יוחלפו בנתוני דוגמה."
            confirmLabel="טעינה"
            onConfirm={() => {
              const demo = buildDemoData()
              const { photos, ...data } = demo
              replaceAll({ ...data, settings: { ...settings, introSeen: true } })
              replacePhotos(photos)
              toast('נטענו נתוני דוגמה')
            }}
          />
        </section>

        <section className="card grid content-start gap-4 p-5">
          <h2 className="text-xl font-bold">קוד מנהל</h2>
          <p className="text-sm text-muted">נועל את עמוד הניהול במכשיר הזה (למשל כשהטלפון עובר יד בין שחקנים). הקוד נשמר מוצפן (SHA-256), לא כטקסט.</p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!/^\d{4,8}$/.test(newPin)) return toast('קוד של 4 עד 8 ספרות')
              void sha256Hex(newPin).then((h) => {
                set('adminPinHash', h)
                unlockedThisSession = true
                setNewPin('')
                toast('הקוד נשמר')
              })
            }}
          >
            <input
              className="input max-w-40"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              placeholder="4-8 ספרות"
              aria-label="קוד חדש"
              maxLength={8}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            />
            <button type="submit" className="btn">
              {settings.adminPinHash ? 'החלפת קוד' : 'הגדרת קוד'}
            </button>
            {settings.adminPinHash && (
              <button type="button" className="btn btn-ghost text-muted" onClick={() => set('adminPinHash', null)}>
                הסרת קוד
              </button>
            )}
          </form>
        </section>

        <section className="card grid content-start gap-4 border-bad/40 p-5">
          <h2 className="text-xl font-bold text-bad">איפוס</h2>
          <p className="text-sm text-muted">מוחק את כל השחקנים, התמונות, המפגשים והמשחקים במכשיר הזה. כדאי להוריד גיבוי קודם.</p>
          <ConfirmButton
            label="מחיקת כל הנתונים"
            className="btn btn-danger justify-self-start"
            title="למחוק הכל?"
            body="כל הנתונים במכשיר יימחקו לצמיתות."
            confirmLabel="מחיקת הכל"
            onConfirm={() => {
              resetAll()
              replacePhotos({})
              toast('הנתונים נמחקו')
            }}
          />
        </section>
      </div>
    </>
  )
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))))
        }}
      />
    </div>
  )
}
