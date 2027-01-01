import { useAccount } from '../store/useAccount'
import { AuthForms } from './AuthForms'
import { Ball } from './Ball'
import { LegalLinks } from './LegalPage'

/**
 * The first screen for anyone not signed in: sign in to a team, or create one (name + password).
 * If the server cannot be reached, the app can still be used on this device so a game is never blocked.
 */
export function WelcomeScreen({ onSkip }: { onSkip: () => void }) {
  const unavailable = useAccount((s) => s.status === 'unavailable')
  return (
    <div className="court-glow grid min-h-dvh place-items-center px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <main className="flex w-full max-w-md animate-page flex-col items-center gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <Ball size={56} className="animate-spin-slow" />
          <h1 className="text-4xl font-black sm:text-5xl">
            פיקאפ <span className="text-ball">כדורסל</span>
          </h1>
          <p className="text-muted">נכנסים, או פותחים קבוצה חדשה בדקה ומזמינים את השחקנים.</p>
        </div>
        {unavailable && (
          <p className="card w-full p-3 text-center text-sm text-muted" role="status">
            השרת מתעורר (זה לוקח עד דקה). מנסים שוב לבד, אפשר כבר להקליד.
          </p>
        )}
        <AuthForms />
        {unavailable && (
          <button type="button" className="btn btn-ghost text-muted" onClick={onSkip}>
            להמשיך בלי חשבון (נשמר רק במכשיר הזה)
          </button>
        )}
        <LegalLinks />
      </main>
    </div>
  )
}
