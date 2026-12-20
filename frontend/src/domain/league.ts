import { PLAYOFF_SIZES, type Game, type Id, type League, type LeagueFixture, type PlayoffSize } from '../models'
import { boxScore, winnerSide } from './stats'

export interface FixtureDraft {
  stage: LeagueFixture['stage']
  round: number
  homeTeamId: Id
  awayTeamId: Id
  group?: number
  slot?: number
}

/**
 * Round robin by the circle method: one team stays fixed and the rest rotate, so every pair meets exactly once
 * per leg in n-1 rounds (n rounded up to even; the dummy slot is a bye). Only the fixed team's game alternates
 * home and away, which keeps every team's home count within one of its away count. A second leg repeats the
 * schedule with home and away swapped.
 */
export function roundRobin(teamIds: readonly Id[], legs: 1 | 2): FixtureDraft[] {
  const teams: (Id | null)[] = [...teamIds]
  if (teams.length < 2) return []
  if (teams.length % 2 === 1) teams.push(null)
  const n = teams.length
  const rounds = n - 1
  const out: FixtureDraft[] = []
  const rotating = teams.slice(1)
  for (let r = 0; r < rounds; r++) {
    // Rotate clockwise (the last slot moves to the front), the same order as the API's RoundRobin.cs.
    const shift = r % rotating.length
    const order = [teams[0] ?? null, ...rotating.slice(rotating.length - shift), ...rotating.slice(0, rotating.length - shift)]
    for (let i = 0; i < n / 2; i++) {
      const a = order[i] ?? null
      const b = order[n - 1 - i] ?? null
      if (a === null || b === null) continue
      const swap = i === 0 && r % 2 === 1
      out.push({ stage: 'regular', round: r + 1, homeTeamId: swap ? b : a, awayTeamId: swap ? a : b })
    }
  }
  if (legs === 1) return out
  return [...out, ...out.map((f) => ({ ...f, round: f.round + rounds, homeTeamId: f.awayTeamId, awayTeamId: f.homeTeamId }))]
}

export interface TableRow {
  teamId: Id
  played: number
  wins: number
  losses: number
  pointsFor: number
  pointsAgainst: number
}

const gameById = (games: readonly Game[]) => new Map(games.map((g) => [g.id, g]))

/** The finished game of a fixture, or null while it is unplayed or still live. */
export function fixtureGame(f: LeagueFixture, games: ReadonlyMap<Id, Game>): Game | null {
  const g = f.gameId ? games.get(f.gameId) : undefined
  return g && g.status === 'final' ? g : null
}

/** Whether this game is a knockout game of some competition: those need a winner, a tie can't stand. */
export function isKnockoutGame(leagues: readonly League[], gameId: Id): boolean {
  return leagues.some((l) => l.fixtures.some((f) => f.stage === 'ko' && f.gameId === gameId))
}

/**
 * A result that a later game already depends on can't change: reopening or deleting a semi once its final was
 * started would leave that final between the old teams and crown a team that lost (QA 2026-12-20). A regular
 * season or group game is locked once any knockout game has started; a knockout game once the game it feeds
 * (next round, slot / 2) has.
 */
export function laterGameStarted(leagues: readonly League[], gameId: Id): boolean {
  return leagues.some((l) =>
    l.fixtures.some((f) => {
      if (f.gameId !== gameId) return false
      if (f.stage !== 'ko') return knockoutStarted(l)
      const nextSlot = Math.floor((f.slot ?? 0) / 2)
      return l.fixtures.some((n) => n.stage === 'ko' && n.round === f.round + 1 && (n.slot ?? 0) === nextSlot && n.gameId !== null)
    }),
  )
}

/** The winning team of a finished fixture (null for unplayed or tied). */
export function fixtureWinner(f: LeagueFixture, games: ReadonlyMap<Id, Game>): Id | null {
  const g = fixtureGame(f, games)
  if (!g) return null
  const side = winnerSide(g)
  return side === null ? null : g[side].teamId
}

/**
 * Table of a round robin: every team has a row, played or not, from the given stage's finished games.
 * Order: wins, then head-to-head wins among the tied teams, then point difference, then points scored, then seed.
 */
