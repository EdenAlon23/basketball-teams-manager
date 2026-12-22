import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { Icon } from '../components/Icon'
import { Empty, PageHeader } from '../components/PageHeader'
import { ApiError } from '../services/api'
import { getPublicOrganization, type AppFixtureDto, type AppLeagueDto, type AppTableRowDto, type PublicOrganizationDto } from '../services/leagueApi'
import { GROUP_LETTERS } from '../domain/league'
import { KIND_LABEL } from '../utils/competitionLabels'

type Load = { state: 'loading' } | { state: 'missing' } | { state: 'error' } | { state: 'ready'; org: PublicOrganizationDto }

/** A team's competitions for anyone with the link, read only: tables, results and the bracket's games. */
export function PublicOrgPage() {
  const { slug = '' } = useParams()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    getPublicOrganization(slug)
      .then((org) => live && setLoad({ state: 'ready', org }))
      .catch((e: unknown) => live && setLoad({ state: e instanceof ApiError && e.status === 404 ? 'missing' : 'error' }))
    return () => {
      live = false
    }
  }, [slug])

  if (load.state === 'loading')
    return (
      <p className="p-6 text-center text-muted" role="status">
        טוען…
      </p>
    )
  if (load.state === 'missing') return <Empty title="הדף הזה לא קיים או שאינו ציבורי">אולי הקישור השתנה. כדאי לבקש מהקבוצה קישור חדש.</Empty>
  if (load.state === 'error') return <Empty title="לא הצלחנו לטעון את הדף">בדקו את החיבור ונסו שוב.</Empty>

  const { org } = load
  const name = (id: string) => org.teamNames[id] ?? 'קבוצה'
  const league = org.leagues.find((l) => l.id === picked) ?? org.leagues[org.leagues.length - 1]

  return (
    <article className="mx-auto grid max-w-4xl gap-4">
      <PageHeader title={org.name} subtitle="תחרויות, טבלאות ותוצאות" />
      {!league ? (
        <Empty title="עוד אין תחרויות">כשהקבוצה תפתח ליגה או טורניר, הם יופיעו כאן.</Empty>
      ) : (
        <>
          {org.leagues.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="בחירת תחרות">
              {org.leagues.map((l) => (
                <button key={l.id} type="button" className="chip min-h-11" aria-pressed={l.id === league.id} onClick={() => setPicked(l.id)}>
                  {l.name}
                </button>
              ))}
            </div>
          )}
          <PublicLeague league={league} name={name} />
        </>
      )}
    </article>
  )
}

function PublicLeague({ league, name }: { league: AppLeagueDto; name: (id: string) => string }) {
  const standings = league.standings
  const champion = standings?.championId
  const qualifying = league.fixtures.filter((f) => f.stage !== 'ko')
  const knockout = league.fixtures.filter((f) => f.stage === 'ko')
  const rounds = [...new Set(qualifying.map((f) => f.round))].sort((a, b) => a - b)
  const koRounds = [...new Set(knockout.map((f) => f.round))].sort((a, b) => a - b)

  return (
    <div className="grid gap-4">
      <h2 className="text-2xl font-black">
        {league.name} <span className="text-base font-normal text-muted">· {KIND_LABEL[league.kind]}</span>
      </h2>
      {champion && (
        <section className="card flex items-center gap-4 border-ball bg-ball/10 p-5">
          <Icon name="trophy" size={32} className="shrink-0 text-ball" />
          <div>
            <p className="text-sm text-muted">אלופת ה{KIND_LABEL[league.kind]}</p>
            <p className="text-2xl font-black">{name(champion)}</p>
          </div>
        </section>
      )}
      {standings?.table && <Table title="טבלה" rows={standings.table} name={name} />}
      {standings?.groupTables?.map((rows, g) => <Table key={g} title={`בית ${GROUP_LETTERS[g] ?? g + 1}`} rows={rows} name={name} />)}
      {rounds.length > 0 && (
        <section className="card p-4" aria-labelledby="pub-fixtures">
          <h3 id="pub-fixtures" className="mb-2 text-lg font-bold">
            משחקים
          </h3>
          {rounds.map((r) => (
            <Round key={r} title={`מחזור ${r}`} fixtures={qualifying.filter((f) => f.round === r)} name={name} />
          ))}
        </section>
      )}
      {koRounds.length > 0 && (
        <section className="card p-4" aria-labelledby="pub-ko">
          <h3 id="pub-ko" className="mb-2 text-lg font-bold">
            נוקאאוט
          </h3>
          {koRounds.map((r) => (
            <Round key={r} title={koTitle(r, knockoutRounds(league))} fixtures={knockout.filter((f) => f.round === r)} name={name} />
          ))}
        </section>
      )}
    </div>
  )
}

/** How many knockout rounds the bracket has (its later games may not exist yet). */
export function knockoutRounds(league: Pick<AppLeagueDto, 'kind' | 'playoffSize' | 'teamIds' | 'groups' | 'advance'>): number {
  const size = league.kind === 'league' ? league.playoffSize : league.kind === 'cup' ? league.teamIds.length : league.groups.length * league.advance
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, size))))
}

/** Rounds count from 1; the last is the final, the one before it the semi-finals. */
export function koTitle(round: number, rounds: number): string {
  const fromEnd = rounds - round
  return fromEnd === 0 ? 'גמר' : fromEnd === 1 ? 'חצי גמר' : fromEnd === 2 ? 'רבע גמר' : `סיבוב ${round + 1}`
}

function Table({ title, rows, name }: { title: string; rows: AppTableRowDto[]; name: (id: string) => string }) {
  return (
    <section className="card overflow-hidden p-0">
      <h3 className="p-4 pb-2 text-lg font-bold">{title}</h3>
      <table className="w-full text-sm">
        <thead className="text-muted">
          <tr>
            <th scope="col" className="p-2 text-start">#</th>
            <th scope="col" className="p-2 text-start">קבוצה</th>
            <th scope="col" className="p-2">מש׳</th>
            <th scope="col" className="p-2">נצ׳</th>
            <th scope="col" className="p-2">הפ׳</th>
            <th scope="col" className="p-2">+/-</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.teamId} className="border-t border-line">
              <td className="p-2">{i + 1}</td>
              <th scope="row" className="p-2 text-start font-semibold">
                {name(r.teamId)}
              </th>
              <td className="p-2 text-center">{r.played}</td>
              <td className="p-2 text-center font-bold">{r.wins}</td>
              <td className="p-2 text-center">{r.losses}</td>
              <td className="p-2 text-center" dir="ltr">
                {r.pointsFor - r.pointsAgainst > 0 ? '+' : ''}
                {r.pointsFor - r.pointsAgainst}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Round({ title, fixtures, name }: { title: string; fixtures: AppFixtureDto[]; name: (id: string) => string }) {
  return (
    <div className="mt-3">
      <h4 className="mb-2 text-sm font-semibold text-muted">{title}</h4>
      <ul className="grid gap-2">
        {fixtures.map((f) => (
          <li key={f.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-xl bg-panel-2 p-3">
            <span className="font-semibold">{name(f.homeTeamId)}</span>
            <span className="font-black tabular-nums">{f.status === 'final' ? f.homeScore : ''}</span>
            <span className="font-semibold">{name(f.awayTeamId)}</span>
            <span className="font-black tabular-nums">{f.status === 'final' ? f.awayScore : ''}</span>
            {f.status !== 'final' && <span className="col-span-2 text-xs text-muted">{f.status === 'live' ? 'משוחק עכשיו' : 'טרם שוחק'}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
