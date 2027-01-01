import { ApiError } from '../services/api'
import { friendlyError } from './accountValidation'

/** Words for what can go wrong with Google, Apple or an e-mail code. */
export function signInError(e: unknown): string {
  if (!(e instanceof ApiError)) return 'משהו השתבש. נסו שוב.'
  const provider = /Google|Apple/.exec(e.message)?.[0]
  if (/sign-in expired/i.test(e.message)) return 'עבר יותר מדי זמן. התחילו את הכניסה מחדש.'
  if (e.status === 429 && /codes/i.test(e.message)) return 'נשלחו יותר מדי קודים לכתובת הזאת. נסו שוב מאוחר יותר.'
  if (e.status === 400) {
    if (/code is wrong/i.test(e.message)) return 'הקוד שגוי. בדקו במייל ונסו שוב.'
    if (/password is wrong/i.test(e.message)) return 'הסיסמה שגויה'
    if (/confirm it is you/i.test(e.message)) return 'עבר יותר מדי זמן. צריך לאמת שוב שזה את/ה.'
    if (/too common/i.test(e.message)) return 'הסיסמה הזאת נפוצה מדי. בחרו אחרת.'
    if (/privacy policy changed/i.test(e.message)) return 'מדיניות הפרטיות התעדכנה. רעננו את הדף ונסו שוב.'
    if (/email/i.test(e.message)) return 'כתובת מייל לא תקינה'
  }
  if (e.status === 409) {
    if (/already linked to another user/i.test(e.message)) return `חשבון ה-${provider ?? 'הזה'} כבר מקושר למשתמש אחר`
    if (/remove it first/i.test(e.message)) return `כבר מקושר חשבון ${provider ?? ''} אחר. קודם מנתקים אותו.`
    if (/e-mail already belongs/i.test(e.message)) return 'המייל הזה כבר שייך לחשבון אחר'
    if (/not the account linked/i.test(e.message)) return 'זה לא החשבון שמקושר למשתמש שלך. נסו שוב ובחרו את החשבון הנכון.'
  }
  if (e.status === 422) {
    if (/only way into/i.test(e.message)) return 'זאת הדרך היחידה להיכנס לחשבון. קודם מוסיפים דרך אחרת.'
    if (/could not be sent/i.test(e.message)) return 'שליחת המייל נכשלה. נסו שוב בעוד כמה דקות, או היכנסו בדרך אחרת.'
    if (/code can't be used/i.test(e.message)) return 'הקוד כבר לא תקף. בקשו קוד חדש.'
    if (/can't be reached/i.test(e.message)) return `אין כרגע חיבור ל-${provider ?? 'ספק'}. נסו שוב בעוד רגע.`
    if (/not set up/i.test(e.message)) return 'דרך הכניסה הזאת עוד לא זמינה'
  }
  return friendlyError(e.status, e.message)
}
