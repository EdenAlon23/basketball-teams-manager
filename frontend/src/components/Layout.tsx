import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { activeTeam, useAccount, usePermissions } from '../store/useAccount'
import { useScrollMemory } from '../hooks/useScrollMemory'
import { useData } from '../store/useData'
import { pageTitle } from '../utils/pageTitle'
import { Ball } from './Ball'
import { Icon, type IconName } from './Icon'
import { TeamDataChoice } from './TeamDataChoice'
import { Toaster } from './Toast'

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'בית', icon: 'home' },
  { to: '/nights', label: 'מפגשים', icon: 'night' },
  { to: '/players', label: 'שחקנים', icon: 'players' },
  { to: '/stats', label: 'סטטיסטיקות', icon: 'stats' },
  { to: '/leagues', label: 'ליגות', icon: 'trophy' },
]

// Desktop has room for everything; on a phone the timer and admin sit in the header instead.
const DESKTOP_EXTRA: { to: string; label: string; icon: IconName }[] = [
  { to: '/teams', label: 'קבוצות', icon: 'teams' },
  { to: '/timer', label: 'שעון', icon: 'timer' },
  { to: '/admin', label: 'ניהול', icon: 'admin' },
]

export function Layout() {
  const location = useLocation()
  // The live game screen is a full-bleed scoreboard: no chrome to mis-tap during play.
  const immersive = location.pathname.startsWith('/game/')
  const team = useAccount(activeTeam)
  const signedIn = useAccount((s) => s.status === 'signedIn')
  const syncing = useAccount((s) => s.sync === 'saving' || s.dirty)
  const outdated = useAccount((s) => s.sync === 'outdated')
  const perms = usePermissions()
  const title = useData((s) => pageTitle(location.pathname, s))
  useScrollMemory()
  useEffect(() => {
    document.title = title
  }, [title])

  return (
    <div className="min-h-dvh">
      {outdated && (
        <div role="alert" className="flex items-center justify-between gap-3 bg-ball px-4 py-2 text-sm font-semibold text-ball-ink">
          <span>יש גרסה חדשה של האפליקציה. מה שנרשם שמור בטלפון ויישמר אחרי רענון.</span>
          <button type="button" className="btn min-h-11 shrink-0 bg-bg text-ink" onClick={() => window.location.reload()}>
            רענון
          </button>
        </div>
      )}
      {!immersive && (
        <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 md:gap-4">
            <NavLink to="/" className="flex min-h-11 shrink-0 items-center gap-2 text-xl font-black whitespace-nowrap" aria-label="פיקאפ כדורסל, לעמוד הבית">
              <Ball size={30} className="animate-spin-slow" />
              <span>
                פיקאפ<span className="hidden text-ball min-[430px]:inline"> כדורסל</span>
              </span>
            </NavLink>
            <nav className="hidden gap-1 md:flex" aria-label="ניווט ראשי">
              {[...NAV, ...DESKTOP_EXTRA.filter((n) => n.to !== '/admin' || perms.manageTeam)].map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold transition ${isActive ? 'bg-ball text-ball-ink' : 'text-muted hover:text-ink'}`
                  }
                >
                  {n.label}
                </NavLink>
              ))}
            </nav>
            <div className="flex items-center gap-1 md:gap-2">
              <NavLink
                to="/account"
                className="chip min-h-11 max-w-[11rem]"
                aria-label={signedIn ? `קבוצה פעילה: ${team?.name ?? ''}. החלפת קבוצה וחשבון` : 'כניסה לחשבון'}
              >
                <Icon name="user" size={18} />
                <span className="truncate">{signedIn ? (team?.name ?? 'חשבון') : 'כניסה'}</span>
                {signedIn && <span className={`size-2 shrink-0 rounded-full ${syncing ? 'bg-led' : 'bg-good'}`} aria-hidden="true" />}
              </NavLink>
              <NavLink to="/timer" className="btn btn-ghost size-11 shrink-0 p-0 md:hidden" aria-label="שעון ושעון עצר">
                <Icon name="timer" />
              </NavLink>
              {perms.manageTeam && (
                <NavLink to="/admin" className="btn btn-ghost size-11 shrink-0 p-0 md:hidden" aria-label="ניהול והגדרות">
                  <Icon name="admin" />
                </NavLink>
              )}
            </div>
          </div>
        </header>
      )}

      <main key={location.pathname} className={`animate-page ${immersive ? '' : 'mx-auto max-w-6xl px-4 pt-6 pb-28 md:pb-12'}`}>
        <Outlet />
      </main>

      {!immersive && (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
          aria-label="ניווט תחתון"
        >
          <ul className="grid grid-cols-5">
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  end={n.to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-16 flex-col items-center justify-center gap-1 text-[13px] font-medium transition ${isActive ? 'text-ball' : 'text-muted'}`
                  }
                >
                  <Icon name={n.icon} />
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <TeamDataChoice />
      <Toaster />
    </div>
  )
}
