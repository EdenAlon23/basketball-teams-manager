import { useMemo, useState } from 'react'
import { MapLinks } from '../components/MapLinks'
import { Link, useNavigate, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { ConfirmButton } from '../components/ConfirmButton'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { NightDetailsEditor } from '../components/NightDetailsEditor'
import { Empty } from '../components/PageHeader'
import { RsvpCard } from '../components/RsvpCard'
import { TeamDot, TeamName } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { createRng } from '../domain/rng'
import { suggestNextMatchup } from '../domain/rotation'
import { PLAYERS_PER_SIDE } from '../domain/rules'
import { shuffleTeams, skillSpread, suggestTeamCount } from '../domain/shuffle'
import { boxScore, standings } from '../domain/stats'
import { MAX_TEAM_PLAYERS, TEAM_COLORS, type Id, type ShuffleMode, type Team } from '../models'
import { usePlayerMap } from '../store/selectors'
import * as api from '../services/api'
import { useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { dateLabel } from '../utils/format'
import { FORMAT_LABEL, SCORING_LABEL, SHUFFLE_LABEL, TEAM_BORDER, TEAM_NAME_BY_COLOR } from '../utils/labels'

export function NightPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const night = useData((s) => s.nights.find((n) => n.id === id))
  const allTeams = useData((s) => s.teams)
  const allGames = useData((s) => s.games)
  const players = useData((s) => s.players)
  const { setNightTeams, updateNight, upsertTeam, createGame, removeNight } = useData()
  const toast = useToast((s) => s.show)
  const map = usePlayerMap()

  const teams = useMemo(() => (night ? night.teamIds.map((tid) => allTeams.find((t) => t.id === tid)).filter((t): t is Team => !!t) : []), [night, allTeams])
  const games = useMemo(() => allGames.filter((g) => g.nightId === id).sort((a, b) => a.createdAt - b.createdAt), [allGames, id])

  const perSide = night ? PLAYERS_PER_SIDE[night.format] : 5
  const attendees = night?.attendeeIds ?? []
  const [mode, setMode] = useState<ShuffleMode>(night?.shuffleMode ?? 'balanced')
  const [teamCount, setTeamCount] = useState(() => suggestTeamCount(attendees.length, perSide))
  const [fixedSize, setFixedSize] = useState(true)
  const [shuffleKey, setShuffleKey] = useState(0)
  const [rolling, setRolling] = useState(false)
  const [attendeesOpen, setAttendeesOpen] = useState(false)
  const [savedOpen, setSavedOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const teamId = useAccount((s) => (s.status === 'signedIn' ? s.activeTeamId : null))

  const suggestion = useMemo(
    () =>
      suggestNextMatchup(
        teams.map((t) => t.id),
        games,
      ),
    [teams, games],
  )
  const [home, setHome] = useState<Id | ''>('')
  const [away, setAway] = useState<Id | ''>('')
  const table = useMemo(() => standings(games), [games])

  if (!night) return <Empty title="המפגש לא נמצא" />

  const inTeams = new Set(teams.flatMap((t) => t.playerIds))
  const bench = attendees.filter((pid) => !inTeams.has(pid))
  const hasGames = games.length > 0
  const liveGame = games.find((g) => g.status !== 'final')

  const doShuffle = () => {
    const pool = attendees
      .map((pid) => map.get(pid))
      .filter((p) => p !== undefined)
      .map((p) => ({ id: p.id, skill: p.skill, position: p.position }))
    if (pool.length < 2) {
      toast('צריך לפחות 2 שחקנים')
      return
    }
    const count = Math.min(Math.max(2, teamCount), pool.length)
    if (!fixedSize && pool.length > count * MAX_TEAM_PLAYERS) {
      toast(`עד ${MAX_TEAM_PLAYERS} שחקנים בקבוצה: צריך לפחות ${Math.ceil(pool.length / MAX_TEAM_PLAYERS)} קבוצות`)
      return
    }
    const size = fixedSize ? Math.min(perSide, Math.floor(pool.length / count)) : null
    const result = shuffleTeams(pool, { mode, teamCount: count, teamSize: size }, createRng(Date.now()))
    setRolling(true)
    window.setTimeout(() => {
      setNightTeams(
        night.id,
        result.teams.map((ids, i) => {
          const color = TEAM_COLORS[i % TEAM_COLORS.length] ?? 'orange'
          return { name: TEAM_NAME_BY_COLOR[color], color, playerIds: ids }
        }),
      )
      updateNight(night.id, { shuffleMode: mode })
      setShuffleKey((k) => k + 1)
      setRolling(false)
    }, 650)
  }

  const movePlayer = (pid: Id, toTeamId: Id | 'bench') => {
    const target = teams.find((t) => t.id === toTeamId)
    if (target && !target.playerIds.includes(pid) && target.playerIds.length >= MAX_TEAM_PLAYERS) {
      toast(`בקבוצה אחת יש מקום ל-${MAX_TEAM_PLAYERS} שחקנים`)
      return
    }
    for (const t of teams) {
      const has = t.playerIds.includes(pid)
      if (t.id === toTeamId && !has) upsertTeam({ ...t, playerIds: [...t.playerIds, pid] })
      else if (t.id !== toTeamId && has) upsertTeam({ ...t, playerIds: t.playerIds.filter((x) => x !== pid) })
    }
  }

  const startGame = (h: Id, a: Id) => {
    const gid = createGame({ nightId: night.id, homeTeamId: h, awayTeamId: a })
    if (gid) navigate(`/game/${gid}`)
  }

  const spread =
    teams.length >= 2
      ? skillSpread(
          teams.map((t) => t.playerIds),
          (pid) => map.get(pid)?.skill ?? 0,
        )
      : null
  const suggested = suggestion ? [teams.find((t) => t.id === suggestion[0]), teams.find((t) => t.id === suggestion[1])] : []

  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-brand border border-line">
        <div className="hardwood absolute inset-0 opacity-25" />
        <div className="relative flex flex-wrap items-end justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-semibold text-wood">
              {dateLabel(night.date)} {night.location && `· ${night.location}`}
            </p>
            <h1 className="text-3xl font-black md:text-4xl">{night.title}</h1>
            <p className="mt-1 text-muted">
              {FORMAT_LABEL[night.format]} ·{' '}
              {night.gameMinutes ? `${(night.periods ?? 1) > 1 ? `${night.periods} × ` : ''}${night.gameMinutes} דק'` : 'בלי שעון'}
              {night.shotClockSec !== undefined && ` · ${night.shotClockSec ? `שעון זריקה ${night.shotClockSec}` : 'בלי שעון זריקה'}`}
              {night.targetScore ? ` · עד ${night.targetScore}` : ''} · {SCORING_LABEL[night.scoring]}
            </p>
            <MapLinks location={night.location} className="mt-3" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => setDetailsOpen(true)}>
              פרטי המפגש
            </button>
            <Link to={`/nights/${night.id}/summary`} className="btn btn-primary">
              <Icon name="trophy" size={18} /> סיכום המפגש
            </Link>
            {night.status === 'open' ? (
              <button type="button" className="btn" onClick={() => updateNight(night.id, { status: 'closed' })}>
                <Icon name="flag" size={18} /> סגירת מפגש
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => updateNight(night.id, { status: 'open' })}>
                פתיחה מחדש
              </button>
            )}
          </div>
        </div>
      </section>

      {liveGame && (
        <Link
          to={`/game/${liveGame.id}`}
          className="mb-6 flex items-center justify-between gap-3 rounded-brand border border-ball bg-ball/15 px-5 py-4 font-bold"
        >
          <span className="flex items-center gap-2">
            <span className="size-2.5 animate-pulse rounded-full bg-bad" /> משחק פתוח: {liveGame.home.name} נגד {liveGame.away.name}
          </span>
          <span className="led text-xl">
            {boxScore(liveGame).score.home}-{boxScore(liveGame).score.away}
          </span>
        </Link>
      )}

      <RsvpCard night={night} />

      {/* Shuffle */}
      <section className="card mb-6 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">
            חלוקת קבוצות <span className="text-sm font-normal text-muted">· {attendees.length} שחקנים הגיעו</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => setAttendeesOpen(true)}>
              מי הגיע
            </button>
            <button type="button" className="btn" onClick={() => setSavedOpen(true)}>
              קבוצה קבועה
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
          <fieldset>
            <legend className="label">שיטה</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(SHUFFLE_LABEL) as ShuffleMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className="rounded-xl border border-line p-2 text-start transition aria-pressed:border-ball aria-pressed:bg-ball/15"
                >
                  <b className="block">{SHUFFLE_LABEL[m].title}</b>
                  <span className="text-xs text-muted">{SHUFFLE_LABEL[m].hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <span className="label" id="tc-label">
              מספר קבוצות
            </span>
            <div className="flex items-center gap-2" role="group" aria-labelledby="tc-label">
              <button type="button" className="btn size-11 p-0 text-xl" onClick={() => setTeamCount((c) => Math.max(2, c - 1))} aria-label="פחות קבוצות">
                −
              </button>
              <span className="w-10 text-center text-3xl font-black tabular-nums">{teamCount}</span>
              <button type="button" className="btn size-11 p-0 text-xl" onClick={() => setTeamCount((c) => Math.min(8, c + 1))} aria-label="יותר קבוצות">
                +
              </button>
            </div>
          </div>
          <fieldset>
            <legend className="label">גודל קבוצה</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" aria-pressed={fixedSize} onClick={() => setFixedSize(true)}>
                {perSide} בקבוצה + ספסל
              </button>
              <button type="button" className="chip" aria-pressed={!fixedSize} onClick={() => setFixedSize(false)}>
                כולם משחקים
              </button>
            </div>
          </fieldset>
        </div>

        <button type="button" onClick={doShuffle} disabled={rolling} className="btn btn-primary mt-5 w-full text-lg">
          <Icon name="shuffle" className={rolling ? 'animate-spin' : ''} /> {teams.length ? 'שאפל מחדש' : 'שאפל!'}
        </button>
        {hasGames && teams.length > 0 && <p className="mt-2 text-sm text-muted">קבוצות ששיחקו כבר נשמרות להיסטוריה; שאפל מחדש מוסיף קבוצות חדשות.</p>}
      </section>

      {teams.length > 0 && (
        <section className="mb-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold">הקבוצות</h2>
            {spread !== null && mode !== 'random' && <span className="text-sm text-muted">פער רמות בין הקבוצות: {spread}</span>}
          </div>
          <ul key={shuffleKey} className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-3 ${rolling ? 'opacity-40 blur-[2px]' : 'stagger'} transition`}>
            {teams.map((t) => (
              <li key={t.id} className={`card border-t-4 p-4 ${TEAM_BORDER[t.color]}`}>
                <div className="mb-3 flex items-center gap-2">
                  <TeamDot color={t.color} />
                  <input
                    aria-label="שם הקבוצה"
                    className="w-full bg-transparent text-lg font-bold focus:outline-none"
                    value={t.name}
                    maxLength={40}
                    onChange={(e) => upsertTeam({ ...t, name: e.target.value })}
                  />
                  <span className="text-xs whitespace-nowrap text-muted">רמה {t.playerIds.reduce((s, pid) => s + (map.get(pid)?.skill ?? 0), 0)}</span>
                </div>
                <ul className="grid gap-2">
                  {t.playerIds.map((pid) => (
                    <PlayerRow key={pid} pid={pid} teams={teams} currentTeamId={t.id} onMove={movePlayer} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {bench.length > 0 && (
            <div className="card mt-3 p-4">
              <h3 className="mb-2 font-bold text-muted">ספסל ({bench.length}) · נכנסים במשחק הבא</h3>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {bench.map((pid) => (
                  <PlayerRow key={pid} pid={pid} teams={teams} currentTeamId="bench" onMove={movePlayer} />
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Games */}
      {teams.length >= 2 && (
        <section className="card mb-6 p-5">
          <h2 className="mb-4 text-xl font-bold">משחק הבא</h2>
          {suggested[0] && suggested[1] && (
            <button
              type="button"
              disabled={!!liveGame}
              onClick={() => startGame(suggested[0]!.id, suggested[1]!.id)}
              className="mb-4 flex w-full flex-wrap items-center justify-center gap-3 rounded-xl border border-ball bg-ball/10 p-4 text-lg transition hover:bg-ball/20 disabled:opacity-40"
            >
              <TeamName name={suggested[0].name} color={suggested[0].color} />
              <span className="font-black text-ball">VS</span>
              <TeamName name={suggested[1].name} color={suggested[1].color} />
              <span className="w-full text-sm text-muted">
                {games.some((g) => g.status === 'final') ? 'המנצחת נשארת · מי שחיכה הכי הרבה עולה' : 'משחק פתיחה'}
              </span>
            </button>
          )}
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <div>
              <label className="label" htmlFor="g-home">
                קבוצה א'
              </label>
              <select id="g-home" className="input" value={home} onChange={(e) => setHome(e.target.value)}>
                <option value="">בחירה</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="g-away">
                קבוצה ב'
              </label>
              <select id="g-away" className="input" value={away} onChange={(e) => setAway(e.target.value)}>
                <option value="">בחירה</option>
                {teams
                  .filter((t) => t.id !== home)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!home || !away || home === away || !!liveGame}
              onClick={() => home && away && startGame(home, away)}
            >
              <Icon name="play" size={18} /> למשחק
            </button>
          </div>
        </section>
      )}

      {games.length > 0 && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          <section className="card p-5">
            <h2 className="mb-3 text-xl font-bold">טבלה</h2>
            <table className="w-full text-sm">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 text-start font-medium">קבוצה</th>
                  <th className="font-medium">מש'</th>
                  <th className="font-medium">נ</th>
                  <th className="font-medium">ה</th>
                  <th className="font-medium">הפרש</th>
                </tr>
              </thead>
              <tbody>
                {table.map((r, i) => {
                  const t = allTeams.find((x) => x.id === r.teamId)
                  return (
                    <tr key={r.teamId} className="border-t border-line text-center tabular-nums">
                      <td className="py-2 text-start">
                        {i === 0 && r.wins > 0 && <Icon name="trophy" size={14} className="me-1 inline text-led" />}
                        <TeamName name={t?.name ?? r.name} color={t?.color ?? 'orange'} />
                      </td>
                      <td>{r.played}</td>
                      <td className="font-bold text-good">{r.wins}</td>
                      <td className="text-bad">{r.losses}</td>
                      <td>
                        {r.pointsFor - r.pointsAgainst > 0 ? '+' : ''}
                        {r.pointsFor - r.pointsAgainst}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
          <section className="card p-5">
            <h2 className="mb-3 text-xl font-bold">משחקים ({games.length})</h2>
            <ul className="grid gap-2">
              {games.map((g, i) => {
                const s = boxScore(g).score
                return (
                  <li key={g.id}>
                    <Link to={`/game/${g.id}`} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 hover:border-ball">
                      <span className="w-6 text-sm text-muted">{i + 1}</span>
                      <span className={`flex-1 ${s.home > s.away ? 'font-bold' : ''}`}>
                        <TeamName name={g.home.name} color={g.home.color} />
                      </span>
                      <span className="led tabular-nums">
                        {s.home}-{s.away}
                      </span>
                      <span className={`flex-1 text-end ${s.away > s.home ? 'font-bold' : ''}`}>
                        <TeamName name={g.away.name} color={g.away.color} />
                      </span>
                      {g.status !== 'final' && <span className="text-xs font-bold text-bad">חי</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>
      )}

      <ConfirmButton
        label="מחיקת המפגש"
        title="למחוק את המפגש?"
        body="כל המשחקים והקבוצות של המפגש יימחקו. אי אפשר לבטל."
        confirmLabel="מחיקה"
        className="btn btn-ghost text-bad"
        onConfirm={() => {
          const remove = () => {
            removeNight(night.id)
            navigate('/nights')
          }
          if (!night.rsvpToken || !teamId) return remove()
          // A deleted session must not keep collecting answers through its link, and once it is gone nothing is
          // left to cancel the link from: so the link goes first, and the session stays if that fails.
          api
            .revokeRsvpLink(teamId, night.id)
            .then(remove, (e: unknown) =>
              toast(
                e instanceof api.ApiError && e.status === 403
                  ? 'למפגש יש קישור אישור הגעה פעיל: רק מנהל קבוצה יכול למחוק אותו.'
                  : 'לא הצלחתי לבטל את קישור אישור ההגעה, אז המפגש לא נמחק. נסו שוב כשיש חיבור.',
              ),
            )
        }}
      />

      {detailsOpen && <NightDetailsEditor night={night} open onClose={() => setDetailsOpen(false)} />}

      <Modal open={attendeesOpen} title="מי הגיע" onClose={() => setAttendeesOpen(false)}>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {players.map((p) => {
            const on = attendees.includes(p.id)
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => updateNight(night.id, { attendeeIds: on ? attendees.filter((x) => x !== p.id) : [...attendees, p.id] })}
                  className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 ${on ? 'border-ball bg-ball/15' : 'border-line opacity-60'}`}
                >
                  <Avatar playerId={p.id} name={p.name} />
                  <span className="text-sm">{p.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </Modal>

      <Modal open={savedOpen} title="הוספת קבוצה קבועה למפגש" onClose={() => setSavedOpen(false)}>
        {allTeams.filter((t) => t.saved).length === 0 ? (
          <p className="text-muted">
            אין קבוצות קבועות. יוצרים אותן ב
            <Link className="text-ball underline" to="/teams">
              עמוד הקבוצות
            </Link>
            .
          </p>
        ) : (
          <ul className="grid gap-2">
            {allTeams
              .filter((t) => t.saved)
              .map((t) => {
                const added = night.teamIds.includes(t.id)
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      disabled={added}
                      className="btn w-full justify-between"
                      onClick={() => {
                        updateNight(night.id, {
                          teamIds: [...night.teamIds, t.id],
                          attendeeIds: [...new Set([...attendees, ...t.playerIds])],
                        })
                        setSavedOpen(false)
                      }}
                    >
                      <TeamName name={t.name} color={t.color} />
                      <span className="text-sm text-muted">{added ? 'כבר במפגש' : `${t.playerIds.length} שחקנים`}</span>
                    </button>
                  </li>
                )
              })}
          </ul>
        )}
      </Modal>
    </>
  )
}

function PlayerRow({
  pid,
  teams,
  currentTeamId,
  onMove,
}: {
  pid: Id
  teams: Team[]
  currentTeamId: Id | 'bench'
  onMove: (pid: Id, to: Id | 'bench') => void
}) {
  const map = usePlayerMap()
  const p = map.get(pid)
  return (
    <li className="flex items-center gap-3">
      <Avatar playerId={pid} name={p?.name ?? '?'} size="sm" />
      <span className="flex-1 truncate font-medium">
        {p?.name ?? 'שחקן לשעבר'} <span className="text-xs text-muted">{p?.position}</span>
      </span>
      <select
        aria-label={`העברת ${p?.name ?? 'שחקן'}`}
        className="max-w-28 rounded-lg border border-line bg-bg px-1 py-1 text-xs text-muted"
        value={currentTeamId}
        onChange={(e) => onMove(pid, e.target.value)}
      >
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        <option value="bench">ספסל</option>
      </select>
    </li>
  )
}
