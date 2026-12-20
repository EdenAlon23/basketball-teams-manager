/** Navigation links for a session's place, built from the free text the organizer typed. */
export interface MapLinks {
  waze: string | null
  google: string
}

/**
 * Hosts whose links open as is. Any member can type a session's place, and the RSVP page shows it to anyone with
 * the link, so a button labelled "open in map" must never lead to some other site (QA 2026-12-20).
 */
const MAP_HOSTS = new Set(['maps.app.goo.gl', 'maps.google.com', 'waze.com', 'www.waze.com', 'ul.waze.com', 'maps.apple.com'])
/** Google hosts whose map pages live under /maps. A fixed list: a pattern like google.*.* would let in other sites. */
const GOOGLE_HOSTS = new Set(['google.com', 'www.google.com', 'google.co.il', 'www.google.co.il', 'goo.gl'])

/** The link itself when it is an https link to a known map service, else null. */
export function trustedMapUrl(text: string): string | null {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  if (MAP_HOSTS.has(host)) return url.href
  return GOOGLE_HOSTS.has(host) && (url.pathname === '/maps' || url.pathname.startsWith('/maps/')) ? url.href : null
}

/**
 * A pasted https link to a map service (say, a Google Maps "share" link) opens as is. Anything else, another
 * site's link included, is an address or a place name that Waze and Google Maps search for. Other schemes
 * (javascript:, data:) are never turned into links.
 */
export function mapLinks(location: string): MapLinks | null {
  const place = location.trim()
  if (!place) return null
  const direct = /^https?:\/\//i.test(place) ? trustedMapUrl(place) : null
  if (direct) return { waze: null, google: direct }
  const q = encodeURIComponent(place)
  return {
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
  }
}

/** The longest place the app and the server keep (backup schema, RSVP link). */
export const LOCATION_MAX = 80

/**
 * Why a typed place can't be kept, or null. A long map link is refused rather than cut, because a cut link
 * would send people to the wrong place.
 */
export function locationError(location: string): string | null {
  const place = location.trim()
  if (place.length <= LOCATION_MAX) return null
  return /^https?:\/\//i.test(place)
    ? 'הקישור למפה ארוך מדי. השתמשו בקישור "שיתוף" הקצר מהמפות (למשל maps.app.goo.gl/...) או כתבו כתובת.'
    : `המקום ארוך מדי (עד ${LOCATION_MAX} תווים)`
}