export function standings(teamIds: readonly Id[], fixtures: readonly LeagueFixture[], games: ReadonlyMap<Id, Game>): TableRow[] {
  const rows = new Map<Id, TableRow>(teamIds.map((id) => [id, { teamId: id, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 }]))
  const results: { winner: Id; loser: Id }[] = []
  for (const f of fixtures) {
    const g = fixtureGame(f, games)
    const home = rows.get(f.homeTeamId)
    const away = rows.get(f.awayTeamId)
    if (!g || !home || !away) continue
    const { score } = boxScore(g)
    // The game stores its own sides; map them back to the fixture's teams.
    const homeScore = g.home.teamId === f.homeTeamId ? score.home : score.away
    const awayScore = g.home.teamId === f.homeTeamId ? score.away : score.home
    home.played++
    away.played++
    home.pointsFor += homeScore
    home.pointsAgainst += awayScore
    away.pointsFor += awayScore
    away.pointsAgainst += homeScore
    if (homeScore > awayScore) {
      home.wins++
      away.losses++
      results.push({ winner: home.teamId, loser: away.teamId })
    } else if (awayScore > homeScore) {
      away.wins++
      home.losses++
      results.push({ winner: away.teamId, loser: home.teamId })
    }
  }
  const all = [...rows.values()]
  const h2h = (row: TableRow) => {
    const tied = new Set(all.filter((r) => r.wins === row.wins).map((r) => r.teamId))
    return results.filter((r) => r.winner === row.teamId && tied.has(r.loser)).length
  }
  const diff = (r: TableRow) => r.pointsFor - r.pointsAgainst
  const order = new Map(teamIds.map((id, i) => [id, i]))
  return all.sort(
    (a, b) => b.wins - a.wins || h2h(b) - h2h(a) || diff(b) - diff(a) || b.pointsFor - a.pointsFor || (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0),
  )
}

/** League table from the regular season. */
export const leagueTable = (league: League, games: readonly Game[]): TableRow[] =>
  standings(
    league.teamIds,
    league.fixtures.filter((f) => f.stage === 'regular'),
    gameById(games),
  )

/** Each group's table, group A first. */
export const groupTables = (league: League, games: readonly Game[]): TableRow[][] => {
  const byId = gameById(games)
  return league.groups.map((teamIds, g) =>
    standings(
      teamIds,
      league.fixtures.filter((f) => f.stage === 'group' && f.group === g),
      byId,
    ),
  )
}

/** Whether any game was started; after that the team list is fixed. */
export const leagueStarted = (league: League): boolean => league.fixtures.some((f) => f.gameId !== null)

/** Whether a knockout game was started; after that the playoff shape is fixed. */
export const knockoutStarted = (league: League): boolean => league.fixtures.some((f) => f.stage === 'ko' && f.gameId !== null)

/** Splits teams into groups like a snake draft by seed (1→A, 2→B, …, then back), so each group gets a fair mix. */
export function splitGroups(teamIds: readonly Id[], groupCount: number): Id[][] {
  const groups: Id[][] = Array.from({ length: Math.max(1, groupCount) }, () => [])
  teamIds.forEach((id, i) => {
    const lap = Math.floor(i / groups.length)
    const pos = i % groups.length
    groups[lap % 2 === 0 ? pos : groups.length - 1 - pos]?.push(id)
  })
  return groups
}

/** The schedule a competition starts with: the league round robin, each group's round robin, or nothing (cups). */
export function initialFixtures(league: Pick<League, 'kind' | 'teamIds' | 'groups' | 'legs'>): FixtureDraft[] {
  if (league.kind === 'league') return roundRobin(league.teamIds, league.legs)
  if (league.kind === 'tournament')
    return league.groups.flatMap((teamIds, group) => roundRobin(teamIds, league.legs).map((f) => ({ ...f, stage: 'group' as const, group })))
  return []
}

/** The smallest power of two that holds n teams (at least 2). */
export const bracketSize = (n: number): number => {
  let size = 2
  while (size < n) size *= 2
  return size
}

/**
 * Seeds in bracket order, so that seed 1 and seed 2 can only meet in the final, 1 plays the lowest seed, and so on.
 * For 8: [1, 8, 4, 5, 2, 7, 3, 6]. Games are consecutive pairs.
 */
export function seedOrder(size: number): number[] {
  let order = [1]
  while (order.length < size) {
    const n = order.length * 2
    order = order.flatMap((s) => [s, n + 1 - s])
  }
  return order
}

const stageFixtures = (league: League, stage: LeagueFixture['stage']) => league.fixtures.filter((f) => f.stage === stage)

const allPlayed = (fixtures: readonly LeagueFixture[], byId: ReadonlyMap<Id, Game>) =>
  fixtures.length > 0 && fixtures.every((f) => fixtureGame(f, byId) !== null)

