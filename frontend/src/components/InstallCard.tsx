import { Icon } from './Icon'
import { install, installWay, isIos, isStandalone, useInstall } from '../services/install'

/** Offers to put the app on the home screen: one tap where the browser allows it, instructions on iPhone. */
export function InstallCard() {
  const state = useInstall()
  const way = installWay(state, isStandalone(window), isIos(navigator.userAgent, navigator.maxTouchPoints))
  if (way === 'installed' || way === 'none') return null
  return (
    <section className="card p-5 md:col-span-2" aria-labelledby="install-title">
      <h2 id="install-title" className="mb-1 text-lg font-bold">
        האפליקציה במסך הבית
      </h2>
      <p className="mb-3 text-sm text-muted">נפתחת במסך מלא, בלי הדפדפן מסביב, ועובדת גם בלי קליטה במגרש.</p>
      {way === 'prompt' ? (
        <button type="button" className="btn btn-primary min-h-11" onClick={() => void install()}>
          <Icon name="plus" size={18} /> התקנה
        </button>
      ) : (
        <p>
          ב-Safari: לוחצים על כפתור השיתוף, ואז על <b>הוספה למסך הבית</b>.
        </p>
      )}
    </section>
  )
}
