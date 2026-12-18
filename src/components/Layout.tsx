import { NavLink, Outlet, useLocation } from 'react-router'
import { Ball } from './Ball'
import { Icon, type IconName } from './Icon'
import { Toaster } from './Toast'

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'בית', icon: 'home' },
  { to: '/nights', label: 'מפגשים', icon: 'night' },
  { to: '/players', label: 'שחקנים', icon: 'players' },
  { to: '/stats', label: 'סטטיסטיקות', icon: 'stats' },
  { to: '/admin', label: 'ניהול', icon: 'admin' },
]

export function Layout() {
  const location = useLocation()
  // The live game screen is a full-bleed scoreboard: no chrome to mis-tap during play.
  const immersive = location.pathname.startsWith('/game/')

  return (
    <div className="min-h-dvh">
      {!immersive && (
        <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
            <NavLink to="/" className="flex items-center gap-2 text-xl font-black">
              <Ball size={30} className="animate-spin-slow" />
              פיקאפ <span className="text-ball">כדורסל</span>
            </NavLink>
            <nav className="hidden gap-1 md:flex" aria-label="ניווט ראשי">
              {[...NAV, { to: '/timer', label: 'שעון', icon: 'timer' as IconName }, { to: '/teams', label: 'קבוצות', icon: 'teams' as IconName }].map((n) => (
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
            <NavLink to="/timer" className="btn btn-ghost size-11 p-0 md:hidden" aria-label="שעון ושעון עצר">
              <Icon name="timer" />
            </NavLink>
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
      <Toaster />
    </div>
  )
}
