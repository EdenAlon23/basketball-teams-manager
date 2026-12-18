import { useEffect, useState } from 'react'
import * as api from '../services/api'
import { activeTeam, refreshLinks, useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { friendlyError } from '../utils/accountValidation'
import { useToast } from './Toast'

/**
 * Team managers confirm that a member really is the player they picked ("this is me"). Until then the link gives
 * no rights. `pendingOnly` shows just the waiting ones (for the home page); otherwise approved links can be undone too.
 */
export function PlayerLinkRequests({ pendingOnly = false }: { pendingOnly?: boolean }) {
  const team = useAccount(activeTeam)
  const links = useAccount((s) => s.links)
  const players = useData((s) => s.players)
  const toast = useToast((s) => s.show)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    void refreshLinks()
  }, [])
  if (!team || !api.roleAtLeast(team.role, 'TeamManager')) return null
  const shown = pendingOnly ? links.filter((l) => !l.approved) : links
  if (shown.length === 0) return pendingOnly ? null : <p className="text-sm text-muted">עוד אף אחד לא קישר את עצמו לשחקן.</p>
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? 'שחקן שנמחק'

  const act = async (link: api.PlayerLink, approve: boolean) => {
    setBusy(link.userId)
    try {
      if (approve) await api.approvePlayerLink(team.id, link.userId)
      else await api.removePlayerLink(team.id, link.userId)
      toast(approve ? `${link.displayName} אושר/ה כ${nameOf(link.playerRef)}` : 'הקישור הוסר')
      await refreshLinks()
    } catch (e) {
      toast(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'הפעולה נכשלה')
    } finally {
      setBusy(null)
    }
  }

  return (
    <ul className="grid gap-2">
      {shown.map((l) => (
        <li key={l.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
          <span className="min-w-0">
            <strong>{l.displayName}</strong> <span className="text-muted">אומר/ת שהוא/היא</span> <strong>{nameOf(l.playerRef)}</strong>
            {l.approved && <span className="ms-2 text-xs text-good">מאושר</span>}
          </span>
          <span className="flex gap-2">
            {!l.approved && (
              <button type="button" className="btn btn-primary min-h-11" disabled={busy !== null} onClick={() => void act(l, true)}>
                אישור
              </button>
            )}
            <button type="button" className="btn btn-ghost min-h-11" disabled={busy !== null} onClick={() => void act(l, false)}>
              {l.approved ? 'ביטול הקישור' : 'דחייה'}
            </button>
          </span>
        </li>
      ))}
    </ul>
  )
}
