import { useCallback, useEffect, useState } from 'react'
import { HashRouter, Route, Routes } from 'react-router'
import { Intro } from './components/Intro'
import { Layout } from './components/Layout'
import { useToast } from './components/Toast'
import { AccountPage } from './pages/AccountPage'
import { AdminPage } from './pages/AdminPage'
import { GamePage } from './pages/GamePage'
import { HomePage } from './pages/HomePage'
import { JoinPage } from './pages/JoinPage'
import { NewNightPage } from './pages/NewNightPage'
import { NightPage } from './pages/NightPage'
import { NightsPage } from './pages/NightsPage'
import { PlayerPage } from './pages/PlayerPage'
import { PlayersPage } from './pages/PlayersPage'
import { StatsPage } from './pages/StatsPage'
import { SummaryPage } from './pages/SummaryPage'
import { TeamsPage } from './pages/TeamsPage'
import { TimerPage } from './pages/TimerPage'
import { startSync } from './store/useAccount'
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
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="players" element={<PlayersPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="join/:token" element={<JoinPage />} />
          <Route path="players/:id" element={<PlayerPage />} />
          <Route path="teams" element={<TeamsPage />} />
          <Route path="nights" element={<NightsPage />} />
          <Route path="nights/new" element={<NewNightPage />} />
          <Route path="nights/:id" element={<NightPage />} />
          <Route path="nights/:id/summary" element={<SummaryPage />} />
          <Route path="game/:id" element={<GamePage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="timer" element={<TimerPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<HomePage />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
