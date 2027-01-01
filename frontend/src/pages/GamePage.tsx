import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { LineupSetup } from '../components/LineupSetup'
import { RecorderGate } from '../components/RecorderGate'
import { ConfirmButton } from '../components/ConfirmButton'
import { Confetti } from '../components/Confetti'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { Empty } from '../components/PageHeader'
import { Stopwatch } from '../components/Stopwatch'
import { TeamDot } from '../components/TeamBadge'
import { useToast } from '../components/Toast'
import { useTicker, useWakeLock } from '../hooks/useTicker'
import { atPeriodBreak, currentPeriod, nextStop, periodName, periodsOf, shotClockOff } from '../domain/clock'
import { readShot, saveShot } from '../utils/shotClock'
import { needsLineup, playersPerSide } from '../domain/lineup'
import { pointsFor } from '../domain/rules'
import { isKnockoutGame } from '../domain/league'
import { boxScore, impactScore, winnerSide, type StatLine } from '../domain/stats'
import type { Game, Id, Side, StatKind } from '../models'
import { usePlayerMap } from '../store/selectors'
import { useData } from '../store/useData'
import * as leagues from '../store/leagueSync'
import { clock, minutes, scoreText, signed } from '../utils/format'
import { STAT_LABEL, TEAM_BG, TEAM_ON, TEAM_TEXT } from '../utils/labels'
import { sounds } from '../utils/sound'

type Tab = 'record' | 'box' | 'stopwatch'

const SCORE_KINDS: StatKind[] = ['made1', 'made2', 'made3']
const OTHER_KINDS: StatKind[] = ['miss2', 'miss3', 'reb', 'ast', 'stl', 'blk', 'tov', 'foul']

export function GamePage() {
  const { id = '' } = useParams()
  const game = useData((s) => s.games.find((g) => g.id === id))
  const leagueId = useData((s) => s.leagues.find((l) => l.fixtures.some((f) => f.gameId === id))?.id)
  if (!game && leagueId) return <LeagueGameLoader key={id} gameId={id} />
  if (!game)
    return (
      <div className="mx-auto max-w-xl px-4 pt-6">
        <Empty title="המשחק לא נמצא" page>
          <p className="text-muted">ייתכן שהוא נמחק, או ששייך לקבוצה אחרת.</p>
          <Link to="/nights" className="btn btn-primary">
            לכל המפגשים
          </Link>
        </Empty>
      </div>
    )
  const backTo = game.nightId ? `/nights/${game.nightId}` : leagueId ? `/leagues/${leagueId}` : '/'
  return (
    <RecorderGate game={game} backTo={backTo}>
      {needsLineup(game) ? <LineupSetup game={game} backTo={backTo} /> : <LiveGame key={game.id} game={game} />}
    </RecorderGate>
  )
}

/** A league game this phone has not read yet: it is read now, so opening it does not wait for the next refresh. */
function LeagueGameLoader({ gameId }: { gameId: Id }) {
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    void leagues.loadLeagueGame(gameId).then((ok) => {
      if (alive && !ok) setFailed(true)
    })
    return () => {
      alive = false
    }
  }, [gameId, attempt])
  return (
    <div className="mx-auto max-w-xl px-4 pt-6">
      {failed ? (
        <Empty title="לא הצלחנו לטעון את המשחק" page>
          <p className="text-muted">בדקו את החיבור לאינטרנט ונסו שוב.</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setFailed(false)
              setAttempt((n) => n + 1)
            }}
          >
            לנסות שוב
          </button>
        </Empty>
      ) : (
        <p className="text-muted text-center" role="status">
          טוענים את המשחק…
        </p>
      )}
    </div>
  )
}

const LATER_GAME_LOCK = 'משחק בשלב הבא כבר התחיל לפי התוצאה הזאת. מחקו או פתחו קודם את המשחק ההוא.'

