import { PlayerLinkRequests } from '../components/PlayerLinkRequests'
import { roleAtLeast } from '../services/api'
import { activeTeam, refreshLinks, useAccount } from '../store/useAccount'
import { useEffect, useMemo } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { Ball } from '../components/Ball'
import { Icon } from '../components/Icon'
import { TeamName } from '../components/TeamBadge'
import { mvp, playerTotals, standings } from '../domain/stats'
import { usePlayerMap } from '../store/selectors'
import { useData } from '../store/useData'
import { dateLabel, oneDecimal } from '../utils/format'

export function HomePage() {
  const players = useData((s) => s.players)
  const nights = useData((s) => s.nights)
  const games = useData((s) => s.games)
  const teams = useData((s) => s.teams)
  const map = usePlayerMap()

  const open = nights.find((n) => n.status === 'open')
  const last = nights.find((n) => n.status === 'closed' && games.some((g) => g.nightId === n.id && g.status === 'final'))
  const lastGames = useMemo(() => games.filter((g) => g.nightId === last?.id), [games, last])
  const lastTop = standings(lastGames)[0]
  const lastTeam = teams.find((t) => t.id === lastTop?.teamId)
  const lastMvp = mvp(lastGames)

  const leaders = useMemo(
    () =>
      [...playerTotals(games).values()]
        .filter((t) => t.games >= 2)
        .sort((a, b) => b.line.pts / b.games - a.line.pts / a.games)
        .slice(0, 5),
    [games],
  )
  const pendingLinks = useAccount((s) => {
    const team = activeTeam(s)
    return team && roleAtLeast(team.role, 'TeamManager') ? s.links.filter((l) => !l.approved).length : 0
  })
  // Managers see new "this is me" requests as soon as they open the app.
  useEffect(() => {
    void refreshLinks()
  }, [])
  const finals = games.filter((g) => g.status === 'final').length
  // The pitch is for a first visit. Someone who already plays here wants tonight's session, not the headline again.
  const returning = finals > 0
  const live = games.find((g) => g.status === 'live' && g.nightId !== null && g.nightId === open?.id)

  return (
    <>
      {pendingLinks > 0 && (
        <section className="card mb-6 border-led p-4" aria-labelledby="pending-links">
          <h2 id="pending-links" className="mb-2 font-bold">
            {pendingLinks === 1 ? 'בקשה אחת לקישור שחקן מחכה לך' : `${pendingLinks} בקשות לקישור שחקן מחכות לך`}
          </h2>
          <PlayerLinkRequests pendingOnly />
        </section>
      )}
      {/* hero: the court is the picture */}
      <section className="relative -mx-4 -mt-6 mb-6 overflow-hidden px-4 pt-6 pb-8 md:mx-0 md:mt-0 md:rounded-brand md:border md:border-line md:px-10">
        <div className="hardwood absolute inset-0 opacity-90" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-transparent" />
        <svg viewBox="0 0 600 300" className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-4xl opacity-50" aria-hidden="true">
          <g fill="none" stroke="var(--color-ink)" strokeWidth="3">
            <path d="M180 300 V150 H420 V300" />
            <circle cx="300" cy="150" r="60" />
            <path d="M40 300 C40 40 560 40 560 300" />
          </g>
        </svg>
        <div className="relative grid items-center gap-6 md:grid-cols-[1.3fr_1fr]">
          <div>
            {returning ? (
              <>
                <h1 className="text-4xl leading-tight font-black md:text-5xl">{open ? open.title : 'מתי משחקים?'}</h1>
                <p className="mt-1 text-lg text-ink/90">
                  {open ? `${dateLabel(open.date)} · ${open.attendeeIds.length} שחקנים` : 'פותחים מפגש, שולחים קישור לאישור הגעה, ומחלקים קבוצות.'}
                </p>
              </>
            ) : (
              <>
                <h1 className="text-4xl leading-[1.05] font-black sm:text-5xl md:text-6xl">
                  כל משחק כדורסל,
                  <br />
                  <span className="text-led">עם סטטיסטיקות של NBA.</span>
                </h1>
                <p className="mt-3 max-w-md text-lg text-ink/90">חלוקת קבוצות הוגנת, שעון משחק, ניקוד לכל שחקן, MVP וסיכום לשיתוף בקבוצה.</p>
              </>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              {live ? (
                <Link to={`/game/${live.id}`} className="btn btn-primary text-lg">
                  <Icon name="play" size={18} /> חזרה למשחק הפתוח
                </Link>
              ) : open ? (
                <Link to={`/nights/${open.id}`} className="btn btn-primary text-lg">
                  <Icon name="play" size={18} /> המשך המפגש
                </Link>
              ) : (
                <Link to="/nights/new" className="btn btn-primary text-lg">
                  <Icon name="plus" size={18} /> פתיחת מפגש חדש
                </Link>
              )}
              <Link to="/timer" className="btn bg-bg/60 backdrop-blur">
                <Icon name="timer" size={18} /> שעון ושעון עצר
              </Link>
            </div>
          </div>
          <div className={`relative hidden md:block ${returning ? 'h-48' : 'h-64'}`} aria-hidden="true">
            <div className="absolute start-1/2 bottom-4 h-4 w-28 -translate-x-1/2 rounded-full bg-black/50 blur-md" />
            <div className="animate-bounce-ball absolute start-1/2 bottom-6 -translate-x-1/2">
              <Ball size={150} />
            </div>
          </div>
        </div>
      </section>

      {!returning && <FirstSteps players={players.length} sessionId={nights[0]?.id} />}

      <section className="stagger mb-6 grid grid-cols-3 gap-3">
        {[
          ['שחקנים', players.length, '/players'],
          ['מפגשים', nights.length, '/nights'],
          ['משחקים', finals, '/stats'],
        ].map(([label, value, to]) => (
          <Link key={String(label)} to={String(to)} className="card p-4 text-center transition hover:border-ball">
            <p className="text-4xl font-black text-ball">{value}</p>
            <p className="text-sm text-muted">{label}</p>
          </Link>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {last && (
          <Link to={`/nights/${last.id}/summary`} className="card group p-5 transition hover:border-ball">
            <p className="text-sm text-muted">המפגש האחרון · {dateLabel(last.date)}</p>
            <h2 className="mb-4 text-2xl font-black">{last.title}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-panel-2 p-3">
                <p className="mb-1 flex items-center gap-1 text-sm font-bold text-led">
                  <Icon name="trophy" size={16} /> מנצחת
                </p>
                {lastTeam && lastTop ? (
                  <>
                    <TeamName name={lastTeam.name} color={lastTeam.color} />
                    <p className="text-sm text-muted">
                      {lastTop.wins}-{lastTop.losses}
                    </p>
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-panel-2 p-3">
                {lastMvp && <Avatar playerId={lastMvp.playerId} name={map.get(lastMvp.playerId)?.name ?? '?'} />}
                <div>
                  <p className="text-sm font-bold text-led">MVP</p>
                  <p className="font-bold">{lastMvp ? (map.get(lastMvp.playerId)?.name ?? 'לשעבר') : '—'}</p>
                </div>
              </div>
            </div>
            <p className="mt-3 text-sm text-ball group-hover:underline">לסיכום המלא ←</p>
          </Link>
        )}

        <section className="card p-5">
          <h2 className="mb-3 text-xl font-bold">קלעים מובילים (ממוצע)</h2>
          {leaders.length === 0 ? (
            <p className="text-muted">יופיע אחרי שני משחקים לשחקן.</p>
          ) : (
            <ol className="grid gap-2">
              {leaders.map((t, i) => (
                <li key={t.playerId}>
                  <Link to={`/players/${t.playerId}`} className="flex items-center gap-3 rounded-xl p-1 hover:bg-panel-2">
                    <span className={`w-5 text-center font-black ${i === 0 ? 'text-ball' : 'text-muted'}`}>{i + 1}</span>
                    <Avatar playerId={t.playerId} name={map.get(t.playerId)?.name ?? '?'} size="sm" />
                    <span className="flex-1 font-medium">{map.get(t.playerId)?.name ?? 'לשעבר'}</span>
                    <span className="font-black tabular-nums">{oneDecimal(t.line.pts / t.games)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  )
}

/** From an empty app to a first game in three taps; gone once a game has finished. */
function FirstSteps({ players, sessionId }: { players: number; sessionId: string | undefined }) {
  const steps = [
    { label: 'מוסיפים שחקנים', hint: players ? `${players} במאגר` : 'שם, עמדה ורמה. תמונה לא חובה.', done: players >= 2, to: '/players' },
    { label: 'פותחים מפגש', hint: 'סוג משחק, מקום, ומי הגיע.', done: !!sessionId, to: '/nights/new' },
    { label: 'מחלקים קבוצות ומשחקים', hint: 'שאפל הוגן, ואז רושמים סלים.', done: false, to: sessionId ? `/nights/${sessionId}` : '/nights/new' },
  ]
  const next = steps.findIndex((s) => !s.done)
  return (
    <section className="card mb-6 p-5" aria-labelledby="first-steps">
      <h2 id="first-steps" className="mb-3 text-xl font-bold">
        שלושה צעדים למשחק הראשון
      </h2>
      <ol className="grid gap-2 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.label}>
            <Link
              to={s.to}
              className={`flex h-full items-center gap-3 rounded-xl border p-3 transition hover:border-ball ${i === next ? 'border-ball bg-ball/10' : 'border-line'}`}
            >
              <span className={`grid size-9 shrink-0 place-items-center rounded-full font-black ${s.done ? 'bg-good text-bg' : 'bg-panel-2 text-ball'}`}>
                {s.done ? '✓' : i + 1}
              </span>
              <span>
                <b className="block">
                  {s.label}
                  {s.done && <span className="sr-only"> (בוצע)</span>}
                </b>
                <span className="text-sm text-muted">{s.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">
        רוצים קודם לראות איך זה נראה?{' '}
        <Link to="/admin" className="font-semibold text-ball underline underline-offset-2">
          טעינת נתוני דוגמה
        </Link>
      </p>
    </section>
  )
}
