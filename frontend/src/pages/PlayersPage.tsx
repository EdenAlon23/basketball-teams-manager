import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { SkillMeter } from '../components/SkillMeter'
import { Icon } from '../components/Icon'
import { Empty, PageHeader } from '../components/PageHeader'
import { PlayerEditor } from '../components/PlayerEditor'
import { playerTotals } from '../domain/stats'
import { POSITIONS, type Position } from '../models'
import { useData } from '../store/useData'
import { oneDecimal } from '../utils/format'
import { POSITION_LABEL } from '../utils/labels'

export function PlayersPage() {
  const players = useData((s) => s.players)
  const games = useData((s) => s.games)
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState<Position | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const totals = useMemo(() => playerTotals(games), [games])

  const list = players
    .filter((p) => (pos ? p.position === pos : true))
    .filter((p) => `${p.name} ${p.nickname}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'))

  return (
    <>
      <PageHeader
        title="מאגר שחקנים"
        subtitle={`${players.length} שחקנים`}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setEditorOpen(true)}>
            <Icon name="plus" size={18} /> שחקן חדש
          </button>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input className="input sm:max-w-xs" placeholder="חיפוש שחקן" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="חיפוש שחקן" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={pos === null} onClick={() => setPos(null)}>
            הכל
          </button>
          {POSITIONS.map((p) => (
            <button key={p} type="button" className="chip" aria-pressed={pos === p} onClick={() => setPos(p)} title={POSITION_LABEL[p]}>
              {p}
            </button>
          ))}
        </div>
      </div>

      {players.length === 0 ? (
        <Empty title="עוד אין שחקנים">
          <p className="text-muted">הוסיפו את החבר'ה, עם תמונה ועמדה, ואז אפשר לחלק קבוצות.</p>
          <button type="button" className="btn btn-primary" onClick={() => setEditorOpen(true)}>
            הוספת שחקן ראשון
          </button>
        </Empty>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((p) => {
            const t = totals.get(p.id)
            return (
              <li key={p.id}>
                <Link
                  to={`/players/${p.id}`}
                  className="card group relative flex h-full flex-col items-center gap-2 overflow-hidden p-4 text-center transition hover:-translate-y-1 hover:border-ball"
                >
                  <span className="absolute end-3 top-2 text-2xl font-black text-line transition group-hover:text-ball/40">{p.jerseyNumber ?? ''}</span>
                  <Avatar playerId={p.id} name={p.name} size="lg" />
                  <span className="font-bold">{p.name}</span>
                  {p.nickname && <span className="-mt-2 text-sm text-muted">"{p.nickname}"</span>}
                  <span className="rounded-full bg-panel-2 px-2 py-0.5 text-xs font-semibold text-wood">{POSITION_LABEL[p.position]}</span>
                  <SkillMeter skill={p.skill} />
                  {p.traits?.[0] && (
                    <span className="text-xs font-semibold text-ball">
                      {p.traits[0]}
                      {p.traits.length > 1 && <span className="text-muted"> (ועוד {p.traits.length - 1})</span>}
                    </span>
                  )}
                  <span className="mt-auto grid w-full grid-cols-3 gap-1 border-t border-line pt-2 text-xs text-muted">
                    <span>
                      <b className="block text-base text-ink">{t?.games ?? 0}</b>
                      משחקים
                    </span>
                    <span>
                      <b className="block text-base text-ink">{t ? oneDecimal(t.line.pts / t.games) : '—'}</b>
                      נק'/מש'
                    </span>
                    <span>
                      <b className="block text-base text-ink">{t?.wins ?? 0}</b>
                      נצחונות
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <PlayerEditor open={editorOpen} player={null} onClose={() => setEditorOpen(false)} />
    </>
  )
}
