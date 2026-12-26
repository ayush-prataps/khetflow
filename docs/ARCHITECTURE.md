# Architecture

Status: **approved by Ayush on 26 December.** Reasons and rejected options are in [DECISIONS.md](DECISIONS.md).

## The whole system in one picture

```mermaid
flowchart TD
  A[Office laptop: manager, owner] --> N
  B[Phone on Wi-Fi: operator, mechanic] --> N
  C[Farmer: no login. Queue page and bill link] --> N
  N[React screens in the browser] --> P
  subgraph E[Express server]
    P[API: check login, role and input] --> R[Business rules: one file per rule]
  end
  R --> D[(PostgreSQL: data + clash and money guards)]
  R --> F[Photos and voice notes on local disk]
  R --> O[Message outbox: simulated SMS, WhatsApp]
```

Three parts: React in the browser, Express in the middle, PostgreSQL underneath. The browser never talks to the database. Nothing needs the internet.

## How a request flows

Example: the manager saves a booking.

1. **React screen** checks the form and calls `POST /api/bookings`.
2. **Express route** checks login, role and input. It has no business rules.
3. **Business rule file** opens one database transaction: saves the booking, its place in the queue and the Hindi message together.
4. **Database** has the last word. If a rule is broken it refuses, and nothing is saved.
5. **Express** turns the result or the error into a plain-language answer.

Pages that only show data go the same way with `GET`. There is no second path to the database.

## Folders

```
db/migrations/     numbered SQL files: the schema
db/seed/           repeatable demo data
client/            React app: pages, and shared buttons, tables, forms
server/routes/     Express routes: login, role and input checks
server/rules/      business rules, one file per area (bookings, queue, farmers, login ...)
server/messaging/  the Hindi confirmation, and the simulated sender behind one small interface
shared/            input checks and formatting used by both client and server
tests/             run the real app against a real test database
```

## Stack

| Part | Choice |
|---|---|
| Screens | React with TypeScript, built by Vite. React Router for pages, TanStack Query for loading, errors and refresh |
| API | Express 5 with TypeScript |
| Database | PostgreSQL 17, plain SQL migrations |
| Queries | Kysely (typed SQL) with `pg` |
| Input checks | Zod, same rules in client and server |
| Styling | Tailwind CSS, our own small set of components, one bundled font covering Hindi and English |
| Login | Our own: Node's built-in password hashing, sessions in the database, secure cookie |
| Tests | Vitest against a real test database |

While building, one command starts both the React app and Express. For the demo, Express also serves the finished React app, so laptop and phone open one address.

## Screens per role

| Role | Screens |
|---|---|
| Manager | Today, Requests, Bookings, Plan (day view), Bills (with finished jobs to settle), Diesel, Farmers, Machines, Messages. Later: Tools, Dues |
| Operator (phone) | My jobs, Job sheet. Later: Report breakdown, My hours |
| Mechanic (phone) | Breakdowns, Servicing, Spare parts |
| Owner | Every manager screen, plus: changing normal prices, the size of a bigha and the rates agreed with farmer groups, deleting a group, the Staff page (add, change, remove and bring back people), Overview, Money owed, Operator pay, Loans and subsidy |
| Anyone, no login | Queue page (name, village, turn; no phone numbers), own bill by private link |

**How the manager's screens lead on:** Today shows four steps, each with one button. The fourth is finished jobs the farmer did not confirm. Each step ends on the button for the next.

```mermaid
flowchart LR
  A[Call back] --> B[Book] --> C[Give a time] --> D[Phone the farmers] --> E[See the plan]
```

## Planning

**The rule for farmers:** whoever asked first picks first.

The planner takes waiting bookings in the order they were asked. Each gets the earliest time, on or after the day the farmer wants, when every needed machine and an operator are free, drive time included. The earliest time always comes first. Among machines free at that time, a tractor and the operator already on it that day are kept together, then the shortest drive wins. A time already promised is never given to someone else.

**One flow for every change** ("Give bookings a time", rain, operator away):

```mermaid
flowchart LR
  A[Staff choose the change] --> B[Planner works out the new times] --> C[Preview: nothing saved] --> D[Save: same plan worked out again under a lock] --> E{Still the same?}
  E -- yes --> F[Saved in one transaction]
  E -- no --> C
```

