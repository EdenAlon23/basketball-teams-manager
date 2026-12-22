import { useCallback, useEffect, useState } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router'
import { Intro } from './components/Intro'
import { Layout } from './components/Layout'
import { WelcomeScreen } from './components/WelcomeScreen'
import { useToast } from './components/Toast'
import { AccountPage } from './pages/AccountPage'
import { AdminPage } from './pages/AdminPage'
import { GamePage } from './pages/GamePage'
import { HomePage } from './pages/HomePage'
import { JoinPage } from './pages/JoinPage'
import { RsvpPage } from './pages/RsvpPage'
import { LeaguePage } from './pages/LeaguePage'
import { LeaguesPage } from './pages/LeaguesPage'
import { NewNightPage } from './pages/NewNightPage'
import { NightPage } from './pages/NightPage'
import { NightsPage } from './pages/NightsPage'
import { PlayerPage } from './pages/PlayerPage'
import { PlayersPage } from './pages/PlayersPage'
import { AccessibilityPage } from './pages/AccessibilityPage'
import { TermsPage } from './pages/TermsPage'
import { PublicOrgPage } from './pages/PublicOrgPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { PolicyGate } from './components/PolicyGate'
import { ProfilePage } from './pages/ProfilePage'
import { StatsPage } from './pages/StatsPage'
import { SummaryPage } from './pages/SummaryPage'
import { TeamsPage } from './pages/TeamsPage'
import { TimerPage } from './pages/TimerPage'
import { startSync, useAccount } from './store/useAccount'
import { STORAGE_ERROR_EVENT } from './store/useData'

const INTRO_KEY = 'hoops-night:intro-played'

function introPlayed(): boolean {
  try {
    return sessionStorage.getItem(INTRO_KEY) === '1'
  } catch {
    return false
  }
}

export default function App() {
  const [showIntro, setShowIntro] = useState(() => !introPlayed())
  const toast = useToast((s) => s.show)

  const endIntro = useCallback(() => {
    try {
      sessionStorage.setItem(INTRO_KEY, '1')
    } catch {
      /* private mode */
    }
    setShowIntro(false)
  }, [])

  useEffect(() => {
    void startSync()
  }, [])

  useEffect(() => {
    const onErr = () => toast('אין מקום לשמור במכשיר. מחקו תמונות או הורידו גיבוי.')
    window.addEventListener(STORAGE_ERROR_EVENT, onErr)
    return () => window.removeEventListener(STORAGE_ERROR_EVENT, onErr)
  }, [toast])

  return (
    // HashRouter: deep links work on any static host with no server rewrite rules.
    <HashRouter>
      {showIntro && <Intro onDone={endIntro} />}
      <Gate>
        <AppRoutes />
      </Gate>
      <PolicyGate />
    </HashRouter>
  )
}

/**
 * Signed-out visitors land on the welcome screen (sign in or create a team) before the app.
 * Invite links pass through: the join page signs people in itself.
 */
/** Pages anyone can read, signed in or not (the privacy policy joins them with the privacy work). */
const LEGAL_PATHS = new Set(['/privacy', '/terms', '/accessibility'])

function Gate({ children }: { children: React.ReactNode }) {
  const status = useAccount((s) => s.status)
  const knownOnDevice = useAccount((s) => s.activeTeamId !== null)
  const [skipped, setSkipped] = useState(false)
  const { pathname } = useLocation()
  // Invite links, public player profiles, public team pages and the legal pages open for anyone; the join page signs people in itself.
  if (pathname.startsWith('/join/') || pathname.startsWith('/rsvp/') || pathname.startsWith('/p/') || pathname.startsWith('/o/') || LEGAL_PATHS.has(pathname)) return children
  // A device that was signed in opens straight into its (locally saved) team while the session is checked.
  if (status === 'unknown')
    return knownOnDevice ? (
      children
    ) : (
      <div className="court-glow grid min-h-dvh place-items-center text-muted" role="status">
        מתחבר...
      </div>
    )
  // A device that was signed in is never sent out because the server is asleep: it keeps working on its saved
  // data and reconnects by itself.
  if (status === 'unavailable' && knownOnDevice)
    return (
      <>
        <p
          className="fixed inset-x-0 top-0 z-50 mx-auto w-fit rounded-b-xl border border-t-0 border-line bg-panel/95 px-4 py-1.5 text-center text-xs text-muted shadow"
          role="status"
        >
          מתחבר לשרת... הכל נשמר במכשיר בינתיים
        </p>
        {children}
      </>
    )
  if (status === 'anonymous' || (status === 'unavailable' && !skipped)) return <WelcomeScreen onSkip={() => setSkipped(true)} />
  return children
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="players" element={<PlayersPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="join/:token" element={<JoinPage />} />
        <Route path="rsvp/:token" element={<RsvpPage />} />
        <Route path="p/:username" element={<ProfilePage />} />
        <Route path="o/:slug" element={<PublicOrgPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="terms" element={<TermsPage />} />
        <Route path="accessibility" element={<AccessibilityPage />} />
        <Route path="players/:id" element={<PlayerPage />} />
        <Route path="teams" element={<TeamsPage />} />
        <Route path="nights" element={<NightsPage />} />
        <Route path="nights/new" element={<NewNightPage />} />
        <Route path="nights/:id" element={<NightPage />} />
        <Route path="nights/:id/summary" element={<SummaryPage />} />
        <Route path="leagues" element={<LeaguesPage />} />
        <Route path="leagues/:id" element={<LeaguePage />} />
        <Route path="game/:id" element={<GamePage />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="timer" element={<TimerPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="*" element={<HomePage />} />
      </Route>
    </Routes>
  )
}
