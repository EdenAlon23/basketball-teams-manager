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
