import { useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/PageHeader'
import { Stopwatch } from '../components/Stopwatch'
import { useTicker, useWakeLock } from '../hooks/useTicker'
import { useData } from '../store/useData'
import { clock } from '../utils/format'
import { sounds } from '../utils/sound'

const PRESETS = [5, 7, 10, 12, 15, 20]

/** Standalone game clock + stopwatch, for courts that only want the timer. */
export function TimerPage() {
  const sound = useData((s) => s.settings.sound)
  const [total, setTotal] = useState(10 * 60)
  const [left, setLeft] = useState(10 * 60)
  const [running, setRunning] = useState(false)
  useWakeLock(running)
  useTicker(running, (d) => setLeft((l) => Math.max(0, l - d)))

  useEffect(() => {
    if (running && left <= 0) {
      setRunning(false)
      if (sound) sounds.buzzer()
    }
  }, [left, running, sound])

  const set = (min: number) => {
    setRunning(false)
    setTotal(min * 60)
    setLeft(min * 60)
  }
  const progress = total > 0 ? left / total : 0

  return (
    <>
      <PageHeader title="שעון משחק" subtitle="ספירה לאחור עם באזר, ושעון עצר עם הקפות" />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col items-center gap-5 p-6">
          <div className="relative grid size-64 place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden="true">
              <circle cx="50" cy="50" r="45" fill="none" stroke="var(--color-panel-2)" strokeWidth="6" />
              <circle
                cx="50"
                cy="50"
                r="45"
                fill="none"
                stroke={left < 60 ? 'var(--color-bad)' : 'var(--color-ball)'}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 45}
                strokeDashoffset={2 * Math.PI * 45 * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-100"
              />
            </svg>
            <span className={`led text-6xl ${left < 60 ? 'text-bad' : ''}`}>{clock(left, true)}</span>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary min-w-32 text-lg" onClick={() => setRunning((r) => !r)} disabled={left <= 0}>
              <Icon name={running ? 'pause' : 'play'} /> {running ? 'עצירה' : 'התחלה'}
            </button>
            <button type="button" className="btn" onClick={() => set(total / 60)}>
              <Icon name="reset" size={18} /> איפוס
            </button>
          </div>
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="זמן משחק">
            {PRESETS.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={total === m * 60} onClick={() => set(m)}>
                {m} דק'
              </button>
            ))}
          </div>
        </section>
        <section className="card p-6">
          <h2 className="mb-6 text-center text-xl font-bold">שעון עצר</h2>
          <Stopwatch />
        </section>
      </div>
    </>
  )
}
