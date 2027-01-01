import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { SkillMeter } from '../components/SkillMeter'
import { Icon } from '../components/Icon'
import { Empty, PageHeader } from '../components/PageHeader'
import { PlayerEditor } from '../components/PlayerEditor'
import { playerTotals } from '../domain/stats'
import { POSITIONS, type Player, type Position } from '../models'
import { useData } from '../store/useData'
import { oneDecimal } from '../utils/format'
import { POSITION_LABEL } from '../utils/labels'

type Sort = 'name' | 'points' | 'games' | 'skill'
const SORTS: { key: Sort; label: string }[] = [
  { key: 'name', label: 'לפי שם' },
  { key: 'points', label: 'לפי נקודות למשחק' },
  { key: 'games', label: 'לפי משחקים' },
  { key: 'skill', label: 'לפי רמה' },
]

export function PlayersPage() {
  const players = useData((s) => s.players)
  const games = useData((s) => s.games)
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState<Position | null>(null)
  const [sort, setSort] = useState<Sort>('name')
  const [editorOpen, setEditorOpen] = useState(false)
  const totals = useMemo(() => playerTotals(games), [games])

  const sortValue = (p: Player): number => {
    if (sort === 'name') return 0
    if (sort === 'skill') return p.skill
    const t = totals.get(p.id)
    if (!t) return -1
    return sort === 'games' ? t.games : t.line.pts / t.games
  }
  const list = players
    .filter((p) => (pos ? p.position === pos : true))
    .filter((p) => `${p.name} ${p.nickname}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => sortValue(b) - sortValue(a) || a.name.localeCompare(b.name, 'he'))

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
        <div className="flex flex-wrap gap-1.5 sm:gap-2" role="group" aria-label="סינון לפי עמדה">
          <button type="button" className="chip" aria-pressed={pos === null} onClick={() => setPos(null)}>
            הכל
          </button>
          {POSITIONS.map((p) => (
            <button
              key={p}
              type="button"
              className="chip"
              aria-pressed={pos === p}
              onClick={() => setPos(p)}
              title={POSITION_LABEL[p]}
              aria-label={`${p}, ${POSITION_LABEL[p]}`}
            >
              {p}
            </button>
          ))}
        </div>
        <select className="input sm:ms-auto sm:w-auto" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="מיון השחקנים">
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {players.length === 0 ? (
        <Empty title="עוד אין שחקנים">
          <p className="text-muted">הוסיפו את החבר'ה, עם תמונה ועמדה, ואז אפשר לחלק קבוצות.</p>
          <button type="button" className="btn btn-primary" onClick={() => setEditorOpen(true)}>
            הוספת שחקן ראשון
          </button>
        </Empty>
      ) : list.length === 0 ? (
        <Empty title="לא נמצא שחקן כזה">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setQuery('')
              setPos(null)
            }}
          >
            ניקוי החיפוש
          </button>
        </Empty>
      ) : (
        <ul className="stagger grid gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {list.map((p) => {
            const t = totals.get(p.id)
            return (
              <li key={p.id}>
                {/* One link, two layouts: a compact row on a phone (the whole squad in about one screen), a card with room to breathe above that. */}
                <Link
                  to={`/players/${p.id}`}
                  className="card group relative flex h-full items-center gap-3 overflow-hidden px-3 py-2 transition hover:border-ball sm:flex-col sm:gap-2 sm:p-4 sm:text-center sm:hover:-translate-y-1"
                >
                  <span className="absolute end-3 top-2 hidden text-2xl font-black text-muted/70 transition group-hover:text-ball sm:block">
                    {p.jerseyNumber ?? ''}
                  </span>
                  <Avatar playerId={p.id} name={p.name} size="md" className="sm:size-16 sm:text-lg" />
                  <span className="grid min-w-0 flex-1 sm:w-full sm:flex-none sm:justify-items-center sm:gap-1">
                    <span className="max-w-full truncate font-bold">
                      {p.name}
                      {p.nickname && <span className="font-normal text-muted sm:hidden"> "{p.nickname}"</span>}
                    </span>
                    {p.nickname && <span className="hidden text-sm text-muted sm:block">"{p.nickname}"</span>}
                    <span className="truncate text-xs font-semibold text-wood sm:rounded-full sm:bg-panel-2 sm:px-2 sm:py-0.5">
                      {POSITION_LABEL[p.position]}
                      <span className="text-muted sm:hidden"> · רמה {p.skill}</span>
                      {p.jerseyNumber !== null && <span className="text-muted sm:hidden"> · מס' {p.jerseyNumber}</span>}
                    </span>
                  </span>
                  <SkillMeter skill={p.skill} className="hidden! sm:inline-flex!" />
                  {p.traits?.[0] && (
                    <span className="hidden text-xs font-semibold text-ball sm:block">
                      {p.traits[0]}
                      {p.traits.length > 1 && <span className="text-muted"> (ועוד {p.traits.length - 1})</span>}
                    </span>
                  )}
                  <span className="grid shrink-0 grid-cols-3 gap-2 text-center text-xs text-muted sm:mt-auto sm:w-full sm:gap-1 sm:border-t sm:border-line sm:pt-2">
                    <span>
                      <b className="block text-base text-ink">{t?.games ?? 0}</b>
                      מש'
                    </span>
                    <span>
                      <b className="block text-base text-ink">{t ? oneDecimal(t.line.pts / t.games) : '—'}</b>
                      נק'
                    </span>
                    <span>
                      <b className="block text-base text-ink">{t?.wins ?? 0}</b>
                      נצ'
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
