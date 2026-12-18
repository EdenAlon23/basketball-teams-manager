import type { AppData, Game, GameEvent, Night, Player, Position, Side, StatKind, Team, TeamColor } from '../models'
import { createRng, type Rng } from '../domain/rng'
import { shuffleTeams } from '../domain/shuffle'
import { DEFAULT_SETTINGS } from '../store/useData'
import { newId } from '../utils/id'

// Sample data so a first-time visitor sees a living app (stats, MVP, similar players) before entering their own.
// The admin page labels it as sample data and can wipe it in one tap.

const NAMES: [string, string, Position, number][] = [
  ['עידן', 'הכריש', 'PG', 8],
  ['נועם', 'נוני', 'SG', 7],
  ['איתי', 'הספר', 'SF', 6],
  ['יונתן', 'יוני', 'PF', 7],
  ['עומר', 'המגדל', 'C', 8],
  ['רועי', 'רוקט', 'PG', 6],
  ['דניאל', 'דני', 'SG', 5],
  ['אור', 'סנייפר', 'SF', 7],
  ['תומר', 'טום', 'PF', 5],
  ['גיל', 'הקיר', 'C', 6],
  ['אלון', 'אלוני', 'SG', 4],
  ['מתן', 'מתנה', 'SF', 5],
  ['שחר', 'שחרור', 'PG', 6],
  ['ליאור', 'ליו', 'PF', 4],
  ['אביב', 'ביבי', 'C', 5],
]

/** A few demo players get a line and scouting traits, so the feature is visible right away. */
const PROFILES: Record<string, Pick<Player, 'bio' | 'traits' | 'hand' | 'strengths'>> = {
  עידן: {
    bio: 'רואה את המגרש שתי מסירות קדימה',
    traits: ['אסור לכדרר נגדו', 'אל תעזרו עליו, הוא מוסר'],
    hand: 'left',
    strengths: ['passing', 'handles', 'courtVision', 'pickAndRoll'],
  },
  אור: {
    bio: 'אם הוא פנוי בפינה, זה כבר בפנים',
    traits: ['אל תתנו לו לזרוק', 'זורק מהר מהפינה'],
    hand: 'right',
    strengths: ['three', 'catchShoot', 'freeThrows'],
  },
  עומר: { bio: 'שום דבר לא עובר בצבע', traits: ['בוקס אאוט חובה'], hand: 'right', strengths: ['blocks', 'rebound', 'post', 'defense'] },
  רועי: { traits: ['רץ ראשון למתפרצת'], hand: 'both', strengths: ['speed', 'transition', 'drive'] },
}

const COLORS: TeamColor[] = ['orange', 'blue', 'red', 'green']
const TEAM_NAMES = ['הכתומים', 'הכחולים', 'האדומים', 'הירוקים']

function pick<T>(items: readonly T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)] as T
}

/** Simulates one game event by event: stronger players shoot and score more often. */
function simulate(game: Game, skillOf: (id: string) => number, positionOf: (id: string) => Position, rng: Rng): void {
  const events: GameEvent[] = []
  const possessions = 58 + Math.floor(rng() * 12)
  for (let i = 0; i < possessions; i++) {
    const side: Side = i % 2 === 0 ? 'home' : 'away'
    const team = game[side].playerIds
    const opp = game[side === 'home' ? 'away' : 'home'].playerIds
    const at = Math.round((i / possessions) * game.durationSec)
    const weighted = team.flatMap((id) => Array<string>(skillOf(id)).fill(id))
    const shooter = pick(weighted, rng)
    const add = (playerId: string, kind: StatKind, s = side): void => {
      events.push({
        id: newId(),
        side: s,
        playerId,
        kind,
        atSec: at,
        createdAt: 0,
      })
    }
    if (rng() < 0.12) {
      add(shooter, 'tov')
      if (rng() < 0.6) add(pick(opp, rng), 'stl', side === 'home' ? 'away' : 'home')
      continue
    }
    const three = positionOf(shooter) !== 'C' && rng() < 0.35
    const makeChance = 0.32 + skillOf(shooter) * 0.03 - (three ? 0.08 : 0)
    if (rng() < makeChance) {
      add(shooter, three ? 'made3' : 'made2')
      const others = team.filter((x) => x !== shooter)
      if (others.length && rng() < 0.55) add(pick(others, rng), 'ast')
    } else {
      add(shooter, three ? 'miss3' : 'miss2')
      if (rng() < 0.08) add(pick(opp, rng), 'blk', side === 'home' ? 'away' : 'home')
      const bigs = [...team, ...opp].filter((x) => positionOf(x) === 'C' || positionOf(x) === 'PF')
      const rebounder = pick(bigs.length && rng() < 0.6 ? bigs : [...team, ...opp], rng)
      add(rebounder, 'reb', team.includes(rebounder) ? side : side === 'home' ? 'away' : 'home')
    }
    if (rng() < 0.1) add(pick(opp, rng), 'foul', side === 'home' ? 'away' : 'home')
  }
  game.events = events
  game.elapsedSec = game.durationSec
  for (const id of [...game.home.playerIds, ...game.away.playerIds]) game.secondsPlayed[id] = game.durationSec
}

