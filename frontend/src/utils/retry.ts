/** No answer, the proxy's "host is asleep" answers, or too many requests from the same Wi-Fi: all pass with time. */
export const isTemporary = (status: number): boolean => [0, 429, 502, 503, 504].includes(status)

/** The free host needs up to about a minute to wake up, so give it two before calling it a failure. */
const GIVE_UP_AFTER = 14

/** Milliseconds until try number `attempt + 2`, or null when it is time to stop. */
export const retryDelay = (attempt: number): number | null => (attempt >= GIVE_UP_AFTER ? null : Math.min(2000 * 1.5 ** attempt, 10_000))

/** The server looked at the link and refused it. Anything else says nothing about the link itself. */
export const isBadLink = (status: number): boolean => [400, 410, 422].includes(status)
