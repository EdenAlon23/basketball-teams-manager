import { useMemo, useState } from 'react'
import { Avatar } from '../components/Avatar'
import { ConfirmButton } from '../components/ConfirmButton'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamDot } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { standings } from '../domain/stats'
import { MAX_TEAM_PLAYERS, TEAM_COLORS, type Team, type TeamColor } from '../models'
import { usePlayerMap } from '../store/selectors'
import { usePermissions } from '../store/useAccount'
import { useData } from '../store/useData'
import { COLOR_LABEL, TEAM_BG, TEAM_BORDER } from '../utils/labels'

/** Saved (fixed) teams: a regular group that can be added to any night next to shuffled teams. */
export function TeamsPage() {
  const allTeams = useData((s) => s.teams)
  const teams = useMemo(() => allTeams.filter((t) => t.saved), [allTeams])
  const games = useData((s) => s.games)
  const { upsertTeam, removeTeam } = useData()
  const map = usePlayerMap()
  const perms = usePermissions()
  const toast = useToast((s) => s.show)
  const [editing, setEditing] = useState<Team | 'new' | null>(null)
  const records = useMemo(() => new Map(standings(games).map((r) => [r.teamId, r])), [games])

  return (
    <>
      <PageHeader
        title="קבוצות קבועות"
        subtitle="קבוצה שמגיעה יחד? שומרים אותה ומצרפים לכל מפגש"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={18} /> קבוצה חדשה
          </button>
        }
      />
      {teams.length === 0 ? (
        <Empty title="אין קבוצות קבועות">
          <p className="text-muted">קבוצות של מפגש נוצרות בשאפל. כאן שומרים קבוצות שמשחקות יחד לאורך זמן.</p>
        </Empty>
      ) : (
        <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((t) => {
            const r = records.get(t.id)
            return (
              <li key={t.id} className={`card border-t-4 p-4 ${TEAM_BORDER[t.color]}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-lg font-bold">
                    <TeamDot color={t.color} /> {t.name}
                  </h2>
                  <span className="text-sm text-muted tabular-nums">{r ? `${r.wins}-${r.losses}` : 'טרם שיחקה'}</span>
                </div>
                <ul className="mb-3 flex flex-wrap gap-2">
                  {t.playerIds.map((pid) => (
                    <li key={pid} className="flex items-center gap-1 rounded-full bg-panel-2 py-0.5 pe-3 ps-0.5 text-sm">
                      <Avatar playerId={pid} name={map.get(pid)?.name ?? '?'} size="sm" />
                      {map.get(pid)?.name ?? 'לשעבר'}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <button type="button" className="btn" onClick={() => setEditing(t)}>
                    עריכה
                  </button>
                  {perms.managePlayers && (
                    <ConfirmButton
                      label="מחיקה"
                      title="למחוק את הקבוצה?"
                      body="הקבוצה תימחק. משחקים קודמים נשמרים."
                      confirmLabel="מחיקה"
                      className="btn btn-ghost text-bad"
                      onConfirm={() => {
                        if (!removeTeam(t.id)) toast('הקבוצה משחקת בתחרות שעוד לא הסתיימה. מסיימים או מוחקים קודם את התחרות.')
                      }}
                    />
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && (
        <TeamEditor
          team={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(name, color, playerIds) => {
            upsertTeam({ id: editing === 'new' ? undefined : editing.id, name, color, playerIds, saved: true })
            setEditing(null)
          }}
        />
      )}
    </>
  )
}

export function TeamEditor({
  team,
  onClose,
  onSave,
}: {
  team: Team | null
  onClose: () => void
  onSave: (name: string, color: TeamColor, ids: string[]) => void
}) {
  const players = useData((s) => s.players)
  const [name, setName] = useState(team?.name ?? '')
  const [color, setColor] = useState<TeamColor>(team?.color ?? 'orange')
  const [ids, setIds] = useState<string[]>(team?.playerIds ?? [])
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal
      open
      title={team ? 'עריכת קבוצה' : 'קבוצה חדשה'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (!name.trim()) return setError('צריך שם לקבוצה')
              if (ids.length === 0) return setError('בחרו לפחות שחקן אחד')
              if (ids.length > MAX_TEAM_PLAYERS) return setError(`בקבוצה אחת יש מקום ל-${MAX_TEAM_PLAYERS} שחקנים`)
              onSave(name.trim().slice(0, 40), color, ids)
            }}
          >
            שמירה
          </button>
        </>
      }
    >
      <div className="grid gap-4">
        <div>
          <label className="label" htmlFor="tm-name">
            שם
          </label>
          <input id="tm-name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </div>
        <fieldset>
          <legend className="label">צבע</legend>
          <div className="flex flex-wrap gap-2">
            {TEAM_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={color === c}
                aria-label={COLOR_LABEL[c]}
                onClick={() => setColor(c)}
                className={`size-11 rounded-full border-4 ${TEAM_BG[c]} ${color === c ? 'border-ink' : 'border-transparent'}`}
              />
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">שחקנים ({ids.length})</legend>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {players.map((p) => {
              const on = ids.includes(p.id)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setIds(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])}
                    className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 ${on ? 'border-ball bg-ball/15' : 'border-line opacity-60'}`}
                  >
                    <Avatar playerId={p.id} name={p.name} size="sm" />
                    <span className="text-sm">{p.name}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </fieldset>
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
