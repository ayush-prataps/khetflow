# Progress

_Last updated: 27 December 2026, 09:20, after fuller demo data._

## Now
Slices 1 to 5 work end to end and are merged into `main` (27 December).

**Final test, 27 December, 03:30:** a fresh clone of `main` installs, builds and starts with `npm run demo`. All 167 tests, types and lint pass. The demo story was played in the browser as all five users, and the main pages were opened at phone size. Two small faults were found and fixed: a leftover field said it was booked "after your harvest", and an empty repair cost for a damaged tool gave the whole deposit back.

A copy of the project that was running before this needs `npm run db:reset`, because of the new migration 008.

**New since the final test:** a machine over its service hours cannot be booked by anyone until it is serviced (D31). All 170 tests, types and lint pass. No new migration.

**New since then (mentor's last feedback, 27 December, 08:06):** no new migration, all 175 tests pass.
- **Farmer:** one thing on each screen. Book, search the machine, choose the day, see from when until when it is free, choose start and end (D40).
- **Calendar:** three days side by side, hours running down, jobs instead of machines (D39).
- **Data:** 10,000 farmers and 20,000 past jobs. The demo story is unchanged (D41).
- **Fuller pages:** 25 open and 12 closed calls, 7 farmers waiting for a tool, years of services and repairs, 20 spare parts, and about 90 unpaid or part-paid bills. Only `db/seed/` changed.

**Tested on the real iPhone (27 December, 07:07 to 07:14):** farmer login, operator login, start work, finish work with a photo and a finger signature, and a cash payment. All of it is saved, and the money adds up.

**Not seen in the data from the iPhone:** a farmer's own booking, "Machine broke down" and "Acres left to do". "Listen" leaves no record, so only Ayush knows.

## What the mentor said (26 December, for the whole app)
- Own ideas are welcome where they help in real life, each with a reason.
- Simple screens and a simple flow that can be shown and explained: why this and not that.
- Design as if we were the user.
- No deployment. Outside services only if free and if time is left.

## What Ayush decided from it
- **Five users from the start:** owner, manager, operator, mechanic, farmer. One login page. Farmers use their phone number and a 4-digit PIN.
- **10,000 farmers in 15 villages** in the demo data, 500 of them in the demo story.
- **Plan is now Calendar.** The day and time are given while booking.
- **Rain, operator away, breakdown:** only the jobs of those days move, each into free time within 7 days. If there is none, the booking is cancelled and the farmer is told. Nobody else is moved.
- **Offline entries** on the operator's phone stay.
- **Slice 4 tables:** no list of deposits, and a used part costs the last price paid.
- **Machines:** the owner adds, renames, removes and brings back.
- **Service:** a machine over its hours cannot be booked. Jobs promised before stay.

## Our own choices, still to be confirmed by Ayush
- "How busy" is shown as days worked, with the hours next to it, not as a share of all hours.
- Left out: correcting the stock by counting.
- Added: no second tool while one is late; "Service by Mon 28 Dec" worked out from the booked jobs; a photo of the damage.

## Next
1. After any practice run, reset the demo data before presenting, with Ayush's OK. It takes about 20 seconds.
2. Stop for direction: rehearse the demo, the video, or an extra idea.
3. Only if time is left: a real missed call through Exotel. The trial needs an account that only Ayush can open. "Try a missed call" stays as the working way.

## How Ayush likes to work
- Short answers in plain words, with a line to say to an evaluator. Ayush knows MERN, so comparisons with it help.
- Few, large commits: only for big changes or features. No AI named as co-author.
- Say plainly what is our own addition.

## Slices
| Slice | State |
|---|---|
| 0 Design | Done |
| 1 Requests and bookings | Done, simplified |
| 2 Calendar | Done, simplified |
| 3 Job sheet and bill | Done |
| 4 Tools and upkeep | Done |
| 5 Owner | Done |
| Audit, innovation, freeze, video | Not started |

## What works
**Office (manager and owner)**
- **Today:** five steps with one button each: calls, broken machines, jobs, jobs to settle, tools.
- **Calls:** any call saved with just a number. Voice notes can be attached. Repeat missed calls stay one line, at the first time. A call leaves the list only by booking or with a reason.
- **New booking:** farmer, machine, field, then seven days with the first free time of each. "Book" promises the machine, the operator and the time and writes the Hindi message, all in one step, and opens the calendar at that day with the new job marked.
- **Many families:** a group or village in one form, all or none, one time after the other.
- **Calendar:** three days side by side with every job by the hour, a filter by kind of work, and a box on top for rain, repair, service and operators away. "Rain" and "Operator away" move the jobs of those days and list who got which new time.
- **Tools:** how many are here, who is waiting in which order, who has one and who is late. Give takes the deposit, take back works out rent, late days, damage and refund.
- **Machines:** broken ones on top, service by engine hours, spare parts with what to buy, prices. The owner also adds, renames and removes machines.
- **Bills:** one per farmer per season, with jobs, tools and payments. Those with something left are on top. Take a payment (cash or UPI, all or a part), undo one that was typed wrong, save the day a farmer promised, remind now. Reminders go out by themselves. Nobody types a total.
- **Farmers, Diesel, Messages** as before. A farmer's page has "New PIN". **Staff** is for the owner.
- **Business (owner only):** what made the most, sat idle and is still owed; earned, cost and left over for each machine; owed by village; today, this week or this season; share as text, spreadsheet or print. Operator pay, loans with their EMIs, and the subsidy claim.

**Operator (phone):** my jobs, start, diesel, finish, farmer's signature. New: "Machine broke down" and "Is the whole field finished?". Acres left over are booked again by themselves. After a signed job: "Take payment", also with a weak network.

**Mechanic (phone):** broken machines with "Repaired" and "Needs more time", service list, spare parts.

**Farmer (phone):** Hindi or English. Own bookings with day, time and operator, tools and when to return them, what is free, booking and cancelling alone, the season's bill with what is paid and left, and all messages, which can be read aloud.

**Everyone:** `/free` shows what is free and who comes when, without a login or phone numbers.

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- Staff screens are in English, the farmer page is in Hindi or English, and all messages to farmers are in Hindi. Message texts are in `server/messaging/hindi.ts`, the farmer page's words in `client/src/lib/words.ts`.
- Words on screen: a machine booking has a day and a time. Only sprayers and pumps have a line ("Number 2 in line").
- Anything that changes the calendar must call `lockCalendar` first (`server/rules/calendar.ts`). The database guards hold even without it, but then staff would see a refusal.
- `server/rules/finder.ts` finds free times and has no database in it: calendar in, times out. Times are on the quarter hour.
- `asIfAt` in `db/seed/finished.ts` moves the server's clock, not `app_now()` on connections that are already open. Rules that must be dated right write their time themselves.
- `npm run db:reset` plays the season and the last days through the app's own rules (`db/seed/`), so demo bills, moves and messages are real results. It was tried at eleven different times of day.
- Demo people: Ramesh Patidar (70002 00001) is the farmer to follow. Jitendra Rajput (70001 00018, on HV-1) and Bhagwan Damor (70001 00011) keep today's jobs open for showing the job sheet. Lokesh Panwar is away. One tractor is marked "Check" on the Diesel page; which one depends on when the data was loaded. Ramesh has paid ₹1,100 of ₹2,700. TR-4 has one overdue EMI. HV-1 is 80 hours over its service. SD-5 and SR-2 are in repair. Three tools are late, three farmers wait for a pump and four for a sprayer.
- Farmers who share a phone have no PIN in the demo data. The office gives each their own with "New PIN".
- Queries and saves use `networkMode: 'always'`. Without it, the browser would hold back every request when the laptop has no Wi-Fi.
- TypeScript stays on 6.0 until typescript-eslint supports 7.
- The API port setting is `API_PORT`, not `PORT`, because preview tools set `PORT` for whatever they start.
- `tests/access.test.ts` reads the list of addresses from the app itself. A new address is checked for permissions without editing the test, and fails if it is left open.
- What the browser check produces must pass the same check again on the server. `tests/shared.test.ts` covers every form: add new forms there.
- The clash and drive-time rules are in `db/migrations/004_planning.sql`. The trigger must lock the machine or operator row first; without the lock it fails.
- On a phone over plain `http://`, browsers switch off some features. The tested list is in [ARCHITECTURE.md](ARCHITECTURE.md#the-operators-phone), and lint blocks them. Two silent traps: the "Secure" cookie flag and the `upgrade-insecure-requests` header.
- The test and demo phone is an iPhone, so Safari is what counts. Use a normal tab: a Private tab does not keep entries.
- Files are served by name from the uploads folder. Serving them by full path fails when the project sits inside a folder that starts with a dot, such as `.claude`.
- All "now" and "today" values come from `server/clock.ts` and `app_now()` in the database, so tests and the demo can set the date with `APP_NOW`.

## Known problems
None open. Correcting a bill the farmer has signed is not possible on a screen; if wanted, it would be a correction line with a reason. The same is true for money paid to an operator, or an EMI marked by mistake.