function LiveGame({ game }: { game: Game }) {
  const navigate = useNavigate()
  const { tick, addEvent, undoEvent, finishGame, reopenGame, editLineup } = useData()
  const [subbing, setSubbing] = useState<{ side: Side; inId: Id | null } | null>(null)
  const settings = useData((s) => s.settings)
  const map = usePlayerMap()
  const toast = useToast((s) => s.show)

  const [running, setRunning] = useState(false)
  const [fraction, setFraction] = useState(0)
  // The game's own rules (copied from its session or league when it started); older games fall back to the device.
  const shotLen = game.shotClockSec ?? settings.shotClockSec
  const periods = periodsOf(game)
  const [shot, setShot] = useState(() => readShot(game.id, shotLen) ?? shotLen)
  // The shot clock before each recorded event, so undoing the event also undoes the reset it caused.
  const shotBefore = useRef<number[]>([])
  const [shotOut, setShotOut] = useState(false)
  const [breakAt, setBreakAt] = useState<number | null>(null)
  const [selected, setSelected] = useState<{ side: Side; playerId: Id | null } | null>(null)
  const [tab, setTab] = useState<Tab>('record')
  const [endPrompt, setEndPrompt] = useState<string | null>(null)
  const [celebrate, setCelebrate] = useState(false)
  const [bump, setBump] = useState<Side | null>(null)
  const buzzed = useRef(false)

  const box = useMemo(() => boxScore(game), [game])
  const final = game.status === 'final'
  const hasClock = game.durationSec > 0
  const elapsed = game.elapsedSec + fraction
  const remaining = Math.max(0, game.durationSec - elapsed)
  // With halves or quarters the board shows the time left in the current period, as on a real scoreboard.
  const periodLeft = Math.max(0, Math.min(remaining, nextStop(game, elapsed) - elapsed))
  const shotOff = shotLen > 0 && shotClockOff(periodLeft, shot, hasClock)

  useEffect(() => {
    if (shotLen > 0) saveShot(game.id, shot)
  }, [game.id, shot, shotLen])

  useWakeLock(running)

  // Whole seconds go to the store (minutes played per player); the fraction stays local for a smooth display.
  useTicker(running && !final, (d) => {
    if (shotLen > 0) setShot((s) => Math.max(0, s - d))
    setFraction((f) => {
      let acc = f + d
      // The clock never runs past the end of the period (or of the game).
      if (hasClock) acc = Math.min(acc, nextStop(game, game.elapsedSec) - game.elapsedSec)
      const whole = Math.floor(acc)
      if (whole >= 1) {
        tick(game.id, whole)
        return acc - whole
      }
      return acc
    })
  })

  // Shot clock expired: the game clock stops with it until someone resets the shot clock.
  useEffect(() => {
    if (shotLen <= 0 || shot > 0 || !running || shotOff) return
    setRunning(false)
    setShotOut(true)
    if (settings.sound) sounds.buzzer()
  }, [shot, running, shotLen, shotOff, settings.sound])

  // End of a half or quarter: stop, announce the break, and the next tap starts the next period.
  useEffect(() => {
    if (!hasClock || final || !running || !atPeriodBreak(game, elapsed) || breakAt === elapsed) return
    setRunning(false)
    setBreakAt(elapsed)
    if (shotLen > 0) setShot(shotLen)
    if (settings.sound) sounds.buzzer()
  }, [elapsed, running, hasClock, final, breakAt, game, shotLen, settings.sound])

  const resetShot = () => {
    setShot(shotLen)
    setShotOut(false)
  }

  useEffect(() => {
    if (!hasClock || final || buzzed.current) return
    if (remaining <= 0.001 && elapsed > 0) {
      buzzed.current = true
      setRunning(false)
      if (settings.sound) sounds.buzzer()
      setEndPrompt('נגמר הזמן!')
    }
  }, [remaining, elapsed, hasClock, final, settings.sound])

  const record = (side: Side, playerId: Id | null, kind: StatKind) => {
    if (final) return
    shotBefore.current = [...shotBefore.current.slice(-199), shot]
    addEvent(game.id, side, playerId, kind)
    const pts = pointsFor(kind, game.scoring)
    if (pts > 0) {
      if (settings.sound) sounds.score()
      setBump(side)
      window.setTimeout(() => setBump(null), 400)
      if (shotLen > 0) resetShot()
      const newScore = box.score[side] + pts
      if (game.targetScore && newScore >= game.targetScore) {
        setRunning(false)
        setEndPrompt(`${game[side].name} הגיעו ל-${game.targetScore}!`)
      }
    }
    if (kind === 'foul' && playerId) {
      const fouls = (box.players.get(playerId)?.fouls ?? 0) + 1
      if (settings.sound) sounds.whistle()
      if (fouls >= settings.foulLimit) toast(`${map.get(playerId)?.name ?? 'השחקן'} הגיע ל-${fouls} עבירות`)
    }
    if (shotLen > 0 && (kind === 'stl' || kind === 'reb' || kind === 'tov')) resetShot()
    setSelected(null)
  }

  const doUndo = () => {
    const e = undoEvent(game.id)
    const before = shotBefore.current.at(-1)
    if (e && before !== undefined) {
      shotBefore.current = shotBefore.current.slice(0, -1)
      setShot(before)
      setShotOut(before <= 0)
    }
    if (e) toast(`בוטל: ${STAT_LABEL[e.kind]}${e.playerId ? ` · ${map.get(e.playerId)?.name ?? ''}` : ''}`)
  }

  // A knockout game needs a winner: level at the end, it goes on until the next basket.
  const knockout = useData((s) => isKnockoutGame(s.leagues, game.id))
  const mustPlayOn = knockout && box.score.home === box.score.away

  const doFinish = () => {
    if (!finishGame(game.id)) {
      toast('בנוקאאוט אין תיקו: ממשיכים עד הסל הבא')
      return
    }
    setRunning(false)
    setEndPrompt(null)
    setCelebrate(true)
  }

  const lastEvent = game.events.at(-1)
  const winner = winnerSide(game)
  const gameMvp = useMemo(() => {
    let best: { id: Id; score: number; line: StatLine } | null = null
    for (const [pid, line] of box.players) {
      const side = game.home.playerIds.includes(pid) ? 'home' : 'away'
      const s = impactScore({ line, wins: winner === side ? 1 : 0 })
      if (!best || s > best.score) best = { id: pid, score: s, line }
    }
    return best
  }, [box, game, winner])

  // A league game returns to its league, the same way a night game returns to its night.
  const leagueId = useData((s) => s.leagues.find((l) => l.fixtures.some((f) => f.gameId === game.id))?.id)
  const backTo = game.nightId ? `/nights/${game.nightId}` : leagueId ? `/leagues/${leagueId}` : '/'

  return (
    <div className={`court-glow min-h-dvh ${selected ? 'pb-64' : 'pb-8'}`}>
      <h1 className="sr-only">
        {game.home.name} נגד {game.away.name}
      </h1>
      {celebrate && <Confetti />}
      {/* top bar */}
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 pt-3">
        <Link to={backTo} className="btn btn-ghost px-3">
          → חזרה
        </Link>
        <span className="text-sm text-muted">{game.targetScore ? `עד ${game.targetScore}` : ''}</span>
        {final ? (
          <button
            type="button"
            className="btn btn-ghost px-3 text-sm"
            onClick={() => {
              if (!reopenGame(game.id)) toast(LATER_GAME_LOCK)
            }}
          >
            פתיחה לעריכה
          </button>
        ) : (
          <button type="button" className="btn px-3" onClick={() => setEndPrompt('לסיים את המשחק?')}>
            <Icon name="flag" size={18} /> סיום
          </button>
        )}
      </div>

      {/* scoreboard */}
      <section className="mx-auto mt-3 max-w-5xl px-3" aria-label="לוח תוצאות">
        <div className="rounded-brand border-2 border-line bg-black/60 p-3 shadow-[inset_0_0_40px_rgb(0_0_0/0.8)] md:p-5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            {(['home', 'away'] as const).map((side, i) => (
              <div key={side} className={`flex flex-col items-center gap-1 ${i === 1 ? 'order-3' : ''}`}>
                <span className={`flex max-w-full items-center gap-2 truncate text-sm font-bold md:text-lg ${TEAM_TEXT[game[side].color]}`}>
                  <TeamDot color={game[side].color} /> {game[side].name}
                </span>
                <span key={bump === side ? `b${box.score[side]}` : box.score[side]} className="led score-bump text-6xl leading-none md:text-8xl">
                  {box.score[side]}
                </span>
                <span className="text-xs text-muted">עבירות קבוצה {box.teamFouls[side]}</span>
                {final && winner === side && <span className="text-sm font-black text-led">מנצחת</span>}
              </div>
            ))}
            <div className="order-2 flex flex-col items-center gap-1 px-1">
              <span className={`led text-3xl md:text-5xl ${hasClock && periodLeft < 60 && !final ? 'text-bad' : ''}`}>
                {final ? 'סופי' : hasClock ? clock(periodLeft, true) : clock(elapsed)}
              </span>
              {periods > 1 && hasClock && (
                <span className="text-xs font-bold text-muted" aria-live="polite">
                  {periodName(periods, currentPeriod(game, elapsed))}
                </span>
              )}
              {shotLen > 0 && !final && (
                <button
                  type="button"
                  onClick={resetShot}
                  className={`rounded-md border border-line px-2 text-xl font-bold tabular-nums ${shotOff ? 'text-muted opacity-60' : shot <= 5 ? 'text-bad' : 'text-led'}`}
                  aria-label={shotOff ? 'שעון זריקה כבוי עד סוף התקופה' : `שעון זריקה ${Math.ceil(shot)}, לחיצה לאיפוס`}
                >
                  {shotOff ? '--' : Math.ceil(shot)}
                </button>
              )}
            </div>
          </div>

          {shotOut && !final && (
            <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-brand border-2 border-bad bg-bad/15 px-4 py-3">
              <span className="text-lg font-black">נגמר זמן הזריקה!</span>
              <button type="button" className="btn btn-primary" onClick={resetShot}>
                איפוס שעון הזריקה
              </button>
            </div>
          )}
          {!final && !running && hasClock && atPeriodBreak(game, elapsed) && (
            <p role="status" className="mt-3 rounded-brand border border-led bg-led/10 px-4 py-3 text-center font-black">
              סוף {periodName(periods, currentPeriod(game, elapsed) - 1)} · הפסקה
            </p>
          )}
          {!final && (
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                className={`btn min-w-36 text-lg ${running ? '' : 'btn-primary'}`}
                onClick={() => setRunning((r) => !r)}
                disabled={(hasClock && remaining <= 0) || shotOut}
              >
                <Icon name={running ? 'pause' : 'play'} />{' '}
                {running
                  ? 'עצירה'
                  : hasClock && atPeriodBreak(game, elapsed)
                    ? `פתיחת ${periodName(periods, currentPeriod(game, elapsed))}`
                    : game.elapsedSec > 0
                      ? 'המשך'
                      : 'שריקת פתיחה'}
              </button>
              <button type="button" className="btn" onClick={doUndo} disabled={!lastEvent} aria-label="ביטול פעולה אחרונה">
                <Icon name="undo" />
              </button>
            </div>
          )}
          {lastEvent && !final && (
            <p className="mt-2 text-center text-xs text-muted">
              אחרון: {STAT_LABEL[lastEvent.kind]}
              {lastEvent.playerId ? ` · ${map.get(lastEvent.playerId)?.name ?? ''}` : ` · ${game[lastEvent.side].name}`}
            </p>
          )}
        </div>
      </section>

      {/* tabs */}
      <div className="mx-auto mt-3 max-w-5xl px-3 md:mt-4">
        <div role="tablist" className="mb-3 md:mb-4 grid grid-cols-3 gap-1 rounded-full border border-line bg-panel p-1">
          {(
            [
              ['record', final ? 'סיכום' : 'רישום'],
              ['box', 'בוקס סקור'],
              ['stopwatch', 'שעון עצר'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`min-h-11 rounded-full font-semibold transition ${tab === t ? 'bg-ball text-ball-ink' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'record' && !final && game.events.length === 0 && game.elapsedSec === 0 && (
          <p className="mb-3 text-center text-sm text-muted">
            ההרכבים מוכנים.{' '}
            <button type="button" className="font-semibold text-ball underline-offset-4 hover:underline" onClick={() => editLineup(game.id)}>
              שינוי הרכבים
            </button>
          </p>
        )}
        {tab === 'record' && !final && (
          // Both teams side by side on a phone too: the next basket is as likely to be the other team's, and nobody
          // should have to scroll for it mid-play.
          <div className="grid grid-cols-2 gap-2 md:gap-4">
            {(['home', 'away'] as const).map((side) => (
              <section key={side} className="card p-2 md:p-3">
                <div className="mb-2 flex items-center justify-between gap-1">
                  <h2 className={`truncate px-1 font-bold ${TEAM_TEXT[game[side].color]}`}>{game[side].name}</h2>
                  <button
                    type="button"
                    aria-pressed={selected?.side === side && selected.playerId === null}
                    onClick={() => setSelected({ side, playerId: null })}
                    aria-label={`נקודה לקבוצה: ${game[side].name}`}
                    className="chip min-h-11 shrink-0 px-2.5 text-xs md:px-3"
                  >
                    <span className="hidden md:inline">נקודה</span> לקבוצה
                  </button>
                </div>
                <ul className="grid gap-1.5 md:grid-cols-3 md:gap-2 lg:grid-cols-4">
                  {game[side].playerIds
                    .filter((pid) => game.onCourt.includes(pid))
                    .map((pid) => {
                      const line = box.players.get(pid)
                      const fouledOut = (line?.fouls ?? 0) >= settings.foulLimit
                      const isSel = selected?.playerId === pid
                      return (
                        <li key={pid}>
                          <button
                            type="button"
                            aria-pressed={isSel}
                            onClick={() => setSelected(isSel ? null : { side, playerId: pid })}
                            className={`relative flex min-h-12 w-full items-center gap-2 rounded-xl border px-2 py-1 text-start transition md:flex-col md:gap-1 md:p-2 md:text-center ${isSel ? `scale-[1.03] border-ball ${TEAM_BG[game[side].color]} ${TEAM_ON[game[side].color]}` : 'border-line bg-panel-2'}`}
                          >
                            <Avatar playerId={pid} name={map.get(pid)?.name ?? '?'} color={game[side].color} size="sm" />
                            <span className="grid min-w-0 flex-1 md:w-full">
                              <span className="truncate text-sm font-semibold">{map.get(pid)?.name ?? 'לשעבר'}</span>
                              <span className="text-xs whitespace-nowrap tabular-nums opacity-80">
                                {line?.pts ?? 0} נק' · {line?.fouls ?? 0} עב'
                              </span>
                            </span>
                            {fouledOut && <span className="absolute end-1 -top-2 rounded-full bg-bad px-1.5 text-[11px] font-bold text-ink">בחוץ</span>}
                          </button>
                        </li>
                      )
                    })}
                </ul>
                <Bench game={game} side={side} names={map} onSub={(inId) => setSubbing({ side, inId })} />
              </section>
            ))}
          </div>
        )}

        {tab === 'record' && final && (
          <section className="card p-5 text-center">
            <p className="text-muted">תוצאה סופית</p>
            <p className="text-3xl font-black">{winner ? `${game[winner].name} ניצחו` : 'תיקו'}</p>
            <p className="led mt-1 text-3xl whitespace-nowrap">
              {scoreText(Math.max(box.score.home, box.score.away), Math.min(box.score.home, box.score.away))}
            </p>
            {gameMvp && (
              <div className="mt-4 flex items-center justify-center gap-3">
                <Avatar playerId={gameMvp.id} name={map.get(gameMvp.id)?.name ?? '?'} size="lg" />
                <div className="text-start">
                  <p className="text-sm font-bold text-led">MVP של המשחק</p>
                  <p className="text-xl font-black">{map.get(gameMvp.id)?.name ?? 'שחקן לשעבר'}</p>
                  <p className="text-sm text-muted">
                    {gameMvp.line.pts} נק' · {gameMvp.line.reb} ריב' · {gameMvp.line.ast} אס'
                  </p>
                </div>
              </div>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Link to={backTo} className="btn btn-primary">
                {leagueId && !game.nightId ? 'לליגה' : 'למשחק הבא'}
              </Link>
              {game.nightId && (
                <Link to={`/nights/${game.nightId}/summary`} className="btn">
                  סיכום המפגש
                </Link>
              )}
              <ConfirmButton
                label="מחיקת המשחק"
                title="למחוק את המשחק?"
                body="התוצאה וכל הסטטיסטיקות של המשחק יימחקו לכל הקבוצה. אי אפשר לבטל."
                confirmLabel="מחיקה"
                className="btn btn-ghost text-bad"
                onConfirm={() => {
                  void leagues
                    .removeGame(game.id)
                    .then((removed) => {
                      if (!removed) {
                        toast(LATER_GAME_LOCK)
                        return
                      }
                      navigate(backTo)
                    })
                    .catch((e: unknown) => toast(e instanceof Error && e.message ? e.message : 'השמירה בשרת נכשלה. נסו שוב.'))
                }}
              />
            </div>
          </section>
        )}

        {tab === 'box' && <BoxScoreTable game={game} />}
        {tab === 'stopwatch' && (
          <section className="card p-6">
            <Stopwatch />
          </section>
        )}
      </div>

      {/* action sheet: appears once a player (or team) is picked */}
      {selected && !final && tab === 'record' && (
        <div className="fixed inset-x-0 bottom-0 z-50 animate-rise border-t border-line bg-panel/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md">
          <div className="mx-auto max-w-3xl">
            <p className="mb-2 text-center font-bold">
              {selected.playerId ? map.get(selected.playerId)?.name : game[selected.side].name}
              <button type="button" className="ms-3 text-sm text-muted underline" onClick={() => setSelected(null)}>
                ביטול
              </button>
            </p>
            <div className="mb-2 grid grid-cols-3 gap-2">
              {SCORE_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="btn btn-primary min-h-14 text-2xl font-black"
                  onClick={() => record(selected.side, selected.playerId, k)}
                >
                  {signed(pointsFor(k, game.scoring))}
                  <span className="text-xs font-medium">{k === 'made1' ? 'עונשין' : k === 'made3' ? 'מחוץ לקשת' : ''}</span>
                </button>
              ))}
            </div>
            {selected.playerId && (
              <div className="grid grid-cols-4 gap-2">
                {OTHER_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`btn min-h-12 px-1 text-sm ${k === 'foul' ? 'btn-danger' : ''}`}
                    onClick={() => record(selected.side, selected.playerId, k)}
                  >
                    {STAT_LABEL[k]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subbing && <SubDialog game={game} side={subbing.side} initialIn={subbing.inId} onClose={() => setSubbing(null)} />}

      <Modal
        open={endPrompt !== null}
        title={endPrompt ?? ''}
        onClose={() => setEndPrompt(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEndPrompt(null)}>
              ממשיכים לשחק
            </button>
            <button type="button" className="btn btn-primary" onClick={doFinish} disabled={mustPlayOn}>
              סיום משחק
            </button>
          </>
        }
      >
        {mustPlayOn && (
          <p role="status" className="mb-3 rounded-brand border border-led/40 bg-led/10 p-3 text-center text-sm font-semibold">
            תיקו במשחק נוקאאוט: ממשיכים לשחק, הסל הבא מכריע.
          </p>
        )}
        <p className="text-center text-4xl font-black">
          <span className="led">{box.score.home}</span> <span className="text-muted">-</span> <span className="led">{box.score.away}</span>
        </p>
        <p className="mt-2 text-center text-muted">
          {game.home.name} נגד {game.away.name}
        </p>
      </Modal>
    </div>
  )
}

function BoxScoreTable({ game }: { game: Game }) {
  const map = usePlayerMap()
  const box = boxScore(game)
  const final = game.status === 'final'
  return (
    <div className="grid gap-4">
      {(['home', 'away'] as const).map((side) => (
        <section key={side} className="card overflow-hidden">
          <h2 className={`flex items-center gap-2 px-4 pt-3 font-bold ${TEAM_TEXT[game[side].color]}`}>
            <TeamDot color={game[side].color} /> {game[side].name} · {box.score[side]}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm tabular-nums">
              <thead className="text-muted">
                <tr className="text-center">
                  <th className="px-3 py-2 text-start font-medium">שחקן</th>
                  <th className="font-medium">דק'</th>
                  <th className="font-medium">נק'</th>
                  <th className="font-medium">קליעה</th>
                  <th className="font-medium">3</th>
                  <th className="font-medium">ריב'</th>
                  <th className="font-medium">אס'</th>
                  <th className="font-medium">חט'</th>
                  <th className="font-medium">חס'</th>
                  <th className="font-medium">איב'</th>
                  <th className="font-medium">עב'</th>
                </tr>
              </thead>
              <tbody>
                {game[side].playerIds.map((pid) => {
                  const l = box.players.get(pid)
                  if (!l) return null
                  return (
                    <tr key={pid} className="border-t border-line text-center">
                      <td className="px-3 py-2 text-start font-medium whitespace-nowrap">
                        {map.get(pid)?.name ?? 'לשעבר'}
                        {!final && game.onCourt.includes(pid) && (
                          <span className="ms-1.5 inline-block size-1.5 rounded-full bg-good align-middle" aria-label="במגרש" />
                        )}
                      </td>
                      <td>{minutes(l.seconds)}</td>
                      <td className="font-black">{l.pts}</td>
                      <td>
                        {l.fgm}/{l.fga}
                      </td>
                      <td>
                        {l.tpm}/{l.tpa}
                      </td>
                      <td>{l.reb}</td>
                      <td>{l.ast}</td>
                      <td>{l.stl}</td>
                      <td>{l.blk}</td>
                      <td>{l.tov}</td>
                      <td>{l.fouls}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {!final && <p className="text-sm text-muted">דקות נספרות לשחקנים שבמגרש (נקודה ירוקה) בזמן שהשעון רץ. חילופים עושים במסך הרישום.</p>}
    </div>
  )
}

/** The players of a side who are not on court, with a substitution button. */
function Bench({ game, side, names, onSub }: { game: Game; side: Side; names: Map<Id, { name: string }>; onSub: (inId: Id | null) => void }) {
  const bench = game[side].playerIds.filter((pid) => !game.onCourt.includes(pid))
  const onCourt = game[side].playerIds.length - bench.length
  return (
    <div className="mt-2 border-t border-line pt-2 md:mt-3 md:pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">
          במגרש {onCourt}/{playersPerSide(game.format)} · ספסל {bench.length}
        </span>
        {bench.length > 0 && (
          <button type="button" className="chip min-h-10 text-xs" onClick={() => onSub(null)}>
            <Icon name="shuffle" size={14} /> חילוף
          </button>
        )}
      </div>
      {bench.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="ספסל">
          {bench.map((pid) => (
            <li key={pid}>
              <button type="button" className="chip min-h-10 text-xs opacity-80" onClick={() => onSub(pid)}>
                {names.get(pid)?.name ?? 'לשעבר'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Who comes on and who goes off. Going off is optional when the side has a free spot on court. */
function SubDialog({ game, side, initialIn, onClose }: { game: Game; side: Side; initialIn: Id | null; onClose: () => void }) {
  const substitute = useData((s) => s.substitute)
  const map = usePlayerMap()
  const toast = useToast((s) => s.show)
  const bench = game[side].playerIds.filter((pid) => !game.onCourt.includes(pid))
  const court = game[side].playerIds.filter((pid) => game.onCourt.includes(pid))
  const full = court.length >= playersPerSide(game.format)
  const [inId, setIn] = useState<Id | null>(initialIn)
  const [outId, setOut] = useState<Id | null>(null)
  const ready = inId !== null && (outId !== null || !full)
  const name = (pid: Id) => map.get(pid)?.name ?? 'לשעבר'
  const list = (ids: Id[], value: Id | null, set: (id: Id) => void, label: string) => (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {ids.map((pid) => (
          <button key={pid} type="button" className="chip min-h-11" aria-pressed={value === pid} onClick={() => set(pid)}>
            {name(pid)}
          </button>
        ))}
      </div>
    </fieldset>
  )
  return (
    <Modal
      open
      title={`חילוף · ${game[side].name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => {
              if (inId && substitute(game.id, inId, outId)) {
                toast(outId ? `${name(inId)} נכנס, ${name(outId)} יצא` : `${name(inId)} נכנס`)
                onClose()
              }
            }}
          >
            ביצוע החילוף
          </button>
        </>
      }
    >
      <div className="grid gap-5">
        {list(bench, inId, setIn, 'נכנס')}
        {court.length > 0 && list(court, outId, setOut, full ? 'יוצא' : 'יוצא (לא חובה, יש מקום פנוי)')}
      </div>
    </Modal>
  )
}
