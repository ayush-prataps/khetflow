# Progress

_Last updated: 26 December 2026, end of slice 2._

## Now
Slices 1 and 2 work end to end and are merged. Ayush is testing slice 2 in parallel.

## Next
Slice 3, job to payment ("Stuck in the black soil" and the billing part of "The owner"): operator's job sheet on the phone, signature, bill, part payments, khata, reminders. Build only what those sections ask.

## Slices
| Slice | State |
|---|---|
| 0 Design | Done |
| 1 Requests and bookings | Done |
| 2 Planning | Done |
| 3 Job to payment | Not started |
| 4 Tools and upkeep | Not started |
| 5 Owner | Not started |
| Audit, innovation, freeze, video | Not started |

## What works
- **Login** for owner, manager, operator and mechanic. Operators and mechanics see a simple home page until slices 3 and 4 give them screens.
- **Requests:** any call saved with just a number. Voice notes can be attached and played. Repeat missed calls stay one line, at the first time. Leaves the list only by booking or by closing with a reason.
- **Bookings:** farmer found by phone with fields filled in, or added on the spot. Fair queue per machine. Cancelling needs a reason; staff tell the farmer by phone.
- **Many families:** a whole group or village booked in one form, all or none.
- **Hindi confirmation:** one simple message per booking, saved with it, shown under Messages, marked as simulated.
- **Plan:** one day of every machine and operator, side by side: free, on a job, driving there, away or rained off, with free times in words.
- **Plan waiting bookings:** everyone who needs a machine within 7 days gets a time, in the order they asked, in one action. Shown first, then saved.
- **Rain:** one action moves every job from the first wet day. **Operator away:** another operator takes over where possible.
- **Booking order:** `/queue` opens without a login. Names, villages and turns, no phone numbers. Nobody can be moved up.
- **Agreed rates:** a group member's booking uses the group's rate by itself. The owner changes rates under Machines.
- **Today:** who is waiting for an answer, what is waiting for a machine, what was booked today.

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- Ayush's choice: the app is in English. The only Hindi is one confirmation message per booking, as the statement asks, and all of it is in `server/messaging/hindi.ts`. Farmer, field and village names appear in it as staff typed them. Do not add other languages or extra messages beyond what the statement asks.
- The Hindi message gives the turn. Staff phone the farmer with the day and time; the saved plan lists the numbers. There is no second message, by Ayush's choice.
- Each slice builds only what its section of the statement asks. Moved for that reason: breakdowns to slice 4, running late to slice 3.
- Anything that changes the calendar must call `lockPlan` first (`server/rules/plan.ts`). The database guards hold even without it, but then staff would see a refusal and not a new plan.
- `npm run db:reset` plans the first 18 calls and sends one operator (Lokesh Panwar) home for three days, so the Plan page is never empty.
- TypeScript stays on 6.0 until typescript-eslint supports 7.
- The API port setting is `API_PORT`, not `PORT`, because preview tools set `PORT` for whatever they start.
- `tests/access.test.ts` reads the list of addresses from the app itself. A new address is checked for permissions without editing the test, and fails if it is left open.
- What the browser check produces must pass the same check again on the server. `tests/shared.test.ts` covers every form: add new forms there.
- The clash and drive-time rules are in `db/migrations/004_planning.sql`. The trigger must lock the machine or operator row first; without the lock it fails.
- On a phone over plain `http://`, browsers switch off some features. The tested list is in [ARCHITECTURE.md](ARCHITECTURE.md#the-operators-phone), and lint blocks them. Two silent traps: the "Secure" cookie flag and the `upgrade-insecure-requests` header. Tested in desktop Chrome and on the real iPhone.
- The test and demo phone is an iPhone, so Safari is what counts. This Mac has no Xcode, so there is no iPhone simulator: phone checks happen on the real phone. Use a normal tab: a Private tab does not keep entries.
- All "now" and "today" values come from `server/clock.ts` and `app_now()` in the database, so tests and the demo can set the date with `APP_NOW`.

## Known problems
None open. Not yet done by Ayush: logging in from the iPhone.