export function buildDemoData(): AppData {
  const rng = createRng(2026)
  const now = Date.now()
  const players: Player[] = NAMES.map(([name, nickname, position, skill], i) => ({
    id: newId(),
    name,
    nickname,
    position,
    skill,
    jerseyNumber: [0, 3, 7, 8, 11, 13, 23, 24, 30, 33, 34, 1, 9, 14, 21][i] ?? null,
    heightCm: position === 'C' ? 195 : position === 'PF' ? 190 : 180,
    ...PROFILES[name],
    createdAt: now - 30 * 86400000,
  }))
  const skillOf = (id: string): number => players.find((p) => p.id === id)?.skill ?? 5
  const positionOf = (id: string): Position => players.find((p) => p.id === id)?.position ?? 'SF'

  const teams: Team[] = []
  const nights: Night[] = []
  const games: Game[] = []

  for (let week = 2; week >= 1; week--) {
    const d = new Date(now - week * 7 * 86400000)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const attendees = players.slice(0, week === 2 ? 15 : 12)
    const split = shuffleTeams(attendees, { mode: 'balanced', teamCount: 3, teamSize: null }, rng)
    const nightTeams: Team[] = split.teams.map((ids, i) => ({
      id: newId(),
      name: TEAM_NAMES[i] ?? `קבוצה ${i + 1}`,
      color: COLORS[i] ?? 'orange',
      playerIds: ids,
      saved: false,
      createdAt: d.getTime(),
    }))
    teams.push(...nightTeams)
    const night: Night = {
      id: newId(),
      title: week === 2 ? 'מפגש חמישי באולם' : 'מפגש שלישי באולם',
      date,
      location: 'אולם השכונה',
      format: '5v5',
      scoring: 'classic',
      gameMinutes: 10,
      targetScore: null,
      shuffleMode: 'balanced',
      attendeeIds: attendees.map((p) => p.id),
      teamIds: nightTeams.map((t) => t.id),
      gameIds: [],
      status: 'closed',
      createdAt: d.getTime(),
    }
    const pairs: [number, number][] = [
      [0, 1],
      [2, 0],
      [1, 2],
      [0, 1],
      [2, 1],
      [0, 2],
    ]
    for (const [h, a] of pairs) {
      const ht = nightTeams[h] as Team
      const at = nightTeams[a] as Team
      const game: Game = {
        id: newId(),
        nightId: night.id,
        format: '5v5',
        scoring: 'classic',
        home: {
          teamId: ht.id,
          name: ht.name,
          color: ht.color,
          playerIds: ht.playerIds,
        },
        away: {
          teamId: at.id,
          name: at.name,
          color: at.color,
          playerIds: at.playerIds,
        },
        durationSec: 600,
        targetScore: null,
        elapsedSec: 0,
        secondsPlayed: {},
        onCourt: [],
        events: [],
        status: 'final',
        startedAt: d.getTime(),
        endedAt: d.getTime() + 600000,
        createdAt: d.getTime(),
      }
      simulate(game, skillOf, positionOf, rng)
      games.push(game)
      night.gameIds.push(game.id)
    }
    nights.push(night)
  }

  teams.push({
    id: newId(),
    name: 'הקבוצה הקבועה',
    color: 'purple',
    playerIds: players.slice(0, 5).map((p) => p.id),
    saved: true,
    createdAt: now,
  })

  return {
    version: 1,
    players,
    teams,
    nights: nights.reverse(),
    games,
    settings: { ...DEFAULT_SETTINGS, introSeen: true },
    photos: {},
  }
}
