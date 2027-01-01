// Client-side checks mirror the server's validators, so mistakes show at once; the server still checks everything.

export const MIN_PASSWORD = 10
const TEAM_NAME = /^[\p{L}\p{N}]+([ ._-][\p{L}\p{N}]+)*$/u

export function teamNameError(name: string): string | null {
  const n = name.trim()
  if (n.length < 3 || n.length > 32) return 'שם הקבוצה צריך להיות בין 3 ל-32 תווים'
  if (!TEAM_NAME.test(n)) return 'רק אותיות ומספרים (אפשר רווח, נקודה או מקף ביניהם)'
  return null
}

/** Profile usernames follow the same rules as team names: they share one sign-in screen. */
export function usernameError(name: string): string | null {
  return teamNameError(name)?.replace('שם הקבוצה', 'שם המשתמש') ?? null
}

export function passwordError(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `סיסמה של ${MIN_PASSWORD} תווים לפחות`
  if (password.length > 128) return 'הסיסמה ארוכה מדי'
  return null
}

export function emailError(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'כתובת מייל לא תקינה'
}

/** Turns a server error into words a player understands. */
export function friendlyError(status: number, fallback: string): string {
  switch (status) {
    case 0:
      return 'אין חיבור לשרת. נסו שוב בעוד רגע.'
    case 401:
      return 'שם משתמש או סיסמה שגויים'
    case 403:
      if (/removed you/i.test(fallback)) return 'מנהל הקבוצה הסיר אותך מהקבוצה. בקשו ממנו קישור הזמנה כדי לחזור.'
      return 'אין לך הרשאה לפעולה הזאת'
    case 409:
      // The server's words say which of the two sides collided; only one of them is about an account.
      if (/team name|username/i.test(fallback)) return 'השם הזה כבר תפוס'
      if (/account|e-mail/i.test(fallback)) return 'כבר קיים חשבון כזה'
      if (/owner/i.test(fallback)) return 'קודם הופכים חבר אחר למנהל ראשי.'
      if (/player/i.test(fallback)) return 'השחקן הזה כבר מקושר לפרופיל אחר'
      return 'מישהו אחר שינה את זה באותו רגע. נסו שוב.'
    case 404:
    case 405:
      return 'השרת עדיין לא מחובר לאתר. נסו שוב בעוד כמה דקות.'
    case 502:
    case 503:
    case 504:
      // The free API host sleeps when idle; the first request wakes it.
      return 'השרת מתעורר (זה לוקח עד דקה). נסו שוב בעוד רגע.'
    case 422:
      if (/owner/i.test(fallback)) return 'בקבוצה חייב להישאר מנהל ראשי אחד לפחות.'
      if (/full/i.test(fallback)) return 'הקישור מלא. בקשו מהמארגן קישור חדש.'
      return 'הקישור לא תקף או שפג תוקפו'
    case 423:
      return 'יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.'
    case 429:
      return 'יותר מדי ניסיונות. חכו דקה ונסו שוב.'
    default:
      return fallback || 'משהו השתבש. נסו שוב.'
  }
}

export function displayNameError(name: string): string | null {
  const n = name.trim()
  return n.length >= 2 && n.length <= 40 ? null : 'כתבו את השם שלכם (2-40 תווים)'
}

/** The code from an invite link (".../#/join/<code>") or a bare code. Null when nothing usable was pasted. */
export function parseInviteToken(input: string): string | null {
  const s = input.trim()
  const fromLink = /\/join\/([A-Za-z0-9_-]+)/.exec(s)?.[1]
  if (fromLink) return fromLink
  return /^[A-Za-z0-9_-]{16,200}$/.test(s) ? s : null
}
