import { Link } from 'react-router'
import { Icon } from '../components/Icon'
import { Empty, PageHeader } from '../components/PageHeader'
import { TeamName } from '../components/TeamBadge'
import { standings } from '../domain/stats'
import { useData } from '../store/useData'
import { dateLabel } from '../utils/format'
import { FORMAT_LABEL } from '../utils/labels'

export function NightsPage() {
  const nights = useData((s) => s.nights)
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)

  return (
    <>
      <PageHeader
        title="מפגשי משחקים"
        subtitle="כל מפגש: מי הגיע, הקבוצות, המשחקים והמנצחת"
        actions={
          <Link to="/nights/new" className="btn btn-primary">
            <Icon name="plus" size={18} /> מפגש חדש
          </Link>
        }
      />
      {nights.length === 0 ? (
        <Empty title="עוד לא נפתח מפגש">
          <Link to="/nights/new" className="btn btn-primary">
            פתיחת מפגש ראשון
          </Link>
        </Empty>
      ) : (
        <ul className="stagger grid gap-3 md:grid-cols-2">
          {nights.map((n) => {
            const ng = games.filter((g) => g.nightId === n.id)
            const top = standings(ng)[0]
            const topTeam = teams.find((t) => t.id === top?.teamId)
            return (
              <li key={n.id}>
                <Link to={`/nights/${n.id}`} className="card flex h-full flex-col gap-2 p-5 transition hover:-translate-y-0.5 hover:border-ball">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm text-muted">{dateLabel(n.date)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${n.status === 'open' ? 'bg-good/20 text-good' : 'bg-panel-2 text-muted'}`}>
                      {n.status === 'open' ? 'פתוח עכשיו' : 'הסתיים'}
                    </span>
                  </span>
                  <span className="text-xl font-bold">{n.title}</span>
                  <span className="text-sm text-muted">
                    {FORMAT_LABEL[n.format]} · {n.attendeeIds.length} שחקנים · {ng.filter((g) => g.status === 'final').length} משחקים
                  </span>
                  {top && topTeam && top.wins > 0 && (
                    <span className="mt-1 flex items-center gap-2 text-sm">
                      <Icon name="trophy" size={16} className="text-led" />
                      <TeamName name={topTeam.name} color={topTeam.color} /> ({top.wins}-{top.losses})
                    </span>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
