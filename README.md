# פיקאפ כדורסל · Pickup Basketball

A mobile-first, Hebrew (RTL) web app for running amateur basketball sessions (pickup games, any time of day): player database with photos,
fair team shuffles, live game clock and scoring per player, fouls, night standings, winner of the night,
MVP, shareable summaries, and career stats including "who plays most like whom".

Data is local-first: everything lives in the browser of the scorekeeper's phone (works offline in the gym,
no sign-up). Backup/restore moves data between devices. Cloud accounts are a planned next version.

## Features
- **Formats**: 1 על 1, 2 על 2, 3X3, 4 על 4, 5X5, with per-format defaults (minutes, target score, 1/2 or 2/3 scoring).
- **Players**: photo (resized to 256px JPEG on device), position, jersey, height, skill 1–10.
- **Shuffle**: balanced by skill (LPT greedy + variance-reducing swaps), by position (guards/forwards/bigs spread evenly), or random; fixed team size with bench, or everyone plays.
- **Live game**: countdown or count-up clock, shot clock, per-player stats (1/2/3, misses, reb, ast, stl, blk, tov, fouls), undo, foul-out warning, target-score and buzzer prompts, on-court/bench for minutes, screen wake lock.
- **Night**: "winner stays" next-matchup suggestion, standings, games list, summary with winning team and MVP, share as image or WhatsApp text.
- **Stats**: leaderboards per game / per 10 minutes / totals, team records, per-minute similarity between players (z-scored cosine).
- **Admin**: defaults, foul limit, shot clock, sounds, PIN lock (SHA-256), backup/restore with schema validation, sample data, reset.
- **Motion**: entry animation (court lines, ball into the hoop, net swish), page transitions, score pops, shuffle animation, confetti. All disabled under `prefers-reduced-motion`.

## Repository
```
frontend/   the web app (Vite + React), deployed to Vercel with root directory "frontend"
backend/    the organizations API (C# .NET 10, EF Core, PostgreSQL) — in progress, see docs/spec-organizations.md
docs/       specs
```

## Backend (organizations API)
Clean Architecture: `Pickup.Core` (entities, interfaces, DTOs; no dependencies) → `Pickup.Services` (business rules,
the pure competition engine: round robin, seeded brackets with byes, FIBA-style tiebreakers) → `Pickup.Data`
(EF Core DbContext, repositories, code-first migrations) → `Pickup.Api` (thin controllers, JWT, Problem Details).
```
cd backend
dotnet test                                    # unit + integration (needs PostgreSQL; PICKUP_TEST_DB overrides the server)
dotnet run --project src/Pickup.Api            # http://localhost:5250/swagger (Development)
dotnet ef migrations add <Name> -p src/Pickup.Data -s src/Pickup.Api -o Migrations
```
Sign-in: username and password, a 6-digit e-mail code, Google and Apple, all linkable to one account. Keys and setup:
[docs/sign-in-setup.md](docs/sign-in-setup.md). A way in without keys is off and hidden in the app.

Security: Argon2id passwords, OpenID Connect with PKCE and nonce (accounts match by the provider's id, never by e-mail
address), single-use e-mail codes, a fresh proof of identity before any change to the ways in, 15-minute JWT access tokens, rotated refresh tokens only in an HttpOnly + Secure +
SameSite=Strict cookie (reuse revokes every session), account lockout, per-IP rate limits, strict CORS allow-list,
server-side validation (FluentValidation), and tenant isolation: organization roles are read from the database on
every call, and non-members get 404.

## Frontend stack
Vite + React 19 + strict TypeScript, Tailwind CSS v4 (design tokens in `src/index.css`), Zustand (persisted state),
Zod (backup validation), React Router (hash routing, so any static host works), Vitest.

```
src/models     domain types (map 1:1 to future backend DTOs)
src/domain     pure logic: shuffle, stats, MVP, similarity, rotation (no I/O, fully unit-tested)
src/store      Zustand stores + selectors (event-sourced games: undo = drop last event)
src/services   backup validation, sample data, share image/text
src/components reusable UI
src/pages      screens
src/hooks      clock ticker, wake lock
src/utils      formatting, labels, image resize, sound, hashing
tests/         Vitest
```

## Develop (frontend)
```
cd frontend
npm install
npm run dev        # http://localhost:5173
npm test
npm run check      # typecheck + tests + production build
```
Deploys as static files (`dist/`) to any host (Vercel, Netlify, GitHub Pages).

## Security
Static site: no server, no accounts, no data leaves the device. `vercel.json` sets a strict CSP (scripts only from
the site itself), `nosniff`, `X-Frame-Options: DENY`, and a Permissions-Policy. Backup files are schema-validated
(Zod) before import; all text renders through React (escaped). The admin PIN is stored as a SHA-256 hash and only
guards the admin screen on that device.
