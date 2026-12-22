// Registers public/sw.js (offline start and home-screen install). Production only: in development Vite serves
// files that change on every edit, and a cache in the way would hide them.

export function registerServiceWorker(nav: Navigator, production: boolean): void {
  if (!production || !('serviceWorker' in nav)) return
  window.addEventListener('load', () => {
    nav.serviceWorker.register('./sw.js', { scope: './' }).catch(() => undefined)
  })
}
