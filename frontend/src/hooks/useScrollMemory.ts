import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/**
 * A new screen opens at its top, and "back" returns to where the previous one was scrolled. A hash router inside one
 * long-lived document does neither: opening a player from the bottom of the list landed in the middle of the profile.
 */
export function useScrollMemory(): void {
  const { key, pathname } = useLocation()
  const type = useNavigationType()
  const positions = useRef(new Map<string, number>())
  const shownPath = useRef(pathname)

  useEffect(() => {
    const before = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = before
    }
  }, [])

  useLayoutEffect(() => {
    const samePage = shownPath.current === pathname
    shownPath.current = pathname
    if (type === 'POP') window.scrollTo(0, positions.current.get(key) ?? 0)
    else if (!samePage) window.scrollTo(0, 0)
    const saved = positions.current
    const remember = () => saved.set(key, window.scrollY)
    window.addEventListener('scroll', remember, { passive: true })
    return () => window.removeEventListener('scroll', remember)
  }, [key, pathname, type])
}
