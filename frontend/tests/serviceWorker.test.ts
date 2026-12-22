import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

type Strategy = 'network' | 'page' | 'cache-first' | 'refresh'
interface SwParts {
  strategyFor: (url: URL, method: string, mode: string, origin: string) => Strategy
  assetsOf: (html: string) => string[]
  cssAssetsOf: (css: string) => string[]
}

/** Loads public/sw.js with a stand-in for the worker's global scope and returns its pure parts. */
function loadWorker(): SwParts {
  const self: Record<string, unknown> = { addEventListener: () => undefined }
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, URL, Set, Promise, Response: undefined, caches: undefined, fetch: undefined })
  return self.__pickupSw as SwParts
}

const sw = loadWorker()
const origin = 'https://basketball-teams-manager.vercel.app'
const at = (path: string, method = 'GET', mode = 'cors') => sw.strategyFor(new URL(path, origin), method, mode, origin)

describe('service worker', () => {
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
})
