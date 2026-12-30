import { useState, type FormEvent } from 'react'
import { locationError } from '../utils/maps'
import { useNavigate } from 'react-router'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { PlayerEditor } from '../components/PlayerEditor'
import { FORMAT_DEFAULTS, PLAYERS_PER_SIDE } from '../domain/rules'
import { ClockRulesFields, minutesLabel } from '../components/ClockRulesFields'
import { GAME_FORMATS, type GameFormat, type Night, type PeriodCount, type ScoringSystem } from '../models'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { useData } from '../store/useData'
import { dateLabel, todayLocal } from '../utils/format'
import { FORMAT_LABEL, SCORING_LABEL } from '../utils/labels'

export function NewNightPage() {
  const navigate = useNavigate()
  const players = useData((s) => s.players)
  const settings = useData((s) => s.settings)
  const createNight = useData((s) => s.createNight)
  // The same group usually plays the same game at the same place: one tap copies the previous session.
  const previous = useData((s) => s.nights[0])

  const [title, setTitle] = useState('מפגש כדורסל')
  const [date, setDate] = useState(todayLocal())
  const [location, setLocation] = useState('')
  const [format, setFormat] = useState<GameFormat>(settings.defaultFormat)
  const [minutes, setMinutes] = useState(FORMAT_DEFAULTS[settings.defaultFormat].minutes)
  const [target, setTarget] = useState<string>(String(FORMAT_DEFAULTS[settings.defaultFormat].target ?? ''))
  const [scoring, setScoring] = useState<ScoringSystem>(FORMAT_DEFAULTS[settings.defaultFormat].scoring)
  const [periods, setPeriods] = useState<PeriodCount>(1)
  const [shotClock, setShotClock] = useState(settings.shotClockSec)
  const [attending, setAttending] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toast = useToast((s) => s.show)

  const pickFormat = (f: GameFormat) => {
    setFormat(f)
    setMinutes(FORMAT_DEFAULTS[f].minutes)
    setTarget(String(FORMAT_DEFAULTS[f].target ?? ''))
    setScoring(FORMAT_DEFAULTS[f].scoring)
  }

  const toggle = (id: string) =>
    setAttending((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const copyPrevious = (from: Night) => {
    const known = new Set(players.map((p) => p.id))
    setTitle(from.title)
    setLocation(from.location)
    setFormat(from.format)
    setMinutes(from.gameMinutes)
    setTarget(from.targetScore === null ? '' : String(from.targetScore))
    setScoring(from.scoring)
    setPeriods(from.periods ?? 1)
    setShotClock(from.shotClockSec ?? settings.shotClockSec)
    setAttending(new Set(from.attendeeIds.filter((id) => known.has(id))))
    toast('הועתק. אפשר לשנות מה שצריך.')
  }

  const need = PLAYERS_PER_SIDE[format] * 2

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = target.trim() === '' ? null : Number(target)
    if (!title.trim()) return setError('צריך שם למפגש')
    const placeError = locationError(location)
    if (placeError) return setError(placeError)
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60) return setError('זמן משחק בין 0 ל-60 דקות')
    if (t !== null && (!Number.isInteger(t) || t < 1 || t > 200)) return setError('ניקוד יעד בין 1 ל-200, או ריק')
    const id = createNight({
      title: title.trim().slice(0, 80),
      date,
      location: location.trim(),
      format,
      scoring,
      gameMinutes: minutes,
      periods,
      shotClockSec: shotClock,
      targetScore: t,
      shuffleMode: 'balanced',
      attendeeIds: [...attending],
    })
    navigate(`/nights/${id}`)
  }

  return (
    <>
      <form onSubmit={submit} noValidate>
        <PageHeader title="מפגש חדש" subtitle="סוג משחק, מי הגיע, ויאללה לחלק קבוצות" />

        {previous && (
          <button
            type="button"
            className="card mb-4 flex w-full items-center gap-3 p-4 text-start transition hover:border-ball"
            onClick={() => copyPrevious(previous)}
          >
            <Icon name="undo" className="shrink-0 text-ball" />
            <span className="min-w-0 flex-1">
              <b className="block">כמו בפעם הקודמת</b>
              <span className="block truncate text-sm text-muted">
                {previous.title} · {dateLabel(previous.date)} · {previous.attendeeIds.length} שחקנים
              </span>
            </span>
          </button>
        )}

        <section className="card mb-4 p-5">
          <h2 className="mb-3 text-lg font-bold">סוג משחק</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {GAME_FORMATS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={format === f}
                onClick={() => pickFormat(f)}
                className="rounded-xl border border-line bg-panel-2 p-3 text-center transition aria-pressed:scale-[1.03] aria-pressed:border-ball aria-pressed:bg-ball aria-pressed:text-ball-ink"
              >
                <span className="block text-xl font-black whitespace-nowrap sm:text-2xl">{FORMAT_LABEL[f]}</span>
                <span className="text-xs opacity-80">{PLAYERS_PER_SIDE[f] * 2} שחקנים</span>
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="nn-min">
                {minutesLabel(periods)}
              </label>
              <input id="nn-min" className="input" type="number" min={0} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
            </div>
            <div>
              <label className="label" htmlFor="nn-target">
                משחקים עד (נקודות)
              </label>
              <input
                id="nn-target"
                className="input"
                inputMode="numeric"
                placeholder="בלי יעד"
                value={target}
                onChange={(e) => setTarget(e.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            </div>
            <fieldset>
              <legend className="label">ספירת נקודות</legend>
              <div className="flex flex-wrap gap-2">
                {(['classic', 'street'] as const).map((s) => (
                  <button key={s} type="button" className="chip" aria-pressed={scoring === s} onClick={() => setScoring(s)}>
                    {SCORING_LABEL[s]}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="mt-4">
            <ClockRulesFields idPrefix="nn" periods={periods} onPeriods={setPeriods} shotClock={shotClock} onShotClock={setShotClock} />
          </div>
        </section>

        <section className="card mb-4 grid gap-4 p-5 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="nn-title">
              שם המפגש
            </label>
            <input id="nn-title" className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="nn-date">
              תאריך
            </label>
            <input id="nn-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="nn-loc">
              מקום
            </label>
            <input id="nn-loc" className="input" placeholder="כתובת, מגרש או קישור למפה" value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
        </section>

        <section className="card mb-4 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">
              מי הגיע? <span className="text-ball">{attending.size}</span>
              <span className="ms-2 text-sm font-normal text-muted">
                {attending.size < need ? `צריך ${need} למשחק מלא` : `מספיק ל-${Math.floor(attending.size / (need / 2))} קבוצות`}
              </span>
            </h2>
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={() => setAttending(new Set(players.map((p) => p.id)))}>
                כולם
              </button>
              <button type="button" className="btn" onClick={() => setAttending(new Set())}>
                ניקוי
              </button>
              <button type="button" className="btn" onClick={() => setAdding(true)}>
                + שחקן
              </button>
            </div>
          </div>
          {players.length === 0 && <p className="text-muted">אין עדיין שחקנים במאגר. הוסיפו עם "+ שחקן".</p>}
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {players.map((p) => {
              const on = attending.has(p.id)
              return (
                <li key={p.id}>
                  <button type="button" aria-pressed={on} onClick={() => toggle(p.id)} className="pick">
                    <Avatar playerId={p.id} name={p.name} />
                    <span className="text-sm font-semibold">{p.name}</span>
                    <span className="text-xs text-muted">{p.position}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {/* An empty session is fine: open it ahead of time, send the "are you coming" link, pick the players on the day. */}
        {attending.size < 2 && <p className="mb-3 text-sm text-muted">אפשר לפתוח מפגש ריק, לשלוח לקבוצה קישור לאישור הגעה בווצאפ, ולצרף את המגיעים אחר כך.</p>}
        {/* On a phone the form is long: the way forward stays in reach above the navigation bar. */}
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 grid gap-2 md:static">
          {error && (
            <p role="alert" className="rounded-xl border border-bad bg-panel px-3 py-2 font-medium text-bad">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary w-full text-lg sm:w-auto sm:justify-self-start">
            {attending.size >= 2 ? `יצירת מפגש עם ${attending.size} שחקנים` : 'פתיחת מפגש ואיסוף אישורי הגעה'}
          </button>
        </div>
      </form>
      {/* Outside the session form: a form nested in a form is invalid HTML and swallowed the editor's submit. */}
      <PlayerEditor open={adding} player={null} onClose={() => setAdding(false)} />
    </>
  )
}
