import { create } from 'zustand'

// "Install the app" on the account page. Chrome and Android offer the install through an event the page keeps
// until the user taps; Safari on iPhone has no such event, so there the page explains Share > Add to Home Screen.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallWay = 'installed' | 'prompt' | 'ios' | 'none'

interface InstallState {
  prompt: InstallPromptEvent | null
  installed: boolean
}

export const useInstall = create<InstallState>(() => ({ prompt: null, installed: false }))

/** Is the app already running from the home screen? */
export function isStandalone(win: Pick<Window, 'matchMedia'> & { navigator: Navigator & { standalone?: boolean } }): boolean {
  return win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone === true
}

/** An iPhone or iPad browser (iPadOS reports itself as a Mac with touch). */
export function isIos(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

export function installWay(state: InstallState, standalone: boolean, ios: boolean): InstallWay {
  if (standalone || state.installed) return 'installed'
  if (state.prompt) return 'prompt'
  return ios ? 'ios' : 'none'
}

/** Keeps the browser's install offer for the button; call once at start. */
export function listenForInstall(win: Window): void {
  win.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    useInstall.setState({ prompt: e as InstallPromptEvent })
  })
  win.addEventListener('appinstalled', () => useInstall.setState({ prompt: null, installed: true }))
}

export async function install(): Promise<void> {
  const { prompt } = useInstall.getState()
  if (!prompt) return
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  useInstall.setState({ prompt: null, installed: outcome === 'accepted' })
}
