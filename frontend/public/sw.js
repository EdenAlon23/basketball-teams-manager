// Pickup basketball's service worker: the app opens and runs with no signal (at the court), and installs to the
// home screen. Hand-written, no build step: it only caches the app's own files. The API is never cached; the app
// keeps its data on the device and syncs by itself when the connection is back.
//
// Paths are read from the worker's scope (the folder the app is served from: / on Vercel, or a sub-folder):
//   loads of the app's page (<scope> or <scope>index.html): network first, the saved page when offline
//   other page loads (a link straight to a file): straight to the network, never saved as the page
//   <scope>assets/*  (hashed, never change): cache first
//   other files of the app (icons, manifest): cached copy at once, refreshed in the background
//   /api/*, other sites, anything but GET: straight to the network

const CACHE = 'pickup-app-v1'
const PAGE = './index.html'
// Hashed files never change, so a saved copy fits any request for them (a dev or CDN "Vary: Origin" would
// otherwise make a module script's request, which carries Origin, miss the copy saved without it).
const MATCH = { ignoreVary: true }
const SHELL = [PAGE, './favicon.svg', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']

/** The folder the app is served from, ending in /: / at a site's root, /pickup/ in a sub-folder. */
function basePath() {
  return new URL(self.registration.scope).pathname
}

/** The app's own page: its screens are # routes, so it is only ever loaded at its folder (or its index.html). */
function isAppPagePath(pathname) {
  const base = basePath()
  return pathname === base || pathname === base + 'index.html'
}

/** @returns {'network' | 'page' | 'cache-first' | 'refresh'} */
function strategyFor(url, method, mode, origin) {
  if (method !== 'GET' || url.origin !== origin) return 'network'
  if (url.pathname.startsWith('/api/') || url.pathname.endsWith('/sw.js')) return 'network'
  // A link straight to a file (the icon, say) is a page load too, but it is not the app: it must never be saved
  // as the page the app opens from offline.
  if (mode === 'navigate') return isAppPagePath(url.pathname) ? 'page' : 'network'
  if (url.pathname.startsWith(basePath() + 'assets/')) return 'cache-first'
  return 'refresh'
}

/** The hashed files a page loads (scripts, styles, fonts and images under /assets/). */
function assetsOf(html) {
  return [...new Set([...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => './' + m[1]))]
}

/** The files a stylesheet loads (the fonts), as paths next to it under assets/. */
function cssAssetsOf(css) {
  return [...new Set([...css.matchAll(/url\(["']?(?:\.\/|\/assets\/)?([^"')/]+\.(?:woff2?|png|svg|jpg|webp))["']?\)/g)].map((m) => './assets/' + m[1]))]
}

/**
 * Saves a newly loaded page for offline use, with the files it needs. The page replaces the saved one only once
 * its scripts and styles are all saved too: if the connection drops halfway through a new version's download,
 * the old page and its files stay, so the next launch without signal still opens. Fonts are a bonus (the page
 * works with the phone's own font), so a missing one doesn't hold the page back.
 */
async function savePage(cache, response) {
  const type = response.headers.get('content-type') || ''
  const html = await response.clone().text()
  const needed = assetsOf(html)
  // Only the app's page (an HTML page that loads the app's script) replaces the saved one and clears old files.
  if (!type.includes('text/html') || !needed.some((a) => a.endsWith('.js'))) throw new Error('not the app page')
  await Promise.all(needed.map((a) => cache.match(a, MATCH).then((hit) => hit || cache.add(a))))
  const fonts = []
  // The page's fonts come from its stylesheets, not from the page itself.
  for (const sheet of needed.filter((a) => a.endsWith('.css'))) {
    const css = await (await cache.match(sheet, MATCH)).text()
    // Hebrew and Latin only: the other scripts' fonts load only for text the app doesn't have.
    fonts.push(...cssAssetsOf(css).filter((a) => !/arabic|cyrillic|greek|vietnamese|latin-ext/.test(a)))
  }
  await Promise.all(fonts.map((a) => cache.match(a, MATCH).then((hit) => hit || cache.add(a).catch(() => undefined))))
  await cache.put(PAGE, response)
  // Files of older versions are no longer needed once the new page and its files are saved.
  const keep = new Set([...needed, ...fonts].map((a) => new URL(a, self.registration.scope).pathname))
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname
    if (path.startsWith(basePath() + 'assets/') && !keep.has(path)) await cache.delete(request)
  }
}

/**
 * Network first. The answer goes to the page at once; saving it for offline use (which downloads the files it
 * needs) happens after, so a slow file never holds up opening the app.
 */
async function page(request, event) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) event.waitUntil(savePage(cache, response.clone()).catch(() => undefined))
    return response
  } catch {
    return (await cache.match(PAGE, MATCH)) || Response.error()
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request, MATCH)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

async function refresh(request, event) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request, MATCH)
  const update = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone())
      return response
    })
    .catch(() => undefined)
  if (hit) {
    event.waitUntil(update)
    return hit
  }
  return (await update) || Response.error()
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll(SHELL.filter((f) => f !== PAGE))
      const response = await fetch(PAGE, { cache: 'no-cache' })
      // If a file can't be saved the install fails, and the browser tries again on the next visit.
      if (response.ok) await savePage(cache, response)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  switch (strategyFor(url, request.method, request.mode, self.location.origin)) {
    case 'page':
      return event.respondWith(page(request, event))
    case 'cache-first':
      return event.respondWith(cacheFirst(request))
    case 'refresh':
      return event.respondWith(refresh(request, event))
    default:
      return undefined
  }
})

// For the unit test, which loads this file with a stand-in for `self`.
self.__pickupSw = { strategyFor, assetsOf, cssAssetsOf, savePage, page }
