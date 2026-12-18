import { useState } from 'react'
import { Link } from 'react-router'
import type { GameLogEntry } from '../domain/stats'
import { minutes, oneDecimal } from '../utils/format'
import { TeamName } from './TeamBadge'

const PAGE = 10
const RECENT = 5

type Entry = GameLogEntry & { teamName?: string }

/**
 * A player's games, newest first, with their full line in each: the last five averaged on top, then ten games at
 * a time with "more" to go back through the whole history. In the team's own app each game opens its box score.
 */
export function GameLog({ entries, linkToGame = false }: { entries: readonly Entry[]; linkToGame?: boolean }) {
  const [shown, setShown] = useState(PAGE)
  if (entries.length === 0) return <p className="card p-4 text-muted">עוד אין משחקים שהסתיימו.</p>

  const recent = entries.slice(0, RECENT)
  const avg = (pick: (e: Entry) => number) => oneDecimal(recent.reduce((sum, e) => sum + pick(e), 0) / recent.length)
  const left = entries.length - shown

  return (
    <div className="grid gap-3">
      <div className="card grid grid-cols-4 gap-2 border-ball/40 p-3 text-center">
        <p className="col-span-4 text-start text-sm text-muted">
          ממוצע ב{recent.length === 1 ? 'משחק האחרון' : `-${recent.length} המשחקים האחרונים`} ({recent.filter((e) => e.won).length}-
          {recent.filter((e) => e.won === false).length})
        </p>
        {(
          [
            ['נק׳', avg((e) => e.line.pts)],
            ['ריב׳', avg((e) => e.line.reb)],
            ['אס׳', avg((e) => e.line.ast)],
            ['חט׳+חס׳', avg((e) => e.line.stl + e.line.blk)],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <p className="text-xl font-black tabular-nums">{v}</p>
            <p className="text-xs text-muted">{k}</p>
          </div>
        ))}
      </div>

      <ol className="grid gap-2">
        {entries.slice(0, shown).map((e) => {
          const opp = e.side === 'home' ? e.game.away : e.game.home
          const body = (
            <>
              <div className="flex items-center gap-3">
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-black ${e.won ? 'bg-good/20 text-good' : e.won === false ? 'bg-bad/20 text-bad' : 'bg-panel-2 text-muted'}`}
                  aria-label={e.won ? 'ניצחון' : e.won === false ? 'הפסד' : 'תיקו'}
                >
                  {e.won ? 'נ' : e.won === false ? 'ה' : 'ת'}
                </span>
                <span className="shrink-0 font-black tabular-nums" dir="ltr">
                  {e.scored}-{e.allowed}
                </span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">
                    נגד <TeamName name={opp.name} color={opp.color} />
                  </span>
                  <span className="truncate text-xs text-muted">
                    {e.teamName && `${e.teamName} · `}
                    {new Date(e.at).toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: '2-digit' })}
                  </span>
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-4 gap-x-2 gap-y-1 text-center text-sm tabular-nums sm:grid-cols-8">
                <Stat k="נק׳" v={e.line.pts} strong />
                <Stat k="ריב׳" v={e.line.reb} />
                <Stat k="אס׳" v={e.line.ast} />
                <Stat k="חט׳" v={e.line.stl} />
                <Stat k="חס׳" v={e.line.blk} />
                <Stat k="מהשדה" v={`${e.line.fgm}/${e.line.fga}`} />
                <Stat k="שלשות" v={`${e.line.tpm}/${e.line.tpa}`} />
                <Stat k="דקות" v={e.line.seconds ? minutes(e.line.seconds) : '—'} />
              </dl>
            </>
          )
          return (
            <li key={e.game.id}>
              {linkToGame ? (
                <Link to={`/game/${e.game.id}`} className="card block px-4 py-3 transition hover:border-ball">
                  {body}
                </Link>
              ) : (
                <div className="card px-4 py-3">{body}</div>
              )}
            </li>
          )
        })}
      </ol>

      {left > 0 && (
        <button type="button" className="btn justify-self-center" onClick={() => setShown((n) => n + PAGE)}>
          עוד משחקים ({left} נוספים)
        </button>
      )}
    </div>
  )
}

function Stat({ k, v, strong = false }: { k: string; v: string | number; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-panel-2 px-1 py-1">
      <dt className="text-[11px] text-muted">{k}</dt>
      <dd className={strong ? 'font-black text-ball' : 'font-semibold'}>{v}</dd>
    </div>
  )
}
