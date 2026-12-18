import { useState } from 'react'
import { useTicker } from '../hooks/useTicker'
import { Icon } from './Icon'

function fmt(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const cs = Math.floor((sec * 100) % 100)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

/** Stopwatch with laps (rest breaks, drills, timeouts). */
export function Stopwatch() {
  const [running, setRunning] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [laps, setLaps] = useState<number[]>([])
  useTicker(running, (d) => setElapsed((e) => e + d))

  return (
    <div className="flex flex-col items-center gap-5">
      <p className="led text-6xl md:text-7xl" aria-live="off">
        {fmt(elapsed)}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-primary min-w-28" onClick={() => setRunning((r) => !r)}>
          <Icon name={running ? 'pause' : 'play'} size={18} /> {running ? 'עצירה' : 'התחלה'}
        </button>
        <button type="button" className="btn min-w-24" disabled={!running} onClick={() => setLaps((l) => [elapsed, ...l])}>
          הקפה
        </button>
        <button
          type="button"
          className="btn min-w-24"
          disabled={running || elapsed === 0}
          onClick={() => {
            setElapsed(0)
            setLaps([])
          }}
        >
          <Icon name="reset" size={18} /> איפוס
        </button>
      </div>
      {laps.length > 0 && (
        <ol className="w-full max-w-sm divide-y divide-line rounded-xl border border-line">
          {laps.map((l, i) => (
            <li key={laps.length - i} className="flex justify-between px-4 py-2 tabular-nums">
              <span className="text-muted">הקפה {laps.length - i}</span>
              <span>{fmt(l - (laps[i + 1] ?? 0))}</span>
              <span className="text-muted">{fmt(l)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
