# Progress

_Last updated: 26 December 2026, end of slice 1._

## Now
Slice 1 works end to end and is merged. Waiting for Ayush to check the direction before slice 2.

## Next
Slice 2, planning: day view of machines and operators, clash and drive-time guards, planning the queue in one action, group rates, rain, breakdown and leave, public queue page.

## Slices
| Slice | State |
|---|---|
| 0 Design | Done |
| 1 Requests and bookings | Done |
| 2 Planning | Not started |
| 3 Job to payment | Not started |
| 4 Tools and upkeep | Not started |
| 5 Owner | Not started |
| Audit, innovation, freeze, video | Not started |

## What works
- **Login** for owner, manager, operator and mechanic. Operators and mechanics see a simple home page until slices 2 to 4 give them work.
- **Requests:** any call saved with just a number. Voice notes can be attached and played. Repeat missed calls stay one line, at the first time. Leaves the list only by booking or by closing with a reason.
- **Bookings:** farmer found by phone with fields filled in, or added on the spot. Fair queue per machine. Cancelling needs a reason; staff tell the farmer by phone.
- **Many families:** a whole group or village booked in one form, all or none.
- **Hindi confirmation:** one simple message per booking, saved with it, shown under Messages, marked as simulated.
- **Today:** who is waiting for an answer, what is waiting for a machine, what was booked today.

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- Ayush's choice: the app is in English. The only Hindi is one confirmation message per booking, as the statement asks, and all of it is in `server/messaging/hindi.ts`. Farmer, field and village names appear in it as staff typed them. Do not add other languages or extra messages beyond what the statement asks.
- The `name_hi` columns on districts, villages, farmers and rental_types are no longer read. Removing them is a table change and waits for Ayush's OK.
- The message on booking gives the turn. The message with date and time comes with planning, in slice 2.
- TypeScript stays on 6.0 until typescript-eslint supports 7.
- The API port setting is `API_PORT`, not `PORT`, because preview tools set `PORT` for whatever they start.
- `tests/access.test.ts` reads the list of addresses from the app itself. A new address is checked for permissions without editing the test, and fails if it is left open.
- What the browser check produces must pass the same check again on the server. `tests/shared.test.ts` covers every form: add new forms there.
- The rules marked "tested" in [SCHEMA.md](SCHEMA.md#rules-the-database-itself-enforces) were tried in a throwaway database, since dropped. The drive-time trigger must lock the machine or operator row first; without the lock it fails.
- On a phone over plain `http://`, browsers switch off some features. The tested list is in [ARCHITECTURE.md](ARCHITECTURE.md#the-operators-phone), and lint blocks them. Two silent traps: the "Secure" cookie flag and the `upgrade-insecure-requests` header. Tested in desktop Chrome and on the real iPhone.
- The test and demo phone is an iPhone, so Safari is what counts. This Mac has no Xcode, so there is no iPhone simulator: phone checks happen on the real phone. Use a normal tab: a Private tab does not keep entries.
- All "now" and "today" values come from `server/clock.ts` and `app_now()` in the database, so tests and the demo can set the date with `APP_NOW`.

## Known problems
None open. Not yet done by Ayush: logging in from the iPhone.
