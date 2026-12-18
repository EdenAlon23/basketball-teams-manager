import type { Game, GameFormat, Id, Side } from '../models'

/** Players on court per side: 5 in 5v5, 3 in 3v3. */
export const playersPerSide = (format: GameFormat): number => Number(format.split('v')[0]) || 5

export interface LineupDraft {
  home: Id[]
  away: Id[]
  /** Starters of both sides. */
  starters: Id[]
}

/** Why this lineup can't start the game (Hebrew, for the screen), or null when it is good to go. */
export function lineupError(draft: LineupDraft, perSide: number): string | null {
  const both = draft.home.filter((id) => draft.away.includes(id))
  if (both.length) return 'אותו שחקן לא יכול לשחק בשתי הקבוצות'
  for (const side of ['home', 'away'] as const) {
    const roster = draft[side]
    if (roster.length === 0) return 'בכל קבוצה צריך לפחות שחקן אחד'
    const starters = draft.starters.filter((id) => roster.includes(id)).length
    if (starters === 0) return 'בחרו לפחות שחקן פותח אחד בכל קבוצה'
    if (starters > perSide) return `בהרכב הפותח עד ${perSide} שחקנים בכל קבוצה`
  }
  if (draft.starters.some((id) => !draft.home.includes(id) && !draft.away.includes(id))) return 'שחקן פותח חייב להיות ברשימת הקבוצה'
  return null
}

/**
 * The starting point of the lineup screen from what the game holds now: a player listed on both sides
 * (a saved team sharing players with the other) stays on the home side only, and each side's first
 * players fill the starting five.
 */
export function initialLineup(game: Pick<Game, 'home' | 'away' | 'onCourt' | 'format'>): LineupDraft {
  const home = [...new Set(game.home.playerIds)]
  const away = [...new Set(game.away.playerIds)].filter((id) => !home.includes(id))
  const n = playersPerSide(game.format)
  const pick = (roster: Id[]) => {
    const marked = roster.filter((id) => game.onCourt.includes(id)).slice(0, n)
    return marked.length && marked.length < roster.length ? marked : roster.slice(0, n)
  }
  return { home, away, starters: [...pick(home), ...pick(away)] }
}

/** The lineup screen is shown until the lineup is confirmed, and only before the first event or second. */
export const needsLineup = (game: Game): boolean => game.status !== 'final' && game.lineupSet !== true && game.events.length === 0 && game.elapsedSec === 0

export const sideOfPlayer = (game: Pick<Game, 'home' | 'away'>, id: Id): Side | null =>
  game.home.playerIds.includes(id) ? 'home' : game.away.playerIds.includes(id) ? 'away' : null

/**
 * A substitution: `inId` comes on from the bench, `outId` (if any) goes to the bench. Both must be on the same
 * side; without `outId` the side must have a free spot. Returns the new on-court list, or null if not allowed.
 */
export function substitute(game: Pick<Game, 'home' | 'away' | 'onCourt' | 'format'>, inId: Id, outId: Id | null): Id[] | null {
  const side = sideOfPlayer(game, inId)
  if (!side || game.onCourt.includes(inId)) return null
  if (outId !== null && (sideOfPlayer(game, outId) !== side || !game.onCourt.includes(outId))) return null
  const onSide = game.onCourt.filter((id) => game[side].playerIds.includes(id)).length
  if (outId === null && onSide >= playersPerSide(game.format)) return null
  return [...game.onCourt.filter((id) => id !== outId), inId]
}
