# KhetFlow: rules for any agent

**Read [docs/PROGRESS.md](docs/PROGRESS.md) first.** It says what is done, what is next and what is broken.

KhetFlow is a solo entry in a 24-hour Odoo Hackathon final. Source of truth: [docs/PROBLEM_STATEMENT.md](docs/PROBLEM_STATEMENT.md). Deadline: 9 AM, 27 December 2026.

## Working with Ayush
- The agent does architecture, database and code. Ayush decides, tests and must be able to defend every choice.
- Better idea than the plan? Say so with the reason first. Never deviate silently.
- **Schema or architecture change: stop, explain, get an OK, update the docs.**
- Stop for direction after slice 1, before innovation and before deployment. Otherwise continue.
- Fix bugs Ayush reports before merging the next slice.
- Falling behind? Say so at once. Simplify before cutting, never cut silently.
- Use only this repository, the statement and general engineering knowledge. No saved memory or other projects.

## Must always be true
- A machine or operator is never promised to two jobs at once, drive time included. The database guarantees it.
- Bills come from what was recorded on the job. Nobody types a total.
- Field size is entered once, stored in acres, reused.
- Money is exact. The khata is a history. Balances are calculated, never edited.
- Booking order is fair, visible and explainable in one sentence.
- Rain is a normal workflow, not one-by-one editing. It moves only the jobs of the wet days; nobody else's time changes.
- Any request, even a missed call, is captured in seconds.
- No GST on machine hire.
- Farmers get simple Hindi messages and sign on the operator's screen. They may also log in with their phone number and a 4-digit PIN, to see and book only their own things.
- The operator screen works on a phone: big buttons, few taps, weak network, **plain HTTP on a Wi-Fi address**. See the feature table in [ARCHITECTURE.md](docs/ARCHITECTURE.md#the-operators-phone) before using any browser feature.
- Calls, WhatsApp, SMS and UPI are simulated and say so.
- Data comes from local PostgreSQL through our own API. Everything runs without internet. No Firebase or Supabase.

## Code
- Stack chosen by Ayush: React, Express, PostgreSQL, all in TypeScript.
- Typed, modular, simple enough to explain. One place per business rule. No dead code. Few dependencies.
- Central error handling, SQL migrations, repeatable seed, lint and format.
- Input checked in the browser and on the server. Roles enforced on the server.
- Hashed passwords, safe queries, checked uploads, limited login attempts.
- Screen text in plain words: no jargon or technical terms.

## Done means
Works end to end in the browser on seeded data; money, planning and permission tests pass; loading, empty and error states exist; docs updated, committed and pushed; hand-over given (what works, 2-minute test, how a request flows, 3 evaluator questions).

## Git
- One branch per slice, merged into `main` with a merge commit only after tests pass. `main` always runs.
- Logical conventional commits (feat, fix, test, docs, refactor). Group small changes into one commit; no stream of tiny ones. Push often.
- Never add Claude or any AI as co-author.
- Never rewrite history. Never commit secrets; only `.env.example`.

## Running it
First time: `npm install`, `cp .env.example .env`, `npm run db:setup`. PostgreSQL 17 must be running.

| Command | Does |
|---|---|
| `npm run dev` | Screens on port 5173, API on port 4000, both reload on save |
| `npm run demo` | Builds the screens and serves everything on port 4000. Prints the address for phones |
| `npm run db:reset` | Wipes `khetflow` and loads the demo data again. Logs everyone out |
| `npm run check` | Types, lint, formatting and all tests. Run before every merge |
| `npm run db:types` | Rebuilds `server/db-types.ts`. Run after adding a migration |

Tests use their own database, `khetflow_test`, and empty it each time. Demo logins are in the README.
