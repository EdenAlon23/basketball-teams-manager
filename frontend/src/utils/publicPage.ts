/** Same rule as the server: 3 to 40 lowercase letters, digits and single dashes, e.g. "hapoel-rishon". */
export function slugError(slug: string): string | null {
  if (slug.length < 3 || slug.length > 40) return 'בין 3 ל-40 תווים'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'רק אותיות באנגלית קטנות, ספרות ומקפים (למשל hapoel-rishon)'
  return null
}

/** A suggestion from the team's name when it is in English letters, else empty (the admin types one). */
export function suggestSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

/** The page's link, for the app served at origin + pathname (hash routing). */
export function publicPageUrl(origin: string, pathname: string, slug: string): string {
  return `${origin}${pathname}#/o/${encodeURIComponent(slug)}`
}

/**
 * The address a save of the page's switch sends. Turning the page on (or saving a new address) checks what the admin
 * typed; turning it off keeps the saved address, so an unsaved edit, valid or not, never stands in the way.
 */
export function addressToSave(turnOn: boolean, typed: string, saved: string): { slug: string } | { error: string } {
  if (!turnOn) return { slug: saved }
  const slug = typed.trim().toLowerCase()
  const error = slugError(slug)
  return error ? { error } : { slug }
}