/** Whether the league season or the group stage is over (always true for a cup, which has neither). */
export function qualifyingDone(league: League, games: readonly Game[]): boolean {
  if (league.kind === 'cup') return true
  return allPlayed(stageFixtures(league, league.kind === 'league' ? 'regular' : 'group'), gameById(games))
}

/** How many teams enter the knockout (0 = none). */
export function knockoutSize(league: League): number {
  if (league.kind === 'cup') return league.teamIds.length >= 2 ? league.teamIds.length : 0
  if (league.kind === 'tournament') return league.groups.filter((g) => g.length >= league.advance).length * league.advance
  return Math.min(league.playoffSize, league.teamIds.length)
}

/**
 * The knockout's teams in seed order once they are known, else null.
 * Tournament seeds: every group winner first (A1, B1, …), then the runners-up (A2, B2, …), so a group's
 * winner never meets its own runner-up in the first round.
 */
export function knockoutSeeds(league: League, games: readonly Game[]): Id[] | null {
  const size = knockoutSize(league)
  if (size < 2 || !qualifyingDone(league, games)) return null
  if (league.kind === 'cup') return [...league.teamIds]
  if (league.kind === 'league')
    return leagueTable(league, games)
      .slice(0, size)
      .map((r) => r.teamId)
  const tables = groupTables(league, games)
  const seeds: Id[] = []
  for (let place = 0; place < league.advance; place++)
    for (const t of tables) {
      const row = t[place]
      if (row) seeds.push(row.teamId)
    }
  return seeds
}

/**
 * Who would take each knockout place if the qualifying stage ended now (the current table order), or null
 * before any qualifying game is finished, when the order means nothing. Only for display: games are scheduled
 * from {@link knockoutSeeds}, which waits for the stage to end.
 */
export function projectedSeeds(league: League, games: readonly Game[]): Id[] | null {
  const size = knockoutSize(league)
  if (size < 2 || league.kind === 'cup') return null
  if (league.kind === 'league') {
    const table = leagueTable(league, games)
    return table.some((r) => r.played > 0) ? table.slice(0, size).map((r) => r.teamId) : null
  }
  const tables = groupTables(league, games)
  if (!tables.some((t) => t.some((r) => r.played > 0))) return null
  const seeds: Id[] = []
  for (let place = 0; place < league.advance; place++)
    for (const t of tables) {
      const row = t[place]
      if (row) seeds.push(row.teamId)
    }
  return seeds
}

/** What a seed stands for before the teams are known: "מקום 3" in a league, "א1" in a tournament. */
export function seedLabel(league: League, seed: number): string {
  if (league.kind === 'tournament') {
    const groups = league.groups.length
    const place = Math.ceil(seed / groups)
    const group = (seed - 1) % groups
    return `${GROUP_LETTERS[group] ?? '?'}${place}`
  }
  return league.kind === 'cup' ? `דירוג ${seed}` : `מקום ${seed}`
}

export const GROUP_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח'] as const

export interface BracketSide {
  teamId: Id | null
  /** The seed feeding this side in round 1 (null in later rounds). */
  seed: number | null
  /** Before the places are final: the team holding this place in the current table. Display only. */
  projected?: Id | null
}

export interface BracketMatch {
  round: number
  slot: number
  home: BracketSide
  away: BracketSide
  fixture: LeagueFixture | null
  winner: Id | null
  /** One side is empty: the other team goes through without playing. */
  bye: boolean
}

