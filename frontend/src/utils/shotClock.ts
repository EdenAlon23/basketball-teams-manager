// The shot clock lives only on the recording phone, but a reload or a look at another page must not reset it:
// it is kept per game in this tab's session storage (gone when the tab closes, like the running clock).

const key = (gameId: string) => `pickup:shot:${gameId}`

export function readShot(gameId: string, max: number): number | null {
  try {
    const raw = sessionStorage.getItem(key(gameId))
    const value = raw === null ? NaN : Number(raw)
    return Number.isFinite(value) && value >= 0 && value <= max ? value : null
  } catch {
    return null
  }
}

export function saveShot(gameId: string, seconds: number): void {
  try {
    sessionStorage.setItem(key(gameId), String(Math.round(seconds * 10) / 10))
  } catch {
    /* private mode or full storage: the shot clock just starts over next time */
  }
}
