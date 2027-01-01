import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

type Strategy = 'network' | 'page' | 'cache-first' | 'refresh'
interface FakeCache {
  match: (key: string) => Promise<Response | undefined>
  add: (key: string) => Promise<void>
  put: (key: string, response: Response) => Promise<void>
  keys: () => Promise<{ url: string }[]>
  delete: (request: { url: string }) => Promise<boolean>
}
interface SwParts {
  strategyFor: (url: URL, method: string, mode: string, origin: string) => Strategy
  assetsOf: (html: string) => string[]
  cssAssetsOf: (css: string) => string[]
  savePage: (cache: FakeCache, response: Response) => Promise<void>
  page: (request: string, event: { waitUntil: (p: Promise<unknown>) => void }) => Promise<Response>
}

const SCOPE = 'https://basketball-teams-manager.vercel.app/'
const HTML = { headers: { 'content-type': 'text/html; charset=utf-8' } }

/** Loads public/sw.js with a stand-in for the worker's global scope (and the given network) and returns its parts. */
function loadWorker(fetch?: (url: string) => Promise<Response>, cache?: FakeCache, scope = SCOPE): SwParts {
  const self: Record<string, unknown> = { addEventListener: () => undefined, registration: { scope } }
  const caches = { open: async () => cache }
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, URL, Set, Promise, Response, caches, fetch })
  return self.__pickupSw as SwParts
}

/** A cache keyed by path, which fetches what it adds from the given network. */
function fakeCache(files: Map<string, string>, fetch: (url: string) => Promise<Response>): FakeCache {
  const path = (k: string) => new URL(k, SCOPE).pathname
  return {
    match: async (k) => (files.has(path(k)) ? new Response(files.get(path(k))) : undefined),
    add: async (k) => {
      const r = await fetch(k)
      if (!r.ok) throw new TypeError('failed')
      files.set(path(k), await r.text())
    },
    put: async (k, r) => void files.set(path(k), await r.text()),
    keys: async () => [...files.keys()].map((p) => ({ url: new URL(p, SCOPE).href })),
    delete: async (req) => files.delete(new URL(req.url).pathname),
  }
}

const sw = loadWorker()
const origin = 'https://basketball-teams-manager.vercel.app'
const at = (path: string, method = 'GET', mode = 'cors') => sw.strategyFor(new URL(path, origin), method, mode, origin)

