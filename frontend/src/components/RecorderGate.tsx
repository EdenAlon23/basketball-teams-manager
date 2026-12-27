import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import type { Game } from '../models'
import * as api from '../services/api'
import { activeTeam, pull, useAccount, usePermissions } from '../store/useAccount'
import { friendlyError } from '../utils/accountValidation'
import { isTemporary } from '../utils/retry'
import { Icon } from './Icon'
import { RecordingContext } from './recordingContext'

const HEARTBEAT_MS = 30_000
const WATCH_MS = 5_000
const RECONNECT_MS = 15_000

type RecorderState = { kind: 'off' } | { kind: 'loading' } | { kind: 'free' } | { kind: 'mine' } | { kind: 'offline' } | { kind: 'other'; name: string }

/**
 * One recorder per game. Before scoring, someone says "I'm recording"; everyone else watches the score update
 * live and cannot tap the controls. A gym without reception is common, so when the server can't be reached the
 * person may record anyway: the game is kept on the phone, and the hold is taken once the connection is back. Device-only use (no account) and finished games skip all of this.
 */
export function RecorderGate({ game, backTo, children }: { game: Game; backTo: string; children: ReactNode }) {
  const team = useAccount(activeTeam)
  const me = useAccount((s) => s.user)
  const perms = usePermissions()
  const enabled = team !== null && me !== null && game.status !== 'final'
  const [state, setState] = useState<RecorderState>({ kind: enabled ? 'loading' : 'off' })
  const [error, setError] = useState<string | null>(null)
  const [noServer, setNoServer] = useState(false)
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
      const t = window.setInterval(() => void api.claimRecorder(teamId, game.id).catch(() => refresh()).catch(() => undefined), HEARTBEAT_MS)
      return () => window.clearInterval(t)
    }
    if (state.kind === 'offline') {
      const t = window.setInterval(() => {
        api
          .claimRecorder(teamId, game.id)
          .then(() => {
            mine.current = true
            setState({ kind: 'mine' })
            void pull()
          })
          // Someone else took it meanwhile: show who. Still no connection: keep recording on the phone.
          .catch((e: unknown) => (e instanceof api.ApiError && e.status === 409 ? refresh() : undefined))
          .catch(() => undefined)
      }, RECONNECT_MS)
      return () => window.clearInterval(t)
    }
    if (state.kind === 'other' || state.kind === 'free') {
      const t = window.setInterval(() => {
        // Links between members and players don't change while a game is watched; the score does.
        void pull({ links: false })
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
    setNoServer(false)
    try {
      await api.claimRecorder(teamId, game.id, force)
      mine.current = true
      setState({ kind: 'mine' })
      await pull()
    } catch (e) {
      if (e instanceof api.ApiError && e.status === 409) await refresh().catch(() => undefined)
      else if (e instanceof api.ApiError && isTemporary(e.status)) setNoServer(true)
      else setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'לא הצלחנו. נסו שוב.')
    }
  }

  const release = async () => {
    if (!teamId) return
    mine.current = false
    await api.releaseRecorder(teamId, game.id).catch(() => undefined)
    setState({ kind: 'free' })
  }

  // One tree for every state: swapping the wrapper would restart the game screen (and drop the winner's confetti).
  const open = !enabled || state.kind === 'off'
  const recording = open || state.kind === 'mine' || state.kind === 'offline'
  const watching = !recording
  return (
    <>
      {/* Recording: a slim bar above the game, never over the scoring buttons at the bottom. */}
      {!open && state.kind === 'mine' && (
        <div className="mx-auto flex max-w-5xl justify-center px-3 pt-2">
          <p className="flex items-center gap-2 rounded-full border border-line bg-panel/95 py-0.5 ps-4 pe-1 text-sm" role="status">
            <span className="size-2 rounded-full bg-good" aria-hidden="true" /> את/ה רושם/ת את המשחק
            <button type="button" className="btn btn-ghost min-h-10 px-3 text-sm" onClick={() => void release()}>
              לשחרר
            </button>
          </p>
        </div>
      )}
      {!open && state.kind === 'offline' && (
        <div className="mx-auto flex max-w-5xl justify-center px-3 pt-2">
          <p className="flex items-center gap-2 rounded-full border border-ball/50 bg-panel/95 px-4 py-1.5 text-sm" role="status">
            <span className="size-2 rounded-full bg-ball" aria-hidden="true" /> רושמים בלי חיבור. המשחק נשמר בטלפון ויעלה לבד.
          </p>
        </div>
      )}
      <div inert={watching} aria-hidden={watching || undefined} className={watching ? 'pointer-events-none select-none pb-64' : ''}>
        <RecordingContext value={recording}>{children}</RecordingContext>
      </div>
      {createPortal(
        recording ? null : (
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
              {noServer && (
                <div role="alert" className="grid gap-2 text-sm">
                  <p>אין כרגע חיבור לשרת. אפשר לרשום בטלפון הזה, והמשחק יעלה כשהחיבור יחזור. ודאו שאף אחד אחר לא רושם את אותו משחק.</p>
                  <button type="button" className="btn" onClick={() => setState({ kind: 'offline' })}>
                    לרשום בלי חיבור
                  </button>
                </div>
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