/** The whole knockout tree, round by round (null when the competition has no knockout). */
export function bracket(league: League, games: readonly Game[]): BracketMatch[][] | null {
  const size = knockoutSize(league)
  if (size < 2) return null
  const byId = gameById(games)
  const seeds = knockoutSeeds(league, games)
  const projected = seeds ? null : projectedSeeds(league, games)
  const total = bracketSize(size)
  const order = seedOrder(total)
  const ko = stageFixtures(league, 'ko')
  // Two devices can schedule the same game before they sync; a started one wins, then the first.
  const fixtureAt = (round: number, slot: number) => {
    const here = ko.filter((f) => f.round === round && (f.slot ?? 0) === slot)
    return here.find((f) => f.gameId !== null) ?? here[0] ?? null
  }
  const rounds: BracketMatch[][] = []
  let feed: BracketSide[] = order.map((seed) => ({
    teamId: seed <= size ? (seeds?.[seed - 1] ?? null) : null,
    seed,
    projected: seed <= size ? (projected?.[seed - 1] ?? null) : null,
  }))
  // A seed past the field is an empty slot: its opponent has a bye.
  const isEmpty = (side: BracketSide) => side.seed !== null && side.seed > size
  for (let round = 1; feed.length >= 2; round++) {
    const matches: BracketMatch[] = []
    for (let slot = 0; slot < feed.length / 2; slot++) {
      const home = feed[slot * 2] ?? { teamId: null, seed: null }
      const away = feed[slot * 2 + 1] ?? { teamId: null, seed: null }
      const bye = isEmpty(home) || isEmpty(away)
      const fixture = bye ? null : fixtureAt(round, slot)
      const winner = bye ? (isEmpty(home) ? away.teamId : home.teamId) : fixture ? fixtureWinner(fixture, byId) : null
      matches.push({ round, slot, home, away, fixture, winner, bye })
    }
    rounds.push(matches)
    // A bye sends its (projected) team on, so the next round can show it too.
    feed = matches.map((m) => ({
      teamId: m.winner,
      seed: null,
      projected: m.bye && !m.winner ? (isEmpty(m.home) ? m.away.projected : m.home.projected) : null,
    }))
  }
  return rounds
}

/** Knockout games that can be scheduled now: both teams known, not a bye, not scheduled yet. */
export function nextKnockoutFixtures(league: League, games: readonly Game[]): FixtureDraft[] {
  const tree = bracket(league, games)
  if (!tree) return []
  return tree
    .flat()
    .flatMap((m) =>
      !m.bye && !m.fixture && m.home.teamId && m.away.teamId
        ? [{ stage: 'ko' as const, round: m.round, slot: m.slot, homeTeamId: m.home.teamId, awayTeamId: m.away.teamId }]
        : [],
    )
}

/**
 * Keeps the bracket's scheduled games in step with the results: unstarted knockout games whose teams no longer
 * match (a result was reopened or changed) are dropped, and every game that can now be played is added.
 * Returns the league unchanged (same object) when nothing moved.
 */
export function syncKnockout(league: League, games: readonly Game[], makeId: () => Id): League {
  const tree = bracket(league, games)
  const ko = stageFixtures(league, 'ko')
  if (!tree && ko.length === 0) return league
  const matchAt = (f: LeagueFixture) => tree?.[f.round - 1]?.[f.slot ?? 0]
  const stale = new Set(
    ko
      .filter((f) => {
        if (f.gameId !== null) return false
        const m = matchAt(f)
        return !m || m.bye || m.fixture?.id !== f.id || m.home.teamId !== f.homeTeamId || m.away.teamId !== f.awayTeamId
      })
      .map((f) => f.id),
  )
  const kept = stale.size ? { ...league, fixtures: league.fixtures.filter((f) => !stale.has(f.id)) } : league
  const added = nextKnockoutFixtures(kept, games)
  if (!added.length) return kept
  return { ...kept, fixtures: [...kept.fixtures, ...added.map((d) => ({ ...d, id: makeId(), gameId: null }))] }
}

/** Name of a knockout round counted from the end: גמר, חצי גמר, רבע גמר, שמינית גמר, then "סיבוב N". */
export function roundName(round: number, rounds: number): string {
  const fromEnd = rounds - round
  return ['גמר', 'חצי גמר', 'רבע גמר', 'שמינית גמר'][fromEnd] ?? `סיבוב ${round}`
}

/** The champion: the bracket's final winner, or the table leader of a finished league without a playoff. */
export function champion(league: League, games: readonly Game[]): Id | null {
  const tree = bracket(league, games)
  if (tree) return tree.at(-1)?.[0]?.winner ?? null
  if (league.kind === 'league' && qualifyingDone(league, games)) return leagueTable(league, games)[0]?.teamId ?? null
  return null
}

/** Where a competition stands, for lists and the follow-all hub. */
export type CompetitionPhase = 'season' | 'groups' | 'knockout' | 'done'

export function competitionPhase(league: League, games: readonly Game[]): CompetitionPhase {
  if (champion(league, games)) return 'done'
  if (!qualifyingDone(league, games)) return league.kind === 'tournament' ? 'groups' : 'season'
  return knockoutSize(league) >= 2 ? 'knockout' : 'done'
}

type LegacyFixture = Omit<LeagueFixture, 'stage'> & { stage: LeagueFixture['stage'] | 'semi' | 'final' }
export type LegacyLeague = Omit<League, 'kind' | 'groups' | 'advance' | 'fixtures' | 'playoffSize'> &
  Partial<Pick<League, 'kind' | 'groups' | 'advance'>> & { playoffSize: number; fixtures: LegacyFixture[] }

