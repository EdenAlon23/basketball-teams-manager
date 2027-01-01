import { ContactDetails, LegalPage, LegalSection } from '../components/LegalPage'
import { ACCESSIBILITY_UPDATED, hebrewDate } from '../models/legal'

/**
 * The accessibility statement (Equal Rights for Persons with Disabilities, service accessibility regulations,
 * reg. 35): the standard, what was done, what is known not to work yet, and whom to contact.
 * Keep "מה עוד לא נגיש" honest: update it with each audit.
 */
export function AccessibilityPage() {
  return (
    <LegalPage title="הצהרת נגישות" subtitle={`עודכנה ב-${hebrewDate(ACCESSIBILITY_UPDATED)}`}>
      <LegalSection title="המחויבות שלנו">
        <p>
          אנחנו רוצים שכל שחקן ושחקנית יוכלו להשתמש בפיקאפ כדורסל, כולל אנשים עם מוגבלות. האפליקציה מותאמת לפי התקן הישראלי ת"י 5568,
          שמבוסס על הנחיות WCAG 2.0 ברמה AA, ואנחנו עובדים לפי הנחיות WCAG 2.1 ברמה AA.
        </p>
      </LegalSection>

      <LegalSection title="מה עשינו">
        <ul className="list-disc ps-5">
          <li>האפליקציה בנויה מכפתורים, קישורים ושדות רגילים, כך שאפשר להפעיל אותה במקלדת, עם סימון ברור של הרכיב שבפוקוס.</li>
          <li>כותרות, אזורים ותוויות לכפתורים ולשדות, כך שקוראי מסך (VoiceOver, TalkBack, NVDA) מקריאים אותם.</li>
          <li>הודעות שמתעדכנות (שמירה, שגיאה, תוצאה) מוקראות לקוראי מסך.</li>
          <li>ניגודיות צבעים ברמה AA, וצבע אף פעם לא משמש לבד להעברת מידע.</li>
          <li>האפליקציה עובדת בטלפון ובמחשב, בכיוון מימין לשמאל. גם במסך ברוחב 320 פיקסלים (כמו הגדלה של 400% במחשב) אין גלילה לצדדים.</li>
          <li>כפתורים בגודל של 44 פיקסלים לפחות, כדי שיהיה קל ללחוץ עליהם בטלפון באמצע משחק.</li>
          <li>אין תוכן מהבהב. צפירת סוף הרבע קצרה (פחות משלוש שניות), והשעון מראה גם על המסך שהזמן נגמר.</li>
        </ul>
        <p>
          בדקנו את המסכים העיקריים (בית, מפגשים, שחקנים, סטטיסטיקה, ליגות, קבוצות, שעון, חשבון, ניהול וכניסה) בכלי הבדיקה האוטומטי axe
          מול כללי WCAG 2.1 AA, והוא לא מצא הפרות.
        </p>
      </LegalSection>

      <LegalSection title="מה עוד לא נגיש">
        <ul className="list-disc ps-5">
          <li>עדיין לא נעשתה בדיקה ידנית מלאה של מומחה/ית נגישות. היא בתוכנית.</li>
          <li>
            מסך רישום המשחק החי (ניקוד, עבירות ושעון) בנוי ללחיצות מהירות, ועוד לא נבדק עם קורא מסך במהלך משחק אמיתי.
          </li>
          <li>תמונות שחקנים מוצגות כקישוט ליד שם השחקן, בלי תיאור של התמונה עצמה.</li>
        </ul>
        <p>נתקלת במשהו שלא עובד? נשמח לשמוע ולתקן.</p>
      </LegalSection>

      <LegalSection title="פנייה בנושא נגישות">
        <p>אפשר לפנות לרכז/ת הנגישות בכל בעיה או בקשה להתאמה. נחזור אליך תוך 14 ימי עבודה לכל היותר.</p>
        <ContactDetails withCoordinator />
        <p className="text-sm text-muted">כדאי לציין מה ניסית לעשות, באיזה מסך, ובאיזה מכשיר, דפדפן או קורא מסך.</p>
      </LegalSection>
    </LegalPage>
  )
}
