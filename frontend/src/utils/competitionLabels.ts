import type { CompetitionKind, League, PlayoffSize } from '../models'
import { FORMAT_LABEL } from './labels'

export const KIND_LABEL: Record<CompetitionKind, string> = { league: 'ליגה', tournament: 'טורניר', cup: 'גביע' }

export const KIND_HINT: Record<CompetitionKind, string> = {
  league: 'כולן נגד כולן, טבלה, ובסוף אפשר פלייאוף.',
  tournament: 'בתים קטנים, ומהם עולים לעץ נוקאאוט עד הגמר.',
  cup: 'נוקאאוט מהמשחק הראשון. מפסידים, יוצאים.',
}

export const PLAYOFF_LABEL: Record<PlayoffSize, string> = {
  0: 'בלי פלייאוף',
  2: 'גמר בין שתי הראשונות',
  4: 'חצי גמר וגמר',
  6: 'שש עולות (1-2 ישר לחצי)',
  8: 'רבע גמר',
  16: 'שמינית גמר',
}

export const LEGS_LABEL: Record<1 | 2, string> = { 1: 'כל זוג פעם אחת', 2: 'בית וחוץ (פעמיים)' }

export const ADVANCE_LABEL: Record<1 | 2, string> = { 1: 'הראשונה בכל בית', 2: 'שתי הראשונות בכל בית' }

/** One line under the competition's name: what it is and how it is played. */
export function describeCompetition(l: League): string {
  const parts = [KIND_LABEL[l.kind], FORMAT_LABEL[l.format], `${l.teamIds.length} קבוצות`]
  if (l.kind === 'league') parts.push(LEGS_LABEL[l.legs], PLAYOFF_LABEL[l.playoffSize])
  if (l.kind === 'tournament') parts.push(`${l.groups.length} בתים`, ADVANCE_LABEL[l.advance])
  if (l.kind === 'cup') parts.push('נוקאאוט')
  return parts.join(' · ')
}
