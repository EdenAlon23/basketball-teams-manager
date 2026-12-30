/** mm:ss for clocks; tenths under 10 seconds like a real scoreboard when `tenths` is set. */
export function clock(totalSec: number, tenths = false): string {
  const s = Math.max(0, totalSec)
  if (tenths && s < 10) return s.toFixed(1)
  const whole = Math.ceil(s - 1e-9)
  const m = Math.floor(whole / 60)
  const r = whole % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

export function minutes(seconds: number): string {
  return (seconds / 60).toFixed(seconds >= 600 ? 0 : 1)
}

/** "+7" / "-3" that keeps its sign on the left inside Hebrew text (without the mark it renders as "7+"). */
export function signed(n: number): string {
  return `\u200E${n > 0 ? '+' : ''}${n}`
}

/**
 * A result next to two team names. The spaces matter: "28-25" is one left-to-right number in Hebrew text, which puts the
 * first team's points beside the second team; "28 - 25" follows the reading direction like the names do.
 */
export function scoreText(first: number, second: number): string {
  return `${first} - ${second}`
}

export function pctText(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`
}

export function oneDecimal(v: number | null): string {
  return v === null ? '—' : v.toFixed(1)
}

/** Local calendar date as YYYY-MM-DD (toISOString would shift it to UTC). */
export const todayLocal = (): string => localDate(new Date())

export const localDate = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function dateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
}
