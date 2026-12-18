import { SHOT_CLOCK_MAX } from '../domain/clock'
import { PERIOD_COUNTS, type PeriodCount } from '../models'

const PERIOD_CHOICE: Record<PeriodCount, string> = { 1: 'משחק רצוף', 2: '2 חצאים', 4: '4 רבעים' }
const SHOT_PRESETS = [0, 14, 24, 30] as const

/** Halves/quarters and the shot clock, preset for every game of a session or a competition. */
export function ClockRulesFields({
  idPrefix,
  periods,
  onPeriods,
  shotClock,
  onShotClock,
}: {
  idPrefix: string
  periods: PeriodCount
  onPeriods: (p: PeriodCount) => void
  shotClock: number
  onShotClock: (s: number) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset>
        <legend className="label">חלוקת המשחק</legend>
        <div className="flex flex-wrap gap-2">
          {PERIOD_COUNTS.map((p) => (
            <button key={p} type="button" className="chip" aria-pressed={periods === p} onClick={() => onPeriods(p)}>
              {PERIOD_CHOICE[p]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">שעון זריקה</legend>
        <div className="flex flex-wrap items-center gap-2">
          {SHOT_PRESETS.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={shotClock === s} onClick={() => onShotClock(s)}>
              {s === 0 ? 'בלי' : s}
            </button>
          ))}
          <label className="sr-only" htmlFor={`${idPrefix}-shot`}>
            שניות בשעון הזריקה
          </label>
          <input
            id={`${idPrefix}-shot`}
            className="input w-20"
            type="number"
            min={0}
            max={SHOT_CLOCK_MAX}
            value={shotClock}
            onChange={(e) => onShotClock(Math.min(SHOT_CLOCK_MAX, Math.max(0, Math.round(Number(e.target.value) || 0))))}
          />
        </div>
      </fieldset>
    </div>
  )
}

/** Label of the minutes field: per period once the game is split. */
export const minutesLabel = (periods: PeriodCount): string =>
  periods === 4 ? 'דקות לכל רבע (0 = בלי שעון)' : periods === 2 ? 'דקות לכל חצי (0 = בלי שעון)' : 'דקות למשחק (0 = בלי שעון)'
