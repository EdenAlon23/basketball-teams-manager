import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../components/PageHeader'
import { PRIVACY_CONTACT_EMAIL, PRIVACY_POLICY_VERSION } from '../models/privacy'

/**
 * The privacy policy (Privacy Protection Law s.11 notice; GDPR arts. 13-14). Plain Hebrew, one screen per topic.
 * Changing what it says means a new PRIVACY_POLICY_VERSION, so everyone is asked to accept it again.
 */
export function PrivacyPage() {
  return (
    <article className="mx-auto grid max-w-3xl gap-4">
      <PageHeader title="מדיניות פרטיות" subtitle={`גרסה ${PRIVACY_POLICY_VERSION}`} />

      <Section title="בקצרה">
        <p>
          פיקאפ כדורסל עוזרת לקבוצות חובבים לנהל מפגשים, משחקים וסטטיסטיקה. אנחנו שומרים רק את מה שצריך בשביל זה. אין פרסומות, אין כלי
          מעקב או אנליטיקה, ואנחנו לא מוכרים מידע לאף אחד.
        </p>
      </Section>

      <Section title="איזה מידע נשמר">
        <ul className="list-disc ps-5">
          <li>
            <b>החשבון שלך:</b> שם, שם משתמש וסיסמה. הסיסמה עצמה לא נשמרת, רק טביעה חד-כיוונית שלה (Argon2), כך שאף אחד לא יכול לקרוא אותה.
          </li>
          <li>
            <b>הגיל:</b> רק אם את/ה מעל או מתחת לגיל 18, לא תאריך לידה.
          </li>
          <li>
            <b>כרטיס השחקן בקבוצה:</b> שם, כינוי, מספר, עמדה, גובה, יד, חוזקות, תיאור קצר ותמונה, אם הוזנו. את הכרטיס ממלאים המנהל או את/ה.
          </li>
          <li>
            <b>משחקים וסטטיסטיקה:</b> נקודות, ריבאונדים, אסיסטים וכו', ודקות משחק.
          </li>
          <li>
            <b>אישורי הגעה למפגשים:</b> מגיע/ה, אולי או לא מגיע/ה, ומתי ענית.
          </li>
          <li>
            <b>מידע טכני:</b> מתי נכנסת לאחרונה, וכתובת ה-IP שממנה נפתח כל חיבור (לאבטחה, כדי לזהות שימוש לא תקין).
          </li>
        </ul>
      </Section>

      <Section title="למה">
        <p>
          כדי להפעיל את השירות: לחלק קבוצות, לנהל משחקים ולהציג סטטיסטיקה לחברי הקבוצה, ולשמור על החשבון מפני כניסה לא מורשית. מסירת המידע
          היא לא חובה לפי חוק, אבל בלי שם משתמש וסיסמה אי אפשר לפתוח חשבון.
        </p>
      </Section>

      <Section title="מי רואה את המידע">
        <ul className="list-disc ps-5">
          <li>חברי הקבוצה שלך רואים את כרטיס השחקן, הסטטיסטיקה ואישורי ההגעה בקבוצה.</li>
          <li>
            <b>הפרופיל הציבורי</b> (הקישור ‎#/p/שם-המשתמש) כבוי כברירת מחדל. רק את/ה יכול/ה להדליק אותו, בעמוד החשבון. גם כשהוא דולק, הוא מציג
            רק את הסטטיסטיקה, התמונה והכרטיס שלך, בלי דירוג היכולת ובלי ההערות שהקבוצה כתבה. מתחת לגיל 18 אי אפשר להדליק אותו.
          </li>
          <li>מנהל הקבוצה אחראי על המידע של הקבוצה (הכרטיסים והמשחקים). אנחנו שומרים אותו בשבילו.</li>
        </ul>
      </Section>

      <Section title="איפה המידע נשמר">
        <p>המידע עובר מוצפן (HTTPS) ונשמר אצל ספקי ענן שמחויבים לאבטחת מידע:</p>
        <ul className="list-disc ps-5">
          <li>Vercel: האתר עצמו (שרתים בכמה מדינות, כולל ארה"ב).</li>
          <li>Render: השרת שמטפל בבקשות (פרנקפורט, גרמניה).</li>
          <li>Neon: בסיס הנתונים (PostgreSQL).</li>
        </ul>
        <p className="mt-2">בנוסף, הטלפון שלך שומר עותק של נתוני הקבוצה הפעילה כדי שהאפליקציה תעבוד גם בלי אינטרנט. היציאה מהחשבון מוחקת אותו.</p>
      </Section>

      <Section title="כמה זמן">
        <ul className="list-disc ps-5">
          <li>החשבון נשמר עד שמוחקים אותו.</li>
          <li>חיבור לחשבון פג אחרי 14 יום בלי שימוש.</li>
          <li>כשמוחקים חשבון נמחקים איתו: החשבון, החברות בקבוצות, אישורי ההגעה, החיבורים והתמונה בכרטיס שלך.</li>
          <li>
            השם והסטטיסטיקה במשחקים שכבר נרשמו נשארים בקבוצה, כי הם חלק מהתוצאות שלה. אפשר לבקש ממנהל הקבוצה למחוק את כרטיס השחקן.
          </li>
        </ul>
      </Section>

      <Section title="קטינים">
        <p>
          שחקנים מתחת לגיל 18 נרשמים רק בהסכמת הורה או אפוטרופוס. הפרופיל שלהם אף פעם לא ציבורי. מנהל קבוצת נוער מעלה תמונות של שחקנים רק
          באישור ההורים.
        </p>
      </Section>

      <Section title="הזכויות שלך">
        <ul className="list-disc ps-5">
          <li>
            <b>לראות ולקבל עותק</b> של כל המידע עליך: "הורדת המידע שלי" בעמוד החשבון.
          </li>
          <li>
            <b>לתקן:</b> לשנות את הכרטיס שלך בקבוצה, או לבקש מהמנהל.
          </li>
          <li>
            <b>למחוק:</b> "מחיקת החשבון" בעמוד החשבון. המחיקה סופית.
          </li>
          <li>
            <b>להסתיר</b> את הפרופיל הציבורי בכל רגע.
          </li>
          <li>לפנות לרשות להגנת הפרטיות אם לדעתך המידע שלך לא מטופל כמו שצריך.</li>
        </ul>
        <p className="mt-2">
          <Link to="/account" className="font-semibold text-ball underline underline-offset-2">
            לעמוד החשבון
          </Link>
        </p>
      </Section>

      <Section title="אבטחה">
        <p>
          סיסמאות נשמרות רק כטביעה חד-כיוונית, כל התעבורה ב-HTTPS, החיבור נשמר בעוגייה שסקריפטים לא יכולים לקרוא, והחשבון ננעל אחרי 5 ניסיונות כניסה שגויים. אם
          יקרה אירוע אבטחה חמור, נודיע לרשות להגנת הפרטיות ולמי שנפגע.
        </p>
      </Section>

      <Section title="יצירת קשר">
        <p>
          שאלות, בקשה לתיקון או למחיקה, או תלונה בענייני פרטיות:{' '}
          <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`} dir="ltr" className="font-semibold text-ball underline underline-offset-2">
            {PRIVACY_CONTACT_EMAIL}
          </a>
          . נענה תוך 30 יום.
        </p>
      </Section>

      <Section title="שינויים">
        <p>כשהמדיניות משתנה, הגרסה למעלה מתעדכנת, ובכניסה הבאה נבקש ממך לאשר אותה מחדש.</p>
      </Section>
    </article>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-5 leading-relaxed">
      <h2 className="mb-2 text-lg font-bold">{title}</h2>
      {children}
    </section>
  )
}
