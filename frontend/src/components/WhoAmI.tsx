import { useState } from 'react'
import * as api from '../services/api'
import { activeTeam, linkMyPlayer, useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { friendlyError } from '../utils/accountValidation'
import { Avatar } from './Avatar'

/**
 * "Which player is you?" for the active team. Links the profile to a player so its stats show on the shareable
 * profile. Anyone who may edit the team can also add themselves when they are not on the list yet.
 */
export function WhoAmI({ onDone }: { onDone?: () => void }) {
  const team = useAccount(activeTeam)
  const user = useAccount((s) => s.user)
  const players = useData((s) => s.players)
  const upsertPlayer = useData((s) => s.upsertPlayer)
  const links = useAccount((s) => s.links)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!team || !user) return null
  // Any member may add themselves: every member can edit the team's data.
  const canAdd = true

  const pick = async (playerRef: string | null) => {
    setBusy(true)
    setError(null)
    try {
      await linkMyPlayer(team.id, playerRef)
      onDone?.()
    } catch (e) {
      setError(e instanceof api.ApiError ? friendlyError(e.status, e.message) : 'השמירה נכשלה. נסו שוב.')
    } finally {
      setBusy(false)
    }
  }

  const addMe = () => {
    const id = upsertPlayer({ name: user.fullName.slice(0, 40), nickname: '', jerseyNumber: null, position: 'SF', skill: 5, heightCm: null })
    void pick(id)
  }

  return (
    <div className="grid gap-3">
      {players.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {players.map((p) => {
            const mine = team.playerRef === p.id
            // Only an approved owner holds a player. A claim still waiting blocks nobody: the manager picks between them.
            const claims = links.filter((l) => l.playerRef === p.id && l.userId !== user.id)
            const takenBy = claims.find((l) => l.approved)?.displayName
            const askedBy = takenBy ? undefined : claims[0]?.displayName
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={mine}
                  disabled={busy || !!takenBy}
                  onClick={() => void pick(p.id)}
                  className={`flex min-h-11 w-full flex-col items-center gap-1 rounded-xl border p-2 transition disabled:opacity-40 ${mine ? 'border-ball bg-ball/15' : 'border-line hover:border-ball'}`}
                >
                  <Avatar playerId={p.id} name={p.name} size="sm" />
                  <span className="w-full truncate text-center text-sm">{p.name}</span>
                  {takenBy && <span className="w-full truncate text-center text-[10px] text-muted">של {takenBy}</span>}
                  {askedBy && <span className="w-full truncate text-center text-[10px] text-muted">גם {askedBy} ביקש/ה</span>}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">עוד אין שחקנים בקבוצה.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {canAdd && (
          <button type="button" className="btn" disabled={busy} onClick={addMe}>
            אני לא ברשימה, להוסיף אותי
          </button>
        )}
        {team.playerRef && (
          <button type="button" className="btn btn-ghost text-muted" disabled={busy} onClick={() => void pick(null)}>
            ביטול הקישור
          </button>
        )}
      </div>
      <p className="text-xs text-muted">מנהל הקבוצה מאשר את הבחירה, ורק אז היא נכנסת לפרופיל שלך.</p>
      {!canAdd && <p className="text-xs text-muted">לא מוצאים את עצמכם? בקשו ממנהל הקבוצה להוסיף אתכם, ואז חזרו לבחור.</p>}
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
