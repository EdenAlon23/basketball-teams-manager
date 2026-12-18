import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import type { Game } from '../models'
import * as api from '../services/api'
import { activeTeam, pull, useAccount, usePermissions } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'
import { Icon } from './Icon'

const HEARTBEAT_MS = 30_000
const WATCH_MS = 5_000

type RecorderState = { kind: 'off' } | { kind: 'loading' } | { kind: 'free' } | { kind: 'mine' } | { kind: 'other'; name: string }

/**
 * One recorder per game. Before scoring, someone says "I'm recording"; everyone else watches the score update
 * live and cannot tap the controls. Device-only use (no account) and finished games skip all of this.
 */
export function RecorderGate({ game, backTo, children }: { game: Game; backTo: string; children: ReactNode }) {
  const team = useAccount(activeTeam)
  const me = useAccount((s) => s.user)
  const perms = usePermissions()
  const enabled = team !== null && me !== null && game.status !== 'final'
  const [state, setState] = useState<RecorderState>({ kind: enabled ? 'loading' : 'off' })
  const [error, setError] = useState<string | null>(null)
  const teamId = team?.id ?? null
  const mine = useRef(false)

  const refresh = useCallback(async () => {
    if (!teamId || !me) return
    const list = await api.listRecorders(teamId)
    const holder = list.find((r) => r.gameId === game.id && r.active)
    mine.current = holder?.userId === me.id
    setState(!holder ? { kind: 'free' } : holder.userId === me.id ? { kind: 'mine' } : { kind: 'other', name: holder.displayName })
  }, [teamId, me, game.id])

  useEffect(() => {
    if (!enabled) return
    refresh().catch(() => setState({ kind: 'free' }))
  }, [enabled, refresh])

  // Recording: keep the hold alive. Watching: follow the score and who records it.
  useEffect(() => {
    if (!enabled || !teamId) return
    if (state.kind === 'mine') {
      const t = window.setInterval(() => void api.claimRecorder(teamId, game.id).catch(() => void refresh()), HEARTBEAT_MS)
      return () => window.clearInterval(t)
    }
    if (state.kind === 'other' || state.kind === 'free') {
      const t = window.setInterval(() => {
        void pull()
        void refresh().catch(() => undefined)
      }, WATCH_MS)
      return () => window.clearInterval(t)
    }
    return undefined
  }, [enabled, teamId, game.id, state.kind, refresh])

  // Stepping away keeps the hold (it lapses on its own after 90s without a heartbeat); finishing frees it.
  useEffect(() => {
    if (game.status === 'final' && teamId && mine.current) {
      mine.current = false
      void api.releaseRecorder(teamId, game.id).catch(() => undefined)
    }
  }, [game.status, teamId, game.id])

  const claim = async (force: boolean) => {
    if (!teamId) return
    setError(null)
    try {
      await api.claimRecorder(teamId, game.id, force)
      mine.current = true
      setState({ kind: 'mine' })
      await pull()
    } catch (e) {
      if (e instanceof api.ApiError && e.status === 409) await refresh()
      else setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'לא הצלחנו. נסו שוב.')
    }
  }

  const release = async () => {
    if (!teamId) return
    mine.current = false
    await api.releaseRecorder(teamId, game.id).catch(() => undefined)
    setState({ kind: 'free' })
  }

  if (!enabled || state.kind === 'off') return children
  const watching = state.kind !== 'mine'
  return (
    <>
      {/* Recording: a slim bar above the game, never over the scoring buttons at the bottom. */}
      {state.kind === 'mine' && (
        <div className="mx-auto flex max-w-5xl justify-center px-3 pt-2">
          <p className="flex items-center gap-2 rounded-full border border-line bg-panel/95 py-0.5 ps-4 pe-1 text-sm" role="status">
            <span className="size-2 rounded-full bg-good" aria-hidden="true" /> את/ה רושם/ת את המשחק
            <button type="button" className="btn btn-ghost min-h-10 px-3 text-sm" onClick={() => void release()}>
              לשחרר
            </button>
          </p>
        </div>
      )}
      <div inert={watching} aria-hidden={watching || undefined} className={watching ? 'pointer-events-none select-none pb-64' : ''}>
        {children}
      </div>
      {createPortal(
        state.kind === 'mine' ? null : (
          <div className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" role="dialog" aria-label="מי רושם את המשחק">
            <div className="card mx-auto grid max-w-md gap-3 border-ball/50 p-4 shadow-2xl">
              {state.kind === 'loading' ? (
                <p className="text-muted">בודקים מי רושם את המשחק...</p>
              ) : state.kind === 'free' ? (
                <>
                  <p className="text-lg font-bold">מי רושם את המשחק?</p>
                  <p className="text-sm text-muted">רק אדם אחד רושם בכל רגע, כדי שהסטטיסטיקות לא יתנגשו. כל השאר רואים את התוצאה מתעדכנת.</p>
                  <button type="button" className="btn btn-primary min-h-12 text-lg" onClick={() => void claim(false)}>
                    <Icon name="flag" size={18} /> אני רושם/ת
                  </button>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold">{state.name} רושם/ת את המשחק</p>
                  <p className="text-sm text-muted">התוצאה מתעדכנת כאן כל כמה שניות.</p>
                  {perms.managePlayers && (
                    <button type="button" className="btn" onClick={() => void claim(true)}>
                      להעביר את הרישום אליי
                    </button>
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-bad">
                  {error}
                </p>
              )}
              <Link to={backTo} className="btn btn-ghost">
                חזרה
              </Link>
            </div>
          </div>
        ),
        document.body,
      )}
    </>
  )
}
