import type { ResultChangeDto, ScoreDto } from '../services/leagueApi'

// The score is isolated right-to-left, so the home score sits on the right like the home team's name in
// "home נגד away" above it, and the hyphen of "מ-" or "ל-" beside it can't reorder its digits.
const RLI = '\u2067'
const PDI = '\u2069'
const score = (s: ScoreDto): string => `${RLI}${s.home}–${s.away}${PDI}`

/** What happened, in one short Hebrew line (the teams and who did it are shown beside it). */
export function describeResultChange(change: Pick<ResultChangeDto, 'kind' | 'before' | 'after'>): string {
  const { kind, before, after } = change
  switch (kind) {
    case 'finished':
      return after ? `נגמר ${score(after)}` : 'נגמר'
    case 'corrected':
      return before && after ? `תוקן מ-${score(before)} ל-${score(after)}` : 'התוצאה תוקנה'
    case 'reopened':
      return before ? `נפתח מחדש (היה ${score(before)})` : 'נפתח מחדש'
    case 'cleared':
      return before ? `המשחק נמחק (היה ${score(before)})` : 'המשחק נמחק'
  }
}

/** Day, month and time in Israel's format, e.g. "22 בדצמ׳, 10:05". */
export function changeTime(at: number): string {
  return new Date(at).toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