describe('service worker', () => {
  it('knows the app page and its files when the app is served from a sub-folder', () => {
    const sub = loadWorker(undefined, undefined, `${origin}/pickup/`)
    const nav = (path: string) => sub.strategyFor(new URL(path, origin), 'GET', 'navigate', origin)
    expect(nav('/pickup/')).toBe('page')
    expect(nav('/pickup/index.html')).toBe('page')
    expect(nav('/pickup/favicon.svg')).toBe('network')
    expect(nav('/')).toBe('network')
    expect(sub.strategyFor(new URL('/pickup/assets/index-abc.js', origin), 'GET', 'cors', origin)).toBe('cache-first')
  })

  it('never caches the API, writes or other sites', () => {
    expect(at('/api/v1/organizations/x/workspace')).toBe('network')
    expect(at('/api/v1/health', 'GET', 'navigate')).toBe('network')
    expect(at('/assets/index-abc.js', 'POST')).toBe('network')
    expect(sw.strategyFor(new URL('https://example.com/a.js'), 'GET', 'cors', origin)).toBe('network')
    expect(at('/sw.js')).toBe('network')
  })

  it('loads pages from the network first and keeps hashed files', () => {
    expect(at('/', 'GET', 'navigate')).toBe('page')
    expect(at('/assets/index-abc.js')).toBe('cache-first')
    expect(at('/icons/icon-192.png')).toBe('refresh')
  })

  it('opens a link straight to a file from the network, without saving it as the page', () => {
    expect(at('/index.html', 'GET', 'navigate')).toBe('page')
    expect(at('/favicon.svg', 'GET', 'navigate')).toBe('network')
    expect(at('/manifest.webmanifest', 'GET', 'navigate')).toBe('network')
  })

  it('keeps the saved page and its files when what loaded is not the app page', async () => {
    const files = new Map([
      ['/index.html', '<script src="./assets/old-1.js"></script>'],
      ['/assets/old-1.js', 'old'],
    ])
    const online = async () => new Response('x')
    const worker = loadWorker(online)
    const svg = new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'content-type': 'image/svg+xml' } })
    await expect(worker.savePage(fakeCache(files, online), svg)).rejects.toThrow()
    // An HTML page that does not load the app's script is not the app either.
    await expect(worker.savePage(fakeCache(files, online), new Response('<p>error</p>', HTML))).rejects.toThrow()
    expect(files.get('/index.html')).toContain('old-1.js')
    expect(files.has('/assets/old-1.js')).toBe(true)
  })

  it('finds the files a built page loads', () => {
    const html = `<script type="module" crossorigin src="./assets/index-a1.js"></script>
      <link rel="stylesheet" crossorigin href="./assets/index-b2.css"><link rel="icon" href="./favicon.svg">
      <link rel="modulepreload" href="/assets/vendor-c3.js">`
    expect(sw.assetsOf(html)).toEqual(['./assets/index-a1.js', './assets/index-b2.css', './assets/vendor-c3.js'])
  })

  it('finds the fonts a built stylesheet loads', () => {
    const css = `@font-face{src:url(./rubik-hebrew-wght-normal-BIk.woff2) format("woff2")}@font-face{src:url("/assets/rubik-latin-Cn.woff2")}`
    expect(sw.cssAssetsOf(css)).toEqual(['./assets/rubik-hebrew-wght-normal-BIk.woff2', './assets/rubik-latin-Cn.woff2'])
  })

  it('keeps the old page and its files when a new version cannot be fully downloaded', async () => {
    const files = new Map([
      ['/index.html', '<script src="./assets/old-1.js"></script>'],
      ['/assets/old-1.js', 'old'],
    ])
    const offlineHalfway = async (url: string) => {
      if (url.includes('new-2')) throw new TypeError('offline')
      return new Response('x')
    }
    const worker = loadWorker(offlineHalfway)
    const html = '<script src="./assets/new-1.js"></script><script src="./assets/new-2.js"></script>'
    await expect(worker.savePage(fakeCache(files, offlineHalfway), new Response(html, HTML))).rejects.toThrow()
    expect(files.get('/index.html')).toContain('old-1.js')
    expect(files.has('/assets/old-1.js')).toBe(true)
  })

  it('replaces the page and drops the old files once every new file is saved', async () => {
    const files = new Map([
      ['/index.html', '<script src="./assets/old-1.js"></script>'],
      ['/assets/old-1.js', 'old'],
    ])
    const online = async (url: string) => new Response(url.endsWith('.css') ? '@font-face{src:url(./rubik-hebrew-a.woff2)}' : 'x')
    const worker = loadWorker(online)
    const html = '<script src="./assets/new-1.js"></script><link rel="stylesheet" href="./assets/new-2.css">'
    await worker.savePage(fakeCache(files, online), new Response(html, HTML))
    expect(files.get('/index.html')).toBe(html)
    expect([...files.keys()].sort()).toEqual(['/assets/new-1.js', '/assets/new-2.css', '/assets/rubik-hebrew-a.woff2', '/index.html'])
  })

  it('hands a loaded page over at once and saves it afterwards', async () => {
    let release = () => undefined as void
    const slow = new Promise<void>((resolve) => (release = resolve))
    const network = async (url: string) => {
      if (url.includes('assets/')) await slow
      return url.includes('assets/') ? new Response('x') : new Response('<script src="./assets/a.js"></script>', HTML)
    }
    const files = new Map<string, string>()
    const worker = loadWorker(network, fakeCache(files, network))
    const waiting: Promise<unknown>[] = []
    const response = await worker.page('https://basketball-teams-manager.vercel.app/', { waitUntil: (p) => void waiting.push(p) })
    expect(await response.text()).toContain('assets/a.js')
    expect(files.has('/index.html')).toBe(false)
    release()
    await Promise.all(waiting)
    expect(files.has('/index.html')).toBe(true)
  })
})
