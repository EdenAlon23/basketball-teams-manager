# Spec: Pickup Basketball for organizations (v2 draft)

Status: draft, 2026-12-18. Architecture choice pending (see "Open decision").
Goal: sell the app to amateur basketball organizations (leagues, community clubs, workplace leagues) while keeping
the free pickup mode that exists today.

## 1. Who uses it (roles)

| Role | Scope | Can |
|---|---|---|
| Org owner | one organization | billing, org settings, invite admins, everything below |
| League admin | org | seasons, competitions, teams, schedule, close season, edit any result |
| Team manager | own team(s) in a season | roster, player profiles and photos, team page |
| Scorekeeper | assigned games | run the live game screen, submit the final box score |
| Player | self | own profile, stats, follow team; read-only elsewhere |
| Public visitor | org's public pages (optional) | standings, brackets, results, leaders |

Authorization is checked on the server for every write: role + organization + (for managers/scorekeepers) the
specific team or game. The client only hides buttons.

## 2. Domain model

```
Organization 1─* Membership *─1 User            (role per org)
Organization 1─* Season 1─* Competition 1─* Stage 1─* Group
Organization 1─* Club(Team brand) 1─* SeasonTeam *─* Player (SeasonRoster, jersey per season)
Competition: type = League | Tournament ; format GameFormat (3X3/5X5...) ; scoring rules
Stage: kind = RoundRobin | Knockout | Series ; order ; advancement rule
Group: name (A, B...) ; members SeasonTeam[]
Fixture: stage, group?, round, homeTeam, awayTeam (or "winner of fixture X"), venue, scheduledAt, status
Game: fixture?, clock config, events[] (event-sourced, as today), finalScore, scorekeeper
SeriesGame: fixture belongs to a best-of-N series
SeasonAward: season, kind (MVP, top scorer, champion, ...), player/team
```

Rules carried over from v1: games are event-sourced (undo = remove last event), box scores and standings are
derived, never stored by hand. A closed season is read-only.

## 3. Competitions

**League (regular season):** single or double round robin. Schedule by the circle (Berger) method: n teams
(add a bye if odd) give n-1 rounds where every team plays once per round; rotating all but one team keeps
home/away balanced.

**Tournament stages, chained:**
1. Groups: round robin inside each group; top K advance.
2. Knockout bracket: size = next power of two ≥ qualified teams; top seeds get byes. Seeding pairs 1 vs N,
   2 vs N-1, and cross-group (A1 vs B2, B1 vs A2) so group-mates meet as late as possible.
3. Playoffs as best-of-N series (1, 3, 5) per round; optional third-place game; final.

**Standings and tiebreakers (FIBA-style):** wins; then among the tied teams only: head-to-head wins,
head-to-head point difference, head-to-head points scored; then overall point difference, points scored;
then coin toss recorded by an admin. Forfeit = configurable score (e.g. 20-0).

## 4. Season lifecycle

Draft → Registration (teams and rosters) → Active (schedule, games) → Playoffs → Closing → Closed.
Closing: every fixture final or forfeited, awards computed (MVP by impact score, top scorer, rebounds,
assists, champion, runner-up), admin confirms, season locked. "New season from this one" copies clubs and
rosters.

## 5. Stats and content

- Per game: box score, game summary card (winner, top performers, quarter-by-quarter if periods are used),
  share as image or link.
- Per season and career: player leaders (per game, per 10 minutes, totals), team stats, records.
- Player similarity (per-minute profile, as in v1) across the whole organization.
- Public pages: standings, bracket view, results, leaders (toggle per organization).

## 6. Live scoring and offline

The scorekeeper's screen keeps working without a connection in the gym. Events get client-generated UUIDs and are
queued locally; upload is idempotent (server ignores an event id it already has), so retries never double-count.
The server recomputes the score from events; the client's score is only a display.

## 7. Security baseline

JWT access tokens (short) + refresh tokens (httpOnly, rotated); passwords hashed with Argon2id/BCrypt; invites
by single-use links; organization id on every row enforced server-side (EF Core global query filter or
row-level checks); input validation on client and server; strict CORS to the site's origin; CSP and security
headers (already on the site); rate limiting on auth endpoints; audit log for result edits after a game is final.

## 8. Phases

1. Backend skeleton, auth, organizations, roles, invites. Migrate players and teams.
2. Seasons, clubs, season rosters, league schedule (round robin), results, standings.
3. Live scoring sync (offline queue), box scores, game summaries, leaders.
4. Tournaments: groups, bracket generation and view, series, third place, final.
5. Season close, awards, new season from previous, public pages.
6. Billing / plans (needs a separate decision: provider and pricing).

## Open decision

Where the server lives: C# .NET API + Neon Postgres (same pattern as Courtside) vs TypeScript serverless on
Vercel + Neon. The domain above is the same either way.