- The preview carries a fingerprint of the plan. If anyone books, cancels or plans in between, saving is refused and the new plan is shown. So what staff saw is exactly what is saved.
- **Rain** blocks every machine from the first wet day and re-plans all jobs from then on in queue order, so earlier callers go first on the next dry day. Longer rain replaces the first guess. "Dry from" opens the days again; jobs already moved keep their new times.
- **Operator away** first looks for another operator at the same time. Only jobs nobody can take over move.
- The old job is called off with its reason and kept as history. The booking keeps its place.
- The planner itself (`server/rules/planner.ts`) has no database in it: calendar in, plan out. If it ever made a mistake, the database would refuse the save.

## From the field to the bill

```mermaid
flowchart LR
  A[Start: meter] --> B[Finish: meter, acres, stuck time, photo] --> C{Farmer checks the figures}
  C -- signs --> D[Line on the bill]
  C -- not right, or not there --> E[Held: nothing charged] --> F[Office settles the figures with a note] --> D
```

- **One sum, two places.** `shared/job.ts` works out the amount on the phone, which the farmer signs, and again on the server, which writes the bill. If the two differ, the server refuses. The database checks quantity x rate once more.
- **Stuck time** is taken off the engine hours. The bill names it as not charged.
- **Settling** changes the acres or the stuck time, never the amount. What the farmer was first shown stays as it was.
- **Real times are facts.** The plan keeps its promised times; the real start and end sit next to them and are always accepted, also when the next job was already due.
- **Rain, operator away and cancelling** leave a started job alone. A machine still at work past its time gets no new job that day.
- **Diesel** goes on the tractor or harvester of the job, never on the drill. The Diesel page divides 7 days of litres by the engine hours of the same jobs. Normal is the middle figure of the machines of that kind; a machine using more than 1.5 times that is marked "Check" and shown first, with its jobs and fills.

### Still to come

