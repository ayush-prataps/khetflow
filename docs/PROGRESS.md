# Progress

_Last updated: 26 December 2026, after slice 3._

## Now
Slices 1, 2 and 3 work end to end and are merged. Slice 3 is only what "Stuck in the black soil" asks.

## Next
Slice 4, tools and upkeep ("Whitefly in August" and "The wheat harvest in March"). Build only what those sections ask. Slice 5 now also has payments, khata and reminders.

## Slices
| Slice | State |
|---|---|
| 0 Design | Done |
| 1 Requests and bookings | Done |
| 2 Planning | Done |
| 3 Job sheet and bill | Done |
| 4 Tools and upkeep | Not started |
| 5 Owner | Not started |
| Audit, innovation, freeze, video | Not started |

## What works
- **Login** for owner, manager, operator and mechanic. The mechanic sees a simple home page until slice 4.
- **Staff:** the owner adds managers, operators and mechanics, changes their details or password, removes them and brings them back. An operator with jobs left cannot be removed until "Operator away" has given the work to someone else.
- **Requests:** any call saved with just a number. Voice notes can be attached and played. Repeat missed calls stay one line, at the first time. Leaves the list only by booking or by closing with a reason.
- **Bookings:** farmer found by phone with fields filled in, or added on the spot. The page after saving leads to "Give a time". The list opens on every machine, split into needs a time, for later and has a time. Cancelling needs a reason; staff tell the farmer by phone.
- **Many families:** a whole group or village booked in one form, all or none.
- **Hindi confirmation:** one simple message per booking, saved with it, shown under Messages, marked as simulated.
- **Plan:** seven days on top with their jobs and rain. Below, one row per tractor or harvester with its operator, the drill it pulls, and the drives. What is free is said in one line; the hours of each drill, reaper and operator open underneath.
- **Give times:** everyone who needs a machine within 7 days gets a time, in the order they asked, in one action. Shown first, then saved.
- **Rain:** one action moves every job from the first wet day. **Operator away:** another operator takes over where possible. An operator keeps the same tractor all day whenever both are free.
- **Booking order:** `/queue` opens without a login. Names, villages and turns, no phone numbers. Nobody can be moved up.
- **Farmer groups:** Farmers, "Groups" tab. The office adds a group or changes its name, village, families and head. Only the owner deletes one, because its agreed rates go with it. A head cannot leave the group until another head is chosen.
- **Agreed rates:** a group member's booking uses the group's rate by itself. The owner changes rates under Machines.
- **Normal prices and bigha sizes:** shown under Machines, changed only by the owner. A new price is for new bookings, and a new bigha size is for sizes entered from then on. Old and new values are kept in the activity log.
- **Job sheet (operator's phone):** my jobs, then one job from start to signature. Start and end meter, acres, stuck time, photo, diesel. A reading below the machine's last one is refused. Works while the network is down; entries wait on the phone and the screen says so.
- **Farmer's check:** hours, stuck time, acres next to what the farmer said, price and amount in large figures. The farmer signs, or it is "not right" or "farmer not here", and then nothing is charged until the office settles it.
- **Bills:** one per farmer per season, a line per job, made only from the job record. Finished jobs to settle are on top. Each line opens the photo, signature and readings.
- **Diesel:** each fill with its machine, job, operator and time, and litres per engine hour for each machine over 7 days.
- **Today:** the day's work as four steps, each with one button: people to call back, bookings that need a time, jobs today, finished jobs to settle. "New call" is on the same page.

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- Ayush's choice: the app is in English. The only Hindi is one confirmation message per booking, as the statement asks, and all of it is in `server/messaging/hindi.ts`. Farmer, field and village names appear in it as staff typed them. Do not add other languages or extra messages beyond what the statement asks.
- The Hindi message gives the turn. Staff phone the farmer with the day and time; the saved plan lists the numbers. There is no second message, by Ayush's choice.
- Words on screen: a booking "needs a time" or "has a time", and a farmer's place is their "turn". Do not bring back "waiting", "planned" or "queue" on screen; they confused people.
- Each slice builds only what its section of the statement asks. Moved for that reason: breakdowns to slice 4; payments, khata and reminders to slice 5. Left out: the "Running late" button.
- Anything that changes the calendar must call `lockPlan` first (`server/rules/plan.ts`). The database guards hold even without it, but then staff would see a refusal and not a new plan.
- `npm run db:reset` also plays the last three days through the app's own rules (`db/seed/finished.ts`): finished jobs with sample photos and signatures, two jobs to settle, and TR-2 with too much diesel. Bhagwan Damor (70001 00011) keeps today's job open for showing the job sheet. The photos are drawings and say "Sample photo".
- Queries and saves use `networkMode: 'always'`. Without it, the browser would hold back every request when the laptop has no Wi-Fi.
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
None open. Not yet done by Ayush: the job sheet on the real iPhone, with the camera and a finger signature, in a normal tab and a Private one.
