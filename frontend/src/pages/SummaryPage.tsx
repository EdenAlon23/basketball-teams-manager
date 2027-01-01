import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { Confetti } from '../components/Confetti'
import { Icon } from '../components/Icon'
import { Empty } from '../components/PageHeader'
import { TeamName } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { boxScore, impactScore, mvp, playerTotals, standings, type PlayerTotals } from '../domain/stats'
import { usePlayerMap } from '../store/selectors'
import { useData } from '../store/useData'
import { dateLabel, oneDecimal, signed } from '../utils/format'
import { FORMAT_LABEL } from '../utils/labels'
import { shareImage, shareText, summaryImage, summaryText, type SummaryData } from '../services/share'

type LeaderKey = 'pts' | 'reb' | 'ast' | 'stl' | 'blk'
const LEADERS: { key: LeaderKey; label: string }[] = [
  { key: 'pts', label: 'קלע מוביל' },
  { key: 'reb', label: 'ריבאונדר' },
  { key: 'ast', label: 'מחלק' },
  { key: 'stl', label: 'חוטף' },
  { key: 'blk', label: 'חוסם' },
]

export function SummaryPage() {
  const { id = '' } = useParams()
  const night = useData((s) => s.nights.find((n) => n.id === id))
  const allGames = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const map = usePlayerMap()
  const toast = useToast((s) => s.show)
  const [busy, setBusy] = useState(false)
  const [celebrate] = useState(() => firstVisit(id))

  const games = useMemo(() => allGames.filter((g) => g.nightId === id && g.status === 'final').sort((a, b) => a.createdAt - b.createdAt), [allGames, id])
  const table = useMemo(() => standings(games), [games])
  const totals = useMemo(() => [...playerTotals(games).values()], [games])
  const best = useMemo(() => mvp(games), [games])

  if (!night)
    return (
      <Empty title="המפגש לא נמצא" page>
        <Link to="/nights" className="btn btn-primary">
          לכל המפגשים
        </Link>
      </Empty>
    )
  if (games.length === 0)
    return (
      <Empty title="עוד אין משחקים שהסתיימו">
        <Link to={`/nights/${id}`} className="btn btn-primary">
          חזרה למפגש
        </Link>
      </Empty>
    )

  const top = table[0]
  const winTeam = top && top.wins > 0 ? teams.find((t) => t.id === top.teamId) : undefined
  const leader = (k: LeaderKey): PlayerTotals | undefined => [...totals].sort((a, b) => b.line[k] - a.line[k])[0]
  const name = (pid: string): string => map.get(pid)?.name ?? 'שחקן לשעבר'
  const mvpLine = best ? `${best.line.pts} נק' · ${best.line.reb} ריב' · ${best.line.ast} אס' · ${best.wins} נצ'` : ''

  const data: SummaryData = {
    title: night.title,
    date: dateLabel(night.date),
    location: night.location,
    format: FORMAT_LABEL[night.format],
    winner: winTeam && top ? { name: winTeam.name, record: `${top.wins}-${top.losses}` } : null,
    mvp: best ? { name: name(best.playerId), line: mvpLine } : null,
    standings: table.map((r) => ({
      name: teams.find((t) => t.id === r.teamId)?.name ?? r.name,
      wins: r.wins,
      losses: r.losses,
      diff: r.pointsFor - r.pointsAgainst,
    })),
    leaders: LEADERS.map(({ key, label }) => {
      const l = leader(key)
      return { label, name: l ? name(l.playerId) : '—', value: l ? String(l.line[key]) : '0' }
    }).filter((l) => l.value !== '0'),
    results: games.map((g) => {
      const s = boxScore(g).score
      return `${g.home.name} ${s.home} - ${s.away} ${g.away.name}`
    }),
  }

  const onShareImage = async () => {
    setBusy(true)
    try {
      const blob = await summaryImage(data)
      const r = await shareImage(blob, `pickup-basketball-${night.date}.png`, summaryText(data))
      toast(r === 'shared' ? 'שותף' : 'התמונה ירדה למכשיר')
    } catch {
      toast('לא הצלחתי ליצור תמונה')
    } finally {
      setBusy(false)
    }
  }
  const onShareText = async () => {
    const r = await shareText(summaryText(data))
    toast(r === 'copied' ? 'הסיכום הועתק, אפשר להדביק בוואטסאפ' : r === 'shared' ? 'שותף' : 'השיתוף נחסם בדפדפן')
  }

  return (
    <>
      {celebrate && <Confetti pieces={40} />}
      <section className="relative mb-6 overflow-hidden rounded-brand border border-line">
        <div className="hardwood absolute inset-0 opacity-30" />
        <div className="relative p-6 text-center">
          <p className="text-sm font-semibold text-wood">
            {dateLabel(night.date)} · {FORMAT_LABEL[night.format]} · {games.length} משחקים
          </p>
          <h1 className="text-4xl font-black md:text-5xl">סיכום: {night.title}</h1>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void onShareImage()} disabled={busy}>
              <Icon name="share" size={18} /> שיתוף כתמונה
            </button>
            <button type="button" className="btn" onClick={() => void onShareText()}>
              שיתוף כטקסט
            </button>
            <Link to={`/nights/${night.id}`} className="btn btn-ghost">
              למפגש
            </Link>
          </div>
        </div>
      </section>

      <div className="stagger mb-6 grid gap-4 md:grid-cols-2">
        <section className="card flex flex-col items-center gap-2 p-6 text-center">
          <Icon name="trophy" size={44} className="animate-pop text-led" />
          <p className="font-bold text-led">הקבוצה המנצחת של המפגש</p>
          {winTeam && top ? (
            <>
              <p className="text-3xl font-black">
                <TeamName name={winTeam.name} color={winTeam.color} />
              </p>
              <p className="text-muted">
                {top.wins} נצחונות · {top.losses} הפסדים · הפרש {signed(top.pointsFor - top.pointsAgainst)}
              </p>
              <ul className="mt-2 flex flex-wrap justify-center gap-2">
                {winTeam.playerIds.map((pid) => (
                  <li key={pid} className="flex flex-col items-center text-xs">
                    <Avatar playerId={pid} name={name(pid)} color={winTeam.color} />
                    {name(pid)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted">אין עדיין מנצחת ברורה</p>
          )}
        </section>

        <section className="card relative flex flex-col items-center gap-2 overflow-hidden border-ball/60 p-6 text-center">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,var(--color-ball),transparent_65%)] opacity-20" />
          {best ? (
            <>
              <p className="relative font-bold text-led">MVP של המפגש</p>
              <Avatar playerId={best.playerId} name={name(best.playerId)} size="xl" className="relative animate-pop border-4! border-ball!" />
              <p className="relative text-3xl font-black">{name(best.playerId)}</p>
              <p className="relative text-muted">{mvpLine}</p>
              <p className="relative text-xs text-muted">מדד השפעה {oneDecimal(impactScore(best))}</p>
            </>
          ) : (
            <p className="text-muted">אין MVP עדיין</p>
          )}
        </section>
      </div>

      <section className="mb-6">
        <h2 className="mb-3 text-xl font-bold">מובילי המפגש</h2>
        <ul className="stagger grid grid-cols-2 gap-3 md:grid-cols-5">
          {LEADERS.map(({ key, label }) => {
            const l = leader(key)
            if (!l || l.line[key] === 0) return null
            return (
              <li key={key} className="card flex flex-col items-center gap-1 p-4 text-center last:odd:col-span-2 md:last:odd:col-span-1">
                <span className="text-sm text-muted">{label}</span>
                <Avatar playerId={l.playerId} name={name(l.playerId)} />
                <b>{name(l.playerId)}</b>
                <span className="text-2xl font-black text-ball">{l.line[key]}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 text-xl font-bold">נצחונות והפסדים</h2>
          <ul className="grid gap-3">
            {table.map((r) => {
              const t = teams.find((x) => x.id === r.teamId)
              const total = Math.max(1, r.played)
              return (
                <li key={r.teamId} className="grid gap-1">
                  <span className="flex justify-between text-sm">
                    <TeamName name={t?.name ?? r.name} color={t?.color ?? 'orange'} />
                    <span className="tabular-nums">
                      {r.wins}-{r.losses}
                    </span>
                  </span>
                  <span className="flex h-3 overflow-hidden rounded-full bg-panel-2">
                    <span className="bg-good transition-[width] duration-700" style={{ width: `${(r.wins / total) * 100}%` }} />
                    <span className="bg-bad/70" style={{ width: `${(r.losses / total) * 100}%` }} />
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
        <section className="card p-5">
          <h2 className="mb-3 text-xl font-bold">טבלת שחקנים</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm tabular-nums">
              <thead className="text-muted">
                <tr className="text-center">
                  <th className="py-1 text-start font-medium">שחקן</th>
                  <th className="font-medium">מש'</th>
                  <th className="font-medium">נ-ה</th>
                  <th className="font-medium">נק'</th>
                  <th className="font-medium">ריב'</th>
                  <th className="font-medium">אס'</th>
                  <th className="font-medium">עב'</th>
                </tr>
              </thead>
              <tbody>
                {[...totals]
                  .sort((a, b) => impactScore(b) - impactScore(a))
                  .map((t) => (
                    <tr key={t.playerId} className="border-t border-line text-center">
                      <td className="py-2 text-start font-medium whitespace-nowrap">
                        <Link to={`/players/${t.playerId}`} className="hover:text-ball">
                          {name(t.playerId)}
                        </Link>
                      </td>
                      <td>{t.games}</td>
                      <td>
                        {t.wins}-{t.losses}
                      </td>
                      <td className="font-black">{t.line.pts}</td>
                      <td>{t.line.reb}</td>
                      <td>{t.line.ast}</td>
                      <td>{t.line.fouls}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  )
}

/** The confetti plays the first time a session's summary is opened in this tab, not on every return to it. */
function firstVisit(nightId: string): boolean {
  const key = `pickup:summary-celebrated:${nightId}`
  try {
    if (sessionStorage.getItem(key)) return false
    sessionStorage.setItem(key, '1')
  } catch {
    // Storage blocked (private mode): just celebrate.
  }
  return true
}
