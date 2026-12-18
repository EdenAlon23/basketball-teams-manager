import type { Night } from '../models'
import { dateLabel } from './format'

/** The WhatsApp message: session name, when and where, and the link. */
export function rsvpShareText(night: Pick<Night, 'title' | 'date' | 'location'>, url: string): string {
  const when = [dateLabel(night.date), night.location.trim()].filter(Boolean).join(' · ')
  return `🏀 ${night.title}\n${when}\nמאשרים הגעה כאן: ${url}`
}