**Breakdown (slice 4, with the mechanic's screens).** The operator reports it. In one transaction the machine is locked, jobs inside the expected repair time are called off, the calendar is blocked and the mechanic is alerted. Until the mechanic gives a time, that is the rest of today. The affected farmers are told, and the manager sees each job with an offer worked out: **the other harvester at the same time**, or else whichever is free first.

## The operator's phone

The phone opens the laptop's address over plain HTTP, for example `http://192.168.1.5:4000`. Browsers call that "not secure" and switch some features off. We tested this on 26 December, in Chrome on the laptop and in Safari on Ayush's iPhone:

| Works on the LAN address, so we use it | Switched off there, so we never depend on it |
|---|---|
| Taking a photo through a normal file button | Live camera view inside the page |
| Shrinking the photo, drawing a signature | Location (GPS) |
| Saving entries and photos on the phone (IndexedDB) | Opening the app with no network (service worker) |
| Random IDs from `crypto.getRandomValues` | `crypto.randomUUID`, `crypto.subtle` |
| Login cookie without the "Secure" flag | Login cookie with it: silently dropped, so login fails |
| | Clipboard, share button, keeping the screen awake |

Two traps work on the laptop and fail only on the phone: the "Secure" cookie flag, and the `upgrade-insecure-requests` header that common security packages add, which leaves a blank page. The first follows a setting that is on only with HTTPS. The second is not sent.

How we keep it that way:

- A lint rule fails the build if client code uses a switched-off feature.
- The operator screens are tested through the LAN address, not only `localhost`.
- Ayush opens the app and logs in on the real phone in slice 1, when it is cheap to fix.

**Honest limit:** on plain HTTP, anyone on the same Wi-Fi could read passwords. Use our own hotspot for the demo. Real use needs HTTPS.

### Weak network

All of it is in `client/src/lib/outbox.ts`.

- Start, diesel and finish are written on the phone first (IndexedDB), photo and signature included. They are sent in order and deleted only when the server has confirmed them. The page tries again every 10 seconds and when the network returns.
- Each step can arrive twice and is saved once: a diesel fill has an ID from the phone, and a job starts and finishes only once.
- The phone sends how long ago a step happened, not a clock time. So the real time is right even if the phone's clock is wrong.
- If the phone cannot keep an entry within 5 seconds (a Private tab, no space), it is accepted only once the server has it. It is never shown as saved when it is not.
- If the server says no (for example the office moved the job meanwhile), the entry stays on the phone with the reason until the operator deals with it. Logging out is blocked while anything is waiting.
- Photos are shrunk on the phone to 1,280 pixels and always sent as JPEG.

This survives the network dropping while the page is open, and closing the page after that. Opening the app with no network at all is the innovation part, and needs the step below first.

### iPhone (the phone we test and demo on)

**Checked on the iPhone over plain HTTP:** taking a photo (3,021 KB shrunk to a 433 KB JPEG), drawing, the login cookie, and reaching the laptop by its name all work.

**Saving on the phone:** the first test gave no answer within 4 seconds. A second, more careful test saved text, raw bytes and a file in under 10 milliseconds each, and all three survived a reload. The first test was in a Private tab, where Safari limits storage. Operators must use a normal tab. In slice 3 we:

- save photos as raw bytes, and wait for each save to finish before going on;
- show "not saved on this phone" if a save fails or takes over 5 seconds, and never report it as saved;
- repeat the test with the real job sheet on the iPhone, in a normal tab and a Private one.

Every iPhone browser uses Safari's engine, so Safari is what counts.

- Text boxes use letters of at least 16 px. Smaller ones make Safari zoom in when tapped.
- iPhone photos can arrive in Apple's HEIC format. The phone turns them into JPEG while shrinking them.
- Safari cannot send waiting entries in the background. They go out when the page is open or opened again, and the screen says how many are waiting.
- Many venue networks stop devices from seeing each other. If the phone cannot reach the laptop, connect the laptop to the iPhone's own hotspot.

### If offline is chosen: trusted address first, code second

Limit: 30 minutes. No offline code is written until this passes on the iPhone.

1. Make a certificate on the laptop with `mkcert`, for the laptop's name (`<laptop-name>.local`) and its current address. The name stays the same when the Wi-Fi changes, so the certificate keeps working.
2. Express also listens on HTTPS. Plain HTTP stays on for everything else.
3. Ayush sends the root certificate (never its key) to the iPhone by AirDrop, installs it under Settings > General > VPN & Device Management, then switches on full trust under Settings > General > About > Certificate Trust Settings.
4. **Test to pass:** Safari opens the HTTPS address without a warning, and a one-page trial still opens in airplane mode. If not, we build the rain watch instead.

We also need to keep key files out of Git, turn the "Secure" cookie on, and send waiting entries before switching (saved data belongs to one address). Remove the certificate from the iPhone after the event, because anyone holding its key could imitate websites to that phone.

Rejected: the Android trick of using `localhost` over a USB cable (iPhones have no equivalent), tapping past a certificate warning (offline features stay off), and tunnels or public certificates (need internet).

## Simulated parts

| Real world | In KhetFlow |
|---|---|
| SMS and WhatsApp | Messages are written to an outbox screen and marked "simulated" |
| Incoming missed call | A button (and an API endpoint) that creates the request |
| WhatsApp voice note | Staff attach the audio file |
| UPI | Staff record the UPI reference number. No money moves |

Each sits behind one small interface, so a real provider replaces one file.

## Security

Role check inside every API route, not only hidden buttons. Operators see only their own jobs. Uploads limited by size and real file type, stored outside the public folder. Login attempts limited per phone number and per device address. The "Secure" cookie flag is on whenever HTTPS is. Private bill links use long random codes.

## Slice plan

Clock times assume a 9 AM start on 26 December.

| Slice | Time | You can show |
|---|---|---|
| 0 Design | 9:00 - 10:30 | These documents |
| 1 Requests and bookings | 10:30 - 13:30 | Missed call to booking to Hindi message; sarpanch's twenty families; first "Today" page |
| 2 Planning | 13:30 - 17:00 | Day view, clash refused, public queue, group rate, one flow for the queue, rain and leave |
| 3 Job sheet and bill | 17:00 - 20:30 | Operator phone job sheet, signature, bill, disputes, diesel |
| 4 Tools and upkeep | 20:30 - 23:00 | Tool return with damage, service by engine hours, spares, breakdown and mechanic alert, straw reaper follow-up |
| 5 Owner | 23:00 - 1:00 | Part payment, khata, reminders, machine earnings, idle time, dues by village, pay, EMIs, subsidy, sharing |
| Audit | 1:00 - 3:00 | Every requirement checked |
| Innovation | 3:00 - 6:00 | Only if the audit passes and you choose it |
| Freeze and video | 6:00 - 9:00 | Fixes, video |

Changes from the brief:

- Moving jobs when an operator is away is in slice 2, because it is the same code as rain.
- The "Today" page starts in slice 1 and grows, so the owner's view is never missing when evaluators visit.

**Each slice builds only what its section of the statement asks** (Ayush, 26 December). So there is one Hindi message, the booking confirmation. Breakdowns went back to slice 4. Payments, khata and reminders went to slice 5, because the statement asks for them in "The owner, after the wheat is sold". The "Running late" button is left out, because no section asks for it.