/**
 * Leagues saved before tournaments existed: no kind/groups/advance, and the playoff stored as 'semi'/'final'
 * stages. Semis become knockout round 1 (slots in creation order, which was 1v4 then 2v3, the bracket order);
 * the final becomes the last round.
 */
export function normalizeLeague(l: LegacyLeague): League {
  const playoffSize = (PLAYOFF_SIZE_SET.has(l.playoffSize) ? l.playoffSize : 0) as PlayoffSize
  const lastRound = playoffSize >= 2 ? Math.log2(bracketSize(playoffSize)) : 1
  let semiSlot = 0
  const fixtures: LeagueFixture[] = l.fixtures.map((f) => {
    if (f.stage === 'semi') return { ...f, stage: 'ko', round: 1, slot: semiSlot++ }
    if (f.stage === 'final') return { ...f, stage: 'ko', round: lastRound, slot: 0 }
    return { ...f, stage: f.stage }
  })
  return { ...l, kind: l.kind ?? 'league', groups: l.groups ?? [], advance: l.advance ?? 2, playoffSize, fixtures }
}

const PLAYOFF_SIZE_SET = new Set<number>(PLAYOFF_SIZES)

export interface CompetitionShape {
  kind: League['kind']
  teamCount: number
  playoffSize: PlayoffSize
  groupCount: number
  advance: 1 | 2
}

export const MAX_COMPETITION_TEAMS = 32
export const GROUP_COUNTS = [2, 3, 4] as const

/** Why a competition can't be set up this way (Hebrew, for the form), or null when it can. */
export function competitionError({ kind, teamCount, playoffSize, groupCount, advance }: CompetitionShape): string | null {
  if (teamCount < 2) return 'בחרו לפחות שתי קבוצות'
  if (kind === 'league') {
    if (teamCount > 16) return 'עד 16 קבוצות בליגה. ליותר קבוצות פותחים טורניר עם בתים.'
    if (playoffSize > teamCount) return `לפלייאוף של ${playoffSize} צריך לפחות ${playoffSize} קבוצות`
    if (playoffSize === 2 && teamCount < 3) return 'עם שתי קבוצות אין צורך בגמר נפרד'
    return null
  }
  if (teamCount > MAX_COMPETITION_TEAMS) return `עד ${MAX_COMPETITION_TEAMS} קבוצות`
  if (kind === 'tournament') {
    if (!(GROUP_COUNTS as readonly number[]).includes(groupCount)) return 'בוחרים 2 עד 4 בתים'
    if (teamCount < groupCount * 2) return `ל-${groupCount} בתים צריך לפחות ${groupCount * 2} קבוצות (שתיים בכל בית)`
    if (advance === 2 && teamCount < groupCount * 3) return `כששתיים עולות מכל בית, צריך לפחות ${groupCount * 3} קבוצות`
  }
  return null
}

export interface CompetitionSummary {
  id: Id
  name: string
  kind: League['kind']
  phase: CompetitionPhase
  /** "עונה סדירה", "שלב הבתים", "חצי גמר", "הסתיימה". */
  stageLabel: string
  played: number
  scheduled: number
  /** Games started and not finished yet. */
  live: number
  championId: Id | null
  createdAt: number
}

/** What the follow-all list shows for one competition. */
export function summarizeCompetition(league: League, games: readonly Game[]): CompetitionSummary {
  const byId = gameById(games)
  const phase = competitionPhase(league, games)
  let stageLabel = phase === 'done' ? 'הסתיימה' : phase === 'groups' ? 'שלב הבתים' : 'עונה סדירה'
  if (phase === 'knockout') {
    const tree = bracket(league, games) ?? []
    const current = tree.findIndex((round) => round.some((m) => m.winner === null))
    stageLabel = roundName(current + 1, tree.length)
  }
  const started = league.fixtures.map((f) => (f.gameId ? byId.get(f.gameId) : undefined)).filter((g): g is Game => g !== undefined)
  return {
    id: league.id,
    name: league.name,
    kind: league.kind,
    phase,
    stageLabel,
    played: started.filter((g) => g.status === 'final').length,
    scheduled: league.fixtures.length,
    live: started.filter((g) => g.status !== 'final').length,
    championId: champion(league, games),
    createdAt: league.createdAt,
  }
}
