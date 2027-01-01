import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installErrorReporting } from './services/errorReport'
import { listenForInstall } from './services/install'
import { registerServiceWorker } from './services/serviceWorker'

installErrorReporting(window)
registerServiceWorker(navigator, import.meta.env.PROD)
listenForInstall(window)

const root = document.getElementById('root')
if (!root) throw new Error('missing #root')
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
