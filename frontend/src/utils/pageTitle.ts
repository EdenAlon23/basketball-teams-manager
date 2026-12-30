import type { League, Night, Player } from '../models'

export const APP_NAME = 'פיקאפ כדורסל'

const TITLES: Record<string, string> = {
  players: 'שחקנים',
  account: 'חשבון',
  join: 'הצטרפות לקבוצה',
  rsvp: 'אישור הגעה',
  p: 'פרופיל שחקן',
  privacy: 'מדיניות הפרטיות',
  teams: 'קבוצות קבועות',
  nights: 'מפגשים',
  leagues: 'ליגות וטורנירים',
  game: 'משחק',
  stats: 'סטטיסטיקות',
  timer: 'שעון משחק',
  admin: 'ניהול',
}

/** The browser tab, history entry and screen-reader title of a screen: the thing on it first, then the app. */
export function pageTitle(pathname: string, data: { players: Player[]; nights: Night[]; leagues: League[] }): string {
  const [section = '', id, sub] = pathname.split('/').filter(Boolean)
  const named =
    section === 'players'
      ? data.players.find((p) => p.id === id)?.name
      : section === 'nights'
        ? id === 'new'
          ? 'מפגש חדש'
          : data.nights.find((n) => n.id === id)?.title
        : section === 'leagues'
          ? data.leagues.find((l) => l.id === id)?.name
          : undefined
  const own = Object.hasOwn(TITLES, section) ? TITLES[section] : undefined
  const title = named ? (sub === 'summary' ? `סיכום: ${named}` : named) : own
  return title ? `${title} · ${APP_NAME}` : APP_NAME
}
