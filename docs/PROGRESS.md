# Progress

_Last updated: 26 December 2026, slice 0._

## Now
Design documents are written on branch `phase-0-design`. **Waiting for Ayush to say "approved".** No feature code before that.

## Next
1. Ayush confirms the choices marked "Ask" in [REQUIREMENTS.md](REQUIREMENTS.md#gaps-in-the-statement-and-what-we-assume).
2. Update the docs with any change, mark decisions as approved, merge `phase-0-design` into `main`.
3. Start branch `slice-1-bookings`: project setup, migrations, seed, login and roles, farmers and fields, requests, bookings, Hindi outbox, first "Today" page. Then stop for direction.

## Slices
| Slice | State |
|---|---|
| 0 Design | Written, waiting for approval |
| 1 Requests and bookings | Not started |
| 2 Planning | Not started |
| 3 Job to payment | Not started |
| 4 Tools and upkeep | Not started |
| 5 Owner | Not started |
| Audit, innovation, freeze, video | Not started |

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- The clash, drive-time and money rules in [SCHEMA.md](SCHEMA.md#rules-the-database-itself-enforces) were tried in a throwaway database, since dropped. The drive-time trigger must lock the machine or operator row first; without the lock it fails.
- On a phone over plain `http://`, browsers switch off some features: offline opening, share button, clipboard, `crypto.randomUUID`. Do not depend on them.
- Fonts must be bundled in the project. Next.js's Google Fonts helper needs internet when building.
- All "now" and "today" values must come from one clock function, so tests and the demo can set the date.

## Known problems
None yet.
