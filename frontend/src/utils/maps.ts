/** Navigation links for a session's place, built from the free text the organizer typed. */
export interface MapLinks {
  waze: string | null
  google: string
}

/**
 * A pasted http(s) link (say, a Google Maps "share" link) opens as is. Anything else is an address or a place name
 * that Waze and Google Maps search for. Other schemes (javascript:, data:) are never turned into links.
 */
export function mapLinks(location: string): MapLinks | null {
  const place = location.trim()
  if (!place) return null
  if (/^https?:\/\//i.test(place)) {
    try {
      const url = new URL(place)
      return { waze: null, google: url.href }
    } catch {
      // Not a real URL after all: search for the text.
    }
  }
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
