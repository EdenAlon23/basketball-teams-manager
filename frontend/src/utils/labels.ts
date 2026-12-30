import type { Hand, Strength, GameFormat, Position, ScoringSystem, ShuffleMode, StatKind, TeamColor } from '../models'

export const POSITION_LABEL: Record<Position, string> = {
  PG: 'רכז',
  SG: 'קלע',
  SF: 'פורוורד קטן',
  PF: 'פורוורד כבד',
  C: 'סנטר',
}

export const FORMAT_LABEL: Record<GameFormat, string> = {
  '1v1': '1 על 1',
  '2v2': '2 על 2',
  // The trailing right-to-left mark keeps "5X5 · 10" in reading order; without it the number jumps before the format.
  '3v3': '3X3\u200F',
  '4v4': '4 על 4',
  '5v5': '5X5\u200F',
}

export const SCORING_LABEL: Record<ScoringSystem, string> = {
  classic: 'קלאסי (2/3)',
  street: 'רחוב (1/2)',
}

export const SHUFFLE_LABEL: Record<ShuffleMode, { title: string; hint: string }> = {
  balanced: { title: 'מאוזן', hint: 'לפי רמת שחקנים, הכי הוגן' },
  positions: {
    title: 'לפי עמדות',
    hint: 'גארדים, פורוורדים וסנטרים מתחלקים שווה',
  },
  random: { title: 'אקראי', hint: 'הגרלה נקייה' },
}

export const STAT_LABEL: Record<StatKind, string> = {
  made1: 'עונשין',
  made2: 'סל 2',
  made3: 'שלשה',
  miss2: 'החטאה',
  miss3: 'החטאת 3',
  reb: 'ריבאונד',
  ast: 'אסיסט',
  stl: 'חטיפה',
  blk: 'חסימה',
  tov: 'איבוד',
  foul: 'עבירה',
}

export const COLOR_LABEL: Record<TeamColor, string> = {
  orange: 'כתום',
  blue: 'כחול',
  red: 'אדום',
  green: 'ירוק',
  purple: 'סגול',
  yellow: 'צהוב',
  white: 'לבן',
  black: 'שחור',
}

/** Tailwind needs full class names at build time, so team colors map to literal classes. */
export const TEAM_BG: Record<TeamColor, string> = {
  orange: 'bg-team-orange',
  blue: 'bg-team-blue',
  red: 'bg-team-red',
  green: 'bg-team-green',
  purple: 'bg-team-purple',
  yellow: 'bg-team-yellow',
  white: 'bg-team-white',
  black: 'bg-team-black',
}
export const TEAM_TEXT: Record<TeamColor, string> = {
  orange: 'text-team-orange',
  blue: 'text-team-blue',
  red: 'text-team-red',
  green: 'text-team-green',
  purple: 'text-team-purple',
  yellow: 'text-team-yellow',
  white: 'text-team-white',
  black: 'text-muted',
}
export const TEAM_BORDER: Record<TeamColor, string> = {
  orange: 'border-team-orange',
  blue: 'border-team-blue',
  red: 'border-team-red',
  green: 'border-team-green',
  purple: 'border-team-purple',
  yellow: 'border-team-yellow',
  white: 'border-team-white',
  black: 'border-team-black',
}
/** Readable ink on top of each team color. */
export const TEAM_ON: Record<TeamColor, string> = {
  orange: 'text-ball-ink',
  blue: 'text-ink',
  red: 'text-ink',
  green: 'text-ball-ink',
  purple: 'text-ink',
  yellow: 'text-ball-ink',
  white: 'text-ball-ink',
  black: 'text-ink',
}

export const SIM_DIM_LABEL: Record<string, string> = {
  pts: 'נקודות',
  reb: 'ריבאונדים',
  ast: 'אסיסטים',
  stl: 'חטיפות',
  blk: 'חסימות',
  tov: 'איבודים',
  fouls: 'עבירות',
  tpm: 'שלשות',
  fga: 'זריקות',
}

export const TEAM_NAME_BY_COLOR: Record<TeamColor, string> = {
  orange: 'הכתומים',
  blue: 'הכחולים',
  red: 'האדומים',
  green: 'הירוקים',
  purple: 'הסגולים',
  yellow: 'הצהובים',
  white: 'הלבנים',
  black: 'השחורים',
}

/** Ready-made scouting traits; the editor also accepts free text. */
export const TRAIT_PRESETS = [
  'אל תתנו לו לזרוק',
  'אסור לכדרר נגדו',
  'תכריחו אותו לשמאל',
  'תכריחו אותו לימין',
  'לא זורק מבחוץ, תנו לו מרחק',
  'נכנס לסל בכל הזדמנות',
  'תמיד מחפש מסירה',
  'אל תעזרו עליו, הוא מוסר',
  'מגן לוחץ, תשמרו על הכדור',
  'רץ ראשון למתפרצת',
  'זורק מהר מהפינה',
  'בוקס אאוט חובה',
  'מתעייף אחרי 10 דקות',
  'מתלונן על כל עבירה',
] as const

export const HAND_LABEL: Record<Hand, string> = {
  right: 'ימני',
  left: 'שמאלי',
  both: 'דו-ידי',
}

export const STRENGTH_LABEL: Record<Strength, string> = {
  three: 'זריקה לשלוש',
  drive: 'חדירה לסל',
  midrange: 'חצי מרחק',
  catchShoot: 'קליעה מתפיסה',
  finishing: 'סיום ליד הסל',
  post: 'משחק בצבע',
  freeThrows: 'זריקות עונשין',
  handles: 'כדרור',
  passing: 'מסירה',
  pickAndRoll: 'פיק אנד רול',
  courtVision: 'קריאת משחק',
  transition: 'מתפרצות',
  defense: 'הגנה',
  perimeterD: 'הגנה על הקלע',
  steals: 'חטיפות',
  blocks: 'חסימות',
  rebound: 'ריבאונד',
  offRebound: 'ריבאונד התקפה',
  athleticism: 'ניתור ואתלטיות',
  speed: 'מהירות',
  stamina: 'סיבולת',
  leadership: 'מנהיגות',
  clutch: "קלאץ'",
}
